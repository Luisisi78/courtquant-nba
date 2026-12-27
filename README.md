# CourtQuant NBA 2.2

Aplicación Android nativa ligera con interfaz WebView, motor cuantitativo en JavaScript y modelos de jugador entrenados en Python a partir de la base SQLite incluida.

## Fuentes de datos

- ESPN NBA Site API (sin clave): scoreboard, summary, rosters, team statistics, schedules e injuries.
- SportsDataverse: box scores de jugadores/equipos y calendarios.
- bcdanl: histórico complementario de partidos, jugadores y equipos.
- `training/data/courtquant.db`: exportación SQLite reconstruida a partir de la exportación completa entregada. Incluye 14 tablas base y 11 vistas documentadas.

Los priors de pace, rating ofensivo y rating defensivo de los 30 equipos se actualizan con la media ponderada de temporada y últimos 10 partidos completados de 2026-27. El marcador, los rosters y las lesiones se consultan en ESPN. No se muestran partidos de muestra inventados cuando la API no responde o no hay partidos programados.

## Modelo de jugador

`training/train_player_model.py`:
- Excluye DNP y apariciones con cero minutos ANTES de construir rollings.
- Calcula L3/L5/L10 y promedios de temporada previos.
- Añade uso aproximado, descanso/contexto defensivo previo y posición.
- Entrena Ridge por estadística con `alpha=20`, imputación por mediana y StandardScaler.
- Holdout temporal: 2025-26; entrenamiento inicial: 2022-23 a 2024-25.
- Ajuste final: todos los datos disponibles, incluida la temporada 2026-27 hasta el 16/12/2026.
- Exporta `trained_profiles.js` y `trained_models.js`, consumidos directamente por la app.

### Validación temporal obtenida

Muestra de holdout: 26,353 actuaciones con al menos dos apariciones previas.

| Estadística | Ridge MAE | Baseline L5 MAE |
|---|---:|---:|
| Puntos | 4.6182 | 4.8182 |
| Rebotes | 1.9000 | 1.9944 |
| Asistencias | 1.3546 | 1.4056 |
| Minutos | 4.9637 | 5.0966 |
| Triples | 0.9064 | 0.9316 |
| Robos | 0.7260 | 0.7557 |
| Bloqueos | 0.5198 | 0.5181 |
| Pérdidas | 0.8901 | 0.9418 |

Ridge se integra como componente de PTS/REB/AST/MIN. Para BLK, STL, TOV y 3PM se mantiene el estimador de perfil, porque Ridge no superó de forma consistente el mejor baseline disponible en todos esos targets. Métricas de error no equivalen a rentabilidad de apuestas.

No hay cuotas históricas ni reportes prepartido históricos completos; por tanto no se afirma ROI, CLV ni ventaja de mercado.

## Reentrenar

Requiere Python 3.10+:

```bash
python -m pip install -r training/requirements.txt
python training/train_player_model.py
```

Los archivos JS generados se escriben directamente en `app/src/main/assets/www/js/`.

## Pruebas JavaScript

```bash
find app/src/main/assets/www/js -name '*.js' -print0 | xargs -0 -n1 node --check
node scripts/test-engine.cjs
```

La suite actual valida diez invariantes del motor: anti-leakage temporal, corte estricto por fecha, simetría de localía, lesiones, redistribución, Cholesky, Monte Carlo, parser ESPN y reporte IA.

## Compilar Android

Requisitos:
- JDK 17.
- Android SDK Platform 35 y Build Tools 35.0.0.
- Gradle 8.9.

Desde la raíz:

```bash
gradle --no-daemon clean assembleDebug
```

APK generado en:

`app/build/outputs/apk/debug/app-debug.apk`

GitHub Actions ejecuta pruebas, compila el APK y publica el artefacto en cada push/PR y mediante ejecución manual.

## Limitaciones conocidas

- ESPN es una API pública no oficial; puede cambiar o limitar respuestas.
- El pickcenter solo está disponible para ciertos eventos y proveedores.
- El snapshot de lesiones es actual, no un historial prepartido.
- No existen cuotas históricas completas para medir ROI/CLV.
- El modelo Ridge de jugador usa features prepartido históricos; en inferencia, los cinco campos específicos del rival se imputan con medianas de entrenamiento y el ajuste de matchup adicional proviene del motor jerárquico actual.
