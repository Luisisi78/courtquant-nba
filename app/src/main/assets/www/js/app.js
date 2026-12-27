/*
 * CourtQuant NBA — Main Application Controller
 * Coordinates views (Cartelera, Monte Carlo Lab, Walk-Forward Audit), interactive states, LocalStorage preferences, and AI .txt exports.
 */
(function () {
  const M = window.CQ_MODELS;
  const S = window.CQ_SERVICES;
  const A = window.CQ_AUDIT;
  const D = window.CQ_DATA;

  const state = {
    view: 'slate',
    filter: 'all',
    posFilter: 'ALL',
    mode: 'sample',
    modeReason: '',
    matches: [],
    history: [],
    injuries: [],
    injuriesOk: true,
    bundlesById: new Map(),
    selectedMatchId: null,
    labPlayerId: null,
    labStat: 'points',
    labLine: 24.5,
    mcSeedSalt: 101
  };

  const fmt = (n, d = 1) => Number.isFinite(n) ? n.toFixed(d) : '—';
  const pct = (n, d = 1) => `${(n * 100).toFixed(d)}%`;

  function showToast(msg) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.innerHTML = `<span>${msg}</span><button type="button" class="btn-ghost" style="padding:3px 8px;min-height:26px;font-size:11px" id="toast-close">Cerrar</button>`;
    el.hidden = false;
    const btn = document.getElementById('toast-close');
    if (btn) btn.onclick = () => { el.hidden = true; };
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { el.hidden = true; }, 6500);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function ensureMatchBundle(match) {
    if (state.bundlesById.has(match.id)) return state.bundlesById.get(match.id);
    const extras = await S.loadMatchExtras(match, state.mode);
    const pred = M.predictGame(match, state.history, state.injuries, extras.leaders, state.injuriesOk);
    const props = M.projectMatchPlayers(match, pred, extras.rosterHome, extras.rosterAway, state.injuries);
    const bundle = {
      match,
      pred,
      market: extras.market,
      injuries: state.injuries,
      injuriesOk: state.injuriesOk,
      props
    };
    state.bundlesById.set(match.id, bundle);
    return bundle;
  }

  function switchView(nextView) {
    state.view = nextView;
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.view === nextView);
    });
    document.getElementById('view-slate').hidden = nextView !== 'slate';
    document.getElementById('view-lab').hidden = nextView !== 'lab';
    document.getElementById('view-audit').hidden = nextView !== 'audit';

    if (nextView === 'lab') renderLabView();
    if (nextView === 'audit') A.renderAuditView(document.getElementById('audit-content'));
  }

  function updateStatusPill() {
    const dot = document.getElementById('status-dot');
    const lbl = document.getElementById('status-label');
    dot.classList.toggle('is-fallback', state.mode !== 'live');
    lbl.textContent = state.mode === 'live' ? 'ESPN LIVE + ENGINE' : 'SNAPSHOT VERIFICADO';
    document.getElementById('kpi-games').textContent = String(state.matches.length);
    document.getElementById('kpi-games-sub').textContent = state.modeReason;
    document.getElementById('kpi-hist').textContent = state.history.length.toLocaleString('es-MX');
  }

  function filteredMatches() {
    if (state.filter === 'live') {
      const sub = state.matches.filter(m => !m.completed);
      return sub.length ? sub : state.matches;
    }
    if (state.filter === 'edges') {
      return [...state.matches].sort((a, b) => {
        const ba = state.bundlesById.get(a.id);
        const bb = state.bundlesById.get(b.id);
        const ea = ba?.market?.spreadHome !== undefined ? Math.abs(ba.pred.fairSpreadHome - ba.market.spreadHome) : 0;
        const eb = bb?.market?.spreadHome !== undefined ? Math.abs(bb.pred.fairSpreadHome - bb.market.spreadHome) : 0;
        return eb - ea;
      });
    }
    return state.matches;
  }

  function renderSlateList() {
    const listEl = document.getElementById('games-list');
    const items = filteredMatches();
    if (!items.length) {
      listEl.innerHTML = `<div class="panel">No hay partidos disponibles para este filtro.</div>`;
      return;
    }

    listEl.innerHTML = items.map(m => {
      const b = state.bundlesById.get(m.id);
      const p = b ? b.pred : null;
      const isSel = m.id === state.selectedMatchId;
      const favHome = p ? p.homeWinProb >= 0.5 : true;
      const spreadDiff = (b?.market?.spreadHome !== undefined && p)
        ? Math.abs(p.fairSpreadHome - b.market.spreadHome)
        : null;

      const awayLogo = m.away.logo ? `<img src="${escapeHtml(m.away.logo)}" alt="" loading="lazy" />` : escapeHtml(m.away.abbr);
      const homeLogo = m.home.logo ? `<img src="${escapeHtml(m.home.logo)}" alt="" loading="lazy" />` : escapeHtml(m.home.abbr);

      return `
        <button type="button" class="game-card ${isSel ? 'is-selected' : ''}" data-match-id="${escapeHtml(m.id)}">
          <div class="gc-top">
            <span>${escapeHtml(m.venue || 'NBA Regular Season')}</span>
            <span class="gc-badge ${m.completed ? 'is-final' : ''}">${escapeHtml(m.completed ? 'FINAL' : (m.status || 'PROGRAMADO'))}</span>
          </div>
          <div class="gc-matchup">
            <div class="gc-team-row">
              <div class="team-badge-mini">${awayLogo}</div>
              <div class="gc-team-name">
                <b>${escapeHtml(m.away.abbr)}</b>
                <small>${escapeHtml(m.away.name)}</small>
              </div>
              <span class="gc-prob ${!favHome ? 'is-fav' : ''}">${p ? pct(p.awayWinProb) : '—'}</span>
              <span class="gc-proj">${m.completed && m.awayScore !== undefined ? m.awayScore : (p ? fmt(p.awayPoints) : '—')}</span>
            </div>
            <div class="gc-team-row">
              <div class="team-badge-mini">${homeLogo}</div>
              <div class="gc-team-name">
                <b>${escapeHtml(m.home.abbr)}</b>
                <small>${escapeHtml(m.home.name)}</small>
              </div>
              <span class="gc-prob ${favHome ? 'is-fav' : ''}">${p ? pct(p.homeWinProb) : '—'}</span>
              <span class="gc-proj">${m.completed && m.homeScore !== undefined ? m.homeScore : (p ? fmt(p.homePoints) : '—')}</span>
            </div>
          </div>
          <div class="gc-foot">
            <span>Spread justo: <strong>${p ? (p.fairSpreadHome > 0 ? '+' : '') + fmt(p.fairSpreadHome) : '—'}</strong> · Tot: <strong>${p ? fmt(p.fairTotal) : '—'}</strong></span>
            ${spreadDiff !== null && spreadDiff >= 1.2 ? `<span class="edge-pill">Δ ${fmt(spreadDiff)} pts</span>` : `<span>Ritmo ${p ? fmt(p.pace, 0) : '—'}</span>`}
          </div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('.game-card').forEach(card => {
      card.addEventListener('click', () => {
        state.selectedMatchId = card.dataset.matchId;
        renderSlateList();
        renderMatchDetail();
      });
    });
  }

  async function renderMatchDetail() {
    const detailEl = document.getElementById('match-detail-panel');
    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    if (!match) {
      detailEl.innerHTML = `<div class="panel">Selecciona un partido para inspeccionar las proyecciones.</div>`;
      return;
    }
    state.selectedMatchId = match.id;
    const bundle = await ensureMatchBundle(match);
    const { pred: p, market, props } = bundle;

    const teamInj = abbr => state.injuries.filter(i => i.teamAbbr === abbr && i.status !== 'ACTIVE');
    const metaH = D.TEAM_META[match.home.abbr] || { pace: 99.5, ortg: 114.5, drtg: 114.5 };
    const metaA = D.TEAM_META[match.away.abbr] || { pace: 99.5, ortg: 114.5, drtg: 114.5 };

    detailEl.innerHTML = `
      <div class="match-hero">
        <div class="mh-header">
          <div>
            <span class="tag-chip tag-cal">PROBABILIDAD CALIBRADA WALK-FORWARD</span>
            <span class="p-sub" style="margin-left:8px">Corte pre-partido: ${escapeHtml(p.asOf)} (${p.priorGamesCount.toLocaleString('es-MX')} juegos previos)</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn-ghost" id="btn-open-in-lab">Abrir en Monte Carlo Lab →</button>
            <button type="button" class="btn-action" id="btn-export-single">
              <span class="btn-line" aria-hidden="true"></span>
              <span>⬇ Reporte IA (.txt)</span>
            </button>
          </div>
        </div>

        <div class="mh-grid">
          <div class="mh-side">
            <div class="mh-team-head">
              <span class="mh-abbr">${escapeHtml(match.away.abbr)}</span>
              <span class="p-sub">${escapeHtml(match.away.name)}</span>
            </div>
            <div class="mh-score-proj">${fmt(p.awayPoints)}</div>
            <div class="mh-win-prob">${pct(p.awayWinProb)} · ML Justo ${p.fairMlAway}</div>
          </div>

          <div class="mh-center">
            <div class="mh-fair-row"><span>Fair Spread (${escapeHtml(match.home.abbr)})</span><strong>${p.fairSpreadHome > 0 ? '+' : ''}${fmt(p.fairSpreadHome)}</strong></div>
            <div class="mh-fair-row"><span>Fair Total</span><strong>${fmt(p.fairTotal)}</strong></div>
            <div class="mh-fair-row"><span>IC 80% Total</span><strong>${fmt(p.fairTotal - 1.28 * p.totalStd, 0)}–${fmt(p.fairTotal + 1.28 * p.totalStd, 0)}</strong></div>
            ${market && (market.spreadHome !== undefined || market.total !== undefined) ? `
              <div class="mh-fair-row">
                <span>Línea (${escapeHtml(market.provider || 'Mkt')})</span>
                <strong style="color:var(--accent)">${market.spreadHome !== undefined ? (market.spreadHome > 0 ? '+' : '') + fmt(market.spreadHome) : '—'} / ${market.total !== undefined ? fmt(market.total) : '—'}</strong>
              </div>
            ` : ''}
          </div>

          <div class="mh-side is-home">
            <div class="mh-team-head">
              <span class="mh-abbr">${escapeHtml(match.home.abbr)}</span>
              <span class="p-sub">${escapeHtml(match.home.name)}</span>
            </div>
            <div class="mh-score-proj">${fmt(p.homePoints)}</div>
            <div class="mh-win-prob">${pct(p.homeWinProb)} · ML Justo ${p.fairMlHome}</div>
          </div>
        </div>

        <div class="prob-bar-wrap">
          <div class="prob-bar-labels">
            <span>${escapeHtml(match.away.abbr)} ${pct(p.awayWinProb)}</span>
            <span>Distribución de victoria esperada</span>
            <span>${escapeHtml(match.home.abbr)} ${pct(p.homeWinProb)}</span>
          </div>
          <div class="prob-track">
            <div class="prob-fill-away" style="width:${(p.awayWinProb * 100).toFixed(1)}%"></div>
            <div class="prob-fill-home" style="width:${(p.homeWinProb * 100).toFixed(1)}%"></div>
          </div>
        </div>
      </div>

      <div class="decomp-grid">
        <div class="panel">
          <div class="panel-head">
            <div>
              <span class="tag-chip">DESCOMPOSICIÓN DEL ENSAMBLE</span>
              <h3 class="panel-title">Factores cuantitativos del partido</h3>
            </div>
          </div>
          <ul class="factor-list">
            <li><span>Elo Pre-Partido (${escapeHtml(match.home.abbr)} vs ${escapeHtml(match.away.abbr)})</span><strong>${fmt(p.eloHome, 0)} vs ${fmt(p.eloAway, 0)} (${p.eloMargin > 0 ? '+' : ''}${fmt(p.eloMargin)} pts)</strong></li>
            <li><span>Ridge Ataque/Defensa (t½=180d)</span><strong>${escapeHtml(match.home.abbr)} ${fmt(p.ridgeHomePoints)} · ${escapeHtml(match.away.abbr)} ${fmt(p.ridgeAwayPoints)}</strong></li>
            <li><span>Ritmo Esperado / OffRtg Base</span><strong>${fmt(p.pace)} pos · ${fmt(metaH.ortg)} / ${fmt(metaA.ortg)}</strong></li>
            <li><span>Descanso Previo (Días)</span><strong>${escapeHtml(match.home.abbr)}: ${p.restHome ?? '—'}d · ${escapeHtml(match.away.abbr)}: ${p.restAway ?? '—'}d</strong></li>
            <li><span>Impacto Neto de Bajas / Altitud</span><strong>${p.injuryAdjHome > 0 ? '+' : ''}${fmt(p.injuryAdjHome)} / ${p.injuryAdjAway > 0 ? '+' : ''}${fmt(p.injuryAdjAway)} · Alt +${fmt(p.altitudeAdj)}</strong></li>
          </ul>
        </div>

        <div class="panel">
          <div class="panel-head">
            <div>
              <span class="tag-chip">DISPONIBILIDAD Y CONTEXTO</span>
              <h3 class="panel-title">Reporte de lesiones y notas del motor</h3>
            </div>
          </div>
          <div class="injury-columns">
            ${[match.away.abbr, match.home.abbr].map(abbr => {
              const list = teamInj(abbr);
              return `
                <div>
                  <strong style="font-size:13px">${escapeHtml(abbr)}</strong>
                  ${list.length === 0
                    ? `<div class="inj-item"><span class="p-sub">Sin bajas reportadas</span></div>`
                    : list.map(i => `
                      <div class="inj-item">
                        <span>${escapeHtml(i.name)}</span>
                        <span class="inj-badge inj-${escapeHtml(i.status)}">${escapeHtml(i.status)}</span>
                      </div>
                    `).join('')}
                </div>
              `;
            }).join('')}
          </div>
          ${p.notes.length ? `
            <div class="disclaimer-box" style="margin-top:12px">
              ${p.notes.slice(0, 4).map(n => `<div>· ${escapeHtml(n)}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      </div>

      <div class="panel mt-block">
        <div class="panel-head">
          <div>
            <span class="tag-chip tag-exp">MODELO JERÁRQUICO DE JUGADORES · EXPERIMENTAL VS CUOTAS</span>
            <h3 class="panel-title">Proyecciones Individuales (Haz clic en un jugador para simular Monte Carlo)</h3>
          </div>
        </div>
        <div class="table-scroll">
          <table class="quant-table">
            <thead>
              <tr>
                <th>Jugador</th>
                <th>MIN</th>
                <th>PTS</th>
                <th>REB</th>
                <th>AST</th>
                <th>3PM</th>
                <th>PRA</th>
                <th>15+ PTS</th>
                <th>5+ REB</th>
                <th>5+ AST</th>
              </tr>
            </thead>
            <tbody>
              ${props.filter(pr => pr.minutes >= 4).map(pr => `
                <tr class="is-clickable" data-player-jump="${escapeHtml(pr.id)}">
                  <td>
                    <span class="p-name">${escapeHtml(pr.name)}</span>
                    <span class="p-sub">${escapeHtml(pr.team)} · ${escapeHtml(pr.position)} · USG ${(pr.usage * 100).toFixed(0)}%${pr.statusKey !== 'ACTIVE' ? ` · ${escapeHtml(pr.statusKey)}` : ''}</span>
                  </td>
                  <td>${fmt(pr.minutes)}</td>
                  <td class="hl-stat">${fmt(pr.points)}</td>
                  <td>${fmt(pr.rebounds)}</td>
                  <td>${fmt(pr.assists)}</td>
                  <td>${fmt(pr.fg3m)}</td>
                  <td class="hl-stat">${fmt(pr.pra)}</td>
                  <td>${pct(pr.p15Points, 0)}</td>
                  <td>${pct(pr.p5Rebounds, 0)}</td>
                  <td>${pct(pr.p5Assists, 0)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="disclaimer-box">
          <strong>Nota metodológica:</strong> Primero se estima el volumen de minutos y la redistribución por bajas del mismo equipo; luego las tasas multi-ventana (L5, L10, temporada) ajustadas por ritmo esperado y defensa rival por posición (G/F/C). Las probabilidades Over son aproximaciones residuales/Monte Carlo, no calibradas contra cuotas de casas de apuestas.
        </div>
      </div>
    `;

    document.getElementById('btn-export-single')?.addEventListener('click', async () => {
      const txt = S.buildAiReport([bundle]);
      const how = await S.deliverAiReport(`courtquant-${match.away.abbr}-${match.home.abbr}.txt`, txt);
      if (how === 'android') return;
      showToast(how === 'clipboard'
        ? `Reporte IA (${match.away.abbr}@${match.home.abbr}) copiado al portapapeles.`
        : `Reporte IA descargado: courtquant-${match.away.abbr}-${match.home.abbr}.txt (~${Math.round(txt.length / 4)} tokens).`);
    });

    document.getElementById('btn-open-in-lab')?.addEventListener('click', () => {
      switchView('lab');
    });

    detailEl.querySelectorAll('[data-player-jump]').forEach(row => {
      row.addEventListener('click', () => {
        state.labPlayerId = row.dataset.playerJump;
        const pObj = props.find(x => x.id === state.labPlayerId);
        if (pObj) state.labLine = Math.floor(pObj.points) + 0.5;
        state.labStat = 'points';
        switchView('lab');
      });
    });
  }

  // --- VIEW 2: MONTE CARLO LAB ---
  function renderHistogramSvg(summary, line) {
    const w = 560, h = 210, padL = 24, padR = 16, padT = 18, padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxC = Math.max(1, ...summary.bins.map(b => b.count));
    const barW = plotW / summary.bins.length;

    const minLo = summary.bins[0].lo;
    const maxHi = summary.bins[summary.bins.length - 1].hi;
    const lineX = padL + ((line - minLo) / Math.max(0.01, maxHi - minLo)) * plotW;

    const bars = summary.bins.map((b, i) => {
      const bh = (b.count / maxC) * plotH;
      const bx = padL + i * barW + 2;
      const by = padT + (plotH - bh);
      const isOver = b.mid > line;
      return `
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${Math.max(3, barW - 4).toFixed(1)}" height="${bh.toFixed(1)}"
              rx="3" fill="${isOver ? '#22d3ee' : '#334155'}" opacity="${isOver ? '0.88' : '0.72'}">
          <title>${b.lo.toFixed(1)}–${b.hi.toFixed(1)}: ${b.count} iteraciones</title>
        </rect>
      `;
    }).join('');

    const clampedLineX = Math.max(padL, Math.min(w - padR, lineX));

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="210" role="img" aria-label="Histograma de densidad Monte Carlo de 2,500 iteraciones">
        ${bars}
        <line x1="${clampedLineX.toFixed(1)}" y1="${padT - 6}" x2="${clampedLineX.toFixed(1)}" y2="${h - padB}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="4 3" />
        <text x="${Math.min(w - 115, Math.max(padL + 4, clampedLineX + 6)).toFixed(1)}" y="${padT + 10}" fill="#fcd34d" font-family="JetBrains Mono" font-size="11" font-weight="700">Línea ${line.toFixed(1)}</text>
        <text x="${padL}" y="${h - 8}" fill="#8ea0b8" font-family="JetBrains Mono" font-size="10">P10: ${summary.p10.toFixed(1)}</text>
        <text x="${(w / 2 - 36).toFixed(1)}" y="${h - 8}" fill="#eef4fc" font-family="JetBrains Mono" font-size="10">Mediana: ${summary.median.toFixed(1)}</text>
        <text x="${w - padR - 64}" y="${h - 8}" fill="#8ea0b8" font-family="JetBrains Mono" font-size="10">P90: ${summary.p90.toFixed(1)}</text>
      </svg>
    `;
  }

  async function renderLabView() {
    const matchSel = document.getElementById('lab-match-select');
    matchSel.innerHTML = state.matches.map(m =>
      `<option value="${escapeHtml(m.id)}" ${m.id === state.selectedMatchId ? 'selected' : ''}>${escapeHtml(m.away.abbr)} @ ${escapeHtml(m.home.abbr)} — ${escapeHtml(m.venue || '')}</option>`
    ).join('');

    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    if (!match) return;
    const bundle = await ensureMatchBundle(match);
    const activeProps = bundle.props.filter(p => p.minutes > 2);

    if (!state.labPlayerId || !activeProps.some(p => p.id === state.labPlayerId)) {
      state.labPlayerId = activeProps[0]?.id || null;
      if (activeProps[0]) state.labLine = Math.floor(activeProps[0][state.labStat] ?? 20) + 0.5;
    }

    const playerSel = document.getElementById('lab-player-select');
    playerSel.innerHTML = activeProps.map(p =>
      `<option value="${escapeHtml(p.id)}" ${p.id === state.labPlayerId ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.team)} · ${escapeHtml(p.position)})</option>`
    ).join('');

    document.getElementById('lab-stat-select').value = state.labStat;
    document.getElementById('lab-line-input').value = state.labLine.toFixed(1);

    updateMonteCarloOutput(bundle);
    renderCorrelationMatrix(bundle);
    renderFullPropsTable(bundle);
  }

  function updateMonteCarloOutput(bundle) {
    const outEl = document.getElementById('lab-distribution-output');
    const player = bundle.props.find(p => p.id === state.labPlayerId) || bundle.props[0];
    if (!player) {
      outEl.innerHTML = `<p class="p-sub">Sin jugadores activos disponibles.</p>`;
      return;
    }
    const sim = M.simulatePlayerMonteCarlo(player, 2500, state.mcSeedSalt);
    if (!sim) {
      outEl.innerHTML = `<p class="p-sub">Jugador marcado como OUT (0.0 minutos proyectados).</p>`;
      return;
    }
    const arr = sim.samples[state.labStat] || sim.samples.points;
    const sum = M.summarizeDistribution(arr, state.labLine);

    outEl.innerHTML = `
      <div class="mc-summary-cards">
        <div class="mc-mini">
          <span>Media Proyectada</span>
          <strong>${fmt(sum.mean, 1)}</strong>
        </div>
        <div class="mc-mini">
          <span>P(Over ${state.labLine.toFixed(1)})</span>
          <strong class="accent">${pct(sum.pOver, 1)}</strong>
          <span>Cuota justa: ${sum.fairOverOdds}</span>
        </div>
        <div class="mc-mini">
          <span>P(Under ${state.labLine.toFixed(1)})</span>
          <strong>${pct(sum.pUnder, 1)}</strong>
          <span>Cuota justa: ${sum.fairUnderOdds}</span>
        </div>
        <div class="mc-mini">
          <span>Intervalo 80% (P10–P90)</span>
          <strong>${fmt(sum.p10, 0)} – ${fmt(sum.p90, 0)}</strong>
          <span>IQR: ${fmt(sum.p25, 0)}–${fmt(sum.p75, 0)}</span>
        </div>
      </div>
      <div class="hist-svg-wrap">
        ${renderHistogramSvg(sum, state.labLine)}
      </div>
    `;
  }

  function renderCorrelationMatrix(bundle) {
    const el = document.getElementById('lab-correlation-output');
    const labels = ['MIN', 'PTS', 'REB', 'AST', '3PM', 'TOV'];
    const indices = [0, 1, 2, 3, 4, 7];
    const C = D.CORR_MATRIX;
    const player = bundle.props.find(p => p.id === state.labPlayerId) || bundle.props[0];

    el.innerHTML = `
      <p class="p-sub" style="margin:0 0 8px 0">
        Correlaciones residuales intra-jugador (<code>fact_player_game</code>) utilizadas en Cholesky para preservar la varianza real de combos PRA/PR/PA/RA:
      </p>
      <table class="corr-matrix">
        <thead>
          <tr><th>×</th>${labels.map(l => `<th>${l}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${indices.map((rIdx, i) => `
            <tr>
              <th>${labels[i]}</th>
              ${indices.map(cIdx => {
                const v = C[rIdx][cIdx];
                const bg = v === 1 ? 'rgba(34,211,238,0.22)' : v > 0.35 ? 'rgba(34,211,238,0.11)' : v < 0 ? 'rgba(244,63,94,0.12)' : 'transparent';
                return `<td style="background:${bg}">${v.toFixed(2)}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${player ? `
        <div class="disclaimer-box" style="margin-top:12px">
          <strong>Combos correlacionados (${escapeHtml(player.name)}):</strong><br/>
          PRA: <strong>${fmt(player.pra)}</strong> (σ=${fmt(player.stds.pra)}) ·
          PR: <strong>${fmt(player.pr)}</strong> (σ=${fmt(player.stds.pr)}) ·
          PA: <strong>${fmt(player.pa)}</strong> (σ=${fmt(player.stds.pa)}) ·
          RA: <strong>${fmt(player.ra)}</strong> (σ=${fmt(player.stds.ra)})
        </div>
      ` : ''}
    `;
  }

  function renderFullPropsTable(bundle) {
    const el = document.getElementById('lab-full-props-table');
    const rows = bundle.props.filter(p => state.posFilter === 'ALL' || p.position === state.posFilter);
    el.innerHTML = `
      <table class="quant-table">
        <thead>
          <tr>
            <th>Jugador</th>
            <th>MIN</th>
            <th>PTS</th>
            <th>REB</th>
            <th>AST</th>
            <th>3PM</th>
            <th>STL</th>
            <th>BLK</th>
            <th>TOV</th>
            <th>PR</th>
            <th>PA</th>
            <th>RA</th>
            <th>PRA</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(p => `
            <tr class="is-clickable" data-lab-pick="${escapeHtml(p.id)}">
              <td>
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-sub">${escapeHtml(p.team)} · ${escapeHtml(p.position)} · ${escapeHtml(p.status)}</span>
              </td>
              <td>${fmt(p.minutes)}</td>
              <td class="hl-stat">${fmt(p.points)}</td>
              <td>${fmt(p.rebounds)}</td>
              <td>${fmt(p.assists)}</td>
              <td>${fmt(p.fg3m)}</td>
              <td>${fmt(p.steals)}</td>
              <td>${fmt(p.blocks)}</td>
              <td>${fmt(p.turnovers)}</td>
              <td>${fmt(p.pr)}</td>
              <td>${fmt(p.pa)}</td>
              <td>${fmt(p.ra)}</td>
              <td class="hl-stat">${fmt(p.pra)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    el.querySelectorAll('[data-lab-pick]').forEach(tr => {
      tr.addEventListener('click', () => {
        state.labPlayerId = tr.dataset.labPick;
        const p = bundle.props.find(x => x.id === state.labPlayerId);
        if (p) state.labLine = Math.max(0.5, Math.floor(p[state.labStat] ?? p.points) + 0.5);
        document.getElementById('lab-player-select').value = state.labPlayerId;
        document.getElementById('lab-line-input').value = state.labLine.toFixed(1);
        updateMonteCarloOutput(bundle);
        renderCorrelationMatrix(bundle);
      });
    });
  }

  // --- BOOTSTRAP & EVENT WIRING ---
  async function init(forceRefresh = false) {
    state.bundlesById.clear();
    const ws = await S.loadInitialWorkspace(forceRefresh);
    state.mode = ws.mode;
    state.modeReason = ws.modeReason;
    state.matches = ws.matches;
    state.history = ws.history;
    state.injuries = ws.injuries;
    state.injuriesOk = ws.injuriesOk;
    state.selectedMatchId = state.matches[0]?.id || null;

    updateStatusPill();
    // Precompute bundles for instant slate responsiveness
    await Promise.all(state.matches.map(m => ensureMatchBundle(m)));
    renderSlateList();
    await renderMatchDetail();
    if (state.view === 'lab') renderLabView();
    if (state.view === 'audit') A.renderAuditView(document.getElementById('audit-content'));
  }

  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('is-active', b === btn));
      renderSlateList();
    });
  });

  document.getElementById('btn-refresh-data')?.addEventListener('click', async () => {
    await init(true);
    showToast('Feed y modelos recalibrados con corte cronológico actualizado.');
  });

  document.getElementById('btn-export-slate')?.addEventListener('click', async () => {
    const bundles = await Promise.all(state.matches.map(m => ensureMatchBundle(m)));
    const txt = S.buildAiReport(bundles);
    const fname = `courtquant-jornada-${new Date().toISOString().slice(0, 10)}.txt`;
    const how = await S.deliverAiReport(fname, txt);
    if (how === 'android') return;
    showToast(how === 'clipboard'
      ? `Reporte IA de ${bundles.length} partidos copiado al portapapeles.`
      : `Reporte IA de jornada descargado (${bundles.length} partidos, ~${Math.round(txt.length / 4)} tokens).`);
  });

  // Lab controls
  document.getElementById('lab-match-select')?.addEventListener('change', e => {
    state.selectedMatchId = e.target.value;
    state.labPlayerId = null;
    renderSlateList();
    renderMatchDetail();
    renderLabView();
  });

  document.getElementById('lab-player-select')?.addEventListener('change', async e => {
    state.labPlayerId = e.target.value;
    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    const bundle = await ensureMatchBundle(match);
    const p = bundle.props.find(x => x.id === state.labPlayerId);
    if (p) state.labLine = Math.max(0.5, Math.floor(p[state.labStat] ?? 15) + 0.5);
    document.getElementById('lab-line-input').value = state.labLine.toFixed(1);
    updateMonteCarloOutput(bundle);
    renderCorrelationMatrix(bundle);
  });

  document.getElementById('lab-stat-select')?.addEventListener('change', async e => {
    state.labStat = e.target.value;
    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    const bundle = await ensureMatchBundle(match);
    const p = bundle.props.find(x => x.id === state.labPlayerId) || bundle.props[0];
    if (p) state.labLine = Math.max(0.5, Math.floor(p[state.labStat] ?? 10) + 0.5);
    document.getElementById('lab-line-input').value = state.labLine.toFixed(1);
    updateMonteCarloOutput(bundle);
  });

  const adjustLine = async delta => {
    const raw = parseFloat(document.getElementById('lab-line-input').value);
    state.labLine = Math.max(0.5, (Number.isFinite(raw) ? raw : 10.5) + delta);
    document.getElementById('lab-line-input').value = state.labLine.toFixed(1);
    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    const bundle = await ensureMatchBundle(match);
    updateMonteCarloOutput(bundle);
  };

  document.getElementById('line-minus')?.addEventListener('click', () => adjustLine(-0.5));
  document.getElementById('line-plus')?.addEventListener('click', () => adjustLine(0.5));
  document.getElementById('lab-line-input')?.addEventListener('input', () => adjustLine(0));

  document.getElementById('btn-rerun-mc')?.addEventListener('click', async () => {
    state.mcSeedSalt = (state.mcSeedSalt + 37) % 99991;
    const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
    const bundle = await ensureMatchBundle(match);
    updateMonteCarloOutput(bundle);
    showToast('2,500 nuevas iteraciones conjuntas Cholesky completadas.');
  });

  document.querySelectorAll('#lab-pos-filter [data-pos]').forEach(btn => {
    btn.addEventListener('click', async () => {
      state.posFilter = btn.dataset.pos;
      document.querySelectorAll('#lab-pos-filter [data-pos]').forEach(b => b.classList.toggle('is-active', b === btn));
      const match = state.matches.find(m => m.id === state.selectedMatchId) || state.matches[0];
      const bundle = await ensureMatchBundle(match);
      renderFullPropsTable(bundle);
    });
  });

  document.getElementById('btn-run-tests')?.addEventListener('click', () => {
    A.renderAuditView(document.getElementById('audit-content'));
    showToast('Suite de 9 pruebas anti-leakage y verificación matemática re-ejecutada.');
  });

  init(false);
})();