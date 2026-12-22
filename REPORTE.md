# Reporte: Cola 01 (base del proyecto)

Estado: **terminada**. No había cola anterior que revisar. Se hizo desde cero, sin reutilizar código de la rama `claude/happy-tesla-4y2wdk`.

## Qué se hizo
- **Proyecto base:** TypeScript estricto, ESLint, Vitest, `.env.example` y CI en Node 20 y 22.
- **core/crm:** modelo común, `CrmAdapter` con eventos y `MockCrm`.
- **core/ai:** `AiAdapter` y `MockAi` (reglas en inglés y español, plantillas y conteo de tokens).
- **core/utils:** logger con secretos ocultos, `retry`, cola y alertas.
- **Fábrica:** `createCrm()` y `createAi()`. Solo existe el mock; los demás lanzan "not implemented yet".
- **Demo:** `npm run demo`, con 3 leads inventados.
- **README principal** en inglés, con el catálogo de los 15 módulos.

## Pruebas
- `npm run check` en verde (185 tests) en Node 20 y Node 22, y la demo funciona en ambos.

## Qué falló
- `npm install` sin `package-lock.json` falla con npm 10 y Vitest 4.1 (`Cannot read properties of null (reading 'edgesOut')`, un error de npm). El lock se generó con npm 11; con él, `npm ci` y agregar paquetes funcionan en npm 10. **No borrar `package-lock.json`**. Si hiciera falta rehacerlo: `npx npm@11 install`.
- Vitest 4.0 evitaba ese error, pero tiene una vulnerabilidad crítica. Por eso se usa 4.1 (`npm audit`: 0).
- Vitest 5 y TypeScript 7 no se usan: el primero no soporta Node 20 y el segundo aún no lo soporta typescript-eslint.

## Qué queda
- `[UPWORK_LINK]` en el README: lo pone Johnny.
- Los nombres de las variables de `.env.example` se confirman al hacer cada adaptador (Colas 11 a 13).

## Para los próximos módulos
- Los módulos importan de `src/core/index.ts`. ESLint prohíbe que `modulos/*/src` use `MockCrm` o `MockAi`; los tests y las demos sí pueden.
- En los `update*`, `undefined` no cambia nada y `null` borra el campo.
- `MockCrm` no impide contactos duplicados, igual que varios CRM reales: quitar duplicados es trabajo del módulo.
- Un teléfono o email que no se puede normalizar se guarda como llegó, para no perder el lead.
- Una fecha ambigua (`03/04/2026`) devuelve `null` en `extract`: no se adivina.
- `Contact.doNotContact` existe desde ya: hay que respetarlo antes de enviar cualquier mensaje.
- Las demos usan `scripts/lib/terminal.ts` para verse iguales.
