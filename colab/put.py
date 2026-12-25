# 使い方: python put.py <url> <ファイル>...  トークンは環境変数 CT から読む
import base64, os, sys, json, urllib.request
url=sys.argv[1]; H={"X-Colab-Runtime-Proxy-Token":os.environ["CT"],"Content-Type":"application/json"}
def put(path,body):
    r=urllib.request.Request(f"{url}/api/contents/{path}",json.dumps(body).encode(),H,method="PUT"); return urllib.request.urlopen(r,timeout=300).status
try: put("content/keiba",{"type":"directory"})
except Exception as e: print(e)
for f in sys.argv[2:]:
    b=open(f,"rb").read(); n=40<<20; parts=[b[i:i+n] for i in range(0,len(b),n)]; name=os.path.basename(f)
    for i,p in enumerate(parts):
        body={"type":"file","format":"base64","content":base64.b64encode(p).decode()}
        if len(parts)>1: body["chunk"]=-1 if i==len(parts)-1 else i+1
        s=put(f"content/keiba/{name}",body)
    print(name,len(b),len(parts),s,flush=True)
