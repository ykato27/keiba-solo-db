"""画面で使う文字だけに絞った書体を web/fonts に作る。

見出し: Noto Serif JP / 数字: JetBrains Mono（どちらも SIL Open Font License 1.1）。
書体は npm の @fontsource/noto-serif-jp と @fontsource/jetbrains-mono を展開したフォルダから読む。
画面の文言を変えたら作り直す。

使い方: uv run --with fonttools --with brotli python -m keiba.fonts <展開したフォルダ>
"""

import shutil
import sys
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


def make(source: Path, target: Path, text: str) -> None:
    options = subset.Options(flavor="woff2", layout_features=["*"])
    font = subset.load_font(str(source), options)
    worker = subset.Subsetter(options)
    worker.populate(text=text)
    worker.subset(font)
    subset.save_font(font, str(target), options)
    print(target.name, target.stat().st_size // 1024, "KB")


def main() -> None:
    base = Path(sys.argv[1])
    head = next(base.rglob("noto-serif-jp-japanese-600-normal.woff2"))
    number = next(base.rglob("jetbrains-mono-latin-600-normal.woff2"))
    files = [*WEB.glob("*.js"), WEB / "index.html", ROOT / "keiba" / "export.py", ROOT / "keiba" / "parse.py", ROOT / "keiba" / "nar" / "parse.py"]
    text = "".join(f.read_text() for f in files)
    kana = "".join(map(chr, [*range(0x20, 0x7F), *range(0x3041, 0x3097), *range(0x30A1, 0x30FD)]))
    (WEB / "fonts").mkdir(exist_ok=True)
    make(head, WEB / "fonts" / "head-600.woff2", text + kana)
    make(number, WEB / "fonts" / "numbers-600.woff2", "".join(map(chr, range(0x20, 0x7F))) + "−±")
    for f, name in ((head, "Noto-Serif-JP"), (number, "JetBrains-Mono")):
        shutil.copy(f.parent.parent / "LICENSE", WEB / "fonts" / f"{name}-OFL.txt")


if __name__ == "__main__":
    main()
