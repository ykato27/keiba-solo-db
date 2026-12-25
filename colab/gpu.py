
import numpy as np, torch, lightgbm as lgb
from keiba import model
D="cuda"
def objective(finish, ids, offset, stages):
    """improve2.fit の目的関数と同じ計算をGPUで行う"""
    starts=model.group_index(ids); sizes=np.diff(np.append(starts,len(ids))); n=len(starts)
    g=torch.as_tensor(np.repeat(np.arange(n),sizes),device=D); off=torch.as_tensor(offset,device=D,dtype=torch.float64)
    st=[]
    for k,power in enumerate(stages):
        t=(finish==k+1).astype(float); use=np.repeat(np.add.reduceat(t,starts),sizes)==1; out=np.isin(finish,np.arange(1,k+1))
        st.append((power,torch.as_tensor(t,device=D),torch.as_tensor(use.astype(float),device=D),torch.as_tensor(out,device=D)))
    def f(score,_):
        s=torch.as_tensor(score,device=D,dtype=torch.float64)+off; G=torch.zeros_like(s); H=torch.zeros_like(s)
        for power,t,use,out in st:
            u=torch.where(out,-torch.inf,power*s); mx=torch.full((n,),-torch.inf,device=D,dtype=torch.float64).scatter_reduce(0,g,u,"amax")
            e=torch.exp(u-mx[g]); p=e/torch.zeros(n,device=D,dtype=torch.float64).index_add(0,g,e)[g]
            G+=power*(p-t)*use; H+=power**2*p*(1-p)*use
        r=torch.stack((G,H.clamp(min=1e-6))).cpu().numpy(); return r[0],r[1]
    return f,(finish==1).astype(float)
def dataset(X,y,params): return lgb.Dataset(X,label=y,params=params,free_raw_data=False).construct()
