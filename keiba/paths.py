"""データの置き場。実データはリポジトリの外（~/data）に置く。"""

import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("KEIBA_DATA_DIR", Path.home() / "data" / "keiba-solo-db"))
RAW_DIR = DATA_DIR / "jraen"
ROOT = Path(__file__).resolve().parent.parent
