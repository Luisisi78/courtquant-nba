# CourtQuant NBA

App de predicción NBA (Capacitor + Vite + React + TypeScript), hermana de
GridironQuant NFL: reutiliza su estructura, caché, HTTP nativo, estilo y el
patrón Elo + ridge + lesiones con peso. Sin ONNX (no hay modelo entrenado
que lo justifique), sin clima/estadios (indoor), sin APIs de pago ni claves.

## Fuentes (verificadas en vivo 2026-12-16)

- **ESPN site.api NBA** (`site.api.espn.com/apis/site/v2/sports/basketball/nba`):
  `scoreboard`, `summary?event=` (líderes pts/reb/ast, pickcenter con
  spread/total, lesiones), `teams/{id}/statistics` (promedios de temporada;
  **sin** split de oponente ni posesiones: ritmo y OffRtg se derivan de
  FGA + 0.44·FTA − ORB + TOV), `teams/{id}/roster`, `teams/{id}/schedule`,
  `injuries` (el id del jugador va en `links`, no en `athlete.id`).
- **Histórico gratuito sin clave**: CSV público
  `https://bcdanl.github.io/data/nba_games.csv` (2022-23..2025-26,
  4,910 partidos, fila equipo-partido con box score; **sin líneas de
  mercado**). La temporada en curso se completa con los schedules de ESPN.

## Modelo

- **Elo NBA tipo FiveThirtyEight**: K=20, localía +100, multiplicador de
  margen en forma potencia, regresión 25% a 1505 entre temporadas.
  Conversión a margen calibrada en 2022-23.
- **Ridge ataque/defensa** (vida media 180 días, λ=10) para total, puntos
  por equipo y ritmo. Su margen no le ganó al Elo: no manda en el margen.
- **Lesiones con peso**: OUT/Doubtful/Questionable ponderados por
  disponibilidad (0/25/75%); estrella fuera cuesta ~18% de sus ppg reales
  (líderes de ESPN), tope −6; baja sin ppg −0.7. Supuesto declarado, no
  calibrado (el histórico no trae lesiones). Si lesiones no carga, se
  avisa y no se asume plantel completo.
- Descanso/back-to-back como covariables del ridge y nota visible.

## Backtest (walk-forward, sin fuga)

Calibración 2022-23; evaluación 2023-24..2025-26, n=3,690 partidos:

| Modelo | MAE margen | Acierto | Brier | MAE total |
|---|---:|---:|---:|---:|
| Elo 538 NBA | 11.15 | 66.7% | 0.215 | — |
| Ridge ataque/defensa | 11.30 | 65.9% | — | 15.04 |
| Ingenuo (media de liga) | — | — | — | 15.88 |

Sin líneas históricas en la fuente: **no hay comparación contra mercado ni
promesa de ventaja**. Investigación y script en `research/backtest.py`.

## Desarrollo

```bash
npm install
npm test
npm run build
npx cap add android && npx cap sync android
```
