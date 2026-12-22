# Reporte: Cola 02 (captura de leads)

Estado: **terminada**. Revisión de la Cola 01: **CORREGIR**, ya corregida (`REVISIONES/cola-01.md`).

## Qué se hizo
- **Correcciones del core:** montos con espacios (`1 250,00` se leía como `1`), validación de contactos sin nombre, negaciones en la IA mock, secretos en el logger y teléfonos incompletos.
- **Módulo `modulos/lead-capture/`:** formulario web y Facebook Lead Ads, sin duplicados, reparto por turnos que sobrevive a un reinicio, calificación con IA y tarea urgente para los leads hot.
- **Demo:** `npm run demo:lead-capture`, también en el CI.
- **Flujo de n8n** importable, sin credenciales.
- README en inglés con guion de video, y README en español.

## Pruebas
- `npm run check` en verde: 257 tests.
- El flujo se importó y se ejecutó en un n8n 2.50 real, con 5 envíos por webhook. Todos respondieron lo esperado.
- El formato de Facebook se comprobó en la documentación oficial de Meta.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- `[VERIFICAR]` en el README del módulo: el cálculo exacto de `X-Hub-Signature-256` y el nombre `phone_number` del campo de teléfono de Facebook. Las páginas consultadas no lo detallan.
- El módulo no incluye servidor web: la verificación de Meta (`hub.challenge` y la firma) va en el servidor del cliente. Está explicado en Setup.
- La cola en memoria evita duplicados en un solo proceso. Con varias copias hace falta una cola compartida.
- `[UPWORK_LINK]` en el README principal.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN EL CORE: `parseAmount` DEVUELVE `null` SI EL MONTO ES AMBIGUO.** Afecta a la verificación de pagos (Cola 05).
- **CAMBIO EN EL CORE: `normalizePhone` RECHAZA NÚMEROS +1 QUE NO TENGAN 10 DÍGITOS MÁS.**
- **DEPENDENCIA NUEVA: `zod`, PARA VALIDAR LA CONFIG.** Usarla igual en los demás módulos.

## Cómo usar este módulo como molde
- `src/config.ts` valida la config con zod: valores por defecto y error si hay una opción mal escrita.
- `src/index.ts` tiene las funciones públicas. El bot de WhatsApp (Cola 08) puede usar `capture()`.
- El lead se guarda antes de llamar a la IA, y la IA tiene límite de tiempo.
- `lead.created` se emite ya con vendedor, pero **sin score**: el score llega después en `lead.updated`. Importa para la respuesta rápida (Cola 03).
- `n8n/*.test.ts` ejecuta los nodos Code del flujo.
- n8n 2.50 pide Node 24 para correr en local. No afecta al repo.
