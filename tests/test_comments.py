import numpy as np
import pandas as pd

from experiments import comments

PAGE = """<strong><a href="http://www.jbis.jp/horse/0001/">Will a Way (filly, 4)</a></strong><p><strong>Taro Yamada, trainer</strong><br>&ldquo;She looks good.&rdquo;</p>
<!-- <a href="http://www.jbis.jp/horse/0009/">Old Horse</a> &ldquo;消し忘れ&rdquo; -->
<strong><a href="https://www.jbis.or.jp/en/horse/0002/">Big  Run</a> (colt, 3)</strong><p>&ldquo;He is tired.&rdquo;</p><p>&ldquo;But fit.&rdquo;</p>
<strong><a href="http://www.jbis.jp/horse/0003/">No Words</a></strong>""".encode()


def test_blocks_pairs_each_horse_with_its_words():
    assert comments.blocks(PAGE) == [("Will a Way", "She looks good."), ("Big Run", "He is tired. But fit.")]


def test_hide_masks_names_but_not_ordinary_words():
    text = comments.hide("Yutaka Take will take Big Run to the Rose Stakes. Take won in 2019.", ["Big Run"], ["Yutaka Take"])
    assert text == "the jockey will take that horse to the Rose Stakes. the jockey won in that year."


def test_stages_stops_at_dead_heat():
    frame = pd.DataFrame({"race_id": ["a"] * 4 + ["b"] * 3, "finish_pos": [2, 1, 3, 4, 1, 2, 2]})
    picks = comments.stages(frame, 3)
    assert [(list(i), h) for i, h in picks] == [([0, 1, 2, 3], 1), ([0, 2, 3], 0), ([2, 3], 0), ([4, 5, 6], 0)]


def test_fit_recovers_the_weights():
    rng = np.random.default_rng(0)
    X = rng.normal(size=(12000, 2))
    picks = []
    for i in range(0, len(X), 12):
        idx = np.arange(i, i + 12)
        picks.append((idx, int(np.argmax(X[idx] @ [1.0, 0.3] + rng.gumbel(size=12)))))
    w, se = comments.fit(X, picks)
    assert np.all(np.abs(w - [1.0, 0.3]) < 3 * se)
    assert se[1] < 0.05
