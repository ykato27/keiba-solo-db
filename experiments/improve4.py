"""改良の4回目の比較。条件は extra.yaml に、結果を見る前に固定してある。学習は colab/round4.py で行う。

使い方: uv run python -m experiments.improve4
"""

import json

import pandas as pd
import yaml

from experiments import backtest, improve
from keiba import features
from experiments.improve3 import PRED as ROUND3
from experiments.improve3 import blend

PRED = features.DATA_DIR / "improve4_dev.parquet"


def choose(gain: dict, today_low: float) -> str:
    """当日の情報は、前日までの情報だけの予想を、誤差を超えて上回ったときだけ選ぶ。"""
    return "today" if gain["today"] > gain["more"] and today_low > 0 else "more"


def main() -> None:
    plan = yaml.safe_load(backtest.PLAN_PATH.read_text())
    full = pd.read_parquet(ROUND3)
    d = full[full["half"].notna()]
    for kind in ("tree", "net"):
        parts = [pd.read_parquet(f) for f in sorted((features.DATA_DIR / "round4").glob(f"{kind}_2*.parquet"))]
        d = d.merge(pd.concat(parts), on=["race_id", "horse_no"], how="left", validate="1:1")
    result = {}
    for name in ("more", "today"):
        columns = [f"{name}_{k}" for k in ("tree", "net_mean", "net_attention")]
        assert d[columns].notna().all().all(), "予測が欠けている"
        d[f"{name}_net"] = blend(d, columns[1:], [0.5, 0.5])
        d[name] = blend(d, [columns[0], f"{name}_net"], [0.5, 0.5])
    for c, before in (("more_tree", "tree8_800"), ("more_net", "net_both"), ("more", "half"),
                      ("today_tree", "tree8_800"), ("today_net", "net_both"), ("today", "half"), ("today", "more")):
        a, b = improve.score(d, c, "p_market", plan), improve.score(d, c, before, plan)
        result.setdefault(c, {"over_market": a})[f"over_{before}"] = b
        print(f"{c:11s} 市場へ{a['gain']:+.5f} [{a['ci'][0]:+.5f},{a['ci'][1]:+.5f}]  {before}との差{b['gain']:+.5f} [{b['ci'][0]:+.5f},{b['ci'][1]:+.5f}]")
    result["effective"] = {c: bool(result[c]["over_half"]["ci"][0] > 0) for c in ("more", "today")}
    result["chosen"] = choose({c: result[c]["over_market"]["gain"] for c in ("more", "today")}, result["today"]["over_more"]["ci"][0])
    print("効いたと言えるか", result["effective"], "選んだ候補", result["chosen"])
    names = ["more", "today", "more_tree", "more_net", "today_tree", "today_net"]
    full.merge(d[["race_id", "horse_no", *names]], on=["race_id", "horse_no"], how="left", validate="1:1").to_parquet(PRED)
    (backtest.ROOT / "reports" / "improve4_dev.json").write_text(json.dumps(result, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
