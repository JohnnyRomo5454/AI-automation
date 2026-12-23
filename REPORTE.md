# Reporte: Cola 13 (IAs reales: Claude, OpenAI y Gemini)

Estado: **terminada**. Revisión de la Cola 12: **CORREGIR**, ya corregida (`REVISIONES/cola-12.md`).

## Qué se hizo
- **Corrección de la Cola 12:** etapas y montos mal leídos en Airtable/Sheets, filas copiadas y tres fallos de Salesforce.
- **`ClaudeAi`** (SDK oficial), **`OpenAiAi`** (Responses API) y **`GeminiAi`** (Interactions API), sobre una base común (`src/core/ai/llm.ts`).
- Respuestas en JSON con esquema, validadas; si salen mal, se pregunta una vez más. Lo que no está en el texto queda en `null`.
- **Costo:** precios en `pricing.ts` (o por `.env`), límite por ejecución (`AI_MAX_COST_USD`, 1 USD) y `usage()` con los tokens reales.
- **Prompts** versionados en inglés y español (`src/core/ai/prompts/`).
- Registro en `createAi()`, `.env.example`, `docs/adapters/ai.md` y enlace en la sección Setup de los 15 módulos.

## Pruebas
- `npm run check` en verde: 1128 tests. Las 16 demos corren con `AI_PROVIDER=mock`.
- Los tres adaptadores pasan el mismo contrato con respuestas guardadas, incluido el ciclo del agente y "respuesta en menos de 1 minuto" usando cada uno.

## Qué falló
- Nada quedó bloqueado.
- La lectura de páginas con un agente aparte estaba prohibida por permisos; la documentación se leyó directo.

## Qué queda
- **Ninguna IA real se ha llamado** `[VERIFICAR]`. Las respuestas de `tests/fixtures/ai/` están escritas a mano según la documentación oficial, no grabadas. La lista de qué revisar con la primera llave está en `docs/adapters/ai.md`.
- Modelos y precios son los publicados el 2026-12-23: confirmarlos antes de cotizar.
- El límite de costo es por vida del adaptador: un servidor encendido todo el día necesita un límite mayor o `resetCost()`.

## AVISOS PARA OTROS MÓDULOS
- **DEPENDENCIA NUEVA: `@anthropic-ai/sdk`.** HAY QUE CORRER `npm ci`.
- **CON UNA IA REAL, EL AGENTE DE LEADS NECESITA AJUSTAR SU `config.json`:** `pricing` DEL MODELO, `maxOutputTokens` ~4000 Y `maxCostUsd` ~0.50. CON LOS VALORES DE EJEMPLO PUEDE DETENERSE A MEDIAS.
- **`createAi()` ACEPTA `hosted`** (límite, logger, fetch). EL USO ANTERIOR NO CAMBIA.
- **TIPO `Extraction`:** LOS CAMPOS `hours` AHORA SON NÚMERO (EL MOCK YA LOS DABA ASÍ).
- **LA CORRECCIÓN DE LA COLA 12 CAMBIÓ `updateDeal` EN LA BASE COMÚN DE HUBSPOT Y GOHIGHLEVEL** (`hosted.ts`): UNA ETAPA DESCONOCIDA AHORA CUENTA COMO ABIERTA.
