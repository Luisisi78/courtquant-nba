import { useEffect, useState } from 'react';
import { fetchInjuries, fetchScoreboard, fetchSummary, fetchTeamStats } from './services/espnService';
import { fetchAllHistory } from './services/historyService';
import { predict } from './engine/predictionEngine';
import { AVAILABILITY } from './engine/injuries';
import type { HistGame, LeaderLine, MarketLine, MatchInfo, PlayerInjury, Prediction, TeamSeasonStats } from './types';

const fmt = (n: number, d = 1) => n.toFixed(d);
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function MatchCard({ m, onClick }: { m: MatchInfo; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card w-full text-left hover:bg-bg-hover transition-colors">
      <div className="flex justify-between items-center">
        <div>
          <div className="font-semibold">{m.away.name} @ {m.home.name}</div>
          <div className="text-sm text-slate-400">
            {new Date(m.date).toLocaleString('es-MX', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
            {m.venue ? ` · ${m.venue}` : ''}{m.neutralSite ? ' · sede neutral' : ''}
          </div>
        </div>
        <div className="text-right">
          {m.completed
            ? <div className="font-mono">{m.awayScore} - {m.homeScore}</div>
            : <div className="text-accent text-sm">{m.status}</div>}
        </div>
      </div>
    </button>
  );
}

function Analysis({ m, history, injuries, injuriesOk, onBack }: {
  m: MatchInfo; history: HistGame[]; injuries: PlayerInjury[]; injuriesOk: boolean; onBack: () => void;
}) {
  const [leaders, setLeaders] = useState<LeaderLine[]>([]);
  const [market, setMarket] = useState<MarketLine | null>(null);
  const [statsH, setStatsH] = useState<TeamSeasonStats | null>(null);
  const [statsA, setStatsA] = useState<TeamSeasonStats | null>(null);
  const [pred, setPred] = useState<Prediction | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [summary, sh, sa] = await Promise.all([
        fetchSummary(m.id).catch(() => ({ leaders: [], market: null })),
        fetchTeamStats(m.home.id).catch(() => null),
        fetchTeamStats(m.away.id).catch(() => null),
      ]);
      if (!alive) return;
      setLeaders(summary.leaders); setMarket(summary.market);
      setStatsH(sh); setStatsA(sa);
      setPred(predict(m, history, injuries, summary.leaders, injuriesOk));
    })();
    return () => { alive = false; };
  }, [m, history, injuries, injuriesOk]);

  const teamInjuries = (abbr: string) => injuries.filter(i => i.teamAbbr === abbr && i.status !== 'ACTIVE');
  const proj = (l: LeaderLine) => {
    const inj = injuries.find(i => i.athleteId === l.athleteId);
    const avail = inj ? AVAILABILITY[inj.status] : 1;
    return { avail, inj, pts: l.pointsPerGame !== undefined ? l.pointsPerGame * avail : undefined };
  };

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="btn-ghost">← Partidos</button>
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

          {leaders.length > 0 && (
            <div className="card">
              <h3 className="font-semibold mb-2">Líderes y proyección básica</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-slate-400"><th className="text-left">Jugador</th><th>Equipo</th><th>Pts</th><th>Reb</th><th>Ast</th><th>Proy. pts</th></tr></thead>
                <tbody>
                  {leaders.map(l => { const p = proj(l); return (
                    <tr key={l.athleteId} className="text-center">
                      <td className="text-left">{l.name}{p.inj && p.avail < 1 ? ` (${p.inj.rawStatus})` : ''}</td>
                      <td>{l.teamAbbr}</td>
                      <td>{l.pointsPerGame !== undefined ? fmt(l.pointsPerGame) : '—'}</td>
                      <td>{l.reboundsPerGame !== undefined ? fmt(l.reboundsPerGame) : '—'}</td>
                      <td>{l.assistsPerGame !== undefined ? fmt(l.assistsPerGame) : '—'}</td>
                      <td>{p.pts !== undefined ? fmt(p.pts) : '—'}</td>
                    </tr>); })}
                </tbody>
              </table>
              <p className="text-xs text-slate-500 mt-2">Promedios de temporada de los líderes según ESPN, ponderados por disponibilidad (OUT 0%, Doubtful 25%, Questionable 75%). No es una proyección por matchup.</p>
            </div>
          )}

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
    <div className="min-h-full max-w-2xl mx-auto p-4">
      <header className="mb-4">
        <h1 className="text-2xl font-bold">🏀 CourtQuant NBA</h1>
        <p className="text-sm text-slate-400">Elo tipo 538 + ridge ataque/defensa + lesiones con peso. Backtest 2023-24..2025-26: MAE margen 11.15, total 15.04, acierto 66.7%. Sin promesa de ventaja contra el mercado.</p>
      </header>
      {loading && <div className="card">Cargando partidos e histórico…</div>}
      {error && <div className="card text-bad">⚠ {error}</div>}
      {!loading && !selected && (
        <div className="space-y-3">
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
