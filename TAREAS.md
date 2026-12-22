# Cola activa: Cola 1 (Fase 0: Base)

Lee primero `CLAUDE.md`. No hay cola anterior, así que no hay revisión previa.

- [ ] **1. Proyecto base**
  - `package.json` con `"type": "module"`.
  - Scripts:
    - `test` (vitest run)
    - `typecheck` (tsc)
    - `lint` (eslint)
    - `check` (los tres anteriores)
    - `demo` (tsx scripts/demo-core.ts)
  - `tsconfig` estricto con `noUncheckedIndexedAccess`.
  - `eslint.config.js` con typescript-eslint.
  - `vitest.config.ts`, para tests en `tests/` y `modulos/`.
  - `.gitignore` con node_modules y `.env`.
  - `.env.example` con `CRM_PROVIDER=mock`, `AI_PROVIDER=mock` y las variables vacías de cada CRM e IA.
  - `.github/workflows/ci.yml`, que corra `npm ci`, `npm run check` y `npm run demo`.

- [ ] **2. core/crm**
  - Modelo común: Contact, Lead (status y score hot/warm/cold), Stage, Deal, Note, Task, Appointment, User y CrmEvent.
  - Interfaz `CrmAdapter`, con eventos `on(type | "*")`.
  - Error `CrmNotFoundError`.
  - `MockCrm` en memoria:
    - Reloj inyectable para tests.
    - Usuarios y etapas de demo.
    - Normaliza email y teléfono.
    - Devuelve copias de los datos.
    - Emite eventos.
    - Tiene `snapshot()`.
  - Tests completos.

- [ ] **3. core/ai**
  - Interfaz `AiAdapter`:
    - `classify` → etiqueta, confianza y motivo
    - `extract` → campos
    - `summarize`
    - `draft` → en inglés o español
    - `usage` → tokens, para medir el costo
  - `MockAi` determinista, con reglas por palabras clave en inglés y español, y reglas personalizables.
  - Tests.

- [ ] **4. core/utils**
  - Logger JSON con niveles, scopes y secretos ocultos.
  - `retry` con backoff exponencial y jitter, más `isRetryableHttpError` (que reintente con 429, 5xx y errores de red).
  - Cola simple en memoria con concurrencia.
  - Alertas, con una interfaz y un canal mock.
  - Tests.

- [ ] **5. Demo del core y README principal**
  - `scripts/demo-core.ts`: entran 3 leads inventados y para cada uno:
    1. Se guarda en el MockCrm.
    2. La IA mock lo califica.
    3. Se asigna en round-robin.
    4. Se agrega una nota con la calificación.
    5. Se redacta una respuesta.
  - Que se vea bonito en la terminal, con colores y un resumen con el uso de IA.
  - `README.md` en inglés, titulado "AI Automation for CRM & Business Processes — by Johnny Romo". Incluye:
    - Badge de CI
    - Tabla del catálogo de los 15 módulos con su estado
    - Diagrama de la arquitectura
    - "Try it (no accounts, no keys)"
    - Sección "Hire me" con `[UPWORK_LINK]`
    - Una línea en español

**Al cerrar:**
1. `npm run check` y `npm run demo` tienen que funcionar.
2. Escribe `REPORTE.md`.
3. Marca la Fase 0 en `PLAN.md`.
4. Escribe la **Cola 2** en este archivo: revisión de la Cola 1 y el **módulo 1: captura de leads** completo, según `CLAUDE.md`.
5. En `ESTADO.md`, escribe `libre`.
6. Push.
