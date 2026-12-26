"""四半期ごとの前進検証（ウォークフォワード）と、買い方の比較。

使い方:
    uv run python -m experiments.backtest dev      # 開発期間だけを読む
    uv run python -m experiments.backtest sealed   # 封印期間を1回だけ開く（plan.yaml に primary が必要）
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

from keiba import combos, features, model
from keiba.paths import DATA_DIR

PLAN_PATH = Path(__file__).with_name("plan.yaml")
PAYOUT_RATE = {"win": 0.80, "place": 0.80, "wide": 0.775, "quinella": 0.775, "trio": 0.75}
ROOT = Path(__file__).resolve().parent.parent


# ---- 予測 -----------------------------------------------------------------
def walk_forward(
    frame: pd.DataFrame, warmup_days: int, min_train: int = 15000, min_blend: int = 10000
) -> pd.DataFrame:
    """各四半期を、それより前のデータだけで学習したモデルで予測する。"""
    frame = frame.sort_values(["race_id", "horse_no"]).reset_index(drop=True)
    winners = frame.groupby("race_id")["finish_pos"].transform("min")
    frame = frame[winners == 1].reset_index(drop=True)
    cols = features.columns(frame)
    dates = pd.to_datetime(frame["date"])
    quarter = dates.dt.to_period("Q")
    ready = dates >= dates.min() + pd.Timedelta(days=warmup_days)
    log_market = np.log(frame["market_p"].to_numpy())
    ids, finish = frame["race_id"].to_numpy(), frame["finish_pos"].to_numpy(dtype=float)
    X = frame[cols].astype(float).to_numpy()
    log_ability = np.full(len(frame), np.nan)
    out = {k: np.full(len(frame), np.nan) for k in ("ability", "p", "p_market")}
    weights_log, reasons = [], None
    for q in sorted(quarter[ready].unique()):
        # 蓄積期間の前半は過去成績が空に近いので学習に使わない
        train = ((quarter < q) & (dates >= dates.min() + pd.Timedelta(days=warmup_days // 2))).to_numpy()
        test = ((quarter == q) & ready).to_numpy()
        if train.sum() < min_train:
            continue
        booster = model.fit_ability(X[train], finish[train], ids[train])
        ability = model.softmax(booster.predict(X[test]), model.group_index(ids[test]))
        log_ability[test] = np.log(ability)
        out["ability"][test] = ability
        reasons = (test, booster)
        past = train & ~np.isnan(log_ability)
        if past.sum() < min_blend:
            continue
        w = model.fit_blend(log_ability[past], log_market[past], finish[past], ids[past])
        m = model.fit_blend(log_ability[past], log_market[past], finish[past], ids[past], use_ability=False)
        out["p"][test] = model.blend(w, log_ability[test], log_market[test], ids[test])
        out["p_market"][test] = model.blend(m, np.zeros(test.sum()), log_market[test], ids[test])
        weights_log.append({"quarter": str(q), "a": float(w[0]), "b": float(w[1]), "b_market_only": float(m[1])})
    for k, v in out.items():
        frame[k] = v
    if reasons:  # 画面の「なぜ」に使う。最後の四半期だけ、要因の寄与を残す
        test, booster = reasons
        contrib = booster.predict(X[test], pred_contrib=True)[:, :-1]
        for name in features.REASONS:
            idx = [i for i, c in enumerate(cols) if features.reason_of(c) == name]
            column = np.full(len(frame), np.nan)
            column[test] = contrib[:, idx].sum(axis=1)
            frame[f"why_{name}"] = column
    frame.attrs["weights"] = weights_log
    return frame


def information_test(pred: pd.DataFrame, plan: dict) -> dict:
    won = pred[pred["finish_pos"] == 1].drop_duplicates("race_id")
    gain = np.log(won["p"]) - np.log(won["p_market"])
    low, high = day_bootstrap(won["date"], gain.to_numpy(), np.ones(len(won)), plan)
    return {
        "races": int(len(won)),
        "ll_market": float(np.log(won["p_market"]).mean()),
        "ll_combined": float(np.log(won["p"]).mean()),
        "ll_ability_only": float(np.log(won["ability"]).mean()),
        "ll_uniform": float(-np.log(pred.groupby("race_id").size()).mean()),
        "gain": float(gain.mean()), "ci": [low, high], "pass": bool(low > 0),
        "top1_hit_combined": top_hit(pred, "p"),
        "top1_hit_market": top_hit(pred, "market_p"),
        "top1_hit_ability": top_hit(pred, "ability"),
    }


def top_hit(pred: pd.DataFrame, key: str) -> float:
    return float((pred.loc[pred.groupby("race_id")[key].idxmax(), "finish_pos"] == 1).mean())


def day_bootstrap(dates, numerator, denominator, plan: dict, percentiles=(2.5, 97.5)) -> tuple[float, float]:
    """開催日を単位に再標本化した比の区間（既定は95%）。同じ日のレースは独立でないため。"""
    g = pd.DataFrame({"d": np.asarray(dates), "n": numerator, "m": denominator}).groupby("d").sum()
    if len(g) < 5:
        return float("nan"), float("nan")
    rng = np.random.default_rng(plan["betting_test"]["seed"])
    count = plan["betting_test"]["bootstrap_samples"]
    w = rng.multinomial(len(g), np.full(len(g), 1 / len(g)), size=count)
    ratio = (w @ g["n"].to_numpy()) / np.maximum(w @ g["m"].to_numpy(), 1e-9)
    return tuple(float(x) for x in np.percentile(ratio, percentiles))


# ---- 買い目 ---------------------------------------------------------------
def discount(pred: pd.DataFrame, before: str) -> tuple[float, float]:
    """2着・3着の補正係数を、検証対象より前のレースだけで推定する。"""
    races = []
    past = pred[(pred["date"] < before) & pred["p_market"].notna()]
    for _, g in past.groupby("race_id"):
        place = {int(f): i for i, f in enumerate(g["finish_pos"]) if f == f and f <= 3}
        if len(place) == 3:
            races.append((g["p_market"].to_numpy(), place[1], place[2], place[3]))
    return combos.fit_discount(races) if len(races) >= 500 else (0.85, 0.75)


def candidate_bets(pred: pd.DataFrame, plan: dict, sigma: float = 0.0) -> pd.DataFrame:
    """期待値が下限に近い買い目を列挙する。

    単勝の期待値は「予測勝率 × オッズ」。ほかの券種は事前オッズが手元に無いので、
    「予測の的中確率 ÷ 市場から逆算した的中確率 × 払戻率」で代える。精算は実際の払戻で行う。
    """
    rng = np.random.default_rng(plan["betting_test"]["seed"] + int(sigma * 100))
    limits = plan["grid"]["max_per_race"]
    floor = min(plan["grid"]["ev_thresholds"])
    rows = []
    usable = pred[pred["p"].notna()]
    quarters = pd.to_datetime(usable["date"]).dt.to_period("Q")
    weights = {w["quarter"]: w for w in pred.attrs["weights"]}
    for q, part in usable.groupby(quarters):
        l2, l3 = discount(pred, str(q.start_time.date()))
        w = weights[str(q)]
        w["l2"], w["l3"] = l2, l3  # 画面側の計算でも同じ補正を使う
        for race_id, g in part.groupby("race_id", sort=False):
            n = len(g)
            if n < 5:
                continue
            odds, p, pm = g["odds"].to_numpy(), g["p"].to_numpy(), g["p_market"].to_numpy()
            if sigma:
                odds = np.maximum(odds * np.exp(rng.normal(0, sigma, n)), 1.0)
                lm = np.log(1 / odds)
                la = np.log(g["ability"].to_numpy())
                start = np.array([0])
                p = model.softmax(w["a"] * la + w["b"] * lm, start)
                pm = model.softmax(w["b_market_only"] * lm, start)
            no, date = g["horse_no"].to_numpy(), g["date"].iloc[0]
            mine, market = combos.probabilities(p, l2, l3), combos.probabilities(pm, l2, l3)
            ok_odds = odds < plan["grid"]["max_odds"]
            for kind in plan["grid"]["bets"]:
                idx = np.array(combos.combos(kind, n))
                key = tuple(idx.T)
                prob = mine[kind][key]
                ev = prob * odds[key] if kind == "win" else prob / market[kind][key] * PAYOUT_RATE[kind]
                ok = ok_odds[idx].all(axis=1) & (ev >= floor)
                for c in np.flatnonzero(ok)[np.argsort(-ev[ok])][: limits[kind]]:
                    rows.append((race_id, date, kind, "-".join(map(str, sorted(no[idx[c]]))), prob[c], ev[c]))
    return pd.DataFrame(rows, columns=["race_id", "date", "bet", "combo", "prob", "ev"])


def settle(bets: pd.DataFrame, payouts: pd.DataFrame) -> pd.DataFrame:
    paid = payouts.drop_duplicates(["race_id", "bet", "combo"])
    out = bets.merge(paid, on=["race_id", "bet", "combo"], how="left")
    out["payout"] = out["payout"].fillna(0.0)
    return out


def summary(bets: pd.DataFrame, plan: dict) -> dict:
    if bets.empty:
        return {"bets": 0}
    low, high = day_bootstrap(bets["date"], bets["payout"].to_numpy(), np.full(len(bets), 100.0), plan)
    top5 = bets["payout"].nlargest(5).sum()
    cumulative = (bets.sort_values(["date", "race_id"])["payout"] - 100).cumsum()
    lose = (bets.sort_values(["date", "race_id"])["payout"] == 0).to_numpy()
    longest = max((len(s) for s in "".join("L" if x else "W" for x in lose).split("W")), default=0)
    return {
        "bets": int(len(bets)), "races": int(bets["race_id"].nunique()),
        "hit_rate": float((bets["payout"] > 0).mean()),
        "roi": float(bets["payout"].sum() / (100 * len(bets))),
        "ci": [low, high],
        "roi_without_top5": float((bets["payout"].sum() - top5) / (100 * max(len(bets) - 5, 1))),
        "profit": float(bets["payout"].sum() - 100 * len(bets)),
        "max_drawdown": float((cumulative.cummax().clip(lower=0) - cumulative).max()),
        "longest_losing": int(longest),
    }


def baseline_bets(pred: pd.DataFrame) -> dict[str, pd.DataFrame]:
    base = pred[pred["p"].notna()].copy()
    base["rank"] = base.groupby("race_id")["odds"].rank(method="first")
    base["ability_rank"] = base.groupby("race_id")["ability"].rank(method="first", ascending=False)
    base["model_rank"] = base.groupby("race_id")["p"].rank(method="first", ascending=False)

    def single(frame, bet):
        return frame.assign(bet=bet, combo=frame["horse_no"].astype(str))[["race_id", "date", "bet", "combo"]]

    def pair(key, bet):
        two = base[base[key] <= 2].groupby(["race_id", "date"])["horse_no"].apply(
            lambda s: "-".join(map(str, sorted(s)))).reset_index(name="combo")
        return two.assign(bet=bet)

    return {
        "全馬の単勝": single(base, "win"),
        "1番人気の単勝": single(base[base["rank"] == 1], "win"),
        "1番人気の複勝": single(base[base["rank"] == 1], "place"),
        "1-2番人気のワイド": pair("rank", "wide"),
        "1-2番人気の馬連": pair("rank", "quinella"),
        "オッズを見ない予測1位の単勝": single(base[base["ability_rank"] == 1], "win"),
        "オッズを見ない予測1位の複勝": single(base[base["ability_rank"] == 1], "place"),
        "結合予測1位の単勝": single(base[base["model_rank"] == 1], "win"),
        "結合予測1位の複勝": single(base[base["model_rank"] == 1], "place"),
    }


def calibration(pred: pd.DataFrame) -> list[dict]:
    d = pred[pred["p"].notna()].copy()
    d["won"] = (d["finish_pos"] == 1).astype(float)
    d["bin"] = pd.cut(d["p"], [0, .01, .02, .04, .07, .1, .15, .2, .3, .4, .6, 1])
    g = d.groupby("bin", observed=True).agg(n=("won", "size"), pred=("p", "mean"), real=("won", "mean"))
    return g.reset_index(drop=True).to_dict("records")


def odds_bands(pred: pd.DataFrame) -> list[dict]:
    d = pred[pred["p"].notna()].copy()
    d["ret"] = np.where(d["finish_pos"] == 1, d["odds"], 0.0)
    edges = [1, 1.5, 2, 3, 5, 7, 10, 15, 20, 30, 50, 100, 1000]
    d["band"] = pd.cut(d["odds"], edges, right=False)
    g = d.groupby("band", observed=True).agg(n=("ret", "size"), roi=("ret", "mean"))
    return [{"from": float(i.left), "to": float(i.right), "n": int(r.n), "roi": float(r.roi)} for i, r in g.iterrows()]


def report(pred: pd.DataFrame, payouts: pd.DataFrame, plan: dict, only: dict | None = None) -> dict:
    tested = pred[pred["p"].notna()]
    result = {
        "period": [tested["date"].min(), tested["date"].max()],
        "races": int(tested["race_id"].nunique()),
        "weights": pred.attrs["weights"],
        "information": information_test(tested, plan),
        "calibration": calibration(pred),
        "odds_bands": odds_bands(pred),
        "baselines": {k: summary(settle(v, payouts), plan) for k, v in baseline_bets(pred).items()},
        "strategies": [],
    }
    for sigma in plan["odds_noise_sigmas"]:
        bets = settle(candidate_bets(pred, plan, sigma), payouts)
        if sigma == 0:
            bets.to_parquet(DATA_DIR / f"bets_{'sealed' if only else 'dev'}.parquet", index=False)
        for kind in plan["grid"]["bets"]:
            for th in plan["grid"]["ev_thresholds"]:
                picked = bets[(bets["bet"] == kind) & (bets["ev"] >= th)]
                result["strategies"].append(
                    {"bet": kind, "ev": th, "sigma": sigma, **summary(picked, plan),
                     "primary": bool(only and only["bet"] == kind and only["ev"] == th and sigma == 0)}
                )
    return result


def committed(path: Path) -> bool:
    status = subprocess.run(["git", "-C", str(ROOT), "status", "--porcelain", "experiments", "keiba"], capture_output=True, text=True)
    return path.exists() and status.returncode == 0 and not status.stdout.strip()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["dev", "sealed"])
    args = parser.parse_args()
    plan = yaml.safe_load(PLAN_PATH.read_text())
    target = ROOT / "reports" / f"backtest_{args.phase}.json"
    target.parent.mkdir(exist_ok=True)
    primary = plan.get("primary")
    if args.phase == "sealed":
        if not primary:
            sys.exit("plan.yaml に primary がありません。開発期間で決めてから開いてください。")
        if target.exists():
            sys.exit(f"封印期間は開封済みです: {target}")
        if not committed(PLAN_PATH):
            sys.exit("experiments/ か keiba/ に未コミットの変更があります。条件を固めてコミットしてから開いてください。")
    races, runners, payouts = features.load(
        plan["development_end"] if args.phase == "dev" else plan["sealed_end"], plan["development_start"])
    frame, _ = features.build(races, runners)
    pred = walk_forward(frame, plan["walk_forward"]["warmup_days"])
    if args.phase == "sealed":
        weights = pred.attrs["weights"]
        history = pred
        pred = pred[pred["date"] >= plan["sealed_start"]].copy()
        pred.attrs["weights"] = weights
        history.to_parquet(DATA_DIR / "predictions.parquet", index=False)
    else:
        pred.to_parquet(DATA_DIR / "predictions_dev.parquet", index=False)
    result = report(pred, payouts, plan, primary if args.phase == "sealed" else None)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))
    info = result["information"]
    print(json.dumps(info, ensure_ascii=False, indent=1))
    for name, s in result["baselines"].items():
        print(f"{name}: {s['bets']}点 回収率{s['roi']:.3f} {s['ci']}")
    table = pd.DataFrame(result["strategies"])
    print(table.drop(columns=["primary"]).round(3).to_string())
    return 0


if __name__ == "__main__":
    sys.exit(main())
