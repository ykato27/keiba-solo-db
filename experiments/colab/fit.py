
"""improve2.run_fit と同じ条件の学習を、ColabのGPUで1四半期ずつ行う。途中から再開できる。"""
import time, numpy as np, pandas as pd, yaml, lightgbm as lgb, gpu
from experiments import improve2 as I, confirm
from keiba import model, features
spec=yaml.safe_load(confirm.SPEC_PATH.read_text())["residual"]; OUT=features.DATA_DIR/"parts"; OUT.mkdir(exist_ok=True)
f=pd.read_parquet(I.CACHE); sets=I.feature_sets(f,spec["market_columns"]); cols=sets["ridge"]
X=f[cols].astype(np.float32).to_numpy(); q_=f["quarter"].to_numpy(); fin=f["finish_pos"].to_numpy(float); ids=f["race_id"].to_numpy(); lm=f["log_market"].to_numpy()
base=f[["race_id","date","quarter","horse_no","odds","finish_pos","market_p","log_market"]].copy(); del f
if not (OUT/"market.parquet").exists():
    pm=np.full(len(base),np.nan)
    for q in sorted(x for x in set(q_) if x>="2018Q1"):
        b=confirm.market_power(base,q_<q); n=q_==q; pm[n]=model.softmax(b*lm[n],model.group_index(ids[n]))
        if q>="2024Q2": print(q,"b",round(b,4),flush=True)
    base.assign(p_market=pm).to_parquet(OUT/"market.parquet")
P={**spec["params"],"device_type":"gpu","gpu_use_dp":True,"verbose":-1,"num_threads":2}
for q in sorted(x for x in set(q_) if x>="2024Q2"):
    if (OUT/f"{q}.parquet").exists(): continue
    b=confirm.market_power(base,q_<q); past=(q_>="2018Q1")&(q_<q); now=q_==q; st=model.group_index(ids[now]); res={}
    for name,c in sets.items():
        k=[cols.index(x) for x in c]; Xp,Xn=X[past][:,k],X[now][:,k]; d=None
        for t,stages in I.STAGES.items():
            obj,y=gpu.objective(fin[past],ids[past],b*lm[past],stages)
            d=d or gpu.dataset(Xp,y,P)
            for seed in I.SEEDS:
                m=lgb.train({**P,"objective":obj,"seed":seed},d,I.ROUNDS[-1])
                for n in I.ROUNDS:
                    key=f"{name}_{t}_{n}"; res[key]=res.get(key,0)+model.softmax(m.predict(Xn,num_iteration=n)+b*lm[now],st)/len(I.SEEDS)
        print(time.strftime("%H:%M:%S"),q,name,flush=True)
    base.loc[now,["race_id","horse_no"]].assign(**res).to_parquet(OUT/f"{q}.parquet")
print("終了",flush=True)
