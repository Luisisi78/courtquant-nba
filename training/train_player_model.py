#!/usr/bin/env python3
"""Train CourtQuant NBA player props model from training/data/courtquant.db."""
import json, sqlite3
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.pipeline import make_pipeline
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "training" / "data" / "courtquant.db"
if not DB.exists():  # la BD local del proyecto vive en database/ (no se sube a GitHub)
    DB = ROOT / "database" / "courtquant.db"
OUT = ROOT / "src" / "data" / "player_model.json"
con = sqlite3.connect(DB)
pg = pd.read_sql_query("""
SELECT p.game_id,p.season,p.season_type,p.game_date,p.espn_athlete_id,p.player_name,p.position,
p.team_abbr,p.opponent_abbr,p.home_away,p.starter,p.active,p.did_not_play,p.minutes,
p.points,p.rebounds,p.assists,p.fg3m,p.turnovers,p.steals,p.blocks
FROM fact_player_game p JOIN fact_game g ON g.game_id=p.game_id
WHERE g.completed=1 AND p.season_type=2
ORDER BY p.espn_athlete_id,p.game_date,p.game_id
""", con)
pg["game_date_dt"] = pd.to_datetime(pg.game_date)
grp = pg.groupby("espn_athlete_id", sort=False)
targets = ["points", "rebounds", "assists", "minutes"]
features = []
for stat in targets:
    for w in (5, 10):
        col = f"{stat}_l{w}"
        pg[col] = grp[stat].transform(lambda s: s.shift(1).rolling(w, min_periods=1).mean())
        features.append(col)
for stat in ("fg3m", "turnovers", "steals", "blocks", "starter"):
    col = f"{stat}_l5"
    pg[col] = grp[stat].transform(lambda s: s.shift(1).rolling(5, min_periods=1).mean())
    features.append(col)
pg["player_rest_days"] = grp.game_date_dt.diff().dt.days
pg["prior_games"] = grp["points"].transform(lambda s: s.shift(1).expanding().count())
pg["is_home"] = (pg.home_away == "home").astype(float)
pg["player_rest_days"] = pg.player_rest_days.clip(0, 10).fillna(3)
for stat in targets:
    col = f"{stat}_season_prior"
    pg[col] = pg.groupby(["espn_athlete_id", "season"])[stat].transform(
        lambda s: s.shift(1).expanding(min_periods=1).mean())
    features.append(col)
matchup = pd.read_sql_query("""
SELECT game_id,espn_athlete_id,opp_prior_def_rating,opp_prior_pace48,
opp_prior_pts_allowed_to_position_pg,opp_prior_reb_allowed_to_position_pg,
opp_prior_ast_allowed_to_position_pg FROM interaction_player_matchup
""", con)
pg["starter_l5"] = pg["starter_l5"].fillna(0)
features += ["is_home", "player_rest_days"]
pg = pg.merge(matchup, on=["game_id", "espn_athlete_id"], how="left", sort=False)
features += ["opp_prior_def_rating", "opp_prior_pace48",
             "opp_prior_pts_allowed_to_position_pg", "opp_prior_reb_allowed_to_position_pg",
             "opp_prior_ast_allowed_to_position_pg"]
data = pg[(pg.minutes.fillna(0) > 0) & (pg.prior_games >= 2)].copy()
data[features] = data[features].replace([np.inf, -np.inf], np.nan)
train, valid = data[data.season <= 2025], data[data.season == 2026]
models, metrics, by_pos = {}, {}, {}
for target in targets:
    pipe = make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), Ridge(alpha=20.0))
    pipe.fit(train[features], train[target])
    pred = pipe.predict(valid[features])
    residual = valid[target].values - pred
    metrics[target] = {"n": len(valid), "mae": round(float(mean_absolute_error(valid[target], pred)), 3),
        "rmse": round(float(mean_squared_error(valid[target], pred)**0.5), 3),
        "bias": round(float(np.mean(pred-valid[target])), 3),
        "residual_std": round(float(np.std(residual, ddof=1)), 3)}
    models[target] = pipe
def pos_group(value):
    p = str(value or "").upper()
    if p in ("PG", "SG", "G"): return "G"
    if p in ("SF", "PF", "F"): return "F"
    return "C"
valid = valid.copy()
valid["pos_group"] = valid.position.map(pos_group)
for pos in ("G", "F", "C"):
    d = valid[valid.pos_group == pos]
    by_pos[pos] = {}
    for target in targets:
        pred = models[target].predict(d[features])
        resid = d[target].values - pred
        sd = np.std(resid, ddof=1)
        by_pos[pos][target] = {"n": len(d), "mae": round(float(mean_absolute_error(d[target], pred)), 3),
            "bias": round(float(np.mean(pred-d[target])), 3),
            "80pct_interval_coverage": round(float(np.mean(np.abs(resid) <= 1.2816*sd)), 3)}
bundle = {"model":{"version":"1.0.0","trainedThroughSeason":2025,"validationSeason":2026,
    "featureNames":features,"targets":{},"validation":metrics,"validationByPosition":by_pos,
    "source":{"database":"courtquant.db","tables":["fact_player_game","fact_game","interaction_player_matchup"],
    "training":"2022-23 through 2024-25","validation":"2025-26 temporal holdout",
    "cutoff":"features strictly prior to each player-game"}},"players":{},"opponentDefense":{}}
for target, pipe in models.items():
    imp, scaler, ridge = pipe.named_steps["simpleimputer"], pipe.named_steps["standardscaler"], pipe.named_steps["ridge"]
    bundle["model"]["targets"][target] = {"median":imp.statistics_.tolist(),"mean":scaler.mean_.tolist(),
        "scale":scaler.scale_.tolist(),"coef":ridge.coef_.tolist(),"intercept":float(ridge.intercept_),
        "residualStd":metrics[target]["residual_std"]}
latest = pg.sort_values(["game_date_dt","game_id"]).groupby("espn_athlete_id", as_index=False).tail(1)
for _, r in latest.iterrows():
    vals = {c:(None if pd.isna(r[c]) else float(r[c])) for c in features}
    bundle["players"][str(int(r.espn_athlete_id))] = {"id":str(int(r.espn_athlete_id)),
        "name":str(r.player_name),"position":str(r.position or ""),"team":str(r.team_abbr),
        "lastGame":str(r.game_date),"season":int(r.season),
        "priorGames":int(r.prior_games) if pd.notna(r.prior_games) else 0,"features":vals,
        "last5":{"points":vals.get("points_l5"),"rebounds":vals.get("rebounds_l5"),
        "assists":vals.get("assists_l5"),"minutes":vals.get("minutes_l5")}}
for season in (2027, 2026):
    rows = pd.read_sql_query("""SELECT defense_team,position,games,pts_allowed_pg,reb_allowed_pg,ast_allowed_pg
        FROM v_position_allowed_season WHERE season=?""", con, params=(season,))
    if len(rows):
        bundle["opponentDefense"][str(season)] = {
            f"{r.defense_team}|{r.position}":{"games":int(r.games),"pts":float(r.pts_allowed_pg),
            "reb":float(r.reb_allowed_pg),"ast":float(r.ast_allowed_pg)} for r in rows.itertuples()}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(bundle, separators=(",", ":")))
print(json.dumps({"players":len(bundle["players"]),"validation":metrics,"by_position":by_pos}, indent=2))
