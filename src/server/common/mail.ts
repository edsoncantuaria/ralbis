import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  body: string;
}

/** E-mail real por SMTP de ambiente. Sem SMTP configurado, a falha é visível — nunca silenciosa. */
@Injectable()
export class MailService {
  private transporter: Transporter | null = null;

  configured(): boolean {
    return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
  }

  private transport(): Transporter {
    if (!this.configured()) {
      throw new ServiceUnavailableException('O envio de e-mail não está configurado neste servidor (SMTP).');
    }
    if (!this.transporter) {
      this.transporter = createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === '1',
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      });
    }
    return this.transporter;
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport().sendMail({
      from: process.env.SMTP_FROM,
      to: message.to,
      subject: message.subject,
      text: message.body,
    });
  }
}
