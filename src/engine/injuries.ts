import type { InjuryStatus, LeaderLine, PlayerInjury } from '../types';

// Adaptado de injuryStatus.ts de GridironQuant NFL: el endpoint de lesiones
// de ESPN no trae athlete.id; el id va en links/headshot. Verificado en NBA
// el 2026-12-16 (102 registros, id solo en links).
export function athleteIdFromLinks(athlete: any): string {
  if (athlete?.id) return String(athlete.id);
  for (const l of athlete?.links ?? []) {
    const m = String(l?.href ?? '').match(/\/id\/(\d+)\//) || String(l?.href ?? '').match(/a:(\d+)/);
    if (m) return m[1];
  }
  const hs = athlete?.headshot?.href ?? '';
  const m = String(hs).match(/\/(\d+)\.png/);
  return m ? m[1] : '';
}

export function mapStatus(raw: string): InjuryStatus {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('out') || s.includes('injured reserve') || s.includes('suspension') || s.includes('suspended')) return 'OUT';
  if (s.includes('doubtful')) return 'DOUBTFUL';
  if (s.includes('questionable') || s.includes('day-to-day') || s.includes('probable')) return 'QUESTIONABLE';
  return 'ACTIVE';
}

export const AVAILABILITY: Record<InjuryStatus, number> = {
  OUT: 0, DOUBTFUL: 0.25, QUESTIONABLE: 0.75, ACTIVE: 1,
};

// Peso real de las bajas (supuesto declarado, no calibrado en backtest:
// la fuente histórica no trae lesiones). Si el jugador es líder anotador
// del equipo (ppg real de ESPN), su ausencia cuesta ~18% de sus ppg en
// puntos netos (el reemplazo recupera el resto); tope -6. Baja sin ppg
// conocido: -0.7. Todo ponderado por (1 - disponibilidad).
export function injuryAdjustment(
  injuries: PlayerInjury[], leaders: LeaderLine[], teamAbbr: string,
): { adj: number; details: string[] } {
  const ppg = new Map(leaders.filter(l => l.teamAbbr === teamAbbr && l.pointsPerGame)
    .map(l => [l.athleteId, l.pointsPerGame!]));
  let adj = 0; const details: string[] = [];
  for (const inj of injuries.filter(i => i.teamAbbr === teamAbbr && i.status !== 'ACTIVE')) {
    const w = 1 - AVAILABILITY[inj.status];
    const p = ppg.get(inj.athleteId);
    const cost = p ? Math.min(6, 0.18 * p) : 0.7;
    adj -= cost * w;
    details.push(`${inj.name} (${inj.rawStatus})${p ? `, ${p.toFixed(1)} ppg` : ''}: -${(cost * w).toFixed(1)} pts`);
  }
  return { adj: Math.max(-8, adj), details };
}
