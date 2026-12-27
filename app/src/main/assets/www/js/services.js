/*
 * CourtQuant NBA — Data Services, LocalStorage Caching, Graceful Fallback & CQNBA2 Ultra-Compact AI Report Exporter
 * Respects sandboxed network rules: attempts live ESPN only if host permits, otherwise falls back cleanly to CQ_DATA verified snapshot.
 */
window.CQ_SERVICES = (function () {
  const { TEAM_META } = window.CQ_DATA;

  const ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
  const HISTORY_CSV_URL = 'https://bcdanl.github.io/data/nba_games.csv';

  const ABBR_ALIAS = { NY: 'NYK', GS: 'GSW', NO: 'NOP', SA: 'SAS', UT: 'UTA', UTAH: 'UTA', WSH: 'WAS', PHO: 'PHX' };
  const normAbbr = a => ABBR_ALIAS[String(a || '').toUpperCase()] || String(a || '').toUpperCase();

  const TEAM_ABBR_BY_ID = {};
  for (const [abbr, info] of Object.entries(TEAM_META)) TEAM_ABBR_BY_ID[info.id] = abbr;

  function cacheGet(key, ttlMs) {
    try {
      const raw = localStorage.getItem(`cq_cache_${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.ts < ttlMs) return parsed.value;
    } catch { /* ignore */ }
    return null;
  }

  function cacheSet(key, value) {
    try {
      localStorage.setItem(`cq_cache_${key}`, JSON.stringify({ ts: Date.now(), value }));
    } catch { /* quota full, ignore */ }
  }

  function clearAllCache() {
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('cq_cache_')) localStorage.removeItem(k);
      });
    } catch { /* ignore */ }
  }

  async function safeFetchJson(url, timeoutMs = 4500) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function athleteIdFromLinks(athlete) {
    if (athlete?.id) return String(athlete.id);
    for (const l of athlete?.links || []) {
      const m = String(l?.href || '').match(/\/id\/(\d+)\//) || String(l?.href || '').match(/a:(\d+)/);
      if (m) return m[1];
    }
    const hs = String(athlete?.headshot?.href || '');
    const m = hs.match(/\/(\d+)\.png/);
    return m ? m[1] : '';
  }

  function mapStatus(raw) {
    const s = String(raw || '').toLowerCase();
    if (s.includes('out') || s.includes('injured reserve') || s.includes('suspension') || s.includes('suspended')) return 'OUT';
    if (s.includes('doubtful')) return 'DOUBTFUL';
    if (s.includes('questionable') || s.includes('day-to-day') || s.includes('probable')) return 'QUESTIONABLE';
    return 'ACTIVE';
  }

  function parseScoreboard(data) {
    const out = [];
    for (const ev of data?.events || []) {
      const comp = ev?.competitions?.[0];
      if (!comp) continue;
      const home = comp.competitors?.find(c => c.homeAway === 'home');
      const away = comp.competitors?.find(c => c.homeAway === 'away');
      if (!home || !away) continue;
      const odds = comp.odds?.[0];
      out.push({
        id: String(ev.id),
        date: ev.date,
        name: ev.name,
        status: ev.status?.type?.shortDetail || ev.status?.type?.description || '',
        completed: !!ev.status?.type?.completed,
        neutralSite: !!comp.neutralSite,
        venue: comp.venue?.fullName || 'NBA Arena',
        home: { id: String(home.team.id), abbr: normAbbr(home.team.abbreviation), name: home.team.displayName, logo: home.team.logo },
        away: { id: String(away.team.id), abbr: normAbbr(away.team.abbreviation), name: away.team.displayName, logo: away.team.logo },
        homeScore: home.score !== undefined && home.score !== '' ? Number(home.score) : undefined,
        awayScore: away.score !== undefined && away.score !== '' ? Number(away.score) : undefined,
        market: odds ? {
          spreadHome: odds.spread !== undefined ? Number(odds.spread) : undefined,
          total: odds.overUnder !== undefined ? Number(odds.overUnder) : undefined,
          provider: odds.provider?.name
        } : null
      });
    }
    return out;
  }

  function parseInjuries(raw) {
    const out = [];
    for (const t of raw?.injuries || []) {
      const abbr = normAbbr(t.team?.abbreviation || TEAM_ABBR_BY_ID[String(t.id)] || '');
      for (const i of t.injuries || []) {
        out.push({
          athleteId: athleteIdFromLinks(i.athlete),
          name: i.athlete?.displayName || '',
          teamAbbr: abbr,
          status: mapStatus(i.status),
          rawStatus: i.status || '',
          comment: i.shortComment
        });
      }
    }
    return out;
  }

  function parseHistoryCsv(text) {
    const lines = text.trim().split('\n');
    const head = lines[0].split(',');
    const col = n => head.indexOf(n);
    const c = {
      season: col('season'), team: col('team_abbreviation'), opp: col('opponent_abbreviation'),
      date: col('game_date'), home: col('is_home'), neutral: col('is_neutral_site'),
      pts: col('pts'), oppPts: col('opponent_points'), gameId: col('game_id'),
      fga: col('fga'), fta: col('fta'), oreb: col('oreb'), tov: col('tov')
    };
    const seen = new Set();
    const games = [];
    const possByKey = new Map();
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
        date: r[c.date], season: r[c.season], home: normAbbr(r[c.team]), away: normAbbr(r[c.opp]),
        homeScore: Number(r[c.pts]), awayScore: Number(r[c.oppPts]), neutral,
        homePoss: possByKey.get(`${r[c.gameId]}|${r[c.team]}`),
        awayPoss: possByKey.get(`${r[c.gameId]}|${r[c.opp]}`)
      });
    }
    return games.filter(g => Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore));
  }

  async function loadInitialWorkspace(forceRefresh = false) {
    if (forceRefresh) clearAllCache();

    try {
      const cachedSlate = !forceRefresh && cacheGet('slate', 1000 * 60 * 15);
      let liveSlate = cachedSlate;
      if (!liveSlate) {
        const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
        const [sbToday, sbNext] = await Promise.all([
          safeFetchJson(`${ESPN_BASE}/scoreboard?limit=50`),
          safeFetchJson(`${ESPN_BASE}/scoreboard?dates=${tomorrow}&limit=50`).catch(() => ({ events: [] }))
        ]);
        const merged = [...parseScoreboard(sbToday), ...parseScoreboard(sbNext)];
        const byId = new Map(merged.map(m => [m.id, m]));
        liveSlate = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date));
        if (liveSlate.length > 0) cacheSet('slate', liveSlate);
      }

      if (!liveSlate || liveSlate.length === 0) {
        return {
          mode: 'live',
          modeReason: 'ESPN disponible: no hay partidos programados hoy/mañana',
          matches: [],
          history: [],
          injuries: [],
          injuriesOk: false
        };
      }

      let injuries = !forceRefresh && cacheGet('injuries', 1000 * 60 * 30);
      let injuriesOk = true;
      if (!injuries) {
        try {
          const rawInj = await safeFetchJson(`${ESPN_BASE}/injuries`);
          injuries = parseInjuries(rawInj);
          cacheSet('injuries', injuries);
        } catch {
          injuries = [];
          injuriesOk = false;
        }
      }

      let history = !forceRefresh && cacheGet('history_csv', 1000 * 60 * 60 * 12);
      if (!history) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 5000);
          const res = await fetch(HISTORY_CSV_URL, { signal: ctrl.signal });
          clearTimeout(t);
          if (res.ok) {
            history = parseHistoryCsv(await res.text());
            cacheSet('history_csv', history);
          } else {
            history = [];
          }
        } catch {
          history = [];
        }
      }

      return {
        mode: 'live',
        modeReason: 'ESPN API EN VIVO',
        matches: liveSlate,
        history,
        injuries,
        injuriesOk
      };
    } catch {
      // Sandbox CSP / Offline clean fallback
      return {
        mode: 'offline',
        modeReason: 'Sin conexión con ESPN: no se muestran partidos ni lesiones ficticios',
        matches: [],
        history: [],
        injuries: [],
        injuriesOk: false
      };
    }
  }

  async function loadMatchExtras(match, mode) {
    if (mode !== 'live') {
      return { leaders: [], market: match.market || null, rosterHome: null, rosterAway: null };
    }
    try {
      const [sumRaw, rH, rA] = await Promise.all([
        safeFetchJson(`${ESPN_BASE}/summary?event=${match.id}`).catch(() => null),
        safeFetchJson(`${ESPN_BASE}/teams/${match.home.id}/roster?limit=100`).catch(() => null),
        safeFetchJson(`${ESPN_BASE}/teams/${match.away.id}/roster?limit=100`).catch(() => null)
      ]);
      const pc = sumRaw?.pickcenter?.[0];
      const market = pc ? {
        spreadHome: pc.spread !== undefined ? Number(pc.spread) : undefined,
        total: pc.overUnder !== undefined ? Number(pc.overUnder) : undefined,
        provider: pc.provider?.name
      } : (match.market || null);

      const mapRoster = raw => (raw?.athletes || []).map(a => ({
        id: String(a.id),
        name: a.displayName,
        position: a.position?.abbreviation || 'F'
      }));

      return {
        leaders: [],
        market,
        rosterHome: rH ? mapRoster(rH) : null,
        rosterAway: rA ? mapRoster(rA) : null
      };
    } catch {
      return { leaders: [], market: match.market || null, rosterHome: null, rosterAway: null };
    }
  }

  // --- ULTRACOMPACT AI REPORT EXPORTER (CQNBA2 — backward-compatible evolution of CQNBA1) ---
  const r1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const pct = n => String(Math.round(n * 100));
  const shortName = name => {
    const parts = String(name || '').trim().split(/\s+/);
    return parts.length < 2 ? name : `${parts[0][0]}.${parts.slice(1).join('')}`;
  };
  const statusCode = s => s === 'OUT' ? 'O' : s === 'DOUBTFUL' ? 'D' : s === 'QUESTIONABLE' ? 'Q' : '';

  function buildAiReport(bundles, generatedAt = new Date()) {
    const lines = [
      `CQNBA2 ${generatedAt.toISOString().slice(0, 10)}`,
      '#pred=pts visita-local;pH=%gana local(calibrada);ml=moneyline justo visita/local;fs/ft=spreadLocal/total justo;mkt=spreadLocal/total mercado;elo=local/visita;pace=pos;rest=días L/V;adj=pts bajas L/V',
      '#P eq jug pos min pts reb ast 3pm pra p15pts% p5reb% p5ast%;bajas O=out D=doubtful Q=questionable,OUT omitidos en P;props=MC/residual(experimental vs cuotas)'
    ];
    for (const g of bundles) {
      const { match: m, pred: p, market, injuries, injuriesOk, props } = g;
      const mkt = market && (market.spreadHome !== undefined || market.total !== undefined)
        ? `${market.spreadHome !== undefined ? r1(market.spreadHome) : '-'}/${market.total !== undefined ? r1(market.total) : '-'}`
        : '-';
      lines.push(
        `${m.away.abbr}@${m.home.abbr} ${m.date.slice(0, 16)}${m.neutralSite ? ' N' : ''} pred${r1(p.awayPoints)}-${r1(p.homePoints)} pH${pct(p.homeWinProb)} ml${p.fairMlAway}/${p.fairMlHome} marg${r1(p.margin)} tot${r1(p.total)} fs${r1(p.fairSpreadHome)} ft${r1(p.fairTotal)} mkt${mkt} elo${Math.round(p.eloHome)}/${Math.round(p.eloAway)} pace${Math.round(p.pace)} rest${p.restHome ?? '-'}/${p.restAway ?? '-'} adj${r1(p.injuryAdjHome)}/${r1(p.injuryAdjAway)}${injuriesOk ? '' : ' SIN-DATOS-LESIONES'}`
      );
      const bajas = [m.away.abbr, m.home.abbr].map(abbr => {
        const list = injuries
          .filter(i => i.teamAbbr === abbr && i.status !== 'ACTIVE')
          .map(i => `${shortName(i.name)}:${statusCode(i.status)}`);
        return list.length ? `${abbr} ${list.join(',')}` : '';
      }).filter(Boolean);
      if (bajas.length) lines.push(`bajas ${bajas.join(' | ')}`);

      for (const pr of props) {
        if (pr.statusKey === 'OUT' || pr.minutes < 1) continue;
        const code = statusCode(pr.statusKey);
        lines.push(
          `P ${pr.team} ${shortName(pr.name)}${code ? ':' + code : ''} ${pr.position} ${Math.round(pr.minutes)} ${r1(pr.points)} ${r1(pr.rebounds)} ${r1(pr.assists)} ${r1(pr.fg3m)} ${r1(pr.pra)} ${pct(pr.p15Points)} ${pct(pr.p5Rebounds)} ${pct(pr.p5Assists)}`
        );
      }
    }
    return lines.join('\n') + '\n';
  }

  async function deliverAiReport(filename, text) {
    // En la app Android, el WebView no descarga blobs: se delega al puente nativo.
    if (window.AndroidBridge) {
      window.AndroidBridge.exportReport(filename, text);
      return 'android';
    }
    try {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return 'download';
    } catch {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return 'clipboard';
      }
      throw new Error('No se pudo exportar el archivo');
    }
  }

  return {
    normAbbr,
    mapStatus,
    athleteIdFromLinks,
    loadInitialWorkspace,
    loadMatchExtras,
    buildAiReport,
    deliverAiReport
  };
})();