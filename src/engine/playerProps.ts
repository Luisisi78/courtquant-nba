
import modelData from '../data/player_model.json';
import type { PlayerInjury } from '../types';

type Target = 'points' | 'rebounds' | 'assists' | 'minutes';
type PlayerSnapshot = {
  id: string; name: string; position: string; team: string; lastGame: string;
  season: number; priorGames: number; features: Record<string, number | null>;
  last5: { points: number | null; rebounds: number | null; assists: number | null; minutes: number | null };
};
export type PlayerProjection = {
  id: string; name: string; position: string; team: string; lastGame: string;
  points: number; rebounds: number; assists: number; minutes: number;
  p15Points: number; p5Rebounds: number; p5Assists: number;
  sample: number; freshnessDays: number; status: string;
};
const bundle = modelData as any;
const names: string[] = bundle.model.featureNames;

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp(-z * z / 2);
  const p = 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? p : 1 - p;
}
function predictTarget(target: Target, features: Record<string, number | null>): number {
  const m = bundle.model.targets[target];
  let y = m.intercept;
  for (let i = 0; i < names.length; i++) {
    const raw = features[names[i]];
    const value = raw === null || raw === undefined || !Number.isFinite(raw) ? m.median[i] : raw;
    y += m.coef[i] * ((value - m.mean[i]) / (m.scale[i] || 1));
  }
  return Math.max(0, y);
}
function probabilityOver(target: Target, projection: number, line: number): number {
  const sd = bundle.model.targets[target].residualStd;
  return 1 - normalCdf((line - projection) / sd);
}
function positionGroup(position: string): string {
  const p = position.toUpperCase();
  if (['PG','SG','G'].includes(p)) return 'G';
  if (['SF','PF','F'].includes(p)) return 'F';
  return 'C';
}
export function projectRoster(
  roster: { id: string; name: string; position: string }[],
  team: string, opponent: string, isHome: boolean, injuries: PlayerInjury[], asOf: string,
): PlayerProjection[] {
  const defense = bundle.opponentDefense['2027'] ?? bundle.opponentDefense['2026'] ?? {};
  return roster.flatMap(player => {
    const snap = bundle.players[String(player.id)] as PlayerSnapshot | undefined;
    if (!snap || snap.priorGames < 3) return [];
    const freshnessDays = Math.max(0, (Date.parse(asOf) - Date.parse(snap.lastGame)) / 86400000);
    if (!Number.isFinite(freshnessDays) || freshnessDays > 240) return [];
    const f = { ...snap.features };
    f.is_home = isHome ? 1 : 0;
    f.player_rest_days = Math.min(10, Math.max(0, freshnessDays));
    const d = defense[`${opponent}|${positionGroup(player.position || snap.position)}`];
    if (d && d.games >= 5) {
      f.opp_prior_pts_allowed_to_position_pg = d.pts;
      f.opp_prior_reb_allowed_to_position_pg = d.reb;
      f.opp_prior_ast_allowed_to_position_pg = d.ast;
    }
    let points = predictTarget('points', f);
    let rebounds = predictTarget('rebounds', f);
    let assists = predictTarget('assists', f);
    let minutes = predictTarget('minutes', f);
    const injury = injuries.find(x => x.athleteId === player.id);
    const status = injury?.rawStatus ?? 'Sin reporte';
    const availability = injury?.status === 'OUT' ? 0 : injury?.status === 'DOUBTFUL' ? 0.25 :
      injury?.status === 'QUESTIONABLE' ? 0.75 : 1;
    points *= availability; rebounds *= availability; assists *= availability; minutes *= availability;
    return [{
      id: player.id, name: player.name || snap.name, position: player.position || snap.position,
      team, lastGame: snap.lastGame, points, rebounds, assists, minutes,
      p15Points: probabilityOver('points', points, 14.5),
      p5Rebounds: probabilityOver('rebounds', rebounds, 4.5),
      p5Assists: probabilityOver('assists', assists, 4.5),
      sample: snap.priorGames, freshnessDays, status,
    }];
  }).sort((a,b) => b.points - a.points);
}
export const PLAYER_MODEL_VALIDATION = bundle.model.validationByPosition;
export const PLAYER_MODEL_INFO = {
  trainedThroughSeason: bundle.model.trainedThroughSeason,
  validationSeason: bundle.model.validationSeason,
  source: bundle.model.source,
};
