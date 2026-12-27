#!/usr/bin/env python3
"""Train CourtQuant player Ridge models and export Android/WebView artifacts.

Usage:
  python -m pip install -r training/requirements.txt
  python training/train_player_model.py

The temporal holdout is season 2025-26 (season_end_year=2026). Final models
are refit on all available seasons, including the current partial 2026-27 season.
DNP rows are excluded before any rolling features are computed.
"""
from __future__ import annotations
import json, sqlite3
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "training" / "data" / "courtquant.db"
WEB = ROOT / "app" / "src" / "main" / "assets" / "www" / "js"
OUT = ROOT / "training" / "artifacts"
OUT.mkdir(parents=True, exist_ok=True)
TARGETS = ["points", "rebounds", "assists", "minutes", "fg3m", "steals", "blocks", "turnovers"]
POSITIONS = ["PG", "SG", "SF", "PF", "C", "G", "F"]

def main():
    if not DB.exists():
        raise FileNotFoundError(f"No existe la base SQLite: {DB}")
    con = sqlite3.connect(DB)
    df = pd.read_sql_query("""
      SELECT p.game_id,p.season,p.game_date,p.espn_athlete_id,p.player_name,p.position,
             p.team_abbr,p.opponent_abbr,p.home_away,p.starter,p.did_not_play,p.minutes,
             p.points,p.rebounds,p.assists,p.fg3m,p.steals,p.blocks,p.turnovers,p.fga,p.fta,
             m.opp_prior_def_rating,m.opp_prior_pace48,
             m.opp_prior_pts_allowed_to_position_pg,m.opp_prior_reb_allowed_to_position_pg,
             m.opp_prior_ast_allowed_to_position_pg
      FROM fact_player_game p
      JOIN fact_game g ON g.game_id=p.game_id
      LEFT JOIN interaction_player_matchup m
        ON m.game_id=p.game_id AND m.espn_athlete_id=p.espn_athlete_id
      WHERE g.completed=1 AND p.season_type=2
      ORDER BY p.espn_athlete_id,p.game_date,p.game_id
    """, con)
    con.close()
    df["game_date"] = pd.to_datetime(df.game_date)
    df = df.sort_values(["espn_athlete_id","game_date","game_id"]).reset_index(drop=True)
    # Critical: remove DNP / zero-minute rows BEFORE calculating any rolling window.
    df = df[(df.did_not_play.fillna(0)==0) & (df.minutes.fillna(0)>0)].copy()
    grp = df.groupby("espn_athlete_id", sort=False)
    features = []
    for stat in TARGETS:
        for w in (3,5,10):
            name=f"{stat}_l{w}"
            df[name]=grp[stat].transform(lambda x:x.shift(1).rolling(w,min_periods=1).mean())
            features.append(name)
    for stat in TARGETS + ["starter"]:
        name=f"{stat}_season_prior"
        df[name]=df.groupby(["espn_athlete_id","season"],sort=False)[stat].transform(
            lambda x:x.shift(1).expanding(min_periods=1).mean())
        features.append(name)
    df["usage_proxy"]=(df.fga.fillna(0)+0.44*df.fta.fillna(0)+df.turnovers.fillna(0))/df.minutes.replace(0,np.nan)
    df["usage_proxy"]=df["usage_proxy"].clip(0,2)
    grp=df.groupby("espn_athlete_id",sort=False)
    for w in (5,10):
        name=f"usage_l{w}"
        df[name]=grp.usage_proxy.transform(lambda x:x.shift(1).rolling(w,min_periods=1).mean())
        features.append(name)
    for name in ["opp_prior_def_rating","opp_prior_pace48","opp_prior_pts_allowed_to_position_pg",
                 "opp_prior_reb_allowed_to_position_pg","opp_prior_ast_allowed_to_position_pg"]:
        features.append(name)
    df["is_home"]=(df.home_away=="home").astype(float); features.append("is_home")
    for pos in POSITIONS:
        name=f"pos_{pos}"
        df[name]=(df.position.fillna("")==pos).astype(float)
        features.append(name)
    df["prior_games"]=df.groupby("espn_athlete_id").cumcount()
    data=df[(df.prior_games>=2)].copy()
    train=data[data.season<=2025]
    holdout=data[data.season==2026]
    X_train=train[features].replace([np.inf,-np.inf],np.nan)
    X_holdout=holdout[features].replace([np.inf,-np.inf],np.nan)
    metrics, baselines = {}, {}
    for target in TARGETS:
        tm=train[target].notna(); hm=holdout[target].notna()
        pipe=make_pipeline(SimpleImputer(strategy="median"),StandardScaler(),Ridge(alpha=20.0))
        pipe.fit(X_train.loc[tm],train.loc[tm,target])
        pred=pipe.predict(X_holdout.loc[hm])
        actual=holdout.loc[hm,target].to_numpy()
        metrics[target]={"n":int(len(actual)),"ridge_mae":round(float(mean_absolute_error(actual,pred)),4),
          "ridge_rmse":round(float(mean_squared_error(actual,pred)**0.5),4),"bias":round(float(np.mean(pred-actual)),4)}
        baselines[target]={}
        h=holdout.loc[hm]
        for label,col in [("l5",f"{target}_l5"),("l10",f"{target}_l10"),("season",f"{target}_season_prior")]:
            bp=h[col].fillna(h[target].median()).to_numpy()
            baselines[target][label]=round(float(mean_absolute_error(actual,bp)),4)
    position_metrics = {}
    for group, subset in holdout.groupby(holdout.position.map(
        lambda p: "G" if p in ("PG","SG","G") else "F" if p in ("SF","PF","F") else "C"
    )):
        row = {"n": int(len(subset))}
        for target, key in [("points","ptsMae"),("rebounds","rebMae"),("assists","astMae"),("minutes","minMae")]:
            mask = train[target].notna()
            pipe = make_pipeline(SimpleImputer(strategy="median"),StandardScaler(),Ridge(alpha=20.0))
            pipe.fit(X_train.loc[mask],train.loc[mask,target])
            pred = pipe.predict(subset[features].replace([np.inf,-np.inf],np.nan))
            row[key] = round(float(mean_absolute_error(subset[target],pred)),3)
        position_metrics[group] = row
    player_targets = []
    labels = {"points":"Puntos (PTS)","rebounds":"Rebotes (REB)","assists":"Asistencias (AST)",
              "minutes":"Minutos (MIN)","fg3m":"Triples (3PM)","steals":"Robos (STL)",
              "blocks":"Bloqueos (BLK)","turnovers":"Pérdidas (TOV)"}
    for target in TARGETS:
        player_targets.append({"stat":labels[target],"n":metrics[target]["n"],
          "l5Mae":baselines[target]["l5"],"l10Mae":baselines[target]["l10"],
          "sznMae":baselines[target]["season"],"ridgeMae":metrics[target]["ridge_mae"],
          "rmse":metrics[target]["ridge_rmse"],"bias":metrics[target]["bias"]})
    validation_report = {"teamModels":[],"playerTargets":player_targets,"byPosition":position_metrics,
      "calibrationBins":[],"notes":["Entrenamiento: 2022-23 a 2024-25; holdout temporal: 2025-26.",
      "Rolling calculados exclusivamente sobre apariciones jugadas; DNP excluidos antes de las ventanas.",
      "No hay cuotas históricas ni reportes prepartido completos; no se calculan ROI ni CLV."]}
    payload={"model_version":"courtquant-player-ridge","training_seasons":[2023,2024,2025,2026,2027],
      "validation":{"train_seasons":[2023,2024,2025],"holdout_season":2026,"metrics":metrics,"baselines":baselines},
      "features":features,"targets":{}}
    # Final refit on every available completed regular-season appearance.
    for target in TARGETS:
        mask=data[target].notna()
        pipe=make_pipeline(SimpleImputer(strategy="median"),StandardScaler(),Ridge(alpha=20.0))
        pipe.fit(data.loc[mask,features].replace([np.inf,-np.inf],np.nan),data.loc[mask,target])
        imp=pipe.named_steps["simpleimputer"]; scaler=pipe.named_steps["standardscaler"]; ridge=pipe.named_steps["ridge"]
        payload["targets"][target]={"median":imp.statistics_.tolist(),"mean":scaler.mean_.tolist(),
          "scale":scaler.scale_.tolist(),"coef":ridge.coef_.tolist(),"intercept":float(ridge.intercept_),
          "n_train":int(mask.sum())}
    profiles={}
    for pid, player in df.groupby("espn_athlete_id",sort=False):
        player=player.sort_values(["game_date","game_id"])
        season=int(player.season.iloc[-1])
        current=player[player.season==season]
        if len(current)<3: continue
        last=current.iloc[-1]
        def mean(stat,n=None):
            vals=current[stat].dropna()
            if n is not None: vals=vals.tail(n)
            return float(vals.mean()) if len(vals) else 0.0
        def triple(stat): return [round(mean(stat),3),round(mean(stat,5),3),round(mean(stat,10),3)]
        usage=(current.fga.fillna(0)+.44*current.fta.fillna(0)+current.turnovers.fillna(0))/current.minutes.replace(0,np.nan)
        rawpos=str(last.position or "")
        pos="G" if rawpos in ("PG","SG","G") else "F" if rawpos in ("SF","PF","F") else "C"
        usage_l5=float(usage.tail(5).mean()) if usage.tail(5).notna().any() else None
        usage_l10=float(usage.tail(10).mean()) if usage.tail(10).notna().any() else None
        std=current.minutes.dropna().tail(10).std(ddof=1)
        rf={}
        for stat in TARGETS:
            rf[f"{stat}_l3"]=mean(stat,3); rf[f"{stat}_l5"]=mean(stat,5)
            rf[f"{stat}_l10"]=mean(stat,10); rf[f"{stat}_season_prior"]=mean(stat)
        rf["usage_l5"]=usage_l5; rf["usage_l10"]=usage_l10; rf["starter_season_prior"]=mean("starter")
        for name in ["opp_prior_def_rating","opp_prior_pace48","opp_prior_pts_allowed_to_position_pg",
                     "opp_prior_reb_allowed_to_position_pg","opp_prior_ast_allowed_to_position_pg"]:
            rf[name]=None
        rf["is_home"]=0.0
        for p in POSITIONS: rf[f"pos_{p}"]=1.0 if rawpos==p else 0.0
        profiles[str(int(pid))]={"name":str(last.player_name),"team":str(last.team_abbr),"pos":pos,
          "position":rawpos,"sample":int(len(current)),"minSzn":round(mean("minutes"),2),
          "minL5":round(mean("minutes",5),2),"minStd":round(max(1.5,float(std) if pd.notna(std) else 4.8),2),
          "usg":round(float(np.clip((mean("fga",10)+.44*mean("fta",10)+mean("turnovers",10))/(2*max(1,mean("minutes",10))),.08,.42)),4),
          "starter":int(round(mean("starter"))),"pts":triple("points"),"reb":triple("rebounds"),
          "ast":triple("assists"),"fg3m":triple("fg3m"),"stl":triple("steals"),
          "blk":triple("blocks"),"tov":triple("turnovers"),"lastGame":str(last.game_date.date()),
          "season":season,"ridgeFeatures":rf}
    team_df = pd.read_sql_query("""
      SELECT t.team_abbr,t.game_date,t.pace48,t.off_rating,t.def_rating
      FROM fact_team_game t JOIN fact_game g ON g.game_id=t.game_id
      WHERE g.completed=1 AND t.season_type=2 AND g.is_cup_final=0 AND t.season=2027
      ORDER BY t.team_abbr,t.game_date,t.game_id
    """, sqlite3.connect(DB))
    team_priors = {}
    for abbr, games in team_df.groupby("team_abbr"):
        games = games.sort_values("game_date")
        recent = games.tail(10)
        blend = lambda col: round(float(.65*recent[col].mean()+.35*games[col].mean()),2)
        team_priors[abbr] = {"pace":blend("pace48"),"ortg":blend("off_rating"),"drtg":blend("def_rating"),
          "games":int(len(games)),"last10_pace":round(float(recent.pace48.mean()),2),
          "last10_ortg":round(float(recent.off_rating.mean()),2),"last10_drtg":round(float(recent.def_rating.mean()),2)}
    WEB.mkdir(parents=True,exist_ok=True)
    (WEB/"trained_teams.js").write_text("/* Team priors from completed 2026-27 SQLite games. */\nwindow.CQ_DATA.TEAM_PRIORS = "+json.dumps(team_priors,separators=(",",":"))+";\nfor (const [abbr, prior] of Object.entries(window.CQ_DATA.TEAM_PRIORS)) { if (window.CQ_DATA.TEAM_META[abbr]) Object.assign(window.CQ_DATA.TEAM_META[abbr], { pace: prior.pace, ortg: prior.ortg, drtg: prior.drtg }); }\n",encoding="utf-8")
    (WEB/"trained_profiles.js").write_text("/* Generated from SQLite; do not edit manually. */\nwindow.CQ_DATA.PLAYER_PROFILES = "+json.dumps(profiles,separators=(",",":"))+";\nwindow.CQ_DATA.TRAINING_META = "+json.dumps({"database_as_of":str(df.game_date.max().date()),"players":len(profiles),"played_rows":len(df)},separators=(",",":"))+";\n",encoding="utf-8")
    (WEB/"trained_models.js").write_text("/* Generated Ridge coefficients; temporal holdout 2025-26. */\nwindow.CQ_DATA.TRAINED_PLAYER_MODELS = "+json.dumps(payload,separators=(",",":"))+";\n",encoding="utf-8")
    (WEB/"trained_validation.js").write_text("/* Generated holdout report. */\nwindow.CQ_DATA.VALIDATION_REPORT = "+json.dumps(validation_report,separators=(",",":"))+";\n",encoding="utf-8")
    (OUT/"player_model_metrics.json").write_text(json.dumps(payload["validation"],indent=2),encoding="utf-8")
    (OUT/"player_model.json").write_text(json.dumps(payload,indent=2),encoding="utf-8")
    (OUT/"validation_report.json").write_text(json.dumps(validation_report,indent=2),encoding="utf-8")
    print(json.dumps({"players":len(profiles),"played_rows":len(df),"validation":payload["validation"]},indent=2))

if __name__=="__main__":
    main()
