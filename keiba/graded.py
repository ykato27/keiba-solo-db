"""重賞の日本語名。原本（JRAの英語サービス）には英語名しかないので、ここで直す。

キーは英語名の、ほかの重賞と重ならない部分。長いキーから順に当てる。協賛の名前は付けない。
"""

import re

NAMES = {
    "AICHI HAI": "愛知杯", "AMERICAN JOCKEY CLUB": "AJCC", "ANTARES": "アンタレスS", "AOI STAKES": "葵S", "ARIMA KINEN": "有馬記念", "ARLINGTON CUP": "アーリントンC",
    "ARTEMIS": "アルテミスS", "ASAHI HAI FUTURITY": "朝日杯フューチュリティS", "ST.LITE": "セントライト記念", "CAPELLA": "カペラS", "CBC SHO": "CBC賞", "CHALLENGE CUP": "チャレンジC",
    "CHAMPIONS CUP": "チャンピオンズC", "CHUKYO KINEN": "中京記念", "CHUKYO NISAI": "中京2歳S", "CHUNICHI SHIMBUN HAI": "中日新聞杯", "FALCON": "ファルコンS", "CHURCHILL DOWNS": "チャーチルダウンズC",
    "COPA REPUBLICA": "アルゼンチン共和国杯", "DAILY HAI NISAI": "デイリー杯2歳S", "QUEEN CUP": "クイーンC", "DIAMOND STAKES": "ダイヤモンドS", "ELM STAKES": "エルムS", "EPSOM CUP": "エプソムC",
    "FAIRY": "フェアリーS", "FEBRUARY": "フェブラリーS", "FLOWER CUP": "フラワーC", "FUCHU HIMBA": "府中牝馬S", "FUJI STAKES": "富士S", "SPRING STAKES": "スプリングS", "FUKUSHIMA HIMBA": "福島牝馬S",
    "FUKUSHIMA KINEN": "福島記念", "HAKODATE KINEN": "函館記念", "HAKODATE NISAI": "函館2歳S", "HAKODATE SPRINT": "函館スプリントS", "HANKYU HAI": "阪急杯", "HANSHIN CUP": "阪神C",
    "HANSHIN DAISHOTEN": "阪神大賞典", "HANSHIN JUVENILE": "阪神ジュベナイルフィリーズ", "HEIAN": "平安S", "FILLIES' REVUE": "フィリーズレビュー", "YAYOI SHO": "弥生賞", "QUEEN STAKES": "クイーンS",
    "HOPEFUL": "ホープフルS", "IBIS SUMMER": "アイビスサマーダッシュ", "IRELAND TROPHY FUCHU HIMBA": "アイルランドT府中牝馬S", "IRELAND TROPHY": "アイルランドT", "JAPAN CUP": "ジャパンC",
    "ROSE STAKES": "ローズS", "FANTASY": "ファンタジーS", "KEENELAND": "キーンランドC", "KEIHAN HAI": "京阪杯", "KEIO HAI NISAI": "京王杯2歳S", "KEIO HAI SPRING": "京王杯スプリングC",
    "KEISEI HAI AUTUMN": "京成杯オータムH", "KEISEI HAI": "京成杯", "KIKUKA SHO": "菊花賞", "KINKO SHO": "金鯱賞", "KISARAGI SHO": "きさらぎ賞", "KOBE SHIMBUN": "神戸新聞杯", "KOKURA DAISHOTEN": "小倉大賞典",
    "KOKURA HIMBA": "小倉牝馬S", "KOKURA KINEN": "小倉記念", "KOKURA NISAI": "小倉2歳S", "KYODO NEWS": "共同通信杯", "KYOTO DAISHOTEN": "京都大賞典", "KYOTO HIMBA": "京都牝馬S", "KYOTO KINEN": "京都記念",
    "KYOTO SHIMBUN": "京都新聞杯", "NAKAYAMA HIMBA": "中山牝馬S", "LEOPARD": "レパードS", "LORD DERBY": "ダービー卿CT", "MAINICHI HAI": "毎日杯", "MAINICHI OKAN": "毎日王冠", "MARCH STAKES": "マーチS",
    "SWAN STAKES": "スワンS", "MEGURO KINEN": "目黒記念", "MERMAID": "マーメイドS", "MILE CHAMPIONSHIP": "マイルチャンピオンシップ", "MIYAKO STAKES": "みやこS", "MUSASHINO": "武蔵野S", "NAKAYAMA KINEN": "中山記念",
    "NARUO KINEN": "鳴尾記念", "NEGISHI": "根岸S", "NEW ZEALAND": "ニュージーランドT", "NHK MILE": "NHKマイルC", "NIIGATA DAISHOTEN": "新潟大賞典", "NIIGATA KINEN": "新潟記念", "NIIGATA NISAI": "新潟2歳S",
    "NAKAYAMA KIMPAI": "中山金杯", "SHINZAN KINEN": "シンザン記念", "NIKKEI SHINSHUN": "日経新春杯", "NIKKEI SHO": "日経賞", "OCEAN STAKES": "オーシャンS", "OKA SHO": "桜花賞", "OSAKA HAI": "大阪杯",
    "PROCYON": "プロキオンS", "QUEEN ELIZABETH": "エリザベス女王杯", "KYOTO NISAI": "京都2歳S", "RADIO NIKKEI SHO": "ラジオNIKKEI賞", "ALL COMERS": "オールカマー", "CENTAUR": "セントウルS",
    "HANSHIN HIMBA": "阪神牝馬S", "FLORA STAKES": "フローラS", "SAPPORO KINEN": "札幌記念", "SAPPORO NISAI": "札幌2歳S", "SATSUKI SHO": "皐月賞", "SAUDI ARABIA": "サウジアラビアRC", "SEKIYA KINEN": "関屋記念",
    "SHION STAKES": "紫苑S", "SHIRASAGI": "しらさぎS", "SHUKA SHO": "秋華賞", "SILK ROAD": "シルクロードS", "SIRIUS": "シリウスS", "KYOTO KIMPAI": "京都金杯", "STAYERS": "ステイヤーズS",
    "SPRINTERS": "スプリンターズS", "TAKAMATSUNOMIYA": "高松宮記念", "TAKARAZUKA": "宝塚記念", "TANABATA": "七夕賞", "TENNO SHO(AUTUMN)": "天皇賞（秋）", "TENNO SHO(SPRING)": "天皇賞（春）",
    "TOKAI STAKES": "東海S", "TOKYO SHIMBUN": "東京新聞杯", "TOKYO SPORTS HAI NISAI": "東京スポーツ杯2歳S", "TOKYO YUSHUN": "日本ダービー", "TULIP SHO": "チューリップ賞", "TURQUOISE": "ターコイズS",
    "KITAKYUSHU": "北九州記念", "AOBA SHO": "青葉賞", "UNICORN": "ユニコーンS", "VICTORIA MILE": "ヴィクトリアマイル", "YASUDA KINEN": "安田記念", "MILERS CUP": "マイラーズC", "YUSHUN HIMBA": "オークス",
}
ORDER = sorted(NAMES, key=len, reverse=True)


def japanese(title) -> tuple[str, str] | None:
    """「THE ARIMA KINEN (THE GRAND PRIX)(G1)」→ ("有馬記念", "G1")。重賞でなければ None。"""
    title = str(title or "").upper()
    grade = re.search(r"\((G[123])\)", title)
    key = next((k for k in ORDER if k in title), None) if grade else None
    return (NAMES[key], grade.group(1)) if key else None


SONGS = {"MEITETSU HAI": "名鉄杯", "RITTO STAKES": "栗東ステークス"}


def song(title) -> str | None:
    """専用のファンファーレがある、重賞ではないレース。曲を選ぶのは web/fanfare.js（宝塚記念は、重賞の名前から分かる）。"""
    return next((name for k, name in SONGS.items() if k in str(title or "").upper()), None)
