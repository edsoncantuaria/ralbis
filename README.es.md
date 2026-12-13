# Setvia

Reserva de canchas y espacios deportivos para clubes y arenas: grilla de horarios en vivo, reserva recurrente semanal, lista de espera, socios mensuales, pagos e informes de ocupación en un solo producto. Horarios libres en tiempo real, reserva una vez o cada semana, pago total o parcial (1–12 cuotas) y check-in con código. El club registra canchas con foto, superficie, cobertura y precio, bloquea mantenimiento, mantiene socios con descuento automático y sigue ocupación e ingresos con exportación CSV.

![Landing de Setvia: la cancha vista desde arriba — campo ocre profundo, líneas crema, la red dividiendo jugador y club y la grilla en vivo de hoy](docs/assets/landing-1440.png)
![Grilla de horarios de una cancha con horarios libres y reservados](docs/assets/grade-1440.png)
![Gestión del club con fotos de las canchas](docs/assets/clube-1440.png)
![Informe de ocupación e ingresos](docs/assets/relatorios-1440.png)

English: [README.md](README.md) · Português: [README.pt-BR.md](README.pt-BR.md)

## Stack

- **NestJS 11 + TypeScript**: módulos (cuenta, clubes, canchas, reservas, pagos, planes, informes, notificaciones), guards (sesión, roles y rate limit), pipes de validación, filtro de excepciones, jobs programados (cola de correos, recordatorios diarios) y SSE para disponibilidad en vivo
- **Astro 5 + Preact + TypeScript** en el front, solo componentes propios (modal, aviso, selector, calendario, campo de foto: cero UI nativa)
- **SQLite** vía `node:sqlite` detrás de un servicio Nest (migraciones en código, WAL, transacción inmediata como bloqueo de conflicto)
- **Swagger/OpenAPI** generado por Nest en `/api/docs`
- Fuente Karla variable, self-hosted; interfaz en pt-BR, inglés y español
- Vitest con dobles de pago y SMTP, Playwright de punta a punta (390/768/1366/1440)

## Cómo lo ejecuto

```bash
npm ci
npm run build
npm start          # http://localhost:8787  (API /api, docs /api/docs)
```

Primer uso: abro el sitio, creo la cuenta de dueño del club, registro el club y las canchas; la grilla pública responde solo desde esa base. El jugador crea su cuenta y reserva.

Solo para capturas y pruebas, `SEED_DEMO=1 npm start` carga datos ficticios rotulados (Arena Farol). Nunca viene activado por defecto.

Docker: `docker compose up --build` (volumen SQLite en `./data`).

## Configuración (entorno)

Copiar los valores de `.env.example` al entorno:

| Variable | Para qué |
|---|---|
| `PORT`, `DATABASE_PATH`, `APP_URL`, `COOKIE_SECURE` | servidor, archivo SQLite, URL pública, cookie segura |
| `SMTP_HOST/PORT/SECURE/USER/PASS/FROM` | recuperación de contraseña y notificaciones (SMTP real; sin él, la recuperación falla visible y el correo queda en cola) |
| `PAYMENT_PROVIDER` | `mercadopago`, `stripe` o `pix` |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | checkout Mercado Pago + webhook firmado |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout (cuotas con tarjeta) + webhook firmado |
| `PIX_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`, `PIX_WEBHOOK_SECRET` | Pix copia y pega (BR Code) generado localmente + webhook HMAC del PSP |

Webhooks: `POST /api/webhooks/mercadopago`, `/api/webhooks/stripe`, `/api/webhooks/pix`, todos con firma verificada antes de acreditar cualquier pago. El pago parcial deja el saldo abierto; el dueño también confirma la recepción a mano.

## Cómo funciona la reserva

- La grilla es en vivo: reservar, cancelar o bloquear publica un evento SSE y toda grilla abierta se actualiza sin recargar.
- Bloqueo de conflicto: la disponibilidad se verifica dentro de una transacción inmediata de SQLite; dos jugadores no toman el mismo horario.
- Recurrente: repito el mismo horario cada semana hasta 26 semanas, todo o nada.
- Lista de espera: horario lleno, entro a la fila; una cancelación promueve a quien esperaba primero y le avisa por correo.
- Regla de cancelación del club: reembolso total con la anticipación del club, mitad con la mitad, nada después.
- Socios mensuales: planes con precio mensual, descuento automático y horas incluidas.

## Desarrollo y verificación

```bash
npm run check
npm test
npm run build
npm run test:e2e
npm run screenshots
```

Todo corre desde un clon limpio con `npm ci`, sin secretos y sin red externa: las pruebas usan dobles de pago y SMTP.

## Deploy

Build, variables de arriba, `npm start` detrás de proxy inverso (HTTPS, `COOKIE_SECURE=1`) y webhook del proveedor apuntando a `/api/webhooks/<proveedor>`. Respaldo del archivo SQLite en `DATABASE_PATH`.

## Licencia

MIT: ver [LICENSE](LICENSE).
