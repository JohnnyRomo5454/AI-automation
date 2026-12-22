# Cola 24: Página del portafolio (GitHub Pages)
**Fase 6** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 24 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 23** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 23 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 23 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-23.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
- [ ] Sitio estático en `docs/site/` o `docs/` (HTML y CSS sin framework pesado), en inglés con selector de español
  - Hero "AI Automation for CRM & Business Processes"
  - Problemas que resuelve
  - Catálogo de los 15 módulos con tarjetas
  - Espacio para el video de cada módulo (`[VIDEO_LINK]`)
  - Cómo trabajo (proceso en 4 pasos)
  - CRMs e IAs soportadas
  - Botón "Hire me on Upwork" (`[UPWORK_LINK]`)
- [ ] Diseño profesional y moderno, responsive, rápido y accesible
- [ ] Workflow de GitHub Pages (`.github/workflows/pages.yml`) [VERIFICAR la config actual de Pages]
- [ ] Link al sitio en el README

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 24, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 24), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-25.md`).
