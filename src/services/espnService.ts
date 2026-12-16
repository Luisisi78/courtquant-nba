import { httpGetJson } from './http';
import { cached } from './cache';
import { athleteIdFromLinks, mapStatus } from '../engine/injuries';
import type { LeaderLine, MarketLine, MatchInfo, PlayerInjury, TeamSeasonStats } from '../types';

// ESPN site.api NBA, sin clave. Verificado en vivo 2026-12-16:
// scoreboard, summary (leaders, pickcenter, injuries), teams/{id}/statistics
// (results.stats.categories, sin split de oponente), teams/{id}/roster,
// teams/{id}/schedule, injuries (id solo en links).
export const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

// ESPN usa NY/GS/NO/SA/UT/WSH; el histórico usa NYK/GSW/NOP/SAS/UTA/WAS.
export const ABBR_ALIAS: Record<string, string> = {
  NY: 'NYK', GS: 'GSW', NO: 'NOP', SA: 'SAS', UT: 'UTA', UTAH: 'UTA', WSH: 'WAS',
};
export const normAbbr = (a: string) => ABBR_ALIAS[a] ?? a;

function mapEvent(ev: any): MatchInfo | null {
  const comp = ev?.competitions?.[0];
  if (!comp) return null;
  const home = comp.competitors?.find((c: any) => c.homeAway === 'home');
  const away = comp.competitors?.find((c: any) => c.homeAway === 'away');
  if (!home || !away) return null;
  const ref = (c: any) => ({
    id: String(c.team.id), abbr: normAbbr(c.team.abbreviation),
    name: c.team.displayName, logo: c.team.logo,
  });
  return {
    id: String(ev.id), date: ev.date, name: ev.name,
    status: ev.status?.type?.description ?? '', completed: !!ev.status?.type?.completed,
    home: ref(home), away: ref(away),
    homeScore: home.score !== undefined ? Number(home.score) : undefined,
    awayScore: away.score !== undefined ? Number(away.score) : undefined,
    neutralSite: !!comp.neutralSite, venue: comp.venue?.fullName,
  };
}

export async function fetchScoreboard(dateYYYYMMDD?: string): Promise<MatchInfo[]> {
  const q = dateYYYYMMDD ? `?dates=${dateYYYYMMDD}&limit=50` : '?limit=50';
  const data: any = await httpGetJson(`${ESPN_BASE}/scoreboard${q}`);
  return (data.events ?? []).map(mapEvent).filter(Boolean) as MatchInfo[];
}

export async function fetchTeamSchedule(teamId: string): Promise<any[]> {
  return cached(`schedule:${teamId}`, async () => {
    const data: any = await httpGetJson(`${ESPN_BASE}/teams/${teamId}/schedule`);
    return data.events ?? [];
  }, 1000 * 60 * 60 * 6);
}

export function parseTeamStats(raw: any): TeamSeasonStats | null {
  const cats = raw?.results?.stats?.categories ?? [];
  const flat: Record<string, number> = {};
  for (const cat of cats) for (const s of cat.stats ?? []) flat[s.name] = Number(s.value);
  if (!flat.avgPoints) return null;
  const pace = (flat.avgFieldGoalsAttempted ?? 0) + 0.44 * (flat.avgFreeThrowsAttempted ?? 0)
    - (flat.avgOffensiveRebounds ?? 0) + (flat.avgTurnovers ?? 0);
  return {
    gamesPlayed: flat.gamesPlayed ?? 0, avgPoints: flat.avgPoints,
    avgFieldGoalsAttempted: flat.avgFieldGoalsAttempted ?? 0,
    avgFreeThrowsAttempted: flat.avgFreeThrowsAttempted ?? 0,
    avgOffensiveRebounds: flat.avgOffensiveRebounds ?? 0,
    avgTurnovers: flat.avgTurnovers ?? 0, threePointPct: flat.threePointPct ?? 0,
    avgRebounds: flat.avgRebounds ?? 0, avgAssists: flat.avgAssists ?? 0,
    pace, offRating: pace > 0 ? (flat.avgPoints / pace) * 100 : 0,
  };
}

