"""国土地理院の標高タイル。使った分だけ手元に残す"""
import urllib.request,pathlib,time,numpy as np,cv2,math
HERE=pathlib.Path(__file__).parent/"work"/"dem"; HERE.mkdir(parents=True,exist_ok=True)
def tile(kind,z,x,y):
    f=HERE/f"{kind}-{z}-{x}-{y}.png"
    if not f.exists():
        try: d=urllib.request.urlopen(urllib.request.Request(f"https://cyberjapandata.gsi.go.jp/xyz/{kind}/{z}/{x}/{y}.png",headers={"User-Agent":"course-shape-research/1.0 (automated)"}),timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code!=404: raise
            d=b""
        f.write_bytes(d); time.sleep(.12)
    d=f.read_bytes()
    if not d: return np.full((256,256),np.nan)
    c=cv2.imdecode(np.frombuffer(d,np.uint8),1).astype(int); v=c[...,2]*65536+c[...,1]*256+c[...,0]; return np.where(v==1<<23,np.nan,np.where(v>1<<23,v-(1<<24),v)*.01)
def px(z,la,lo): n=256*2**z; return (lo+180)/360*n,(1-np.log(np.tan(np.radians(la))+1/np.cos(np.radians(la)))/np.pi)/2*n
def height(la,lo,z,kinds):
    X,Y=px(z,np.asarray(la,float),np.asarray(lo,float)); out=np.full(X.shape,np.nan)
    for kind in kinds:
        need=np.isnan(out)
        if not need.any(): break
        x0,y0=np.floor(X-.5).astype(int),np.floor(Y-.5).astype(int); fx,fy=X-.5-x0,Y-.5-y0; v=np.zeros(X.shape); w=np.zeros(X.shape); cache={}
        for dx,dy,k in((0,0,(1-fx)*(1-fy)),(1,0,fx*(1-fy)),(0,1,(1-fx)*fy),(1,1,fx*fy)):
            tx,ty=(x0+dx)//256,(y0+dy)//256
            for a,b in set(zip(tx[need].ravel(),ty[need].ravel())):
                t=cache.get((a,b)); t=cache.setdefault((a,b),tile(kind,z,a,b)) if t is None else t; m=need&(tx==a)&(ty==b); q=t[(y0+dy)[m]%256,(x0+dx)[m]%256]; ok=~np.isnan(q); v[m]+=np.where(ok,q,0)*k[m]; w[m]+=ok*k[m]
        out=np.where(need&(w>.3),v/np.maximum(w,1e-9),out)
    return out
