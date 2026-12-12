import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/http';

export async function createApp(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix('', { exclude: [] });

  const config = new DocumentBuilder()
    .setTitle('Setvia API')
    .setDescription(
      'Reserva de quadras e espaços esportivos para clubes: grade de horários ao vivo (SSE), ' +
      'reserva recorrente, lista de espera, mensalistas, pagamentos (Mercado Pago, Stripe e Pix) ' +
      'com webhook assinado e relatórios de ocupação e receita.',
    )
    .setVersion('1.0.0')
    .addCookieAuth('setvia_session')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));

  const webRoot = join(process.cwd(), 'dist-web');
  if (existsSync(join(webRoot, 'index.html'))) {
    app.useStaticAssets(webRoot, { index: false });
    const express = app.getHttpAdapter().getInstance();
    express.get(/^(?!\/api\/|\/health).*/, (_req: unknown, res: { sendFile: (path: string) => void }) => {
      res.sendFile(join(webRoot, 'index.html'));
    });
  }
  return app;
}

if (require.main === module) {
  void (async () => {
    const app = await createApp();
    const port = Number(process.env.PORT ?? 8787);
    await app.listen(port);
    process.stdout.write(`Setvia no ar em http://localhost:${port} (API em /api, docs em /api/docs)\n`);
  })();
}
