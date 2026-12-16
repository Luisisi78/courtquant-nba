import { cached } from './cache';
import { fetchTeamSchedule, normAbbr } from './espnService';
import type { HistGame } from '../types';

// Histórico gratuito sin clave (equivalente a nflverse en el proyecto NFL):
// CSV público de partidos NBA 2022-23..2025-26 (fila equipo-partido, con
// pts, opponent_points, is_home, is_neutral_site y box score para posesiones).
// Verificado 2026-12-16: 9,840 filas, 4,910 partidos, sin líneas de mercado.
// La temporada en curso se completa con ESPN teams/{id}/schedule.
export const HISTORY_CSV_URL = 'https://bcdanl.github.io/data/nba_games.csv';

export const ESPN_TEAM_IDS = ['1','2','17','30','4','5','6','7','8','9','10','11','12','13','29','14','15','16','3','18','25','19','20','21','22','23','24','28','26','27'];

export function parseHistoryCsv(text: string): HistGame[] {
  const lines = text.trim().split('\n');
  const head = lines[0].split(',');
  const col = (name: string) => head.indexOf(name);
  const c = {
    season: col('season'), team: col('team_abbreviation'), opp: col('opponent_abbreviation'),
    date: col('game_date'), home: col('is_home'), neutral: col('is_neutral_site'),
    pts: col('pts'), oppPts: col('opponent_points'), gameId: col('game_id'),
    fga: col('fga'), fta: col('fta'), oreb: col('oreb'), tov: col('tov'),
  };
  const seen = new Set<string>();
  const games: HistGame[] = [];
  const possByKey = new Map<string, number>();
  const rows = lines.slice(1).map(l => l.split(','));
  for (const r of rows) {
    const poss = Number(r[c.fga]) + 0.44 * Number(r[c.fta]) - Number(r[c.oreb]) + Number(r[c.tov]);
    if (Number.isFinite(poss)) possByKey.set(`${r[c.gameId]}|${r[c.team]}`, poss);
  }
  for (const r of rows) {
    const neutral = r[c.neutral] === '1';
    const isHome = r[c.home] === '1';
    if (!isHome && !(neutral && !seen.has(r[c.gameId]))) { seen.add(r[c.gameId]); continue; }
    seen.add(r[c.gameId]);
    games.push({
      date: r[c.date], season: r[c.season], home: r[c.team], away: r[c.opp],
      homeScore: Number(r[c.pts]), awayScore: Number(r[c.oppPts]), neutral,
      homePoss: possByKey.get(`${r[c.gameId]}|${r[c.team]}`),
      awayPoss: possByKey.get(`${r[c.gameId]}|${r[c.opp]}`),
    });
  }
  return games.filter(g => Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore));
}

async function fetchHistoryCsv(): Promise<HistGame[]> {
  return cached('history-csv', async () => {
    const res = await fetch(HISTORY_CSV_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status} histórico`);
    return parseHistoryCsv(await res.text());
  }, 1000 * 60 * 60 * 24 * 7);
}

// Temporada en curso desde ESPN (schedules de los 30 equipos, deduplicado).
export async function fetchCurrentSeasonGames(knownDates: Set<string>): Promise<HistGame[]> {
  const all = await Promise.all(ESPN_TEAM_IDS.map(id => fetchTeamSchedule(id).catch(() => [])));
  const byId = new Map<string, HistGame>();
  for (const events of all) {
    for (const ev of events) {
      const comp = ev?.competitions?.[0];
      // schedule no trae status: completado = fecha pasada con marcador.
      const completed = ev.status?.type?.completed
        ?? (String(ev.date) < new Date().toISOString()
          && comp?.competitors?.some((x: any) => x.winner !== undefined || Number(x.score) > 0));
      if (!comp || !completed) continue;
      const home = comp.competitors?.find((x: any) => x.homeAway === 'home');
      const away = comp.competitors?.find((x: any) => x.homeAway === 'away');
      if (!home || !away) continue;
      const date = String(ev.date).slice(0, 10);
      const season = ev.season?.displayName ?? '';
      const g: HistGame = {
        date, season,
        home: normAbbr(home.team.abbreviation), away: normAbbr(away.team.abbreviation),
        homeScore: Number(home.score?.value ?? home.score), awayScore: Number(away.score?.value ?? away.score),
        neutral: !!comp.neutralSite,
      };
      if (Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore) && !knownDates.has(`${date}|${g.home}|${g.away}`)) byId.set(String(ev.id), g);
    }
  }
  return [...byId.values()];
}

export async function fetchAllHistory(): Promise<{ games: HistGame[]; notes: string[] }> {
  const notes: string[] = [];
  const base = await fetchHistoryCsv();
  const known = new Set(base.map(g => `${g.date}|${g.home}|${g.away}`));
  let current: HistGame[] = [];
  try {
    current = await fetchCurrentSeasonGames(known);
  } catch {
    notes.push('No se pudo completar la temporada en curso desde ESPN; Elo/ridge usan solo el histórico hasta 2025-26.');
  }
  const games = [...base, ...current].sort((a, b) => a.date.localeCompare(b.date));
  return { games, notes };
}
