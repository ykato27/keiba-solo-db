"""画面の数字に使う書体を web/fonts に作る。

数字: JetBrains Mono（SIL Open Font License 1.1）。見出しと本文は、端末に入っているゴシックを使う。
書体は npm の @fontsource/jetbrains-mono を展開したフォルダから読む。

使い方: uv run --with fonttools --with brotli python -m keiba.fonts <展開したフォルダ>
"""

import shutil
import sys
from pathlib import Path

from fontTools import subset

FONTS = Path(__file__).resolve().parent.parent / "web" / "fonts"


def main() -> None:
    source = next(Path(sys.argv[1]).rglob("jetbrains-mono-latin-600-normal.woff2"))
    target = FONTS / "numbers-600.woff2"
    options = subset.Options(flavor="woff2", layout_features=["*"])
    font = subset.load_font(str(source), options)
    worker = subset.Subsetter(options)
    worker.populate(text="".join(map(chr, range(0x20, 0x7F))) + "−±")
    worker.subset(font)
    FONTS.mkdir(exist_ok=True)
    subset.save_font(font, str(target), options)
    shutil.copy(source.parent.parent / "LICENSE", FONTS / "JetBrains-Mono-OFL.txt")
    print(target.name, target.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
