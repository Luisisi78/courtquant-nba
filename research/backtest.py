import pandas as pd, numpy as np, json, itertools
df=pd.read_csv('nba_games.csv',parse_dates=['game_date'])
df['is_home']=df.is_home.fillna(0)
home=df[(df.is_home==1)|((df.is_neutral_site==1)&(~df.duplicated('game_id')))].copy()
games=pd.DataFrame({
 'date':home.game_date,'season':home.season,'home':home.team_abbreviation,'away':home.opponent_abbreviation,
 'hs':home.pts,'aws':home.opponent_points,'neutral':home.is_neutral_site.fillna(0)}).sort_values('date').reset_index(drop=True)
# team-game possessions approx
df['poss']=df.fga+0.44*df.fta-df.oreb+df.tov
tg=df[['game_date','season','team_abbreviation','opponent_abbreviation','is_home','pts','opponent_points','poss']].copy()
teams=sorted(df.team_abbreviation.unique()); ti={t:i for i,t in enumerate(teams)}
print(len(games),games.groupby('season').size().to_dict())

def run_elo(K=20,HFA=100,regress=0.25,mean=1505,mov=True):
    elo={t:1500.0 for t in teams}; cur=None; rows=[]
    for g in games.itertuples():
        if cur is not None and g.season!=cur:
            for t in elo: elo[t]=(1-regress)*elo[t]+regress*mean
        cur=g.season
        diff=elo[g.home]-elo[g.away]+(0 if g.neutral else HFA)
        p=1/(1+10**(-diff/400)); margin=g.hs-g.aws
        rows.append((g.date,g.season,g.home,g.away,diff,p,margin,g.hs+g.aws))
        # update
        wdiff=(elo[g.home]-elo[g.away]) if margin>0 else (elo[g.away]-elo[g.home])
        mult=((abs(margin)+3)**0.8/(7.5+0.006*wdiff)) if mov else 1.0
        delta=K*mult*((1 if margin>0 else 0)-p)
        elo[g.home]+=delta; elo[g.away]-=delta
    return pd.DataFrame(rows,columns=['date','season','home','away','diff','p','margin','total'])

def metrics(d,pred_m,pred_t=None):
    mae=np.mean(np.abs(d.margin-pred_m)); acc=np.mean((pred_m>0)==(d.margin>0))
    brier=np.mean((d.p-(d.margin>0))**2)
    out={'n':len(d),'mae_margin':round(float(mae),3),'acc':round(float(acc),4),'brier':round(float(brier),4)}
    if pred_t is not None:
        out['mae_total']=round(float(np.mean(np.abs(d.total-pred_t))),3)
        out['bias_total']=round(float(np.mean(pred_t-d.total)),3)
    return out

base=run_elo()
cal=base[base.season=='2022-23']; ev=base[base.season!='2022-23'].copy()
# calibrate margin = a + b*diff on 2022-23
b,a=np.polyfit(cal['diff'],cal.margin,1); print('elo margin calib a,b',a,b,'elo pts per point',1/b)
ev['pred_m']=a+b*ev['diff']
print('ELO538',metrics(ev,ev.pred_m))
for K,HFA,reg in itertools.product([10,15,20,25,30],[60,80,100],[0.15,0.25,0.4]):
    r=run_elo(K,HFA,reg); c=r[r.season=='2022-23']; e=r[r.season!='2022-23']
    bb,aa=np.polyfit(c['diff'],c.margin,1)
    print(f'K{K} HFA{HFA} reg{reg}',metrics(e,aa+bb*e['diff']))

