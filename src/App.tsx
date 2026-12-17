import { useEffect, useState } from 'react';
import { fetchInjuries, fetchScoreboard, fetchSummary, fetchTeamStats, fetchRoster } from './services/espnService';
import { fetchAllHistory } from './services/historyService';
import { predict } from './engine/predictionEngine';
import { projectRoster, PLAYER_MODEL_VALIDATION } from './engine/playerProps';
import { buildReport, deliverReport, reportFilename, type GameReport } from './services/reportExport';
import type { HistGame, MarketLine, MatchInfo, PlayerInjury, Prediction, TeamSeasonStats } from './types';

async function gatherReport(m: MatchInfo, history: HistGame[], injuries: PlayerInjury[], injuriesOk: boolean): Promise<GameReport> {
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
  return { match: m, pred: predict(m, history, injuries, summary.leaders, injuriesOk), market: summary.market, injuries, injuriesOk, props };
}

const fmt = (n: number, d = 1) => n.toFixed(d);
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function MatchCard({ m, onClick }: { m: MatchInfo; onClick: () => void }) {
  const kickoff = new Date(m.date);
  return (
    <button onClick={onClick} className="match-card w-full text-left transition-all">
      <div className="match-card-top">
        <span>{kickoff.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
        <span className={m.completed ? 'match-status completed' : 'match-status'}>
          {m.completed ? 'FINAL' : (m.status || kickoff.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }))}
        </span>
      </div>
      <div className="match-teams">
        <div className="match-team">
          {m.away.logo && <img src={m.away.logo} alt="" loading="lazy" />}
          <div><b>{m.away.abbr}</b><small>{m.away.name}</small></div>
          {m.completed && <strong className="match-score">{m.awayScore}</strong>}
        </div>
        <div className="match-divider"><span>@</span></div>
        <div className="match-team">
          {m.home.logo && <img src={m.home.logo} alt="" loading="lazy" />}
          <div><b>{m.home.abbr}</b><small>{m.home.name}</small></div>
          {m.completed && <strong className="match-score">{m.homeScore}</strong>}
        </div>
      </div>
      <div className="match-card-bottom">
        <span>{m.venue || 'NBA · Temporada regular'}</span>
        <span>{m.neutralSite ? 'SEDE NEUTRAL' : 'ANÁLISIS DISPONIBLE'} →</span>
      </div>
    </button>
  );
}

