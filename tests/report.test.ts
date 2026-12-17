import { buildReport, type GameReport } from '../src/services/reportExport';

const game: GameReport = {
  match: {
    id: '1', date: '2026-12-18T00:00Z', name: 'POR @ IND', status: 'Scheduled', completed: false,
    home: { id: '11', abbr: 'IND', name: 'Indiana Pacers' },
    away: { id: '22', abbr: 'POR', name: 'Portland Trail Blazers' }, neutralSite: false,
  },
  pred: {
    homeWinProb: 0.566, margin: 0.2, total: 222, homePoints: 111.1, awayPoints: 110.9,
    fairSpreadHome: -0.2, fairTotal: 222, eloHome: 1501.4, eloAway: 1498.2, eloMargin: 0.4,
    ridgeHomePoints: 111, ridgeAwayPoints: 111, pace: 99.4, injuryAdjHome: -1.2, injuryAdjAway: -0.4,
    restHome: 2, restAway: 1, notes: [],
  },
  market: { spreadHome: -2.5, total: 224.5, provider: 'DraftKings' },
  injuries: [
    { athleteId: '1', name: 'Tyrese Haliburton', teamAbbr: 'IND', status: 'OUT', rawStatus: 'Out' },
    { athleteId: '2', name: 'Deni Avdija', teamAbbr: 'POR', status: 'QUESTIONABLE', rawStatus: 'Day-To-Day' },
  ],
  injuriesOk: true,
  props: [
    { id: '2', name: 'Deni Avdija', position: 'F', team: 'POR', lastGame: '2026-12-16', points: 24.44, rebounds: 7.14, assists: 5.21, minutes: 34.4, p15Points: 0.88, p5Rebounds: 0.71, p5Assists: 0.6, sample: 25, freshnessDays: 1, status: 'Day-To-Day' },
    { id: '1', name: 'Tyrese Haliburton', position: 'G', team: 'IND', lastGame: '2026-12-16', points: 0, rebounds: 0, assists: 0, minutes: 0, p15Points: 0.01, p5Rebounds: 0.01, p5Assists: 0.01, sample: 25, freshnessDays: 1, status: 'Out' },
  ],
};

describe('reporte IA ultracompacto', () => {
  const text = buildReport([game], new Date('2026-12-17T23:00:00Z'));
  it('declara cómo leerse y trae predicción, mercado y bajas', () => {
    expect(text).toContain('CQNBA1 2026-12-17');
    expect(text).toContain('POR@IND');
    expect(text).toContain('pred110.9-111.1 pH57');
    expect(text).toContain('mkt-2.5/224.5');
    expect(text).toContain('bajas POR D.Avdija:Q | IND T.Haliburton:O');
  });
  it('props en una línea densa y OUT omitido', () => {
    expect(text).toContain('P POR D.Avdija:Q F 34 24.4 7.1 5.2 88 71 60');
    expect(text).not.toContain('P IND T.Haliburton');
  });
  it('es realmente compacto', () => {
    expect(text.length).toBeLessThan(700);
    expect(text.trim().split('\n')).toHaveLength(6);
  });
});
