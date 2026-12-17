import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { MarketLine, MatchInfo, PlayerInjury, Prediction } from '../types';
import type { PlayerProjection } from '../engine/playerProps';

// Reporte ultracompacto en texto plano para pegar/subir a una IA.
// Sin decoración, claves cortas, números redondeados: un partido completo
// (predicción + bajas + ~30 props) ocupa ~1.5 KB (~400 tokens aprox.).
export interface GameReport {
  match: MatchInfo;
  pred: Prediction;
  market: MarketLine | null;
  injuries: PlayerInjury[];
  injuriesOk: boolean;
  props: PlayerProjection[];
}

const r1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const pct = (n: number) => String(Math.round(n * 100));
// "Deni Avdija" -> "D.Avdija"; nombres compuestos conservan el apellido completo.
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length < 2 ? name : `${parts[0][0]}.${parts.slice(1).join('')}`;
};
const statusCode = (s: string) =>
  s === 'OUT' ? 'O' : s === 'DOUBTFUL' ? 'D' : s === 'QUESTIONABLE' ? 'Q' : '';

export function buildReport(games: GameReport[], generatedAt = new Date()): string {
  const lines: string[] = [
    `CQNBA1 ${generatedAt.toISOString().slice(0, 10)}`,
    '#pred=pts visita-local;pH=%gana local;marg=local-visita;fs/ft=spread/total justo;mkt=spreadLocal/total mercado;elo=local/visita;rest=días local/visita;adj=pts bajas local/visita',
    '#P equipo jugador pos min pts reb ast p15+% p5reb% p5ast%;bajas O=out D=doubtful Q=questionable,OUT omitidos en P;props sin calibrar vs cuotas',
  ];
  for (const g of games) {
    const { match: m, pred: p } = g;
    const mkt = g.market && (g.market.spreadHome !== undefined || g.market.total !== undefined)
      ? `${g.market.spreadHome !== undefined ? r1(g.market.spreadHome) : '-'}/${g.market.total !== undefined ? r1(g.market.total) : '-'}`
      : '-';
    lines.push(
      `${m.away.abbr}@${m.home.abbr} ${m.date.slice(0, 16)}${m.neutralSite ? ' N' : ''} pred${r1(p.awayPoints)}-${r1(p.homePoints)} pH${pct(p.homeWinProb)} marg${r1(p.margin)} tot${r1(p.total)} fs${r1(p.fairSpreadHome)} ft${r1(p.fairTotal)} mkt${mkt} elo${Math.round(p.eloHome)}/${Math.round(p.eloAway)} pace${Math.round(p.pace)} rest${p.restHome ?? '-'}/${p.restAway ?? '-'} adj${r1(p.injuryAdjHome)}/${r1(p.injuryAdjAway)}${g.injuriesOk ? '' : ' SIN-DATOS-LESIONES'}`,
    );
    const bajas = [m.away.abbr, m.home.abbr]
      .map(abbr => {
        const list = g.injuries
          .filter(i => i.teamAbbr === abbr && i.status !== 'ACTIVE')
          .map(i => `${shortName(i.name)}:${statusCode(i.status)}`);
        return list.length ? `${abbr} ${list.join(',')}` : '';
      })
      .filter(Boolean);
    if (bajas.length) lines.push(`bajas ${bajas.join(' | ')}`);
    for (const pr of g.props) {
      if (pr.status && /out/i.test(pr.status) && pr.points === 0) continue;
      const code = statusCode(
        /out/i.test(pr.status) ? 'OUT' : /doubt/i.test(pr.status) ? 'DOUBTFUL' : /question|day/i.test(pr.status) ? 'QUESTIONABLE' : '',
      );
      lines.push(
        `P ${pr.team} ${shortName(pr.name)}${code ? ':' + code : ''} ${pr.position} ${Math.round(pr.minutes)} ${r1(pr.points)} ${r1(pr.rebounds)} ${r1(pr.assists)} ${pct(pr.p15Points)} ${pct(pr.p5Rebounds)} ${pct(pr.p5Assists)}`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

export type ReportDelivery = 'share' | 'download' | 'clipboard';

// Android (Capacitor): escribe el .txt en caché y abre la hoja de compartir
// (guardar en Archivos, enviar a la IA, etc.). El WebView de Android no
// soporta descargas Blob ni Web Share, por eso los plugins Filesystem+Share.
// Web/escritorio: descarga Blob clásica. Último recurso: portapapeles.
export async function deliverReport(filename: string, text: string): Promise<ReportDelivery> {
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({
      path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8,
    });
    await Share.share({ title: filename, files: [uri] });
    return 'share';
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'download';
  } catch {
    await navigator.clipboard.writeText(text);
    return 'clipboard';
  }
}

export const reportFilename = (label: string) =>
  `courtquant-${label}-${new Date().toISOString().slice(0, 10)}.txt`;
