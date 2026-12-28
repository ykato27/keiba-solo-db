import pandas as pd

from experiments.timing import edges


def test_sealed_races_never_reach_the_comparison():
    past = pd.DataFrame({"race_id": ["202612200601", "202612260601", "202612260601"], "horse_no": [1, 1, 2], "edge": [0.5, 0.1, -0.2]})
    assert edges(past) == {"202612260601": {"1": 0.1, "2": -0.2}}
