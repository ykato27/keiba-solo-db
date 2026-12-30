"""陣営のコメントをAIに読ませ、オッズへの上積みがあるかを調べる。条件は comments.yaml に、結果を見る前に固定してある。

コメントの文章は JRA などの著作物なので、手元（KEIBA_DATA_DIR/comments）だけに置き、リポジトリにも画面にも入れない。
使い方:
    uv run python -m experiments.comments fetch      # G1前のコメントのページを保存する（3秒ずつ空けて約12分）
    uv run python -m experiments.comments texts      # 馬ごとの文章にして、出走馬と結び付ける（名前は伏せる）
    uv run --with transformers python -m experiments.comments read   # AIに読ませて点を付ける
    uv run python -m experiments.comments compare    # 1回だけ採点する
"""

import argparse
import json
import re
import time
from urllib.parse import urljoin

import numpy as np
import pandas as pd
import requests
from lxml import html
from scipy.optimize import minimize

from experiments.backtest import ROOT
from keiba.download import USER_AGENT
from keiba.paths import DATA_DIR

HOME = DATA_DIR / "comments"
YEARS = range(2017, 2026)  # 2026年は読まない（Issue 26 の最後の確認に残す）
LIST = "https://japanracing.jp/en/racing/news_media/news/{}.html"
MODEL = "Qwen/Qwen2.5-1.5B-Instruct"
SYSTEM = "You read what a racehorse's trainer or staff said before a race. Judge only what the words say about the horse's chance today: its condition, fitness, and how well the race suits it."
ASK = ("Comment:\n{}\n\nHow positive is the speaker about the horse's condition and chance in this race?\n"
       "1 = clearly worried, 2 = more doubts than hopes, 3 = neutral or polite, 4 = positive, 5 = very confident.\nAnswer with one digit.")


def get(url: str) -> bytes:
    time.sleep(3)
    r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=30)
    if r.status_code in (403, 429):
        raise SystemExit(f"{r.status_code} が返ったので、全体を止める: {url}")
    r.raise_for_status()
    return r.content


def fetch() -> None:
    (HOME / "raw").mkdir(parents=True, exist_ok=True)
    for year in YEARS:
        base = LIST.format(year)
        for a in html.fromstring(get(base)).iter("a"):
            title = " ".join(a.text_content().split())
            url = urljoin(base, a.get("href") or "")
            m = re.search(r"/(\d{6})(?:-\d+)?\.html$", url)
            if not re.search(r"connections?$", title, re.I) or not m:
                continue
            path = HOME / "raw" / url.rsplit("/", 1)[1]
            if not path.exists():
                path.write_bytes(get(url))
                print(path.name, title, flush=True)


def blocks(page: bytes) -> list[tuple[str, str]]:
    """（馬名、発言だけをつないだ文章）。馬名は、馬の台帳（JBIS）へのリンクが付いた見出しから取る。"""
    page = re.sub(r"(?s)<!--.*?-->", "", page.decode("utf-8", "replace"))
    parts = re.split(r'<a[^>]*jbis\.(?:jp|or\.jp)/[^>]*horse/[^>]*>', page)[1:]
    out = []
    for part in parts:
        name, _, rest = part.partition("</a>")
        name = " ".join(html.fromstring(f"<i>{name}</i>").text_content().split())
        text = " ".join(html.fromstring(f"<div>{rest}</div>").text_content().split())
        name = re.sub(r"\s*\(.*", "", name)  # 見出しに性別と年齢まで入っているページがある
        said = " ".join(re.findall(r"“([^“]+?)”", text))
        if name and said:
            out.append((name, said))
    return out


def hide(text: str, horses: list[str], jockeys: list[str]) -> str:
    """AIが知っている結果を思い出さないように、出走馬・騎手の名前と、年を伏せる。"""
    swap = {n: "that horse" for n in horses} | {n: "the jockey" for j in jockeys for n in (j, j.split()[-1])}
    for name in sorted(swap, key=len, reverse=True):
        text = re.sub(rf"\b{re.escape(name)}\b", swap[name], text)  # 大文字と小文字は区別する（武騎手の Take と、動詞の take）
    return re.sub(r"\b20[12]\d\b", "that year", text)


