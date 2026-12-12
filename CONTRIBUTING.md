# Contributing

Open an issue first describing the change and the club/player flow it affects.
Every feature lands with a test: unit or API integration in `test/` (Vitest,
with doubles for payment and SMTP) and, when it changes a screen, a Playwright
flow in `e2e/`.

```bash
npm ci
npm run check
npm test
npm run build
npm run test:e2e
```

Conventions: TypeScript strict, no `any`, files up to 500 lines, interface copy
in first person in pt-BR/EN/ES, own components only (no native browser UI),
photos on visual entities validated by magic bytes on the server.
