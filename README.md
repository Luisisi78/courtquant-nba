# CourtQuant NBA — modelo integrado

Aplicación React + TypeScript + Vite + Capacitor. Usa el proyecto original como base y añade un modelo de estadísticas individuales entrenado con `courtquant.db`.

## Componentes
- **Equipo:** Elo NBA para margen/ganador y Ridge ataque-defensa para puntos/ritmo (modelo existente).
- **Jugador:** Ridge multi-target separado para puntos, rebotes, asistencias y minutos.
- **Contexto matchup:** defensa rival previa por posición G/F/C, ritmo permitido, localía y descanso.
- **Lesiones:** ajuste de disponibilidad con snapshot ESPN; se marca como limitación porque no hay historial de reportes prepartido.
- **UI:** dashboard oscuro renovado, tarjetas de partido, panel de props y precisión histórica por posición.

## Datos y entrenamiento
La base original está en `training/data/courtquant.db` (SQLite). Tablas usadas:
- `fact_game`
- `fact_player_game`
- `interaction_player_matchup`

Features por jugador: promedios L5/L10 previos, promedios de temporada previos, minutos, titularidad, producción auxiliar, descanso y defensa rival por posición. Las variables de rolling se desplazan un partido, por lo que el objetivo del mismo partido no se utiliza para construir sus features.

- Entrenamiento: temporadas 2022-23 a 2024-25.
- Holdout temporal: temporada 2025-26.
- Snapshot de jugadores para la app: última forma disponible en la base, hasta 2026-12-16.
- Modelos: mediana para imputación, StandardScaler y Ridge (alpha=20).
- Bundle en `src/data/player_model.json` (incluye parámetros y snapshots compactos de jugadores).

## Métricas holdout 2025-26
n=26,357 actuaciones de jugadores con minutos > 0 y al menos 2 partidos previos.

| Target | MAE | RMSE | Sesgo pred.-real |
|---|---:|---:|---:|
| Puntos | 4.636 | 6.03 | 0.184 |
| Rebotes | 1.904 | 2.496 | 0.031 |
| Asistencias | 1.359 | 1.831 | 0.056 |
| Minutos | 4.988 | 6.499 | 0.131 |

### MAE por posición
| Posición | Puntos | Rebotes | Asistencias |
|---|---:|---:|---:|
| G | 4.827 | 1.61 | 1.546 |
| F | 4.505 | 2.025 | 1.201 |
| C | 4.326 | 2.583 | 1.132 |

Baseline simple L5 (MAE): PTS 4.849, REB 2.016, AST 1.415, MIN 5.095. El Ridge mejora modestamente al baseline L5 en los cuatro objetivos. MAE es el error absoluto medio en unidades de cada estadística; menor es mejor. Holdout temporal, no validación de rentabilidad.

## Limitaciones importantes
- La DB no contiene líneas/cuotas históricas. No se puede calcular ROI, CLV ni afirmar ventaja frente al mercado.
- Las probabilidades de 15+ puntos, 5+ rebotes y 5+ asistencias se aproximan con una distribución normal basada en el error residual del holdout. **No son probabilidades calibradas contra mercados**.
- No hay reportes históricos de lesiones con timestamp prepartido; el snapshot ESPN actual solo ajusta disponibilidad en vivo.
- Las defensas se agrupan por G/F/C, no hay matchup individual de defensor.
- Jugadores sin ID ESPN coincidente, sin al menos 3 partidos previos o con datos de más de 240 días se excluyen.
- Los datos de la temporada 2026-27 se usan como snapshot reciente de forma, no como evaluación del holdout.

## Reporte IA (.txt ultracompacto)
Botón **⬇ Reporte IA** por partido y **⬇ Reporte IA de todos los partidos** en la lista. Genera un `.txt` denso pensado para pegar/subir a una IA consumiendo mínimos tokens (un partido completo ≈1.6 KB, ~400 tokens): cabecera de 3 líneas que declara cómo leerse, una línea por partido (predicción, probabilidad, margen, total, spread/total justo, mercado, Elo, ritmo, descanso, ajuste por bajas), bajas con código O/D/Q y una línea `P` por jugador (min/pts/reb/ast y probabilidades 15+/5+/5+). En Android se escribe con `@capacitor/filesystem` y se abre la hoja de compartir con `@capacitor/share` (el WebView no soporta descargas Blob); en web es descarga Blob y, si falla, portapapeles.

## Compilar
Requiere Node.js 20+:
```bash
npm ci
npm test
npm run build
```
Para Android:
```bash
npx cap sync android
npx cap open android
```

## Seguridad
El ZIP contiene código fuente y una base SQLite; no incluye ejecutables nativos ni APK. Inspecciona scripts/dependencias antes de ejecutar `npm ci`. No se ejecutó código contenido en el ZIP de entrada como parte del análisis de datos: la DB se leyó con SQLite.