def texts() -> None:
    runners = pd.read_parquet(DATA_DIR / "runners.parquet")
    runners = runners[runners["race_id"].str[:4].astype(int).isin(YEARS)]
    runners["key"] = runners["horse_name"].str.lower().str.replace(r"[^a-z]", "", regex=True)
    runners["day"] = pd.to_datetime(runners["race_id"].str[:8])
    rows, lost = [], []
    for path in sorted((HOME / "raw").glob("*.html")):
        said = blocks(path.read_bytes())
        day = pd.to_datetime("20" + path.name[:6])
        near = runners[(runners["day"] >= day) & (runners["day"] <= day + pd.Timedelta(days=5))]
        keys = {re.sub(r"[^a-z]", "", n.lower()): t for n, t in said}
        hit = near[near["key"].isin(keys)].groupby("race_id").size()
        if hit.empty or hit.max() < max(2, .6 * len(said)):
            lost.append((path.name, len(said)))
            continue
        race = near[near["race_id"] == hit.idxmax()]
        for r in race[race["key"].isin(keys)].itertuples():
            rows.append({"race_id": r.race_id, "horse_no": r.horse_no, "page": path.name, "text": hide(keys[r.key], list(race["horse_name"]), list(race["jockey"].dropna()))})
    # 同じレースに2回出たときは、つなぐ
    out = pd.DataFrame(rows).groupby(["race_id", "horse_no"], as_index=False).agg(text=("text", " ".join))
    out.to_parquet(HOME / "texts.parquet", index=False)
    print(f"{out['race_id'].nunique()}レース {len(out)}頭。結び付かなかったページ: {lost}")


def ask(comments: list[str], name: str = MODEL, batch: int = 16) -> np.ndarray:
    """1〜5のどれを答えるかの確率から、期待値を出す。乱数は使わない。"""
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(name, padding_side="left")
    lm = AutoModelForCausalLM.from_pretrained(name, dtype=torch.bfloat16).eval()
    digits = [tok.encode(str(d), add_special_tokens=False)[0] for d in range(1, 6)]
    prompts = [tok.apply_chat_template([{"role": "system", "content": SYSTEM}, {"role": "user", "content": ASK.format(t[:1500])}], tokenize=False, add_generation_prompt=True) for t in comments]
    order, out = np.argsort([len(p) for p in prompts]), np.zeros(len(prompts))
    with torch.inference_mode():
        for i in range(0, len(order), batch):
            idx = order[i : i + batch]
            logits = lm(**tok([prompts[j] for j in idx], return_tensors="pt", padding=True), logits_to_keep=1).logits[:, -1, digits]
            out[idx] = (logits.float().softmax(-1).numpy() * np.arange(1, 6)).sum(1)
            print(i + len(idx), "/", len(order), flush=True)
    return out


def read() -> None:
    frame, path = pd.read_parquet(HOME / "texts.parquet"), HOME / "scores.parquet"
    done = pd.read_parquet(path) if path.exists() else pd.DataFrame(columns=["text", "score"])
    todo = sorted(set(frame["text"]) - set(done["text"]))
    for i in range(0, len(todo), 320):  # 途中で止まっても、続きから読む
        part = todo[i : i + 320]
        done = pd.concat([done, pd.DataFrame({"text": part, "score": ask(part)})], ignore_index=True)
        done.to_parquet(path, index=False)


def stages(frame: pd.DataFrame, depth: int) -> list[tuple[np.ndarray, int]]:
    """1着、（1着を除いた中の）2着、3着…を、順に選ばれたと見なす。同着で決まらない段は使わない。"""
    out = []
    for _, race in frame.groupby("race_id"):
        fin, left = race["finish_pos"].to_numpy(float), race.index.to_numpy()
        for place in range(1, depth + 1):
            hit = np.flatnonzero(fin == place)
            if len(hit) != 1:
                break
            out.append((left, int(hit[0])))
            left, fin = np.delete(left, hit[0]), np.delete(fin, hit[0])
    return out


