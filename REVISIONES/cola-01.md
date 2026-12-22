# Revisión de la Cola 01

**Veredicto: CORREGIR** → corregido en la Cola 02, antes de empezar el módulo.

`npm run check` y `npm run demo` pasaban. Los problemas salieron al probar datos que los tests no cubrían.

## Problemas encontrados

| Gravedad | Problema | Arreglo |
|---|---|---|
| **Alta** | `parseAmount("USD 1 250,00")` daba `1`: un monto mal leído, sin aviso. Afectaría a la verificación de pagos (Cola 05) | Lee miles separados por espacio; si es ambiguo devuelve `null` |
| **Alta** | Crear un contacto sin nombre desde datos sin tipo (un webhook) lanzaba `TypeError` en vez de `CrmValidationError` | Validación corregida |
| Media | "I don't need it today" y "not ready to start" se calificaban como **hot** | Las negaciones cercanas anulan la palabra clave |
| Media | El logger dejaba ver `pwd`, `tokens: [...]` y `password=...` dentro de un texto | Ahora se ocultan. Los contadores (`inputTokens`) siguen visibles |
| Media | `+1-512-555-01` (incompleto) se aceptaba como teléfono válido | Un número +1 exige 10 dígitos más |
| Baja | `(512) 555-0101 (cell)` y `mailto:a@b.test` no se normalizaban | Corregido |
| Baja | "quotes", "costs" y "no tengo prisa" no se reconocían | Palabras agregadas |

Cada arreglo tiene su test.

## Se acepta como está
- `MockAi` trabaja con palabras clave, así que fallará con frases rebuscadas. Alcanza para demos y tests; la calidad real llega con la Cola 13.
- `parsePhone` supone EE. UU. y Canadá si el número no trae código de país. En el CRM se configura con `phone`.

## Qué falta para venderlo
- Un módulo real que mostrar: el core solo no se vende (empieza en esta cola).
- El link de Upwork en el README.
- Un video o GIF de la demo (guion en cada módulo).
