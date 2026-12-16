import type { HistGame } from '../types';

// Elo NBA tipo FiveThirtyEight (parámetros de literatura):
// K=20, ventaja de localía +100 Elo (~3.5 pts), multiplicador de margen
// (|MOV|+3)^0.8 / (7.5 + 0.006*diff del ganador), regresión 25% hacia 1505
// entre temporadas. Conversión Elo->margen calibrada en 2022-23:
// margen = -1.94 + 0.04485 * diffConLocalía (backtest 2023-24..2025-26:
// MAE margen 11.15, acierto 66.7%, Brier 0.215, n=3690).
export const ELO_K = 20;
export const ELO_HFA = 100;
export const ELO_REGRESS = 0.25;
export const ELO_MEAN = 1505;
export const MARGIN_A = -1.94;
export const MARGIN_B = 0.04485;

export function eloWinProb(eloHome: number, eloAway: number, neutral = false): number {
  const diff = eloHome - eloAway + (neutral ? 0 : ELO_HFA);
  return 1 / (1 + Math.pow(10, -diff / 400));
}

export function eloMargin(eloHome: number, eloAway: number, neutral = false): number {
  const diff = eloHome - eloAway + (neutral ? 0 : ELO_HFA);
  return MARGIN_A + MARGIN_B * diff;
}

export function computeElos(games: HistGame[]): Map<string, number> {
  const elo = new Map<string, number>();
  const get = (t: string) => elo.get(t) ?? 1500;
  let season: string | null = null;
  const sorted = [...games].sort((a, b) => a.date.localeCompare(b.date));
  for (const g of sorted) {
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
