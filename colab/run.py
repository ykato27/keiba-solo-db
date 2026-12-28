# /// script
# requires-python = ">=3.12"
# dependencies = ["requests", "websocket-client"]
# ///
"""送信、学習、手元への保存を1回で行う。

使い方: COLAB_URL=... COLAB_TOKEN=... uv run colab/run.py 2026Q4 [--table features.parquet] [--name 2026Q4]
URLとトークンは、Colabの環境（T4）の接続情報。トークンは環境変数で渡し、ファイルに書かない。
途中で切れたら、同じコマンドをもう一度動かす。学習が続いていれば、送り直さずに待つ。
"""

import argparse
import base64
import json
import os
import sys
import time
import uuid
from pathlib import Path

import requests
import websocket

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("KEIBA_DATA_DIR", Path.home() / "data" / "keiba-solo-db"))
URL, HEAD = os.environ["COLAB_URL"].rstrip("/"), {"X-Colab-Runtime-Proxy-Token": os.environ["COLAB_TOKEN"]}
WORK, PIECE = "content/keiba-run", 40 << 20
CODE = ["keiba/__init__.py", *(f"keiba/{n}.py" for n in ("paths", "features", "ratings", "surprise", "ridge", "extra", "model", "table", "net"))]


def put(path: str, body: dict) -> None:
    for wait in (5, 15, None):  # Colabの入口は、ときどき500を返す
        try:
            r = requests.put(f"{URL}/api/contents/{path}", json=body, headers=HEAD, timeout=300)
            r.raise_for_status()
            return
        except requests.RequestException:
            if wait is None:
                raise
            time.sleep(wait)


def send(source: Path, path: str) -> None:
    data = source.read_bytes()
    there = requests.get(f"{URL}/files/{path}", headers=HEAD | {"Range": "bytes=0-0"}, timeout=60)
    if len(data) > PIECE and there.headers.get("Content-Range", "").endswith(f"/{len(data)}"):
        return print("送信済み", path, flush=True)
    parts = [data[i:i + PIECE] for i in range(0, len(data), PIECE)] or [b""]
    for i, part in enumerate(parts):
        body = {"type": "file", "format": "base64", "content": base64.b64encode(part).decode()}
        put(path, body | ({"chunk": -1 if i == len(parts) - 1 else i + 1} if len(parts) > 1 else {}))
    print("送信", path, f"{len(data) >> 20}MB", flush=True)


def get(path: str) -> bytes | None:
    r = requests.get(f"{URL}/files/{path}", headers=HEAD, timeout=300)
    return r.content if r.ok else None


def execute(code: str) -> str:
    """Colabの中で、すぐに終わる短いPythonを動かし、表示された文字を返す。"""
    kernel = requests.post(f"{URL}/api/kernels", headers=HEAD, json={"name": "python3"}, timeout=60).json()["id"]
    time.sleep(5)  # 立ち上がる前に送ると、接続を切られる
    session, mid, out = uuid.uuid4().hex, uuid.uuid4().hex, ""
    ws = websocket.create_connection(f"{URL.replace('https', 'wss', 1)}/api/kernels/{kernel}/channels?session_id={session}",
                                     header=[f"{k}: {v}" for k, v in HEAD.items()], timeout=60)
    ws.send(json.dumps({"header": {"msg_id": mid, "msg_type": "execute_request", "username": "", "session": session, "version": "5.3"}, "parent_header": {}, "metadata": {},
                        "channel": "shell", "content": {"code": code, "silent": False, "store_history": False, "user_expressions": {}, "allow_stdin": False, "stop_on_error": True}}))
    while True:
        m = json.loads(ws.recv())
        if m["parent_header"].get("msg_id") != mid:
            continue
        if m["msg_type"] == "stream":
            out += m["content"]["text"]
        if m["msg_type"] == "error":
            raise SystemExit("\n".join(m["content"]["traceback"]))
        if m["msg_type"] == "execute_reply":
            break
    ws.close()
    requests.delete(f"{URL}/api/kernels/{kernel}", headers=HEAD, timeout=60)
    return out


def receive(quarter: str, folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("tree_1.txt", "tree_2.txt", "nets.pt", "scale.npz", "meta.json"):  # meta.json は最後。途中で切れたら未完成と分かる
        data = get(f"{WORK}/data/models/{quarter}/{name}")
        if data is None:
            sys.exit(f"{name} を取れない")
        (folder / name).write_bytes(data)
    print("保存", folder, flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("quarters", nargs="+")
    parser.add_argument("--table", default="features.parquet")
    parser.add_argument("--to", default="models", help="手元の保存先（データの置き場からの相対）")
    args = parser.parse_args()
    args.quarters = [q for q in args.quarters if not (DATA / args.to / q / "meta.json").exists()]  # 受け取り済みは飛ばす
    if not args.quarters:
        return print("すべて受け取り済み")
    job = f"{Path(args.table).stem}_{'_'.join(args.quarters)}"
    log = f"{WORK}/{job}.log"
    if get(log) is None:
        for folder in (WORK, f"{WORK}/keiba", f"{WORK}/data"):
            put(folder, {"type": "directory"})
        for name in CODE:
            send(ROOT / name, f"{WORK}/{name}")
        for name in ("gpu.py", "train.py"):
            send(ROOT / "colab" / name, f"{WORK}/{name}")
        send(ROOT / "keiba" / "model.yaml", f"{WORK}/data/model.yaml")
        send(DATA / args.table, f"{WORK}/data/{args.table}")
        print(execute(f"""
import subprocess, os
steps = "pip install -q lightgbm==4.7.0 && mkdir -p /etc/OpenCL/vendors && echo libnvidia-opencl.so.1 > /etc/OpenCL/vendors/nvidia.icd && python -u train.py {args.table} {' '.join(args.quarters)}"
subprocess.Popen(f"({{steps}}) > {job}.log 2>&1; echo exit $? >> {job}.log", shell=True, cwd="/{WORK}",
                 env={{**os.environ, "KEIBA_DATA_DIR": "/{WORK}/data"}}, start_new_session=True)
print("学習を開始")"""), flush=True)
    left = [q for q in args.quarters if not (DATA / args.to / q / "meta.json").exists()]
    seen, lost, limit = 0, 0, time.time() + 3300  # 接続の有効期限（約1時間）より前にやめる
    while time.time() < limit:
        data = get(log)
        lost = 0 if data is not None else lost + 1
        if lost > 12:  # 無料の環境は、途中で回収されることがある
            sys.exit(f"Colabの環境が消えた。残り: {left}。新しい環境で同じコマンドを動かすと、残りだけを学習する")
        text = (data or b"").decode()
        print(text[seen:], end="", flush=True)
        seen = len(text)
        for q in [q for q in left if f"{q} 保存" in text]:  # 環境が途中で消えても失わないように、終わった四半期から受け取る
            receive(q, DATA / args.to / q)
            left.remove(q)
        if "\nexit " in text or text.startswith("exit "):
            break
        time.sleep(10)
    if left:
        sys.exit(f"学習が終わっていない: {left}。同じコマンドをもう一度動かす")


if __name__ == "__main__":
    main()