function Analysis({ m, history, injuries, injuriesOk, onBack }: {
  m: MatchInfo; history: HistGame[]; injuries: PlayerInjury[]; injuriesOk: boolean; onBack: () => void;
}) {
  const [market, setMarket] = useState<MarketLine | null>(null);
  const [statsH, setStatsH] = useState<TeamSeasonStats | null>(null);
  const [statsA, setStatsA] = useState<TeamSeasonStats | null>(null);
  const [pred, setPred] = useState<Prediction | null>(null);
  const [playerProps, setPlayerProps] = useState<ReturnType<typeof projectRoster>>([]);
  const [playersLoading, setPlayersLoading] = useState(true);
  const [reportMsg, setReportMsg] = useState<string | null>(null);

  const downloadGameReport = async () => {
    if (!pred) return;
    try {
      const text = buildReport([{ match: m, pred, market, injuries, injuriesOk, props: playerProps }]);
      const how = await deliverReport(reportFilename(`${m.away.abbr}-${m.home.abbr}`), text);
      setReportMsg(how === 'clipboard' ? 'Reporte copiado al portapapeles.' : 'Reporte listo (.txt, ~1.5 KB).');
    } catch { setReportMsg('No se pudo generar el reporte.'); }
  };

  useEffect(() => {
    let alive = true;
    setPlayersLoading(true);
    (async () => {
      const [summary, sh, sa, rosterH, rosterA] = await Promise.all([
        fetchSummary(m.id).catch(() => ({ leaders: [], market: null })),
        fetchTeamStats(m.home.id).catch(() => null),
        fetchTeamStats(m.away.id).catch(() => null),
        fetchRoster(m.home.id).catch(() => []),
        fetchRoster(m.away.id).catch(() => []),
      ]);
      if (!alive) return;
      setMarket(summary.market);
      setStatsH(sh); setStatsA(sa);
      setPred(predict(m, history, injuries, summary.leaders, injuriesOk));
      const asOf = m.date.slice(0, 10);
      const homeProps = projectRoster(rosterH, m.home.abbr, m.away.abbr, !m.neutralSite, injuries, asOf);
      const awayProps = projectRoster(rosterA, m.away.abbr, m.home.abbr, false, injuries, asOf);
      setPlayerProps([...awayProps, ...homeProps].sort((a,b) => b.points - a.points));
      setPlayersLoading(false);
    })();
    return () => { alive = false; };
  }, [m, history, injuries, injuriesOk]);

  const teamInjuries = (abbr: string) => injuries.filter(i => i.teamAbbr === abbr && i.status !== 'ACTIVE');


  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button onClick={onBack} className="btn-ghost">← Partidos</button>
        <button onClick={downloadGameReport} disabled={!pred || playersLoading} className="btn-primary disabled:opacity-50">
          ⬇ Reporte IA (.txt)
        </button>
      </div>
      {reportMsg && <p className="text-sm text-slate-400">{reportMsg}</p>}
      <h2 className="text-xl font-bold">{m.away.name} @ {m.home.name}</h2>
      {!pred && <div className="card">Calculando predicción…</div>}
      {pred && (
        <>
          <div className="card">
            <div className="grid grid-cols-3 text-center">
              <div><div className="text-2xl font-bold">{fmt(pred.awayPoints)}</div><div>{m.away.abbr}</div><div className="text-slate-400">{pct(1 - pred.homeWinProb)}</div></div>
              <div><div className="text-slate-400 text-sm">Fair spread (local)</div><div className="text-xl font-mono">{pred.fairSpreadHome > 0 ? '+' : ''}{fmt(pred.fairSpreadHome)}</div>
                <div className="text-slate-400 text-sm mt-2">Fair total</div><div className="text-xl font-mono">{fmt(pred.fairTotal)}</div></div>
              <div><div className="text-2xl font-bold">{fmt(pred.homePoints)}</div><div>{m.home.abbr}</div><div className="text-slate-400">{pct(pred.homeWinProb)}</div></div>
            </div>
            {market && (market.spreadHome !== undefined || market.total !== undefined) && (
              <div className="text-center text-sm text-slate-400 mt-3">
                Mercado{market.provider ? ` (${market.provider})` : ''}: spread local {market.spreadHome !== undefined ? fmt(market.spreadHome) : '—'} · total {market.total !== undefined ? fmt(market.total) : '—'}
              </div>
            )}
          </div>

          <div className="card">
            <h3 className="font-semibold mb-2">Modelo</h3>
            <ul className="text-sm space-y-1 text-slate-300">
              <li>Elo: {m.home.abbr} {fmt(pred.eloHome, 0)} vs {m.away.abbr} {fmt(pred.eloAway, 0)} → margen Elo {fmt(pred.eloMargin)}</li>
              <li>Ridge ataque/defensa: {m.home.abbr} {fmt(pred.ridgeHomePoints)} pts, {m.away.abbr} {fmt(pred.ridgeAwayPoints)} pts</li>
              <li>Ritmo esperado: {fmt(pred.pace)} posesiones</li>
              <li>Descanso: {m.home.abbr} {pred.restHome ?? '—'} días · {m.away.abbr} {pred.restAway ?? '—'} días</li>
              <li>Ajuste por bajas: {m.home.abbr} {fmt(pred.injuryAdjHome)} · {m.away.abbr} {fmt(pred.injuryAdjAway)}</li>
            </ul>
          </div>

          {(statsH || statsA) && (
            <div className="card">
              <h3 className="font-semibold mb-2">Matchup de ritmo y eficiencia (temporada, ESPN)</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-slate-400"><th className="text-left">Equipo</th><th>Pts/partido</th><th>Ritmo</th><th>OffRtg aprox.</th><th>3P%</th><th>Reb</th><th>Ast</th></tr></thead>
                <tbody>
                  {[[m.away.abbr, statsA], [m.home.abbr, statsH]].map(([abbr, s]) => s ? (
                    <tr key={abbr as string} className="text-center">
                      <td className="text-left font-semibold">{abbr as string}</td>
                      <td>{fmt((s as TeamSeasonStats).avgPoints)}</td><td>{fmt((s as TeamSeasonStats).pace)}</td>
                      <td>{fmt((s as TeamSeasonStats).offRating)}</td><td>{fmt((s as TeamSeasonStats).threePointPct)}</td>
                      <td>{fmt((s as TeamSeasonStats).avgRebounds)}</td><td>{fmt((s as TeamSeasonStats).avgAssists)}</td>
                    </tr>) : null)}
                </tbody>
              </table>
              <p className="text-xs text-slate-500 mt-2">Ritmo y OffRtg derivados de FGA/FTA/ORB/TOV de ESPN (ESPN no publica posesiones ni split defensivo en este endpoint).</p>
            </div>
          )}

          <div className="card">
            <h3 className="font-semibold mb-2">Lesiones</h3>
            {!injuriesOk && <p className="text-warn text-sm">⚠ No se pudieron cargar las lesiones; no se asume plantel completo.</p>}
            {[m.away.abbr, m.home.abbr].map(abbr => (
              <div key={abbr} className="mb-2">
                <div className="font-semibold text-sm">{abbr}</div>
                {teamInjuries(abbr).length === 0
                  ? <div className="text-sm text-slate-400">Sin bajas reportadas.</div>
                  : teamInjuries(abbr).map(i => (
                    <div key={i.athleteId + i.name} className="text-sm text-slate-300">
                      {i.name} — <span className={i.status === 'OUT' ? 'text-bad' : 'text-warn'}>{i.rawStatus}</span>
                    </div>))}
              </div>
            ))}
          </div>

          <section className="card player-props-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">PLAYER PROJECTIONS</p>
                <h3 className="text-lg font-bold">Estadísticas individuales</h3>
              </div>
              <span className="model-chip">Modelo propio · NBA</span>
            </div>
            <div className="grid grid-cols-3 gap-2 my-3">
              <div className="stat-tile"><strong>PTS</strong><span>puntos</span></div>
              <div className="stat-tile"><strong>REB</strong><span>rebotes</span></div>
              <div className="stat-tile"><strong>AST</strong><span>asistencias</span></div>
            </div>
            {playersLoading ? <p className="text-sm text-slate-400">Cargando rosters y modelo de jugadores…</p> :
              playerProps.length === 0 ? <p className="text-sm text-slate-400">No hay suficientes datos históricos recientes para los jugadores disponibles en este partido.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm props-table">
                  <thead><tr><th className="text-left">Jugador</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>15+ PTS</th><th>5+ REB</th><th>5+ AST</th></tr></thead>
                  <tbody>{playerProps.map(p => (
                    <tr key={p.id}>
                      <td className="text-left"><span className="font-semibold">{p.name}</span><small>{p.team} · {p.position} · {p.sample} juegos previos</small>
                        {p.status !== 'Sin reporte' && <small className="text-warn">{p.status}</small>}</td>
                      <td>{fmt(p.minutes)}</td><td className="projection-value">{fmt(p.points)}</td><td>{fmt(p.rebounds)}</td><td>{fmt(p.assists)}</td>
                      <td>{pct(p.p15Points)}</td><td>{pct(p.p5Rebounds)}</td><td>{pct(p.p5Assists)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <p className="disclaimer">Las probabilidades son estimaciones derivadas del error histórico del modelo. No están calibradas contra cuotas ni líneas de apuestas. Jugadores sin historial reciente suficiente se excluyen. Lesiones se aplican como ajuste de disponibilidad.</p>
            <div className="validation-panel">
              <p className="eyebrow">HOLDOUT · TEMPORADA 2025-26</p>
              <h4>Precisión histórica por posición (MAE)</h4>
              <div className="validation-grid">
                {(['G','F','C'] as const).map(pos => <div key={pos}>
                  <b>{pos}</b>
                  <span>PTS {PLAYER_MODEL_VALIDATION[pos].points.mae.toFixed(2)}</span>
                  <span>REB {PLAYER_MODEL_VALIDATION[pos].rebounds.mae.toFixed(2)}</span>
                  <span>AST {PLAYER_MODEL_VALIDATION[pos].assists.mae.toFixed(2)}</span>
                </div>)}
              </div>
              <p className="disclaimer">MAE = error absoluto medio, menor es mejor. Prueba temporal de 26,357 actuaciones con minutos jugados; no es una validación de rentabilidad.</p>
            </div>
          </section>

          {pred.notes.length > 0 && (
            <div className="card">
              <h3 className="font-semibold mb-2">Notas</h3>
              <ul className="text-sm text-slate-300 space-y-1">{pred.notes.map((n, i) => <li key={i}>· {n}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function App() {
  const [matches, setMatches] = useState<MatchInfo[]>([]);
  const [history, setHistory] = useState<HistGame[]>([]);
  const [injuries, setInjuries] = useState<PlayerInjury[]>([]);
  const [injuriesOk, setInjuriesOk] = useState(true);
  const [selected, setSelected] = useState<MatchInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);

  const downloadDayReport = async () => {
    setExporting(true); setReportMsg(null);
    try {
      const games = await Promise.all(matches.map(m => gatherReport(m, history, injuries, injuriesOk)));
      const how = await deliverReport(reportFilename('dia'), buildReport(games));
      setReportMsg(how === 'clipboard' ? 'Reporte del día copiado al portapapeles.' : `Reporte de ${games.length} partidos listo (.txt).`);
    } catch { setReportMsg('No se pudo generar el reporte del día.'); }
    finally { setExporting(false); }
  };

  useEffect(() => {
    (async () => {
      try {
        const tomorrow = new Date(Date.now() + 86400000);
        const ymd = tomorrow.toISOString().slice(0, 10).replace(/-/g, '');
        const [today, next, hist, inj] = await Promise.all([
          fetchScoreboard(), fetchScoreboard(ymd).catch(() => []),
          fetchAllHistory(),
          fetchInjuries().then(v => ({ v, ok: true })).catch(() => ({ v: [] as PlayerInjury[], ok: false })),
        ]);
        const byId = new Map([...today, ...next].map(m => [m.id, m]));
        setMatches([...byId.values()].sort((a, b) => a.date.localeCompare(b.date)));
        setHistory(hist.games); setInjuries(inj.v); setInjuriesOk(inj.ok);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error cargando datos');
      } finally { setLoading(false); }
    })();
  }, []);

  return (
    <div className="min-h-full max-w-4xl mx-auto p-4">
      <header className="app-header">
        <div className="brand-lockup"><div className="brand-icon">CQ</div><div><p className="eyebrow">BASKETBALL ANALYTICS</p><h1>CourtQuant <span>NBA</span></h1></div></div>
        <div className="header-status"><span className="live-dot"></span> DATA ENGINE ONLINE</div>
        <p className="header-copy">Modelos de equipo y jugador · Elo + Ridge + Player Props</p>
      </header>
      {loading && <div className="card">Cargando partidos e histórico…</div>}
      {error && <div className="card text-bad">⚠ {error}</div>}
      {!loading && !selected && (
        <div className="space-y-3">
          {matches.length > 0 && (
            <button onClick={downloadDayReport} disabled={exporting} className="btn-primary w-full disabled:opacity-50">
              {exporting ? 'Generando reporte…' : '⬇ Reporte IA de todos los partidos (.txt)'}
            </button>
          )}
          {reportMsg && <p className="text-sm text-slate-400">{reportMsg}</p>}
          {matches.length === 0 && <div className="card">Sin partidos hoy/mañana según ESPN.</div>}
          {matches.map(m => <MatchCard key={m.id} m={m} onClick={() => setSelected(m)} />)}
        </div>
      )}
      {selected && (
        <Analysis m={selected} history={history} injuries={injuries} injuriesOk={injuriesOk} onBack={() => setSelected(null)} />
      )}
    </div>
  );
}
