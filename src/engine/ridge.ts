import type { HistGame } from '../types';

// Ridge ataque/defensa (adaptado del ridgeTotal de GridironQuant NFL).
// Observación equipo-partido: pts ~ mu + att[equipo] + def[rival] + localía
// + back-to-back + descanso>=3. Decaimiento vida media 180 días, lambda=10,
// ventana 900 días. Backtest walk-forward 2023-24..2025-26 (n=3690):
// MAE total 15.04 (ingenuo media de liga: 15.88), sesgo -0.10.
// El margen del ridge NO le ganó al Elo (11.30 vs 11.15): se usa para
// total/puntos por equipo y ritmo, no para el margen.
export const RIDGE_HALFLIFE_DAYS = 180;
export const RIDGE_LAMBDA = 10;
export const RIDGE_WINDOW_DAYS = 900;

export interface RidgeModel {
  teams: string[];
  coefPts: number[];
  coefPoss: number[] | null;
  lastGameDate: Map<string, string>;
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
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

interface Obs { team: string; opp: string; home: number; b2b: number; rest3: number; pts: number; poss: number | null; date: string; }

export function restDays(games: HistGame[], team: string, asOf: string): number | null {
  let last: string | null = null;
  for (const g of games) {
    if (g.date >= asOf) continue;
    if (g.home === team || g.away === team) if (!last || g.date > last) last = g.date;
  }
  if (!last) return null;
  return Math.round((Date.parse(asOf) - Date.parse(last)) / 86400000);
}

export function fitRidge(games: HistGame[], asOf: string): RidgeModel | null {
  const sorted = [...games].filter(g => g.date < asOf).sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 200) return null;
  const teams = [...new Set(sorted.flatMap(g => [g.home, g.away]))].sort();
  const ti = new Map(teams.map((t, i) => [t, i]));
  const lastDate = new Map<string, string>();
  const obs: Obs[] = [];
  for (const g of sorted) {
    const mk = (team: string, opp: string, home: number, pts: number, poss?: number): Obs => {
      const prev = lastDate.get(team);
      const rest = prev ? Math.round((Date.parse(g.date) - Date.parse(prev)) / 86400000) : 3;
      return { team, opp, home, b2b: rest <= 1 ? 1 : 0, rest3: rest >= 3 ? 1 : 0, pts, poss: poss ?? null, date: g.date };
    };
    obs.push(mk(g.home, g.away, g.neutral ? 0 : 1, g.homeScore, g.homePoss));
    obs.push(mk(g.away, g.home, 0, g.awayScore, g.awayPoss));
    lastDate.set(g.home, g.date); lastDate.set(g.away, g.date);
  }
  const cutoff = Date.parse(asOf) - RIDGE_WINDOW_DAYS * 86400000;
  const use = obs.filter(o => Date.parse(o.date) >= cutoff);
  const n = teams.length, p = 2 * n + 4;
  const fit = (target: (o: Obs) => number | null): number[] | null => {
    const rows = use.filter(o => target(o) !== null);
    if (rows.length < 200) return null;
    const A: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
    const b = new Array(p).fill(0);
    for (const o of rows) {
      const age = (Date.parse(asOf) - Date.parse(o.date)) / 86400000;
      const w = Math.pow(0.5, age / RIDGE_HALFLIFE_DAYS);
      const idx = [ti.get(o.team)!, n + ti.get(o.opp)!, 2 * n, 2 * n + 1, 2 * n + 2, 2 * n + 3];
      const val = [1, 1, o.home, o.b2b, o.rest3, 1];
      const y = target(o)!;
      for (let i = 0; i < idx.length; i++) {
        b[idx[i]] += w * val[i] * y;
        for (let j = 0; j < idx.length; j++) A[idx[i]][idx[j]] += w * val[i] * val[j];
      }
    }
    for (let i = 0; i < p; i++) A[i][i] += i === p - 1 ? 1e-6 : RIDGE_LAMBDA;
    A[2 * n][2 * n] -= RIDGE_LAMBDA - 1; A[2 * n + 1][2 * n + 1] -= RIDGE_LAMBDA - 1; A[2 * n + 2][2 * n + 2] -= RIDGE_LAMBDA - 1;
    return solve(A, b);
  };
  const coefPts = fit(o => o.pts);
  if (!coefPts) return null;
  return { teams, coefPts, coefPoss: fit(o => o.poss), lastGameDate: lastDate };
}

export function ridgePredict(model: RidgeModel, coef: number[], team: string, opp: string, home: boolean, rest: number | null): number {
  const n = model.teams.length;
  const ti = new Map(model.teams.map((t, i) => [t, i]));
  const r = rest ?? 3;
  return coef[2 * n + 3]
    + (ti.has(team) ? coef[ti.get(team)!] : 0)
    + (ti.has(opp) ? coef[n + ti.get(opp)!] : 0)
    + coef[2 * n] * (home ? 1 : 0)
    + coef[2 * n + 1] * (r <= 1 ? 1 : 0)
    + coef[2 * n + 2] * (r >= 3 ? 1 : 0);
}
