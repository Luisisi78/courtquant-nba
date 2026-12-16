import { computeElos, eloMargin, eloWinProb } from './elo';
import { fitRidge, restDays, ridgePredict } from './ridge';
import { injuryAdjustment } from './injuries';
import type { HistGame, LeaderLine, MatchInfo, PlayerInjury, Prediction } from '../types';

// Margen/probabilidad: Elo NBA tipo 538. Total y puntos por equipo: ridge
// ataque/defensa. Lesiones: ajuste declarado sobre margen y total.
// Backtest walk-forward 2023-24..2025-26 (n=3690): MAE margen 11.15,
// acierto 66.7%, Brier 0.215; MAE total 15.04. Sin líneas históricas en la
// fuente: no hay comparación contra mercado ni promesa de ventaja.
export function predict(
  match: MatchInfo, history: HistGame[],
  injuries: PlayerInjury[], leaders: LeaderLine[],
  injuriesOk: boolean,
): Prediction {
  const notes: string[] = [];
  const asOf = match.date.slice(0, 10);
  const past = history.filter(g => g.date < asOf);
  const elos = computeElos(past);
  const eloHome = elos.get(match.home.abbr) ?? 1500;
  const eloAway = elos.get(match.away.abbr) ?? 1500;
  const eMargin = eloMargin(eloHome, eloAway, match.neutralSite);
  let prob = eloWinProb(eloHome, eloAway, match.neutralSite);

  const restHome = restDays(past, match.home.abbr, asOf);
  const restAway = restDays(past, match.away.abbr, asOf);
  if (restHome !== null && restHome <= 1) notes.push(`${match.home.abbr} en back-to-back.`);
  if (restAway !== null && restAway <= 1) notes.push(`${match.away.abbr} en back-to-back.`);

  let ridgeHome = 114, ridgeAway = 111, pace = 100;
  const ridge = fitRidge(past, asOf);
  if (ridge) {
    ridgeHome = ridgePredict(ridge, ridge.coefPts, match.home.abbr, match.away.abbr, !match.neutralSite, restHome);
    ridgeAway = ridgePredict(ridge, ridge.coefPts, match.away.abbr, match.home.abbr, false, restAway);
    if (ridge.coefPoss) {
      const hp = ridgePredict(ridge, ridge.coefPoss, match.home.abbr, match.away.abbr, !match.neutralSite, restHome);
      const ap = ridgePredict(ridge, ridge.coefPoss, match.away.abbr, match.home.abbr, false, restAway);
      pace = (hp + ap) / 2;
    }
  } else {
    notes.push('Ridge no disponible (histórico insuficiente); total con promedio de liga declarado.');
  }

  let adjHome = 0, adjAway = 0;
  if (injuriesOk) {
    const h = injuryAdjustment(injuries, leaders, match.home.abbr);
    const a = injuryAdjustment(injuries, leaders, match.away.abbr);
    adjHome = h.adj; adjAway = a.adj;
    notes.push(...h.details.map(d => `${match.home.abbr}: ${d}`));
    notes.push(...a.details.map(d => `${match.away.abbr}: ${d}`));
  } else {
    notes.push('⚠ Lesiones no disponibles: no se asume plantel completo, el ajuste por bajas es 0 por falta de datos.');
  }

  const margin = eMargin + adjHome - adjAway;
  const total = ridgeHome + ridgeAway + adjHome + adjAway;
  // Probabilidad coherente con el margen ajustado (escala Elo: 400/log10).
  const probAdj = 1 / (1 + Math.pow(10, -((margin - (-1.94)) / 0.04485) / 400));
  prob = injuriesOk && (adjHome !== 0 || adjAway !== 0) ? probAdj : prob;

  const homePoints = (total + margin) / 2;
  const awayPoints = (total - margin) / 2;
  return {
    homeWinProb: prob, margin, total, homePoints, awayPoints,
    fairSpreadHome: -margin, fairTotal: total,
    eloHome, eloAway, eloMargin: eMargin,
    ridgeHomePoints: ridgeHome, ridgeAwayPoints: ridgeAway, pace,
    injuryAdjHome: adjHome, injuryAdjAway: adjAway,
    restHome, restAway, notes,
  };
}
