# Ralbis

Secretaria digital de reserva de quadras e espaços esportivos para clubes e arenas — grade do dia ao vivo com quadras em colunas × horários em linhas (SSE + trava de conflito em transação), reserva única ou semanal (até 26 semanas), remarcação, lista de espera com promoção automática, mensalistas com desconto automático, pagamento total ou parcial (1–12x via Mercado Pago, Stripe, Pix BR Code ou baixa manual na recepção) com recibo numerado, check-in por código, controle de faltas (no-show), bloqueio de manutenção e relatórios de ocupação e receita com exportação CSV e backup JSON.

![Landing da Ralbis com foto real de quadra, grade ao vivo e prova interativa](docs/assets/landing-1440.png)
![Grade do dia com quadras em colunas e horários livres, reservados e manutenção](docs/assets/grade-1440.png)
![Gestão do clube com fotos reais das quadras e controles de recepção](docs/assets/clube-1440.png)
![Relatório de ocupação e receita com exportação CSV e backup JSON](docs/assets/relatorios-1440.png)

English: [README.md](README.md) · Español: [README.es.md](README.es.md)

## O que faz e limites honestos

- **Grade multi-quadra ao vivo (SSE)**: reservar, remarcar, cancelar ou bloquear publica evento SSE e atualiza todas as grades abertas sem recarregar.
- **Trava de conflito**: a disponibilidade é conferida dentro de transação imediata do SQLite (`BEGIN IMMEDIATE`), impedindo dupla reserva.
- **Recorrência e remarcação**: repetição semanal de até 26 semanas (tudo ou nada) e remarcação com revalidação de choque.
- **Lista de espera**: horários ocupados permitem entrada na fila; um cancelamento promove automaticamente a primeira pessoa da fila e enfileira o aviso por e-mail.
- **Pagamentos e recibos**: integração real com Mercado Pago, Stripe e Pix copia e cola via variáveis de ambiente, com webhooks assinados e idempotentes. Sem chave configurada, o checkout externo falha de forma visível e honesta, sem fingir recebimento, enquanto a confirmação manual na recepção (Pix direto, dinheiro ou maquininha) continua emitindo recibo numerado (`RAL-XXXXXX`) com valor pago e saldo em aberto.
- **Regra de cancelamento**: configurável por clube — reembolso total na janela definida, 50% com metade da antecedência (preservando a parcela retida na receita) e 0% após o prazo.
- **Check-in e no-show**: validação por código na recepção e registro de não comparecimento.
- **Mensalistas e relatórios**: planos mensais com desconto automático e horas incluídas; relatório com indicadores de exceção (saldo em aberto, no-show, quadras bloqueadas hoje), exportação CSV e backup JSON do clube.
- **E-mail (SMTP)**: envio real via SMTP de ambiente. Sem SMTP configurado, a recuperação de senha falha de forma visível e os avisos permanecem na fila interna do clube.

## Stack

- **NestJS 11 + TypeScript**: módulos de conta, clubes, quadras, reservas, pagamentos, planos, relatórios e notificações, guards (sessão, papéis e rate limit), validação, filtro de exceções, jobs agendados (outbox e lembretes), SSE e OpenAPI em `/api/docs`.
- **Astro 5 + Preact + TypeScript**: fontes locais `Mona Sans Variable` + `Azeret Mono Variable`, ícones `lucide-static`, bandeiras `flag-icons` (pt-BR, EN, ES), controles 100% próprios (drawer, modal, select, calendário, checkbox, stepper numérico, tooltip, disclosure e upload de foto).
- **SQLite** via `node:sqlite` (WAL e transações imediatas).

## Como executar

```bash
npm ci
npm run build
npm start          # http://localhost:8787  (API /api, docs /api/docs)
```

O primeiro uso em produção parte de base limpa: o dono do clube cria a conta, cadastra o clube e as quadras, e os jogadores se cadastram e reservam diretamente sobre essa base.

Apenas para demonstração e capturas locais, `SEED_DEMO=1 npm start` carrega dados fictícios rotulados (*Arena Farol*). Nunca fica ativo por padrão.

Docker: `docker compose up --build` (volume SQLite em `./data`).

## Variáveis de ambiente (`.env.example`)

| Variável | Finalidade |
|---|---|
| `PORT`, `DATABASE_PATH`, `APP_URL`, `COOKIE_SECURE` | porta, caminho SQLite, URL pública, cookie seguro (`1` atrás de HTTPS) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP real para recuperação de senha e notificações |
| `PAYMENT_PROVIDER` | `pix`, `mercadopago` ou `stripe` |
| `PIX_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`, `PIX_WEBHOOK_SECRET` | Pix BR Code local + webhook HMAC-SHA256 |
| `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` | checkout Mercado Pago + webhook assinado |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe Checkout (1–12x) + webhook assinado |

Webhooks: `POST /api/webhooks/pix`, `/api/webhooks/mercadopago`, `/api/webhooks/stripe`.

## Validação

```bash
npm run check      # TypeScript (server + web) + ESLint
npm test           # Vitest unitário e integração HTTP (com dublês de pagamento e SMTP)
npm run build      # Astro web + NestJS server
npm run test:e2e   # Playwright ponta a ponta + overflow em 390/768/1366/1440
npm run screenshots
```

## Ecossistema

A Ralbis funciona de forma totalmente independente. Em conjunto com outros sistemas do portfólio, reservas pagas podem se conectar a cobranças Pix (**Iltro**), leads/jogadores ao CRM (**Ostiva**), entrega assinada de webhooks via **Nuncia** e visão consolidada no **Gralo**.

## Créditos das fotografias

Fotografias reais de quadras embutidas localmente (sem CDN/hotlink), sob licença **CC BY-SA 4.0** via Wikimedia Commons:
- Quadra coberta: `Anlage Halle-innen-DSC 0025.jpg` — Postfach4499
- Quadra de beach tennis: `Beach tennis brasil.jpg` — Kashtanskaya
- Quadra aberta: `Alberca Olímpica Francisco Márquez - Canchas de tenis.jpg` — ProtoplasmaKid

## Licença

MIT — veja [LICENSE](LICENSE).