def loglik(w: np.ndarray, X: np.ndarray, picks) -> np.ndarray:
    out = np.empty(len(picks))
    for k, (idx, hit) in enumerate(picks):
        s = X[idx] @ w
        out[k] = s[hit] - np.logaddexp.reduce(s)
    return out


def fit(X: np.ndarray, picks) -> tuple[np.ndarray, np.ndarray]:
    def value(w):
        total, grad = 0.0, np.zeros(X.shape[1])
        for idx, hit in picks:
            s = X[idx] @ w
            p = np.exp(s - np.logaddexp.reduce(s))
            total -= s[hit] - np.logaddexp.reduce(s)
            grad -= X[idx][hit] - p @ X[idx]
        return total, grad
    w = minimize(value, np.r_[1.0, np.zeros(X.shape[1] - 1)], jac=True, method="BFGS").x
    info = np.zeros((X.shape[1],) * 2)
    for idx, _ in picks:
        s = X[idx] @ w
        p = np.exp(s - np.logaddexp.reduce(s))
        c = X[idx] - p @ X[idx]
        info += (c * p[:, None]).T @ c
    return w, np.sqrt(np.diag(np.linalg.inv(info)))


def prepare() -> pd.DataFrame:
    scores = pd.read_parquet(HOME / "texts.parquet").merge(pd.read_parquet(HOME / "scores.parquet").drop_duplicates("text"), on="text", validate="m:1").drop(columns="text")
    runners = pd.read_parquet(DATA_DIR / "runners.parquet")
    frame = runners[runners["race_id"].isin(scores["race_id"]) & (runners["odds"] > 0) & runners["finish_pos"].notna()]
    frame = frame.merge(scores, on=["race_id", "horse_no"], how="left").reset_index(drop=True)
    frame["said"] = frame["score"].notna().astype(float)
    frame["market"] = -np.log(frame["odds"])
    by = frame.groupby("race_id")["score"]
    frame["z"] = ((frame["score"] - by.transform("mean")) / frame["score"].std()).fillna(0)  # コメントのない馬は、そのレースの平均とみなす
    return frame


def compare() -> None:
    frame = prepare()
    out = {"races": int(frame["race_id"].nunique()), "runners": len(frame), "with_comment": int(frame["said"].sum())}
    year = frame["race_id"].str[:4].to_numpy()
    base, full = frame[["market"]].to_numpy(), frame[["market", "z"]].to_numpy()
    for name, depth in (("top3", 3), ("win", 1)):
        picks = stages(frame, depth)
        w, se = fit(full, picks)
        gain, race = [], []
        for y in np.unique(year):  # 1年ずつ除いて決め、除いた年で比べる
            train = [p for p in picks if year[p[0][0]] != y]
            test = [p for p in picks if year[p[0][0]] == y]
            gain.append(loglik(fit(full, train)[0], full, test) - loglik(fit(base, train)[0], base, test))
            race += [frame["race_id"][p[0][0]] for p in test]
        per = pd.Series(np.concatenate(gain)).groupby(pd.Series(race)).sum()
        rng = np.random.default_rng(0)
        boot = rng.choice(per.to_numpy(), (10000, len(per))).mean(1)
        out[name] = {"weight": round(float(w[1]), 4), "se": round(float(se[1]), 4), "low": round(float(w[1] - 1.96 * se[1]), 4), "high": round(float(w[1] + 1.96 * se[1]), 4),
                     "gain_per_race": round(float(per.mean()), 5), "gain_ci": [round(float(v), 5) for v in np.quantile(boot, [.025, .975])]}
    out["corr_with_market"] = round(float(frame.loc[frame["said"] == 1, ["z", "market"]].corr().iloc[0, 1]), 3)
    (ROOT / "reports" / "comments_dev.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["fetch", "texts", "read", "compare"])
    globals()[ap.parse_args().step]()
