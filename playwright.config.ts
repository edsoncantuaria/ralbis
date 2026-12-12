import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8793' },
  webServer: {
    command:
      'rm -f /tmp/setvia-e2e.db* && npm run build && PORT=8793 DATABASE_PATH=/tmp/setvia-e2e.db SEED_DEMO=1 PAYMENT_PROVIDER=pix PIX_KEY=quadras@setvia.example PIX_RECEIVER_NAME=ARENA-FAROL PIX_RECEIVER_CITY=NITEROI PIX_WEBHOOK_SECRET=e2e-secret node dist-server/main.js',
    url: 'http://127.0.0.1:8793/health',
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
