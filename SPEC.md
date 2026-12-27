# CourtQuant NBA — Master Analytics

## Goal
Plataforma cuantitativa NBA para proyectar partidos y estadísticas individuales con distribuciones de probabilidad, simulación Monte Carlo correlacionada y validación fuera de muestra transparente, conservando las funciones actuales de CourtQuant.

## v1 features
- **Cartelera y contexto en vivo:** Partidos de hoy/mañana, marcadores, descanso/B2B, bajas reales (OUT/Doubtful/Questionable) y líneas de mercado disponibles.
- **Modelo avanzado de partidos:** Ensamble calibrado (Elo con margen + regresión regularizada con decaimiento temporal, ritmo, eficiencia ofensiva/defensiva, localía, fatiga e impacto de bajas) para ganador, probabilidad, *moneyline*/spread/total justos y marcador esperado.
- **Modelo integral de jugadores:** Predicción jerárquica de minutos y tasas de producción (ventanas L3/L5/L10/L15, tendencia de temporada, estabilidad de rotación, uso ofensivo y ajuste rival/ritmo) para **MIN, PTS, REB, AST, 3PM, STL, BLK, TOV y combos (PRA, PR, PA, RA)**.
- **Monte Carlo correlacionado e incertidumbre:** Simulación conjunta basada en varianza y correlaciones reales intra-jugador y de equipo, con calculadora interactiva de líneas Over/Under, intervalos de confianza y distinción explícita entre probabilidades calibradas y proyecciones *experimentales*.
- **Auditoría Walk-Forward y Anti-Leakage:** Panel con validación cronológica estrictamente previa a cada partido frente a *baselines* (L5, L10, temporada), reportando MAE, RMSE, Brier Score, Log Loss, calibración y métricas por posición del holdout 2025-26 (`n=26,357`), más verificaciones automáticas contra fuga de datos.
- **Reporte IA (.txt):** Exportación ultracompacta mejorada por partido o jornada completa.

## Out of scope
Entrenamiento offline en Python (LightGBM/CatBoost/XGBoost/ONNX), lectura directa del binario `courtquant.db` (58 MB) y empaquetado nativo APK.

## Style and data
Identidad oscura *CourtQuant* evolucionada a plataforma analítica premium (`#080d16` y acentos cian `#22d3ee`, números tabulares, barras de distribución y curvas de calibración), adaptable a móvil y escritorio. Datos reales desde ESPN + histórico NBA público, con caché y preferencias en `localStorage`.