# Revisión de la Cola 02

**Veredicto: CORREGIR** → corregido en la Cola 03, antes de empezar los módulos nuevos.

`npm run check` (257 tests) y `npm run demo:lead-capture` pasaban. Los problemas salieron al probar casos sin test.

## Problemas encontrados

| Gravedad | Problema | Arreglo |
|---|---|---|
| Media | Si alguien reasignaba un contacto a mano y la persona volvía a escribir, el módulo le cambiaba el dueño por el del lead abierto. El README promete que no se sobrescribe nada | Un dueño activo ya no se reemplaza. 2 tests |
| Baja | El README decía "No lost leads", pero una entrada sin email ni teléfono válidos (`jo@gmail`) se rechaza y no se guarda | Texto corregido: el formulario debe devolver error |
| Baja | Setup pedía crear `.env` sin decir que hay que cargarlo | Agregado `--env-file` |

## Se acepta como está
- El idioma del contacto no se guarda al capturar. La respuesta rápida (Cola 03) lo detecta y lo guarda.
- `lead.created` espera a sus suscriptores dentro de la cola de captura. Por eso los módulos de la Cola 03 encolan y responden enseguida.
- Un lead de Facebook sin email ni teléfono válidos solo queda en el log. Meta los valida en su formulario.

## Qué falta para venderlo
- El link de Upwork en el README.
- Un video o GIF de la demo (el guion ya está).
- Un adaptador de CRM real (Cola 11).
