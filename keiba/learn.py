"""四半期ごとの学習を、Kaggle の無料のGPUで行う。毎日の更新（cloud.py）が合図を出し、できあがったモデルを点検して受け取る。

- 使うのは Kaggle の公式の道具（kaggle）。KAGGLE_USERNAME と KAGGLE_API_TOKEN を環境変数で渡す。なければ何もしない。
- 送るのは成績の表とコードだけで、データもノートブックも非公開にする（どちらも、指定しなければ非公開になる。念のため、書いて指定する）。
- 学習するのは、設定（model.yaml）を変えずに、期間だけを新しくしたモデル。点検に通らなければ、いまのモデルのまま続ける。
"""

import json
import os
import shutil
import subprocess
import tempfile
import time
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from keiba import forecast, table
from keiba.paths import DATA_DIR, ROOT

DATA, RUN = "kaidoki-tables", "kaidoki-learn"
TABLES = ["races.parquet", "runners.parquet", "payouts.parquet", "laps.parquet"]
MADE = ["tree_1.txt", "tree_2.txt", "nets.npz", "scale.npz", "meta.json"]
TRIES, PATIENCE, LIMIT = 3, timedelta(hours=12), 3 * 3600  # 1つの四半期で試す回数、あきらめるまでの時間、学習の長さの上限（秒）
RECENT = 300  # 点検に使う、直前のレースの数


def ready() -> bool:
    return bool(os.environ.get("KAGGLE_USERNAME") and os.environ.get("KAGGLE_API_TOKEN"))


