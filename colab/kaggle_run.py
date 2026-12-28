"""Kaggle の中で動く。成績の表から特徴量を作り、1つの四半期のモデルを学習して、models/<四半期>/ に置く（keiba/learn.py が送る）。"""

import glob
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

QUARTER, UNTIL = "__QUARTER__", "__UNTIL__"
given = Path(glob.glob("/kaggle/input/**/races.parquet", recursive=True)[0]).parent
out, work = Path("/kaggle/working"), Path("/tmp/keiba")
data = work / "data"
data.mkdir(parents=True, exist_ok=True)
for name, text in json.loads((given / "code.json").read_text()).items():
    (work / name).parent.mkdir(parents=True, exist_ok=True)
    (work / name).write_text(text)
for path in given.glob("*.parquet"):
    shutil.copy(path, data / path.name)
shutil.copy(work / "keiba" / "model.yaml", data / "model.yaml")
env = {**os.environ, "KEIBA_DATA_DIR": str(data), "PYTHONPATH": f"{work}:{work / 'colab'}", "KEIBA_WORKERS": "2"}


def step(*command: str) -> None:
    subprocess.run(command, check=True, cwd=work, env=env)


step(sys.executable, "-c", f"import pandas as pd; last = pd.read_parquet('{data}/races.parquet', columns=['race_id'])['race_id'].max()[:8]; assert last == '{UNTIL}', f'表が古い: {{last}}'")  # 送ったばかりの表が、まだ届いていないことがある
step(sys.executable, "-m", "pip", "install", "-q", "lightgbm==4.7.0", "pyyaml")
subprocess.run("mkdir -p /etc/OpenCL/vendors && echo libnvidia-opencl.so.1 > /etc/OpenCL/vendors/nvidia.icd", shell=True, check=True)
step(sys.executable, "-m", "keiba.table")
step(sys.executable, "colab/train.py", "features.parquet", QUARTER)
step(sys.executable, "-m", "keiba.light", QUARTER)
shutil.copytree(data / "models" / QUARTER, out / "models" / QUARTER, dirs_exist_ok=True)
print("終了", QUARTER, flush=True)
