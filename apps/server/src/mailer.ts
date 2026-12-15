import nodemailer from 'nodemailer';
import type { Config } from './config';

export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

interface MailLogger {
  info(object: object, message: string): void;
  warn(object: object, message: string): void;
}

export function createMailer(config: Config, log: MailLogger): Mailer {
  if (!config.SMTP_HOST) {
    return {
      async send(message) {
        // Message bodies contain single-use links, so they are only logged outside production.
        if (config.NODE_ENV === 'production') {
          log.warn(
            { to: message.to, subject: message.subject },
            'SMTP_HOST not set; email not sent',
          );
        } else {
          log.info(
            { to: message.to, subject: message.subject, text: message.text },
            'Email (not sent)',
          );
        }
      },
    };
  }

  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  });

  return {
    async send(message) {
      await transport.sendMail({ from: config.MAIL_FROM, ...message });
    },
  };
}
