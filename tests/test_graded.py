from keiba.graded import NAMES, ORDER, japanese, song


def test_似た名前の重賞を取り違えない():
    for title, name in {
        "THE ARIMA KINEN (THE GRAND PRIX)(G1)": ("有馬記念", "G1"), "THE KEISEI HAI AUTUMN HANDICAP(G3)": ("京成杯オータムH", "G3"), "THE KEISEI HAI(G3)": ("京成杯", "G3"),
        "THE FUJI TV SHO SPRING STAKES(G2)": ("スプリングS", "G2"), "THE FUJI STAKES(G2)": ("富士S", "G2"), "THE KEIO HAI SPRING CUP(G2)": ("京王杯スプリングC", "G2"),
        "THE IRELAND TROPHY FUCHU HIMBA STAKES(G2)": ("アイルランドT府中牝馬S", "G2"), "THE FUCHU HIMBA STAKES(G3)": ("府中牝馬S", "G3"), "THE YUSHUN HIMBA (JAPANESE OAKS)(G1)": ("オークス", "G1"),
        "THE TOKYO CHUNICHI SPORTS HAI MUSASHINO STAKES(G3)": ("武蔵野S", "G3"), "THE CHUNICHI SPORTS SHO FALCON STAKES(G3)": ("ファルコンS", "G3"), "THE CHUNICHI SHIMBUN HAI(G3)": ("中日新聞杯", "G3"),
        "THE RADIO NIKKEI HAI KYOTO NISAI STAKES(G3)": ("京都2歳S", "G3"), "THE RADIO NIKKEI SHO(G3)": ("ラジオNIKKEI賞", "G3"), "THE NIKKEI SHINSHUN HAI(G2)": ("日経新春杯", "G2"), "THE NIKKEI SHO(G2)": ("日経賞", "G2"),
        "THE TOKAI TV HAI KINKO SHO(G2)": ("金鯱賞", "G2"), "THE TOKAI TV HAI TOKAI STAKES(G2)": ("東海S", "G2"), "THE TV TOKYO HAI AOBA SHO(G2)": ("青葉賞", "G2"), "THE QUEEN ELIZABETH 2 CUP(G1)": ("エリザベス女王杯", "G1"),
        "THE DAILY HAI QUEEN CUP(G3)": ("クイーンC", "G3"), "THE HOKKAIDO SHIMBUN HAI QUEEN STAKES(G3)": ("クイーンS", "G3"), "THE LAUREL R.C.SHO NAKAYAMA HIMBA STAKES(G3)": ("中山牝馬S", "G3"),
        "THE SPORTS NIPPON SHO KYOTO KIMPAI(G3)": ("京都金杯", "G3"), "THE NIKKAN SPORTS SHO NAKAYAMA KIMPAI(G3)": ("中山金杯", "G3"), "THE KYOTO SHIMBUN HAI(G2)": ("京都新聞杯", "G2"), "THE TOKYO SHIMBUN HAI(G3)": ("東京新聞杯", "G3"),
    }.items():
        assert japanese(title) == name, title


def test_重賞でなければ名前を付けない():
    assert japanese("THE AOI STAKES") is None and japanese(None) is None and japanese("") is None


def test_日本語名は重ならない():
    assert len(set(NAMES.values())) == len(ORDER)


def test_song_names_the_races_with_their_own_fanfare():
    assert song("MEITETSU HAI(L)") == "名鉄杯" and song("Ritto Stakes") == "栗東ステークス"
    assert song("KURAMA STAKES") is None and song("") is None and song(None) is None
