# Captura de leads

*[English version](README.md)*

## Problema
Los leads llegan por la web y por Facebook, y alguien los copia a mano en el CRM. Unos se pierden, otros se cargan dos veces, dos vendedores llaman a la misma persona y los urgentes esperan en la fila.

## Solución
Cada lead entra al CRM en segundos, limpio y asignado.

- **Formulario web y Facebook Lead Ads** por el mismo camino y con las mismas reglas.
- **Sin duplicados.** Cubre dobles clics, avisos repetidos de Facebook y personas que ya conoces, vuelvan por email o por teléfono.
- **Respeta tus datos.** Si el contacto existe, solo se llenan los campos vacíos. Los datos nuevos van en una nota.
- **Turnos justos.** Los leads rotan en el equipo. Un contacto conocido sigue con su vendedor.
- **Sin spam.** Un campo oculto atrapa a los bots simples.
- **Nada se pierde.** Primero se guarda el lead. Si la IA o las alertas fallan, el lead ya está en el CRM.

## Funciones de IA
La IA lee el mensaje y califica el lead como **hot, warm o cold** (caliente, tibio o frío), con el motivo en una nota. Los calientes avisan a su vendedor de inmediato.

Límites:
- Solo califica. No escribe al cliente ni descarta a nadie.
- Si no está segura (por debajo de `ai.minConfidence`), guarda "warm" y pide que una persona lo revise.
- Un mensaje posterior puede subir la calificación, nunca bajarla.
- Se apaga con `"ai": { "enabled": false }` y todo lo demás sigue funcionando.

## Cómo se adapta a tu proceso
Todo está en [`config.example.json`](config.example.json): el equipo que toma turnos, los nombres de los campos de tu formulario, el país de los teléfonos, si se reutiliza el lead abierto, qué significa "caliente" para tu negocio y qué calificaciones avisan.

## CRMs compatibles
Hoy corre con el CRM de prueba. El módulo solo usa la interfaz común `CrmAdapter`, así que funcionará con los adaptadores de HubSpot, GoHighLevel, Pipedrive, Zoho, Salesforce y Airtable/Sheets cuando se agreguen.

## Demo
```bash
npm install
npm run demo:captura-leads
```
Entran ocho envíos, con un doble clic, un aviso repetido de Facebook, un bot y un error de tipeo. Salen tres leads limpios. Sin cuentas ni llaves.

**n8n:** importa [`n8n/workflow.json`](n8n/workflow.json) y presiona *Execute workflow*.

## Instalación
1. Copia `config.example.json` y pon tu equipo y los campos de tu formulario.
2. Conecta `createHandler` a tu servidor: `POST /leads/web`, y `GET` y `POST /webhooks/facebook`.
3. Usa un `StateStore` persistente (Redis o una tabla), para que recuerde lo ya procesado después de un reinicio. Si corres varias copias a la vez, también necesita un bloqueo.
4. Agrega el campo oculto (`website_url`) al formulario y un límite de envíos en tu servidor.
5. Facebook pide el token de la página, el secreto de la app y un token de verificación. `[VERIFICAR]` Revisa el formato del webhook, los permisos y la versión de la API en la documentación oficial de Meta antes de usarlo. No se pudo consultar al construir este módulo.
