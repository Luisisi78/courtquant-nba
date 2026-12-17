import { writeFileSync } from 'node:fs';
import { fetchInjuries, fetchRoster, fetchScoreboard, fetchSummary } from '../src/services/espnService';
import { fetchAllHistory } from '../src/services/historyService';
import { predict } from '../src/engine/predictionEngine';
import { projectRoster } from '../src/engine/playerProps';
import { buildReport } from '../src/services/reportExport';

// Manual con LIVE=1: genera el reporte real de hoy y lo deja en /tmp.
describe.skipIf(!process.env.LIVE)('reporte IA en vivo', () => {
  it('genera el .txt de los partidos de hoy', async () => {
    const [matches, hist, injuries] = await Promise.all([
      fetchScoreboard(), fetchAllHistory(), fetchInjuries(),
    ]);
    expect(matches.length).toBeGreaterThan(0);
    const games = await Promise.all(matches.map(async m => {
      const [summary, rosterH, rosterA] = await Promise.all([
        fetchSummary(m.id).catch(() => ({ leaders: [], market: null })),
        fetchRoster(m.home.id).catch(() => []),
        fetchRoster(m.away.id).catch(() => []),
      ]);
      const asOf = m.date.slice(0, 10);
      const props = [
        ...projectRoster(rosterA, m.away.abbr, m.home.abbr, false, injuries, asOf),
        ...projectRoster(rosterH, m.home.abbr, m.away.abbr, !m.neutralSite, injuries, asOf),
      ].sort((a, b) => b.points - a.points);
      return { match: m, pred: predict(m, hist.games, injuries, summary.leaders, true), market: summary.market, injuries, injuriesOk: true, props };
    }));
    const text = buildReport(games);
    writeFileSync('/tmp/courtquant-reporte-ejemplo.txt', text);
    const one = buildReport([games[0]]);
    console.log(`partidos=${games.length} reporteDia=${text.length} chars ~${Math.round(text.length / 4)} tokens; unPartido=${one.length} chars ~${Math.round(one.length / 4)} tokens`);
    console.log(one);
  }, 120000);
});
