"""レースの映像を、正しいレースにだけ結び付けることを確かめる。"""

from keiba import videos

TEXT = "【レース概要】\n{y}年{m}月{d}日（日曜）5回{c}8日　発走時刻：15時40分\n天候　晴\n芝　稍重\n{n}レース\n第1回 てすと記念（GⅠ）\n2,500メートル（芝・右）"


def snippet(title, text, vid="a", at="2026-12-27T10:00:00Z"):
    return {"title": title, "description": text, "resourceId": {"videoId": vid}, "publishedAt": at}


def test_本編を_日付と競馬場とレース番号で結び付ける():
    got = videos.read(snippet("2026年 てすと記念（GⅠ） | カチウマ | JRA公式", TEXT.format(y=2026, m=12, d=27, c="中山", n=11), "v1"))
    assert got == ("202612270611", {"id": "v1", "name": "てすと記念", "grade": "G1"})
    assert videos.read(snippet("2026年 てすと杯（GⅢ） | 第3回 | JRA公式", TEXT.format(y=2026, m=1, d=5, c="京都", n=9)))[1]["grade"] == "G3"


def test_参考映像やインタビュー_番号のない説明文は入れない():
    full = TEXT.format(y=2026, m=12, d=27, c="中山", n=11)
    for title, text in (("【参考レース】2026年 てすと記念｜JRA公式", full), ("【勝利騎手インタビュー】2026年 てすと記念（GⅠ） | JRA公式", full),
                        ("2026年 てすと記念（GⅠ） | カチウマ | JRA公式", "チャンネル登録をお願いします"), ("お正月のごあいさつ", full)):
        assert videos.read(snippet(title, text)) is None


def fake(pages, dead=()):
    asked = []

    def call(path, key, **q):
        asked.append((path, q.get("pageToken")))
        if path == "videos":
            return {"items": [{"id": i, "status": {"embeddable": i not in dead, "privacyStatus": "public"}} for i in q["id"].split(",")]}
        at = int(q.get("pageToken", 0))
        return {"items": [{"snippet": s} for s in pages[at]], **({"nextPageToken": str(at + 1)} if at + 1 < len(pages) else {})}

    return call, asked


def race(day, vid):
    return snippet("2026年 てすと記念（GⅠ） | カチウマ | JRA公式", TEXT.format(y=2026, m=12, d=day, c="中山", n=11), vid, f"2026-12-{day}T10:00:00Z")


def test_新しい映像を足し_消えた映像と埋め込めない映像は外す(monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "x")
    call, _ = fake([[race(27, "new"), race(26, "locked")]], dead=("locked", "gone"))
    assert set(videos.update({"202612200611": {"id": "gone", "name": "", "grade": "G1"}, "202612190611": {"id": "old", "name": "", "grade": "G1"}}, "20261220", call)) == {"202612270611", "202612190611"}


def test_知っている映像か_古い投稿に着いたら_さかのぼるのをやめる(monkeypatch):
    call, asked = fake([[race(27, "a")], [race(20, "b")], [race(13, "c")]])
    videos.recent("x", {"b"}, "20261201", call)
    assert len(asked) == 2
    asked.clear()
    videos.recent("x", set(), "20261227", call)
    assert len(asked) == 2


def test_鍵がないときと_取れないときは_いまのまま続ける(monkeypatch):
    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    assert videos.update({}, "20261220", lambda *a, **k: 1 / 0) is None
    monkeypatch.setenv("YOUTUBE_API_KEY", "x")

    def refuse(*a, **k):
        raise RuntimeError("403")

    assert videos.update({}, "20261220", refuse) is None
