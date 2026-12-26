"""当日の更新が要る予想を選ぶのは、手間に見合う差があるときだけにする。"""

from experiments.improve4 import choose


def test_差が誤差の範囲なら_前日に予想できる方を選ぶ():
    assert choose({"more": 0.0110, "today": 0.0112}, today_low=-0.0003) == "more"


def test_誤差を超えて上回れば_当日の情報を使う():
    assert choose({"more": 0.0110, "today": 0.0140}, today_low=0.0005) == "today"


def test_当日の情報で悪くなったら使わない():
    assert choose({"more": 0.0110, "today": 0.0090}, today_low=-0.004) == "more"
