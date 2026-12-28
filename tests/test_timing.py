import pandas as pd

from experiments.timing import edges, finals


def test_sealed_races_never_reach_the_comparison():
    past = pd.DataFrame({"race_id": ["202612200601", "202612260601", "202612260601"], "horse_no": [1, 1, 2], "edge": [0.5, 0.1, -0.2]})
    assert edges(past) == {"202612260601": {"1": 0.1, "2": -0.2}}


def test_final_odds_keep_the_order_of_horses():
    odds = pd.DataFrame({"race_id": "202612294401", "bet": ["win", "exacta", "trifecta", "wide", "win"], "code": [12, 1203, 120301, 312, 3], "odds": [2.5, 10.0, 99.9, 4.0, 0.0]})
    assert finals(odds) == {"202612294401": {"win": {"12": 2.5}, "pool": {"exacta": {"12-3": 10.0}, "trifecta": {"12-3-1": 99.9}, "wide": {"3-12": 4.0}}}}
