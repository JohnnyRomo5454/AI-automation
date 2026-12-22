# Reglas del repo AI-automation

Dueño: Johnny Romo. Este repo es su portafolio y su base de trabajo para venderse en Upwork como especialista en **AI automation** para CRM y procesos de empresas. La idea es tener menos módulos, pero que funcionen de verdad, con tests, demo y documentación clara. Tienen que verse mejor que los de la competencia.

## TODO ES DEMO (regla fija)
- Todo funciona con datos inventados, un CRM falso (mock) y una IA falsa (mock).
- Nunca pedir a Johnny cuentas, llaves de API, pagos ni pruebas manuales.
- Las conexiones reales se prueban solo con respuestas grabadas (fixtures).
- Las llaves reales se documentan en `.env.example` y en la sección Setup de cada módulo. Las pondrá Johnny cuando tenga un cliente.

## Forma de trabajo
- Todas las colas ya están escritas en `tareas/COLA-01.md` … `tareas/COLA-15.md`. El índice está en `TAREAS.md`.
- **Ramas (obligatorio al empezar cada sesión):** cada sesión sube a su propia rama `claude/*`. Para continuar donde quedó la anterior, antes de tocar nada:
  1. `git fetch origin`
  2. Busca la rama más reciente: `git for-each-ref --sort=-committerdate refs/remotes/origin/ --format='%(refname:short)' | head -3`.
  3. Si esa rama (sea `main` o `claude/*`) tiene commits que tu rama no tiene, únela a la tuya con `git merge`.
  4. Lee `ESTADO.md` y `TAREAS.md` **después** de unir.
  - Johnny o su asistente juntan todo en `main` de vez en cuando. No borres ramas.
- **Una cola a la vez y en orden.** La siguiente empieza solo cuando la anterior está al 100%.
- `ESTADO.md` hace de candado:
  - Al empezar una cola, escribir `en_progreso` con la hora y hacer commit.
  - Al terminar, escribir `libre`.
- **Cada cola empieza revisando la anterior** como crítico exigente. La revisión:
  - Corre `npm run check` y las demos.
  - Lee el código.
  - Escribe `REVISIONES/cola-NN.md` con un veredicto: APROBADA o CORREGIR.
  - Si es CORREGIR, **se corrige primero** y recién después se sigue.
- **Al terminar una cola:**
  1. Escribir `REPORTE.md`: qué se hizo, qué falló y qué queda.
  2. Marcar la cola en `TAREAS.md` y el avance en `PLAN.md`.
- Si una tarea no se puede hacer, se marca ⛔ BLOQUEADA con el motivo y se sigue con lo demás.
- `npm run check` (typecheck, lint y tests) tiene que pasar antes de cerrar.
- Commits pequeños y claros. Push a `main`.
- Nunca romper un módulo aprobado. Si un cambio afecta a otros, avisarlo EN MAYÚSCULAS en `REPORTE.md`.

## Ahorro de tokens
- No releer todo el repo. Leer solo lo que la cola necesita: `CLAUDE.md`, la cola, el `REPORTE.md` anterior y los archivos que se van a tocar.
- Para revisar la cola anterior, usar `git log` y `git diff` de sus commits, no abrir archivo por archivo.
- No pegar salidas largas. Usar `| tail -30` en tests y logs, y mostrar solo los errores.
- `npm ci` solo si cambió `package.json` o no existe `node_modules`.
- Reusar el código de `src/core` y de los módulos ya hechos. No reescribir lo que ya funciona.
- Los README y la documentación, directos: sin relleno ni repeticiones.

## Stack
- Node.js 20+ con TypeScript estricto (ESM), Vitest para tests y ESLint para lint.
- `tsx` para las demos.
- Flujos de n8n exportados en JSON dentro de cada módulo. Más adelante, escenarios de Make.

## Arquitectura
- `src/core/crm`: un modelo común y la interfaz `CrmAdapter`. Cubre contactos, leads, tratos, etapas, notas, tareas, citas, usuarios y eventos (webhooks).
  - Adaptadores: mock (el primero, base de todos los tests y demos), HubSpot, GoHighLevel, Pipedrive, Zoho, Salesforce y Airtable/Sheets.
- `src/core/ai`: la interfaz `AiAdapter` con classify, extract, summarize, draft y usage (para medir el costo).
  - Adaptadores: mock (determinista, con reglas por palabras clave), Claude, OpenAI y Gemini.
- `src/core/utils`: logger con secretos ocultos, `retry` con backoff y jitter, cola simple y alertas.
- Los módulos usan **solo** las interfaces. Nunca llaman a un CRM o a una IA directamente.

## IA en todo
- Cada módulo trae al menos un paso de IA útil y opcional, que se apaga con config.
- La IA nunca toma sola decisiones de dinero ni manda mensajes a clientes sin una regla clara. Los límites se documentan.

## Módulos
- Ruta: `modulos/<nombre>/`. Cada módulo tiene:
  - `src/` y tests (`*.test.ts`)
  - `n8n/` con el flujo exportado
  - `config.example.json`
  - `demo.ts`
  - `README.md` y `README.es.md`
- El `README.md` va en **inglés**, con las secciones Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo y Setup. Al final lleva un guion de video de 1 minuto.
- La demo corre con un solo comando (`npm run demo:<nombre>`), sin llaves, y se ve clara y bonita en la terminal.
- Cuando un módulo se aprueba, se actualiza su estado en la tabla del README principal.

## Datos y honestidad
- Solo datos inventados, con dominios `.test`. Nunca datos reales.
- Las llaves van solo en `.env`, nunca en el código.
- No inventar detalles de APIs. Lo que no esté confirmado en la documentación oficial se marca `[VERIFICAR]`.