def kaggle(*args: str) -> str:
    done = subprocess.run(["uvx", "--from", "kaggle==2.2.6", "kaggle", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=600)
    if done.returncode:
        raise RuntimeError(f"kaggle {args[0]} {args[1]} が失敗した")  # 応答には設定の中身が混ざることがあるので出さない
    return done.stdout


def opening(quarter: str) -> str:
    return pd.Period(quarter, "Q").start_time.strftime("%Y%m%d")


def lesson(manifest: dict, now: datetime, days: list[str]) -> str | None:
    """いま行うこと。start（学習を頼む）、check（できたかを見る）、None。"""
    quarter = forecast.quarter_of(f"{now:%Y-%m-%d}")
    state = manifest.get("learning") or {}
    if not ready() or "trained" not in manifest or quarter in manifest["trained"]:
        return None
    if state.get("quarter") == quarter:
        if state.get("running"):
            return "check"
        if state.get("tries", 0) >= TRIES:
            return None
    before = [d for d in days if d < opening(quarter)]
    return "start" if before and manifest["until"] >= before[-1] else None  # 前の四半期の結果がそろってから


def script(quarter: str, until: str) -> str:
    return (ROOT / "colab" / "kaggle_run.py").read_text().replace("__QUARTER__", quarter).replace("__UNTIL__", until)


def start(manifest: dict, now: datetime, call=kaggle, wait=time.sleep) -> None:
    user, quarter = os.environ["KAGGLE_USERNAME"], forecast.quarter_of(f"{now:%Y-%m-%d}")
    state = manifest.get("learning") or {}
    tries = state.get("tries", 0) + 1 if state.get("quarter") == quarter else 1
    manifest["learning"] = {"quarter": quarter, "tries": tries, "running": False}
    with tempfile.TemporaryDirectory() as tmp:
        data, run = Path(tmp) / "data", Path(tmp) / "run"
        data.mkdir(), run.mkdir()
        for name in TABLES:
            shutil.copy(DATA_DIR / name, data / name)
        code = {str(p.relative_to(ROOT)): p.read_text() for folder in ("keiba", "colab") for p in (ROOT / folder).glob("*.py")}
        (data / "code.json").write_text(json.dumps(code | {"keiba/model.yaml": (ROOT / "keiba" / "model.yaml").read_text()}, ensure_ascii=False))
        (data / "dataset-metadata.json").write_text(json.dumps({"title": DATA, "id": f"{user}/{DATA}", "licenses": [{"name": "other"}]}))
        try:
            call("datasets", "status", f"{user}/{DATA}")
            call("datasets", "version", "-p", str(data), "-m", f"{quarter} の学習", "-q", "-d")  # 古い版は残さない
        except RuntimeError:
            call("datasets", "create", "-p", str(data), "-q")
        for _ in range(20):  # 送った表が使えるようになるまで待つ
            if "ready" in call("datasets", "status", f"{user}/{DATA}").lower():
                break
            wait(15)
        (run / "main.py").write_text(script(quarter, manifest["until"]))
        (run / "kernel-metadata.json").write_text(json.dumps({"id": f"{user}/{RUN}", "title": RUN, "code_file": "main.py", "language": "python", "kernel_type": "script", "is_private": True, "enable_gpu": True,
                                                              "enable_internet": True, "machine_shape": "NvidiaTeslaT4", "dataset_sources": [f"{user}/{DATA}"], "competition_sources": [], "kernel_sources": []}))
        call("kernels", "push", "-p", str(run), "--timeout", str(LIMIT))
    manifest["learning"] |= {"running": True, "since": now.isoformat(timespec="minutes")}
    print(f"{quarter} の学習を頼んだ（{tries}回目）", flush=True)


def sound(folder: Path, quarter: str, frame: pd.DataFrame, old: Path) -> str | None:
    """受け取ったモデルの点検。困る点があれば、その説明を返す。frame は直前のレースの特徴量。"""
    if missing := [n for n in MADE if not (folder / n).exists()]:
        return f"足りないファイル {missing}"
    meta, before = json.loads((folder / "meta.json").read_text()), json.loads((old / "meta.json").read_text())
    if meta["quarter"] != quarter or meta["last_race"] >= f"{opening(quarter)}0000" or meta["last_race"] < frame["race_id"].max():
        return f"学習した期間が違う（{meta['quarter']}、最後のレース {meta['last_race']}）"
    if meta["columns"] != before["columns"] or meta["spec"] != before["spec"]:
        return "特徴量か設定が、いまのモデルと違う"
    late = frame.assign(race_id="9" + frame["race_id"])  # 学習に使ったレースなので、点検のときだけ、期間の確認を通す
    new, now = forecast.predict(late, folder), forecast.predict(late, old)
    if not np.isfinite(new["p"]).all():
        return "確率が数字にならない馬がいる"
    won = frame["finish_pos"].to_numpy() == 1
    worse, alike = float(np.log(now["p"][won]).mean() - np.log(new["p"][won]).mean()), float(np.corrcoef(new["edge"], now["edge"])[0, 1])
    print(f"点検: 前のモデルとの相関 {alike:.2f}、勝ち馬の当てはまりの差 {-worse:+.4f}", flush=True)
    if alike < 0.6:
        return "前のモデルと予想が違いすぎる"
    return "前のモデルより、はっきり悪い" if worse > 0.02 else None  # 学習に使ったレースなので、少なくとも同じくらいは当たるはず


def check(manifest: dict, now: datetime, recent, call=kaggle) -> str | None:
    """学習が終わっていれば受け取り、点検に通った四半期の名前を返す。recent(日付) は、その日より前の直前のレースの特徴量を作る関数。"""
    state, user = manifest["learning"], os.environ["KAGGLE_USERNAME"]
    said = call("kernels", "status", f"{user}/{RUN}").lower()
    if "complete" not in said:
        late = now - datetime.fromisoformat(state["since"]) > PATIENCE
        if "error" in said or "cancel" in said or late:
            state["running"] = False
            print(f"学習が終わらなかった（{state['tries']}回目）", flush=True)
        return None
    state["running"] = False
    quarter = state["quarter"]
    with tempfile.TemporaryDirectory() as tmp:
        call("kernels", "output", f"{user}/{RUN}", "-p", tmp, "-q")
        folder = Path(tmp) / "models" / quarter
        old = sorted(f for f in forecast.MODELS.glob("20*Q*") if f.name < quarter)[-1]
        if bad := sound(folder, quarter, recent(opening(quarter)), old):
            print(f"新しいモデルは使わない: {bad}", flush=True)
            return None
        shutil.copytree(folder, forecast.MODELS / quarter, dirs_exist_ok=True, ignore=lambda _, names: [n for n in names if n not in MADE])
    for stale in sorted(forecast.MODELS.glob("20*Q*"))[:-3]:  # 手元（Cloudflareの保存場所）には3つだけ残す
        shutil.rmtree(stale)
    manifest["trained"] = sorted({*manifest.get("trained", []), quarter})[-8:]
    print(f"{quarter} のモデルを受け取った", flush=True)
    return quarter


def recent_rows(before: str) -> pd.DataFrame:
    past = table.load()
    ids = past[0]["race_id"].sort_values()
    ids = set(ids[ids < before].iloc[-RECENT:])
    frame = table.build(*past, only=ids).sort_values(["race_id", "horse_no"]).reset_index(drop=True)
    one = frame.groupby("race_id")["finish_pos"].transform(lambda s: (s == 1).sum()) == 1
    return frame[one].reset_index(drop=True)
