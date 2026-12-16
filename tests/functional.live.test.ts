import { fetchInjuries, fetchScoreboard, fetchSummary } from '../src/services/espnService';
import { fetchAllHistory } from '../src/services/historyService';
import { predict } from '../src/engine/predictionEngine';

// Prueba funcional en vivo (no corre en CI: se excluye por nombre en el
// workflow? no: se corre manual con LIVE=1).
describe.skipIf(!process.env.LIVE)('funcional en vivo', () => {
  it('predice partidos reales de hoy', async () => {
    const [matches, hist, injuries] = await Promise.all([
      fetchScoreboard(), fetchAllHistory(), fetchInjuries(),
    ]);
    console.log(`histórico: ${hist.games.length} partidos, último ${hist.games[hist.games.length - 1].date}`);
    console.log(`lesiones: ${injuries.length} registros`);
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches.slice(0, 5)) {
      const s = await fetchSummary(m.id);
      const p = predict(m, hist.games, injuries, s.leaders, true);
      console.log(`${m.away.abbr} @ ${m.home.abbr}: ${p.awayPoints.toFixed(1)}-${p.homePoints.toFixed(1)} ` +
        `P(local)=${(p.homeWinProb * 100).toFixed(1)}% fairSpread=${p.fairSpreadHome.toFixed(1)} fairTotal=${p.fairTotal.toFixed(1)} ` +
        `mercado spread=${s.market?.spreadHome ?? '—'} total=${s.market?.total ?? '—'} notas=${p.notes.length}`);
      expect(p.total).toBeGreaterThan(180); expect(p.total).toBeLessThan(280);
      expect(p.homeWinProb).toBeGreaterThan(0.02); expect(p.homeWinProb).toBeLessThan(0.98);
    }
  }, 120000);
});
