# Casa en Automático

App familiar (PWA) para los pagos, el agua, las compras y los gastos de la casa: recuerda, prepara cada acción en un toque y registra quién hizo qué. **Nunca paga ni transfiere sola.**

## Cómo está armada

| Parte | Dónde |
|---|---|
| App (React, TypeScript, Vite) | `src/` |
| Reglas, permisos e historial (Supabase) | `supabase/migrations/` |
| Estadísticas en frases (sin datos suficientes, no aparecen) | `src/frases.ts`, `src/calculos.ts` |
| Notificaciones, feriados, inflación (INDEC) y clima | `supabase/functions/avisos/` |
| Aviso del sensor de la cisterna | `supabase/functions/sensor/` |
| Búsqueda en el catálogo público de Carrefour | `supabase/functions/super/` |
| Lectura de facturas por correo (Google Apps Script) | `gmail/correo.gs` |
| Lectura de tickets, dentro del celular (Tesseract) | `src/ticket.ts`, `scripts/ocr.mjs` |
| Tests de las reglas, sobre Postgres en memoria | `tests/` |

- Las tablas no se leen ni se escriben directo: todo pasa por funciones que verifican quién es la persona.
- El historial solo se agrega: la base rechaza editar o borrar.
- Los datos personales (nombres, correos, alias, teléfonos) se cargan en la app. Acá no va ninguno.

## Comandos

```
npm ci
npm test             # reglas, fechas, permisos, historial y avisos
npm run recorrido    # recorre la app con los cuatro usuarios en tamaño celular (necesita Playwright)
npm run local        # base de prueba en http://localhost:54321
npm run build        # deja la app lista en dist/
```

Variables para compilar: ver `.env.example`. La clave que usa la app es la publicable de Supabase; la clave de servicio no se usa nunca acá.

## Instalar desde cero

1. Aplicar las migraciones en orden sobre un proyecto nuevo de Supabase.
2. Publicar las funciones `avisos`, `sensor` y `super` sin verificación de JWT (cada una valida su clave o la sesión).
3. Guardar la dirección de la función: `insert into privado.ajustes values ('url_funcion', 'https://PROYECTO.supabase.co/functions/v1/avisos')`.
4. Generar las claves de notificaciones: `select privado.pedir_tarea('iniciar')`.
5. Cargar el correo del administrador: `update personas set email = '…' where es_admin`.
6. Activar Google en Authentication → Providers.
