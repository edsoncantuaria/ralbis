# Setvia

Reserva de quadras e espaços esportivos para clubes e arenas — grade de horários ao vivo, reserva recorrente semanal, lista de espera, mensalistas, pagamentos e relatórios de ocupação num produto só. Horários livres em tempo real, reserva uma vez ou toda semana, pagamento total ou parcial (1–12x) e check-in com código. O clube cadastra quadras com foto, piso, cobertura e preço, bloqueia manutenção, mantém mensalistas com desconto automático e acompanha ocupação e receita com exportação CSV.

![Landing da Setvia: a quadra vista de cima — campo ocre profundo, linhas creme, a rede dividindo jogador e clube e a grade ao vivo de hoje](docs/assets/landing-1440.png)
![Grade de horários de uma quadra com horários livres e reservados](docs/assets/grade-1440.png)
![Gestão do clube com fotos das quadras](docs/assets/clube-1440.png)
![Relatório de ocupação e receita](docs/assets/relatorios-1440.png)

English: [README.md](README.md) · Español: [README.es.md](README.es.md)

## Stack

- **NestJS 11 + TypeScript**: módulos (conta, clubes, quadras, reservas, pagamentos, planos, relatórios, notificações), guards (sessão, papéis e rate limit), pipes de validação, filtro de exceções, jobs agendados (fila de e-mails, lembretes diários) e SSE para disponibilidade ao vivo
- **Astro 5 + Preact + TypeScript** no front, só componentes próprios (modal, aviso, seletor, calendário, campo de foto — zero UI nativa)
- **SQLite** via `node:sqlite` atrás de um serviço Nest (migrações em código, WAL, transação imediata como trava de conflito)
- **Swagger/OpenAPI** gerado pelo Nest em `/api/docs`
- Fonte Karla variável, self-hosted; interface em pt-BR, inglês e espanhol
- Vitest com dublês de pagamento e SMTP, Playwright de ponta a ponta (390/768/1366/1440)

## Como rodo

```bash
npm ci
npm run build
npm start          # http://localhost:8787  (API /api, docs /api/docs)
```

Primeiro uso: abro o site, crio a conta de dono do clube, cadastro o clube e as quadras — a grade pública responde só dessa base cadastrada. O jogador cria a conta dele e reserva.

Só para capturas e testes, `SEED_DEMO=1 npm start` carrega dados fictícios rotulados (Arena Farol). Nunca vem ligado por padrão.

Docker: `docker compose up --build` (volume SQLite em `./data`).

## Configuração (ambiente)

Copiar os valores de `.env.example` para o ambiente:

| Variável | Para quê |
|---|---|
| `PORT`, `DATABASE_PATH`, `APP_URL`, `COOKIE_SECURE` | servidor, arquivo SQLite, URL pública, cookie seguro |
| `SMTP_HOST/PORT/SECURE/USER/PASS/FROM` | recuperação de senha e notificações (SMTP real; sem ele, a recuperação falha visível e o e-mail fica na fila) |
| `PAYMENT_PROVIDER` | `mercadopago`, `stripe` ou `pix` |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | checkout Mercado Pago + webhook assinado |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout (parcelamento no cartão) + webhook assinado |
| `PIX_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`, `PIX_WEBHOOK_SECRET` | Pix copia e cola (BR Code) gerado localmente + webhook HMAC do PSP |

Webhooks: `POST /api/webhooks/mercadopago`, `/api/webhooks/stripe`, `/api/webhooks/pix` — todos com assinatura conferida antes de baixar qualquer pagamento. Pagamento parcial mantém o saldo aberto; o dono também confirma recebimento na mão (Pix na conta do clube, dinheiro na recepção).

## Como a reserva funciona

- A grade é ao vivo: reservar, cancelar ou bloquear publica um evento SSE e toda grade aberta atualiza sem recarregar.
- Trava de conflito: a disponibilidade é conferida dentro de transação imediata do SQLite; dois jogadores não pegam o mesmo horário.
- Recorrente: repito o mesmo horário toda semana por até 26 semanas, tudo ou nada.
- Lista de espera: horário cheio, entro na fila; um cancelamento promove quem esperava primeiro a reserva confirmada e avisa por e-mail.
- Regra de cancelamento do clube: reembolso total com a antecedência do clube, metade com metade dela, nada depois.
- Mensalistas: planos com preço mensal, desconto aplicado automático e horas incluídas.

## Desenvolvimento e verificação

```bash
npm run check
npm test
npm run build
npm run test:e2e
npm run screenshots
```

Tudo roda de um clone limpo com `npm ci`, sem segredo e sem rede externa: os testes usam dublês de pagamento e SMTP.

## Deploy

Build, variáveis acima, `npm start` atrás de proxy reverso (HTTPS, `COOKIE_SECURE=1`) e webhook do provedor apontando para `/api/webhooks/<provedor>`. Backup do arquivo SQLite em `DATABASE_PATH`.

## Licença

MIT — veja [LICENSE](LICENSE).