export async function fetchTeamStats(teamId: string): Promise<TeamSeasonStats | null> {
  return cached(`teamstats:${teamId}`, async () => {
    const raw: any = await httpGetJson(`${ESPN_BASE}/teams/${teamId}/statistics`);
    return parseTeamStats(raw);
  }, 1000 * 60 * 60 * 6);
}

export async function fetchRoster(teamId: string): Promise<{ id: string; name: string; position: string }[]> {
  return cached(`roster:${teamId}`, async () => {
    const raw: any = await httpGetJson(`${ESPN_BASE}/teams/${teamId}/roster?limit=100`);
    return (raw.athletes ?? []).map((a: any) => ({
      id: String(a.id), name: a.displayName, position: a.position?.abbreviation ?? '',
    }));
  }, 1000 * 60 * 60 * 12);
}

// El endpoint de injuries solo trae id y displayName del equipo.
export const TEAM_ABBR_BY_ID: Record<string, string> = {
  '1': 'ATL', '2': 'BOS', '17': 'BKN', '30': 'CHA', '4': 'CHI', '5': 'CLE',
  '6': 'DAL', '7': 'DEN', '8': 'DET', '9': 'GSW', '10': 'HOU', '11': 'IND',
  '12': 'LAC', '13': 'LAL', '29': 'MEM', '14': 'MIA', '15': 'MIL', '16': 'MIN',
  '3': 'NOP', '18': 'NYK', '25': 'OKC', '19': 'ORL', '20': 'PHI', '21': 'PHX',
  '22': 'POR', '23': 'SAC', '24': 'SAS', '28': 'TOR', '26': 'UTA', '27': 'WAS',
};

export function parseInjuries(raw: any): PlayerInjury[] {
  const out: PlayerInjury[] = [];
  for (const t of raw?.injuries ?? []) {
    const abbr = normAbbr(t.team?.abbreviation ?? TEAM_ABBR_BY_ID[String(t.id)] ?? '');
    for (const i of t.injuries ?? []) {
      out.push({
        athleteId: athleteIdFromLinks(i.athlete), name: i.athlete?.displayName ?? '',
        teamAbbr: abbr, status: mapStatus(i.status), rawStatus: i.status ?? '',
        comment: i.shortComment,
      });
    }
  }
  return out;
}

export async function fetchInjuries(): Promise<PlayerInjury[]> {
  return cached('injuries', async () => {
    const raw: any = await httpGetJson(`${ESPN_BASE}/injuries`);
    return parseInjuries(raw);
  }, 1000 * 60 * 30);
}

export interface SummaryData { leaders: LeaderLine[]; market: MarketLine | null; }

export function parseSummary(raw: any): SummaryData {
  const leaders: LeaderLine[] = [];
  for (const t of raw?.leaders ?? []) {
    const abbr = normAbbr(t.team?.abbreviation ?? '');
    for (const cat of t.leaders ?? []) {
      for (const l of cat.leaders ?? []) {
        const id = String(l.athlete?.id ?? athleteIdFromLinks(l.athlete));
        let line = leaders.find(x => x.athleteId === id);
        if (!line) { line = { athleteId: id, name: l.athlete?.displayName ?? '', teamAbbr: abbr }; leaders.push(line); }
        if (cat.name === 'pointsPerGame') line.pointsPerGame = Number(l.value);
        if (cat.name === 'reboundsPerGame') line.reboundsPerGame = Number(l.value);
        if (cat.name === 'assistsPerGame') line.assistsPerGame = Number(l.value);
      }
    }
  }
  const pc = raw?.pickcenter?.[0];
  const market: MarketLine | null = pc ? {
    spreadHome: pc.spread !== undefined ? Number(pc.spread) : undefined,
    total: pc.overUnder !== undefined ? Number(pc.overUnder) : undefined,
    provider: pc.provider?.name,
  } : null;
  return { leaders, market };
}

export async function fetchSummary(eventId: string): Promise<SummaryData> {
  return cached(`summary:${eventId}`, async () => {
    const raw: any = await httpGetJson(`${ESPN_BASE}/summary?event=${eventId}`);
    return parseSummary(raw);
  }, 1000 * 60 * 30);
}
