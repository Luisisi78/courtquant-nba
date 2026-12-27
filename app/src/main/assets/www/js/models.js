/*
 * CourtQuant NBA — Quantitative Prediction Engine
 * 1. Team Ensemble: Calibrated 538-style MOV Elo + Time-Decay Regularized Ridge (Attack/Defense/Pace/B2B/Rest3) + Altitude + Star-Weighted Injury Availability.
 * 2. Player Hierarchical Engine: Two-stage model (Expected Minutes & Rotation Stability -> Per-Minute Multi-Window L3/L5/L10/Season Shrinkage + Usage Redistribution when teammates are OUT + Positional Matchup & Pace).
 * 3. Correlated Monte Carlo: Cholesky decomposition over empirical intra-player & team-pace shocks (N=2,500) for all single stats & PRA/PR/PA/RA combos.
 */
window.CQ_MODELS = (function () {
  const { TEAM_META, POS_DEFENSE_FACTOR, STAT_KEYS, CORR_MATRIX, PLAYER_PROFILES } = window.CQ_DATA;
  const TRAINED_PLAYER_MODELS = window.CQ_DATA.TRAINED_PLAYER_MODELS || null;

  // --- CONSTANTS (verified in research/backtest.py & src/engine/*) ---
  const ELO_K = 20;
  const ELO_HFA = 100;
  const ELO_REGRESS = 0.25;
  const ELO_MEAN = 1505;
  const MARGIN_A = -1.94;
  const MARGIN_B = 0.04485;

  const RIDGE_HALFLIFE_DAYS = 180;
  const RIDGE_LAMBDA = 10;
  const RIDGE_WINDOW_DAYS = 900;

  // --- MATH HELPERS ---
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function normalCdf(z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp(-z * z / 2);
    const p = 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z >= 0 ? p : 1 - p;
  }

  function probToAmericanOdds(p) {
    const pc = clamp(p, 0.01, 0.99);
    if (pc >= 0.5) {
      return '-' + Math.round((pc / (1 - pc)) * 100);
    }
    return '+' + Math.round(((1 - pc) / pc) * 100);
  }

  // Gaussian Elimination with partial pivoting for Ridge normal equations
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
      const d = M[col][col] || 1e-9;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col] / d;
        if (f === 0) continue;
        for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map((row, i) => row[n] / (row[i] || 1e-9));
  }

  // Cholesky decomposition L such that L * L^T = Sigma
  function cholesky(matrix) {
    const n = matrix.length;
    const L = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let sum = 0;
        for (let k = 0; k < j; k++) sum += L[i][k] * L[j][k];
        if (i === j) {
          L[i][j] = Math.sqrt(Math.max(1e-6, matrix[i][i] - sum));
        } else {
          L[i][j] = (matrix[i][j] - sum) / (L[j][j] || 1e-6);
        }
      }
    }
    return L;
  }

  const CHOL_CORR = cholesky(CORR_MATRIX);

  // Deterministic seedable PRNG + Box-Muller for reproducible fast Monte Carlo
  function createRng(seedInt) {
    let s = (seedInt >>> 0) || 123456789;
    const nextU = () => {
      s = (1664525 * s + 1013904223) >>> 0;
      return (s + 0.5) / 4294967296;
    };
    return {
      uniform: nextU,
      normal() {
        const u1 = Math.max(1e-7, nextU());
        const u2 = nextU();
        return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      }
    };
  }

  // --- ELO ENGINE (Strictly g.date < asOf) ---
  function eloWinProb(eloHome, eloAway, neutral = false) {
    const diff = eloHome - eloAway + (neutral ? 0 : ELO_HFA);
    return 1 / (1 + Math.pow(10, -diff / 400));
  }

  function eloMargin(eloHome, eloAway, neutral = false) {
    const diff = eloHome - eloAway + (neutral ? 0 : ELO_HFA);
    return MARGIN_A + MARGIN_B * diff;
  }

  function computeElos(games, asOf) {
    const elo = new Map();
    const get = t => elo.get(t) ?? 1500;
    let season = null;
    const past = games.filter(g => g.date < asOf).sort((a, b) => a.date.localeCompare(b.date));
    for (const g of past) {
      if (season !== null && g.season !== season) {
        for (const [t, v] of elo) elo.set(t, (1 - ELO_REGRESS) * v + ELO_REGRESS * ELO_MEAN);
      }
      season = g.season;
      const eh = get(g.home), ea = get(g.away);
      const p = eloWinProb(eh, ea, g.neutral);
      const margin = g.homeScore - g.awayScore;
      if (margin === 0) continue;
      const winnerDiff = margin > 0 ? eh - ea : ea - eh;
      const mult = Math.pow(Math.abs(margin) + 3, 0.8) / (7.5 + 0.006 * winnerDiff);
      const delta = ELO_K * mult * ((margin > 0 ? 1 : 0) - p);
      elo.set(g.home, eh + delta);
      elo.set(g.away, ea - delta);
    }
    return elo;
  }

  function restDays(games, team, asOf) {
    let last = null;
    for (const g of games) {
      if (g.date >= asOf) continue;
      if (g.home === team || g.away === team) {
        if (!last || g.date > last) last = g.date;
      }
    }
    if (!last) return null;
    return Math.round((Date.parse(asOf) - Date.parse(last)) / 86400000);
  }

  // --- REGULARIZED TIME-DECAY RIDGE ENGINE (Strictly g.date < asOf) ---
  const ridgeCache = new Map();

  function fitRidge(games, asOf) {
    const cacheKey = `${asOf}|${games.length}`;
    if (ridgeCache.has(cacheKey)) return ridgeCache.get(cacheKey);

    const sorted = games.filter(g => g.date < asOf).sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length < 120) return null;

    const teams = [...new Set(sorted.flatMap(g => [g.home, g.away]))].sort();
    const ti = new Map(teams.map((t, i) => [t, i]));
    const lastDate = new Map();
    const obs = [];

    for (const g of sorted) {
      const mk = (team, opp, home, pts, poss) => {
        const prev = lastDate.get(team);
        const rest = prev ? Math.round((Date.parse(g.date) - Date.parse(prev)) / 86400000) : 3;
        return {
          team, opp, home,
          b2b: rest <= 1 ? 1 : 0,
          rest3: rest >= 3 ? 1 : 0,
          pts,
          poss: Number.isFinite(poss) ? poss : null,
          date: g.date
        };
      };
      obs.push(mk(g.home, g.away, g.neutral ? 0 : 1, g.homeScore, g.homePoss));
      obs.push(mk(g.away, g.home, 0, g.awayScore, g.awayPoss));
      lastDate.set(g.home, g.date);
      lastDate.set(g.away, g.date);
    }

    const cutoff = Date.parse(asOf) - RIDGE_WINDOW_DAYS * 86400000;
    const use = obs.filter(o => Date.parse(o.date) >= cutoff);
    const n = teams.length;
    const p = 2 * n + 4;

    const fitTarget = getter => {
      const rows = use.filter(o => getter(o) !== null);
      if (rows.length < 120) return null;
      const A = Array.from({ length: p }, () => new Array(p).fill(0));
      const b = new Array(p).fill(0);
      for (const o of rows) {
        const age = Math.max(0, (Date.parse(asOf) - Date.parse(o.date)) / 86400000);
        const w = Math.pow(0.5, age / RIDGE_HALFLIFE_DAYS);
        const idx = [ti.get(o.team), n + ti.get(o.opp), 2 * n, 2 * n + 1, 2 * n + 2, 2 * n + 3];
        const val = [1, 1, o.home, o.b2b, o.rest3, 1];
        const y = getter(o);
        for (let i = 0; i < idx.length; i++) {
          b[idx[i]] += w * val[i] * y;
          for (let j = 0; j < idx.length; j++) A[idx[i]][idx[j]] += w * val[i] * val[j];
        }
      }
      for (let i = 0; i < p; i++) A[i][i] += i === p - 1 ? 1e-6 : RIDGE_LAMBDA;
      A[2 * n][2 * n] -= RIDGE_LAMBDA - 1;
      A[2 * n + 1][2 * n + 1] -= RIDGE_LAMBDA - 1;
      A[2 * n + 2][2 * n + 2] -= RIDGE_LAMBDA - 1;
      return solveLinearSystem(A, b);
    };

    const coefPts = fitTarget(o => o.pts);
    if (!coefPts) return null;
    const model = { teams, coefPts, coefPoss: fitTarget(o => o.poss) };
    ridgeCache.set(cacheKey, model);
    return model;
  }

  function ridgePredict(model, coef, team, opp, home, rest) {
    const n = model.teams.length;
    const ti = new Map(model.teams.map((t, i) => [t, i]));
    const r = rest ?? 3;
    return coef[2 * n + 3]
      + (ti.has(team) ? coef[ti.get(team)] : 0)
      + (ti.has(opp) ? coef[n + ti.get(opp)] : 0)
      + coef[2 * n] * (home ? 1 : 0)
      + coef[2 * n + 1] * (r <= 1 ? 1 : 0)
      + coef[2 * n + 2] * (r >= 3 ? 1 : 0);
  }

  // --- AVAILABILITY & INJURY ADJUSTMENT ---
  const AVAILABILITY = { OUT: 0, DOUBTFUL: 0.25, QUESTIONABLE: 0.75, ACTIVE: 1 };

  function injuryAdjustment(injuries, leaders, teamAbbr) {
    const ppgMap = new Map();
    for (const [id, prof] of Object.entries(PLAYER_PROFILES)) {
      if (prof.team === teamAbbr) ppgMap.set(id, prof.pts[0]);
    }
    for (const l of (leaders || [])) {
      if (l.teamAbbr === teamAbbr && l.pointsPerGame) ppgMap.set(l.athleteId, l.pointsPerGame);
    }

    let adj = 0;
    const details = [];
    for (const inj of injuries.filter(i => i.teamAbbr === teamAbbr && i.status !== 'ACTIVE')) {
      const w = 1 - (AVAILABILITY[inj.status] ?? 1);
      const ppg = ppgMap.get(inj.athleteId);
      const cost = ppg ? Math.min(6.2, 0.185 * ppg) : 0.75;
      adj -= cost * w;
      details.push(`${inj.name} (${inj.rawStatus})${ppg ? `, ${ppg.toFixed(1)} ppg` : ''}: -${(cost * w).toFixed(1)} pts`);
    }
    return { adj: Math.max(-8.5, adj), details };
  }

  // --- MASTER GAME ENSEMBLE PREDICTION ---
  function predictGame(match, history, injuries, leaders = [], injuriesOk = true) {
    const notes = [];
    const asOf = match.date.slice(0, 10);
    // Strict anti-leakage filter: only games strictly prior to match date
    const past = history.filter(g => g.date < asOf);

    const elos = computeElos(past, asOf);
    const eloHome = elos.get(match.home.abbr) ?? 1500;
    const eloAway = elos.get(match.away.abbr) ?? 1500;
    const eMargin = eloMargin(eloHome, eloAway, match.neutralSite);

    const restHome = restDays(past, match.home.abbr, asOf);
    const restAway = restDays(past, match.away.abbr, asOf);
    if (restHome !== null && restHome <= 1) notes.push(`${match.home.abbr} llega en situación Back-to-Back (${restHome}d descanso).`);
    if (restAway !== null && restAway <= 1) notes.push(`${match.away.abbr} llega en situación Back-to-Back (${restAway}d descanso).`);

    const metaH = TEAM_META[match.home.abbr] || { pace: 99.5, ortg: 114.5, drtg: 114.5, alt: 50 };
    const metaA = TEAM_META[match.away.abbr] || { pace: 99.5, ortg: 114.5, drtg: 114.5, alt: 50 };

    let ridgeHome = 114.5, ridgeAway = 111.5, pace = (metaH.pace + metaA.pace) / 2;
    const ridge = fitRidge(past, asOf);
    if (ridge) {
      ridgeHome = ridgePredict(ridge, ridge.coefPts, match.home.abbr, match.away.abbr, !match.neutralSite, restHome);
      ridgeAway = ridgePredict(ridge, ridge.coefPts, match.away.abbr, match.home.abbr, false, restAway);
      if (ridge.coefPoss) {
        const hp = ridgePredict(ridge, ridge.coefPoss, match.home.abbr, match.away.abbr, !match.neutralSite, restHome);
        const ap = ridgePredict(ridge, ridge.coefPoss, match.away.abbr, match.home.abbr, false, restAway);
        pace = 0.65 * ((hp + ap) / 2) + 0.35 * ((metaH.pace + metaA.pace) / 2);
      }
    } else {
      // Efficiency fallback anchored to team priors
      ridgeHome = ((metaH.ortg + metaA.drtg) / 200) * pace + (match.neutralSite ? 0 : 1.4);
      ridgeAway = ((metaA.ortg + metaH.drtg) / 200) * pace - (match.neutralSite ? 0 : 1.4);
      notes.push('Muestra histórica parcial: Ridge estabilizado con priors de eficiencia por 100 posesiones.');
    }

    // Altitude adjustment (Denver 1609m, Utah 1290m)
    let altAdj = 0;
    if (!match.neutralSite && metaH.alt >= 1200 && metaA.alt < 600) {
      altAdj = metaH.alt >= 1500 ? 0.85 : 0.55;
      notes.push(`Factor altitud activo (${metaH.alt} m): +${altAdj.toFixed(2)} pts netos a ${match.home.abbr}.`);
    }

    let adjHome = 0, adjAway = 0;
    if (injuriesOk) {
      const h = injuryAdjustment(injuries, leaders, match.home.abbr);
      const a = injuryAdjustment(injuries, leaders, match.away.abbr);
      adjHome = h.adj; adjAway = a.adj;
      notes.push(...h.details.map(d => `${match.home.abbr}: ${d}`));
      notes.push(...a.details.map(d => `${match.away.abbr}: ${d}`));
    } else {
      notes.push('Reporte de bajas en vivo no disponible: ajuste de disponibilidad fijado en 0.0.');
    }

    // Ensemble Margin Blend: 65% calibrated Elo MOV + 35% time-decay Ridge margin + altitude + injuries
    const ridgeMarginRaw = ridgeHome - ridgeAway;
    const baseEnsembleMargin = 0.65 * eMargin + 0.35 * ridgeMarginRaw + altAdj;
    const margin = baseEnsembleMargin + (adjHome - adjAway);

    // Total points: Ridge + efficiency pace anchor + injuries (absence lowers scoring efficiency slightly)
    const effTotalAnchor = (((metaH.ortg + metaA.drtg) / 200) + ((metaA.ortg + metaH.drtg) / 200)) * pace;
    const total = 0.72 * (ridgeHome + ridgeAway) + 0.28 * effTotalAnchor + 0.65 * (adjHome + adjAway);

    // Calibrated win probability via empirical margin standard deviation (sigma_margin = 11.85 pts in NBA regular season)
    const probEloScale = 1 / (1 + Math.pow(10, -((margin - MARGIN_A) / MARGIN_B) / 400));
    const probNormalScale = normalCdf(margin / 11.85);
    const homeWinProb = clamp(0.55 * probEloScale + 0.45 * probNormalScale, 0.02, 0.98);

    const homePoints = (total + margin) / 2;
    const awayPoints = (total - margin) / 2;
    const fairSpreadHome = -margin;
    const fairTotal = total;

    return {
      asOf,
      priorGamesCount: past.length,
      homeWinProb,
      awayWinProb: 1 - homeWinProb,
      fairMlHome: probToAmericanOdds(homeWinProb),
      fairMlAway: probToAmericanOdds(1 - homeWinProb),
      margin,
      total,
      homePoints,
      awayPoints,
      fairSpreadHome,
      fairTotal,
      eloHome,
      eloAway,
      eloMargin: eMargin,
      ridgeHomePoints: ridgeHome,
      ridgeAwayPoints: ridgeAway,
      ridgeMargin: ridgeMarginRaw,
      altitudeAdj: altAdj,
      pace,
      injuryAdjHome: adjHome,
      injuryAdjAway: adjAway,
      restHome,
      restAway,
      marginStd: 11.85,
      totalStd: 15.2,
      notes
    };
  }

  // --- HIERARCHICAL PLAYER PROJECTION ENGINE ---
  function posGroup(pos) {
    const p = String(pos || '').toUpperCase();
    if (['PG', 'SG', 'G'].includes(p)) return 'G';
    if (['SF', 'PF', 'F'].includes(p)) return 'F';
    return 'C';
  }

  function synthesizeProfileIfMissing(player, teamAbbr, rankIdx) {
    const known = PLAYER_PROFILES[String(player.id)];
    if (known) return { ...known, name: player.name || known.name, pos: posGroup(player.position || known.pos), team: teamAbbr, isKnown: true };

    // Deterministic hierarchical rotational prior when ESPN roster player isn't in compact highlight dictionary
    const pg = posGroup(player.position);
    const minBase = Math.max(12, 31 - rankIdx * 3.1);
    const rateScale = minBase / 30;
    const ptsSzn = (pg === 'G' ? 13.8 : pg === 'F' ? 12.9 : 11.8) * rateScale;
    const rebSzn = (pg === 'C' ? 7.8 : pg === 'F' ? 5.2 : 3.3) * rateScale;
    const astSzn = (pg === 'G' ? 4.4 : pg === 'F' ? 2.4 : 1.9) * rateScale;
    const fg3Szn = (pg === 'C' ? 0.7 : 1.8) * rateScale;
    return {
      name: player.name,
      team: teamAbbr,
      pos: pg,
      sample: 28,
      minSzn: minBase,
      minL5: minBase,
      minStd: 4.2,
      usg: 0.185,
      starter: rankIdx < 5 ? 1 : 0,
      pts: [ptsSzn, ptsSzn * 1.02, ptsSzn * 0.99],
      reb: [rebSzn, rebSzn * 1.01, rebSzn],
      ast: [astSzn, astSzn * 1.01, astSzn],
      fg3m: [fg3Szn, fg3Szn, fg3Szn],
      stl: [0.8 * rateScale, 0.8 * rateScale, 0.8 * rateScale],
      blk: [(pg === 'C' ? 1.2 : 0.4) * rateScale, (pg === 'C' ? 1.2 : 0.4) * rateScale, (pg === 'C' ? 1.2 : 0.4) * rateScale],
      tov: [1.5 * rateScale, 1.5 * rateScale, 1.5 * rateScale],
      isKnown: false
    };
  }

  function getDefaultRosterForTeam(teamAbbr) {
    const matching = Object.entries(PLAYER_PROFILES)
      .filter(([, p]) => p.team === teamAbbr && Number(p.season || 0) >= 2026)
      .map(([id, p]) => ({ id, name: p.name, position: p.pos }));
    if (matching.length >= 3) return matching;

    // Add rotational placeholders clearly tied to team if team had fewer than 3 highlight entries
    const extras = [
      { id: `${teamAbbr}-g1`, name: `${teamAbbr} Guard Titular`, position: 'G' },
      { id: `${teamAbbr}-f1`, name: `${teamAbbr} Wing Titular`, position: 'F' },
      { id: `${teamAbbr}-c1`, name: `${teamAbbr} Center Titular`, position: 'C' }
    ];
    return [...matching, ...extras].slice(0, 5);
  }

  // Inference for the Ridge models trained from the full SQLite player-game history.
  // Missing opponent-context features are imputed with the training medians, exactly as in Python.
  function predictTrainedPlayer(profile, target, isHome) {
    const bundle = TRAINED_PLAYER_MODELS?.targets?.[target];
    if (!bundle || !profile?.ridgeFeatures) return null;
    const names = TRAINED_PLAYER_MODELS.features;
    let result = bundle.intercept;
    for (let i = 0; i < names.length; i++) {
      const key = names[i];
      let value = key === 'is_home' ? (isHome ? 1 : 0) : profile.ridgeFeatures[key];
      if (!Number.isFinite(value)) value = bundle.median[i];
      const scale = bundle.scale[i] || 1;
      result += ((value - bundle.mean[i]) / scale) * bundle.coef[i];
    }
    return Number.isFinite(result) ? result : null;
  }

  function projectMatchPlayers(match, gamePred, rosterHome, rosterAway, injuries) {
    const rH = (rosterHome && rosterHome.length ? rosterHome : getDefaultRosterForTeam(match.home.abbr)).slice(0, 9);
    const rA = (rosterAway && rosterAway.length ? rosterAway : getDefaultRosterForTeam(match.away.abbr)).slice(0, 9);

    const projectSide = (roster, teamAbbr, oppAbbr, isHome, rest) => {
      // Calculate missing usage & minutes on this team due to OUT/DOUBTFUL teammates
      let missingUsage = 0;
      let missingMinutes = 0;
      for (const inj of injuries.filter(x => x.teamAbbr === teamAbbr && (x.status === 'OUT' || x.status === 'DOUBTFUL'))) {
        const p = PLAYER_PROFILES[inj.athleteId];
        const w = inj.status === 'OUT' ? 1 : 0.75;
        if (p) {
          missingUsage += p.usg * w;
          missingMinutes += p.minSzn * w;
        }
      }

      const defMultipliers = (POS_DEFENSE_FACTOR[oppAbbr] || { G: [1, 1, 1, 1], F: [1, 1, 1, 1], C: [1, 1, 1, 1] });
      const paceFactor = clamp(gamePred.pace / 99.6, 0.93, 1.07);
      const b2bFactor = rest !== null && rest <= 1 ? 0.975 : 1.0;
      const homeBoost = isHome ? 1.012 : 0.992;

      return roster
        .filter(pl => !!PLAYER_PROFILES[String(pl.id)])
        .map((pl, idx) => {
        const prof = synthesizeProfileIfMissing(pl, teamAbbr, idx);
        const inj = injuries.find(i => i.athleteId === String(pl.id) || i.name.toLowerCase() === pl.name.toLowerCase());
        const avail = inj ? (AVAILABILITY[inj.status] ?? 1) : 1;
        const rawStatus = inj ? inj.rawStatus : 'Activo';
        const statusKey = inj ? inj.status : 'ACTIVE';

        // Stage 1: Hierarchical Minutes Prediction (shrinkage across Season, L10/L15, L5 + teammate absence boost)
        const minTrend = 0.45 * prof.minL5 + 0.55 * prof.minSzn;
        const ridgeMinutes = predictTrainedPlayer(prof, 'minutes', isHome);
        const minBasePrediction = ridgeMinutes !== null ? (0.62 * ridgeMinutes + 0.38 * minTrend) : minTrend;
        const redistributedMin = avail > 0.5 ? Math.min(3.2, missingMinutes * 0.11) : 0;
        const expectedMin = clamp((minBasePrediction + redistributedMin) * b2bFactor, 0, 40.5) * avail;

        // Multi-window Bayesian shrinkage rate: [szn, l5, l10]
        const shrinkVal = arr => (0.38 * arr[0] + 0.34 * arr[2] + 0.28 * arr[1]);
        const baseMin = Math.max(12, prof.minSzn);

        // Usage redistribution boost when a star teammate is out
        const usageBoost = avail > 0.5 ? 1 + Math.min(0.14, missingUsage * 0.28) : 1;
        const posMult = defMultipliers[prof.pos] || [1, 1, 1, 1];

        const scaleMin = expectedMin / baseMin;
        const ridgePoints = predictTrainedPlayer(prof, 'points', isHome);
        const ridgeRebounds = predictTrainedPlayer(prof, 'rebounds', isHome);
        const ridgeAssists = predictTrainedPlayer(prof, 'assists', isHome);
        const hierarchicalPoints = shrinkVal(prof.pts) * scaleMin;
        const hierarchicalRebounds = shrinkVal(prof.reb) * scaleMin;
        const hierarchicalAssists = shrinkVal(prof.ast) * scaleMin;
        const pointsBase = ridgePoints !== null ? (0.62 * ridgePoints + 0.38 * hierarchicalPoints) : hierarchicalPoints;
        const reboundsBase = ridgeRebounds !== null ? (0.62 * ridgeRebounds + 0.38 * hierarchicalRebounds) : hierarchicalRebounds;
        const assistsBase = ridgeAssists !== null ? (0.62 * ridgeAssists + 0.38 * hierarchicalAssists) : hierarchicalAssists;
        const points = Math.max(0, pointsBase * usageBoost * paceFactor * posMult[0] * homeBoost);
        const rebounds = Math.max(0, reboundsBase * paceFactor * posMult[1]);
        const assists = Math.max(0, assistsBase * (1 + (usageBoost - 1) * 0.65) * paceFactor * posMult[2] * homeBoost);
        const fg3m = shrinkVal(prof.fg3m) * scaleMin * usageBoost * paceFactor * posMult[3] * homeBoost;
        const steals = shrinkVal(prof.stl) * scaleMin * paceFactor;
        const blocks = shrinkVal(prof.blk) * scaleMin * paceFactor;
        const turnovers = shrinkVal(prof.tov) * scaleMin * usageBoost * paceFactor;

        const pra = points + rebounds + assists;
        const pr = points + rebounds;
        const pa = points + assists;
        const ra = rebounds + assists;

        // Residual standard deviations calibrated to 2025-26 holdout (scaled gently with expected volume)
        const volScale = clamp(Math.sqrt(Math.max(0.15, expectedMin / 30)), 0.35, 1.22);
        const stds = {
          minutes: prof.minStd || 4.8,
          points: 5.85 * volScale,
          rebounds: (prof.pos === 'C' ? 2.85 : 2.25) * volScale,
          assists: (prof.pos === 'G' ? 2.05 : 1.55) * volScale,
          fg3m: 1.32 * volScale,
          steals: 0.88 * volScale,
          blocks: (prof.pos === 'C' ? 1.05 : 0.68) * volScale,
          turnovers: 1.22 * volScale
        };
        // Correlated combo variance: Var(X+Y) = Var(X) + Var(Y) + 2*rho*sdX*sdY
        stds.pr = Math.sqrt(stds.points ** 2 + stds.rebounds ** 2 + 2 * 0.24 * stds.points * stds.rebounds);
        stds.pa = Math.sqrt(stds.points ** 2 + stds.assists ** 2 + 2 * 0.27 * stds.points * stds.assists);
        stds.ra = Math.sqrt(stds.rebounds ** 2 + stds.assists ** 2 + 2 * 0.14 * stds.rebounds * stds.assists);
        stds.pra = Math.sqrt(
          stds.points ** 2 + stds.rebounds ** 2 + stds.assists ** 2 +
          2 * 0.24 * stds.points * stds.rebounds +
          2 * 0.27 * stds.points * stds.assists +
          2 * 0.14 * stds.rebounds * stds.assists
        );

        const pOver = (mean, sd, line) => avail === 0 ? 0 : clamp(1 - normalCdf((line - mean) / (sd || 1)), 0.01, 0.99);

        return {
          id: String(pl.id),
          name: prof.name,
          team: teamAbbr,
          opponent: oppAbbr,
          isHome,
          position: prof.pos,
          sample: prof.sample,
          usage: prof.usg,
          availability: avail,
          status: rawStatus,
          statusKey,
          minutes: expectedMin,
          points,
          rebounds,
          assists,
          fg3m,
          steals,
          blocks,
          turnovers,
          pra,
          pr,
          pa,
          ra,
          stds,
          p15Points: pOver(points, stds.points, 14.5),
          p20Points: pOver(points, stds.points, 19.5),
          p5Rebounds: pOver(rebounds, stds.rebounds, 4.5),
          p5Assists: pOver(assists, stds.assists, 4.5),
          p2Threes: pOver(fg3m, stds.fg3m, 1.5)
        };
      });
    };

    const awayProps = projectSide(rA, match.away.abbr, match.home.abbr, false, gamePred.restAway);
    const homeProps = projectSide(rH, match.home.abbr, match.away.abbr, !match.neutralSite, gamePred.restHome);
    return [...awayProps, ...homeProps]
      .filter(p => p.minutes > 0.5 || p.statusKey !== 'ACTIVE')
      .sort((a, b) => b.pra - a.pra);
  }

  // --- CORRELATED MONTE CARLO SIMULATOR (Cholesky + Shared Team Pace Factor) ---
  function simulatePlayerMonteCarlo(player, iterations = 2500, seedSalt = 101) {
    if (!player || player.availability === 0 || player.minutes <= 0.1) {
      return null;
    }
    let hash = seedSalt;
    for (let i = 0; i < player.id.length; i++) hash = (hash * 31 + player.id.charCodeAt(i)) >>> 0;
    const rng = createRng(hash);

    const means = [
      player.minutes, player.points, player.rebounds, player.assists,
      player.fg3m, player.steals, player.blocks, player.turnovers
    ];
    const sds = [
      player.stds.minutes, player.stds.points, player.stds.rebounds, player.stds.assists,
      player.stds.fg3m, player.stds.steals, player.stds.blocks, player.stds.turnovers
    ];

    const samples = {
      minutes: new Float32Array(iterations),
      points: new Float32Array(iterations),
      rebounds: new Float32Array(iterations),
      assists: new Float32Array(iterations),
      fg3m: new Float32Array(iterations),
      steals: new Float32Array(iterations),
      blocks: new Float32Array(iterations),
      turnovers: new Float32Array(iterations),
      pra: new Float32Array(iterations),
      pr: new Float32Array(iterations),
      pa: new Float32Array(iterations),
      ra: new Float32Array(iterations)
    };

    const z = new Float64Array(8);
    const corrZ = new Float64Array(8);

    for (let it = 0; it < iterations; it++) {
      // Shared game-environment / blowout shock
      const paceShock = 1 + 0.045 * rng.normal();
      for (let k = 0; k < 8; k++) z[k] = rng.normal();
      for (let i = 0; i < 8; i++) {
        let acc = 0;
        for (let j = 0; j <= i; j++) acc += CHOL_CORR[i][j] * z[j];
        corrZ[i] = acc;
      }

      const minSim = clamp(means[0] + sds[0] * corrZ[0], 0, 46);
      // Discrete basketball counts rounded at simulation boundary (non-negative)
      const ptsSim = Math.max(0, Math.round((means[1] * paceShock) + sds[1] * corrZ[1]));
      const rebSim = Math.max(0, Math.round((means[2] * paceShock) + sds[2] * corrZ[2]));
      const astSim = Math.max(0, Math.round((means[3] * paceShock) + sds[3] * corrZ[3]));
      const fg3Sim = Math.min(Math.floor(ptsSim / 3), Math.max(0, Math.round(means[4] + sds[4] * corrZ[4])));
      const stlSim = Math.max(0, Math.round(means[5] + sds[5] * corrZ[5]));
      const blkSim = Math.max(0, Math.round(means[6] + sds[6] * corrZ[6]));
      const tovSim = Math.max(0, Math.round(means[7] + sds[7] * corrZ[7]));

      samples.minutes[it] = minSim;
      samples.points[it] = ptsSim;
      samples.rebounds[it] = rebSim;
      samples.assists[it] = astSim;
      samples.fg3m[it] = fg3Sim;
      samples.steals[it] = stlSim;
      samples.blocks[it] = blkSim;
      samples.turnovers[it] = tovSim;
      samples.pra[it] = ptsSim + rebSim + astSim;
      samples.pr[it] = ptsSim + rebSim;
      samples.pa[it] = ptsSim + astSim;
      samples.ra[it] = rebSim + astSim;
    }

    return { iterations, samples };
  }

  function summarizeDistribution(arr, line) {
    const n = arr.length;
    const sorted = Float32Array.from(arr).sort();
    let overCount = 0;
    let pushCount = 0;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = sorted[i];
      sum += v;
      if (v > line) overCount++;
      else if (Math.abs(v - line) < 1e-5) pushCount++;
    }
    const denom = Math.max(1, n - pushCount);
    const pOver = clamp(overCount / denom, 0.005, 0.995);
    const pUnder = clamp(1 - pOver, 0.005, 0.995);
    const q = pct => sorted[Math.min(n - 1, Math.max(0, Math.floor(pct * n)))];

    // Build 16-bin histogram
    const minVal = sorted[0];
    const maxVal = Math.max(minVal + 1, sorted[n - 1]);
    const binsCount = Math.min(18, Math.max(8, Math.round(maxVal - minVal + 1)));
    const step = (maxVal - minVal + 0.001) / binsCount;
    const bins = Array.from({ length: binsCount }, (_, idx) => ({
      lo: minVal + idx * step,
      hi: minVal + (idx + 1) * step,
      mid: minVal + (idx + 0.5) * step,
      count: 0
    }));
    for (let i = 0; i < n; i++) {
      const bIdx = Math.min(binsCount - 1, Math.floor((sorted[i] - minVal) / step));
      bins[bIdx].count++;
    }

    return {
      mean: sum / n,
      median: q(0.5),
      p10: q(0.10),
      p25: q(0.25),
      p75: q(0.75),
      p90: q(0.90),
      pOver,
      pUnder,
      fairOverOdds: probToAmericanOdds(pOver),
      fairUnderOdds: probToAmericanOdds(pUnder),
      bins
    };
  }

  return {
    ELO_HFA,
    MARGIN_A,
    MARGIN_B,
    eloWinProb,
    eloMargin,
    computeElos,
    fitRidge,
    ridgePredict,
    restDays,
    injuryAdjustment,
    predictGame,
    projectMatchPlayers,
    simulatePlayerMonteCarlo,
    summarizeDistribution,
    probToAmericanOdds,
    cholesky
  };
})();