import { computeElos, eloMargin, eloWinProb } from '../src/engine/elo';
import { fitRidge, ridgePredict } from '../src/engine/ridge';
import { athleteIdFromLinks, injuryAdjustment, mapStatus } from '../src/engine/injuries';
import { parseHistoryCsv } from '../src/services/historyService';
import { parseInjuries, parseSummary, parseTeamStats } from '../src/services/espnService';
import { predict } from '../src/engine/predictionEngine';
import type { HistGame, MatchInfo } from '../src/types';

const game = (date: string, home: string, away: string, hs: number, as: number, season = '2025-26'): HistGame =>
  ({ date, season, home, away, homeScore: hs, awayScore: as, neutral: false, homePoss: 100, awayPoss: 100 });

describe('Elo NBA', () => {
  it('localía da ventaja a equipos iguales', () => {
    expect(eloWinProb(1500, 1500)).toBeGreaterThan(0.6);
    expect(eloWinProb(1500, 1500, true)).toBeCloseTo(0.5);
    expect(eloMargin(1500, 1500)).toBeGreaterThan(2);
  });
  it('ganar sube el Elo y regresa entre temporadas', () => {
    const games = [game('2025-10-21', 'BOS', 'NYK', 120, 100), game('2026-10-20', 'BOS', 'NYK', 110, 108, '2026-27')];
    const elo = computeElos(games);
    expect(elo.get('BOS')!).toBeGreaterThan(1500);
    expect(elo.get('NYK')!).toBeLessThan(1500);
  });
});

describe('ridge', () => {
  it('ajusta y predice puntos razonables', () => {
    const games: HistGame[] = [];
    const teams = ['BOS', 'NYK', 'LAL', 'GSW'];
    for (let i = 0; i < 300; i++) {
      const h = teams[i % 4], a = teams[(i + 1) % 4];
      const d = new Date(Date.UTC(2025, 9, 21) + i * 86400000).toISOString().slice(0, 10);
      games.push(game(d, h, a, 115, 108));
    }
    const model = fitRidge(games, '2026-09-01');
    expect(model).not.toBeNull();
    const p = ridgePredict(model!, model!.coefPts, 'BOS', 'NYK', true, 2);
    expect(p).toBeGreaterThan(90); expect(p).toBeLessThan(140);
  });
});

describe('lesiones', () => {
  it('extrae id desde links y mapea estados', () => {
    expect(athleteIdFromLinks({ links: [{ href: 'https://www.espn.com/nba/player/_/id/4712863/x' }] })).toBe('4712863');
    expect(mapStatus('Out')).toBe('OUT');
    expect(mapStatus('Injured Reserve')).toBe('OUT');
    expect(mapStatus('Day-To-Day')).toBe('QUESTIONABLE');
  });
  it('estrella OUT pesa más que baja sin ppg', () => {
    const leaders = [{ athleteId: '1', name: 'Estrella', teamAbbr: 'BOS', pointsPerGame: 28 }];
    const star = injuryAdjustment([{ athleteId: '1', name: 'Estrella', teamAbbr: 'BOS', status: 'OUT', rawStatus: 'Out' }], leaders, 'BOS');
    const role = injuryAdjustment([{ athleteId: '2', name: 'Rol', teamAbbr: 'BOS', status: 'OUT', rawStatus: 'Out' }], leaders, 'BOS');
    expect(star.adj).toBeLessThan(role.adj);
    expect(star.adj).toBeCloseTo(-5.04);
  });
  it('parsea payload real de injuries', () => {
    const raw = { injuries: [{ id: '1', displayName: 'Atlanta Hawks', injuries: [{ status: 'Out', athlete: { displayName: 'X', links: [{ href: 'https://www.espn.com/nba/player/_/id/123/x' }] } }] }] };
    const parsed = parseInjuries(raw);
    expect(parsed[0]).toMatchObject({ athleteId: '123', teamAbbr: 'ATL', status: 'OUT' });
  });
});

describe('parsers ESPN/histórico', () => {
  it('team stats deriva ritmo y OffRtg', () => {
    const raw = { results: { stats: { categories: [
      { name: 'offensive', stats: [
        { name: 'avgPoints', value: 112 }, { name: 'avgFieldGoalsAttempted', value: 88 },
        { name: 'avgFreeThrowsAttempted', value: 21 }, { name: 'avgOffensiveRebounds', value: 12 },
        { name: 'avgTurnovers', value: 14 }] },
      { name: 'general', stats: [{ name: 'gamesPlayed', value: 26 }] },
    ] } } };
    const s = parseTeamStats(raw)!;
    expect(s.pace).toBeCloseTo(88 + 0.44 * 21 - 12 + 14);
    expect(s.offRating).toBeGreaterThan(100);
  });
  it('summary trae líderes y mercado', () => {
    const raw = {
      leaders: [{ team: { abbreviation: 'BOS' }, leaders: [{ name: 'pointsPerGame', leaders: [{ value: 26.7, athlete: { id: '4065648', displayName: 'Jayson Tatum' } }] }] }],
      pickcenter: [{ spread: -11.5, overUnder: 217.5, provider: { name: 'DraftKings' } }],
    };
    const s = parseSummary(raw);
    expect(s.leaders[0].pointsPerGame).toBeCloseTo(26.7);
    expect(s.market).toMatchObject({ spreadHome: -11.5, total: 217.5 });
  });
  it('CSV histórico: neutral no se pierde ni duplica', () => {
    const csv = [
      'season,team_abbreviation,opponent_abbreviation,game_date,is_home,is_neutral_site,pts,opponent_points,game_id,fga,fta,oreb,tov',
      '2024-25,MIA,WAS,2024-11-02,,1,118,98,g1,90,20,10,12',
      '2024-25,WAS,MIA,2024-11-02,,1,98,118,g1,88,18,9,14',
      '2024-25,BOS,NYK,2024-10-22,1,0,132,109,g2,95,22,11,10',
      '2024-25,NYK,BOS,2024-10-22,0,0,109,132,g2,90,20,10,12',
    ].join('\n');
    const games = parseHistoryCsv(csv);
    expect(games).toHaveLength(2);
    expect(games.find(g => g.neutral)).toMatchObject({ home: 'MIA', homeScore: 118 });
  });
});

describe('predict', () => {
  it('un OUT de estrella mueve margen y total', () => {
    const history: HistGame[] = [];
    for (let i = 0; i < 300; i++) {
      history.push(game(`2025-11-${String((i % 28) + 1).padStart(2, '0')}`, i % 2 ? 'BOS' : 'WSH', i % 2 ? 'WSH' : 'BOS', 115, 108));
    }
    const match: MatchInfo = {
      id: '1', date: '2026-12-17T00:00Z', name: 'WSH @ BOS', status: 'Scheduled', completed: false,
      home: { id: '2', abbr: 'BOS', name: 'Boston Celtics' }, away: { id: '27', abbr: 'WAS', name: 'Washington Wizards' },
      neutralSite: false,
    };
    const leaders = [{ athleteId: '1', name: 'Estrella', teamAbbr: 'BOS', pointsPerGame: 28 }];
    const healthy = predict(match, history, [], leaders, true);
    const hurt = predict(match, history, [{ athleteId: '1', name: 'Estrella', teamAbbr: 'BOS', status: 'OUT', rawStatus: 'Out' }], leaders, true);
    expect(hurt.margin).toBeLessThan(healthy.margin - 4);
    expect(hurt.total).toBeLessThan(healthy.total);
    expect(hurt.homeWinProb).toBeLessThan(healthy.homeWinProb);
  });
});