# Ridge attack/defense on points, refit weekly-ish (every 7 days) walk-forward, decay halflife days
def ridge_preds(halflife=180,lam=30,use_poss=False,rest=True):
    # observations team-game: pts ~ mu + att[team]+def[opp]+home*h ; poss model similar for pace
    preds={}
    dates=sorted(games.date.unique())
    # precompute rest
    last={}; rest_map={}
    for g in games.itertuples():
        rest_map[(g.date,g.home)]=(g.date-last[g.home]).days if g.home in last else 3
        rest_map[(g.date,g.away)]=(g.date-last[g.away]).days if g.away in last else 3
        last[g.home]=g.date; last[g.away]=g.date
    fit_dates=[d for d in dates if d>=pd.Timestamp('2023-10-01')]
    # refit every 7 days of games
    last_fit=None; coef=None; mu=None; pace_coef=None; pace_mu=None
    tg_sorted=tg.sort_values('game_date')
    for g in games.itertuples():
        if g.season=='2022-23': continue
        if last_fit is None or (g.date-last_fit).days>=7:
            hist=tg_sorted[tg_sorted.game_date<g.date]
            # limit to last 2.5 seasons approx 900 days
            hist=hist[hist.game_date>=g.date-pd.Timedelta(days=900)]
            w=0.5**(((g.date-hist.game_date).dt.days)/halflife)
            n=len(teams); X=np.zeros((len(hist),2*n+4)); X[:,2*n+3]=1
            X[np.arange(len(hist)),[ti[t] for t in hist.team_abbreviation]]=1
            X[np.arange(len(hist)),n+np.array([ti[t] for t in hist.opponent_abbreviation])]=1
            X[:,2*n]=hist.is_home.values
            X[:,2*n+1]=np.array([1 if rest_map.get((d,t),3)<=1 else 0 for d,t in zip(hist.game_date,hist.team_abbreviation)])
            X[:,2*n+2]=np.array([1 if rest_map.get((d,t),3)>=3 else 0 for d,t in zip(hist.game_date,hist.team_abbreviation)])
            sw=np.sqrt(w.values); Xw=X*sw[:,None]
            for target in ['pts','poss']:
                y=hist[target].values; yw=y*sw
                A=Xw.T@Xw+lam*np.eye(X.shape[1]); A[-1,-1]-=lam; A[-2,-2]-=lam-1; A[-3,-3]-=lam-1; A[-4,-4]-=lam-1
                c=np.linalg.solve(A,Xw.T@yw)
                if target=='pts': coef=c
                else: pace_coef=c
            last_fit=g.date
        n=len(teams)
        def pred(team,opp,is_home,date,c):
            v=c[2*n+3]+c[ti[team]]+c[n+ti[opp]]+c[2*n]*is_home
            r=rest_map.get((date,team),3)
            v+=c[2*n+1]*(1 if r<=1 else 0)+c[2*n+2]*(1 if r>=3 else 0)
            return v
        hp=pred(g.home,g.away,1,g.date,coef); ap=pred(g.away,g.home,0,g.date,coef)
        hposs=pred(g.home,g.away,1,g.date,pace_coef); aposs=pred(g.away,g.home,0,g.date,pace_coef)
        preds[(g.date,g.home)]=(hp,ap,hposs,aposs)
    ev2=ev.copy()
    vals=[preds[(d,h)] for d,h in zip(ev2.date,ev2.home)]
    ev2['ridge_m']=[v[0]-v[1] for v in vals]; ev2['ridge_t']=[v[0]+v[1] for v in vals]
    ev2['pace']=[(v[2]+v[3])/2 for v in vals]
    return ev2

for hl,lam in [(120,30),(180,30),(365,30),(180,10),(180,60),(90,30)]:
    e=ridge_preds(hl,lam)
    print(f'RIDGE hl{hl} lam{lam}',metrics(e,e.ridge_m,e.ridge_t))
    for w in [0.3,0.5,0.7]:
        print(f'  blend elo{w}',metrics(e,w*e.pred_m+(1-w)*e.ridge_m,e.ridge_t))
e=ridge_preds(180,30)
e.to_csv('preds.csv',index=False)
# total calibration on first eval season? use ridge total raw bias by season
print(e.groupby('season').apply(lambda d: metrics(d,d.pred_m,d.ridge_t),include_groups=False))
# pace-adjusted: total scaled by pace/mean pace of cal? simple check corr
print('pace mean',e.pace.mean(),'corr pace-total',np.corrcoef(e.pace,e.total)[0,1])
