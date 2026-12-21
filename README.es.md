# Ralbis

Secretaría digital de reserva de canchas y espacios deportivos para clubes y arenas — grilla del día en vivo con canchas en columnas × horarios en filas (SSE + bloqueo de conflicto en transacción), reserva única o semanal (hasta 26 semanas), reprogramación, lista de espera con promoción automática, socios mensuales con descuento automático, pago total o parcial (1–12 cuotas vía Mercado Pago, Stripe, Pix BR Code o cobro manual en recepción) con recibo numerado, check-in con código, control de ausencias (no-show), bloqueos de mantenimiento e informes de ocupación e ingresos con exportación CSV y respaldo JSON.

![Landing de Ralbis con foto real de cancha, grilla en vivo y prueba interactiva](docs/assets/landing-1440.png)
![Grilla del día con canchas en columnas y horarios libres, reservados y mantenimiento](docs/assets/grade-1440.png)
![Gestión del club con fotos reales de canchas y controles de recepción](docs/assets/clube-1440.png)
![Informe de ocupación e ingresos con exportación CSV y respaldo JSON](docs/assets/relatorios-1440.png)

English: [README.md](README.md) · Português: [README.pt-BR.md](README.pt-BR.md)

## Capacidades y límites honestos

- **Grilla multicancha en vivo (SSE)**: reservar, reprogramar, cancelar o bloquear publica un evento SSE y actualiza todas las grillas abiertas sin recargar.
- **Bloqueo de conflicto**: la disponibilidad se verifica dentro de una transacción inmediata de SQLite (`BEGIN IMMEDIATE`), evitando reservas duplicadas.
- **Recurrencia y reprogramación**: repetición semanal hasta 26 semanas (todo o nada) y reprogramación con revalidación de choque.
- **Lista de espera**: los horarios ocupados permiten ingresar a la fila; una cancelación promueve automáticamente al primero y encola el aviso por correo.
- **Pagos y recibos**: integración real con Mercado Pago, Stripe y Pix BR Code mediante variables de entorno, con webhooks firmados e idempotentes. Sin credenciales configuradas, el checkout externo falla de forma visible sin simular cobros, mientras el registro manual en recepción (Pix directo, efectivo o tarjeta) sigue emitiendo recibos numerados (`RAL-XXXXXX`) con monto pagado y saldo pendiente.
- **Política de cancelación**: configurable por club — reembolso total dentro de la ventana, 50% con la mitad de la anticipación y 0% después.
- **Check-in y ausencias**: validación por código en recepción y registro de no-show.
- **Socios e informes**: planes mensuales con descuento automático y horas incluidas; informe con indicadores de excepción (saldo pendiente, ausencias, canchas bloqueadas hoy), CSV y respaldo JSON.
- **Correo (SMTP)**: envío real vía SMTP de entorno; sin SMTP, la recuperación de contraseña informa el error de forma visible y los avisos permanecen en cola.

## Stack

- **NestJS 11 + TypeScript**, **Astro 5 + Preact + TypeScript**, **SQLite** (`node:sqlite`), fuentes locales `Mona Sans Variable` + `Azeret Mono Variable`, íconos `lucide-static`, banderas `flag-icons` (pt-BR, EN, ES), controles 100% propios y OpenAPI en `/api/docs`.

## Ejecución local

```bash
npm ci
npm run build
npm start          # http://localhost:8787  (API /api, docs /api/docs)
```

Solo para capturas y demostración local, `SEED_DEMO=1 npm start` carga datos ficticios rotulados (*Arena Farol*). Nunca está activo por defecto.

## Variables de entorno (`.env.example`)

`PORT`, `DATABASE_PATH`, `APP_URL`, `COOKIE_SECURE`, `SMTP_*`, `PAYMENT_PROVIDER` (`pix` | `mercadopago` | `stripe`), `PIX_*`, `MERCADOPAGO_*`, `STRIPE_*`.

## Validación

```bash
npm run check
npm test
npm run build
npm run test:e2e
npm run screenshots
```

## Créditos de fotografías

Fotografías reales de canchas integradas localmente (sin CDN), licencia **CC BY-SA 4.0** vía Wikimedia Commons:
- Cancha cubierta: `Anlage Halle-innen-DSC 0025.jpg` — Postfach4499
- Beach tennis: `Beach tennis brasil.jpg` — Kashtanskaya
- Cancha exterior: `Alberca Olímpica Francisco Márquez - Canchas de tenis.jpg` — ProtoplasmaKid

## Licencia

MIT — consulte [LICENSE](LICENSE).
