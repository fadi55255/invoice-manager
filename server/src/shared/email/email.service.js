import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { AppError } from '../errors.js';

let transporter = null;

function getTransporter() {
  if (!env.smtp?.host) {
    throw new AppError(
      503,
      "Le service d'e-mail n'est pas configuré.",
      'EMAIL_NOT_CONFIGURED'
    );
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    });
  }
  return transporter;
}

/**
 * Sends an email with optional attachments.
 */
export async function sendEmail({ to, subject, html, text, attachments = [] }) {
  if (!env.smtp?.host && env.nodeEnv !== 'production') {
    console.info('[email:development]', {
      to,
      subject,
      text,
      attachments: attachments.map((attachment) => attachment.filename),
    });
    return { messageId: 'development-log' };
  }

  const transport = getTransporter();
  try {
    const info = await transport.sendMail({
      from: env.smtp.from,
      to,
      subject,
      html,
      text,
      attachments: attachments.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType || 'application/octet-stream',
      })),
    });
    return { messageId: info.messageId };
  } catch (err) {
    console.error('[email] send failed:', err.message);
    throw new AppError(
      502,
      "L'envoi de l'e-mail a échoué. Veuillez réessayer.",
      'EMAIL_SEND_FAILED'
    );
  }
}

/** Convenience wrapper for PDF attachments. */
export function pdfAttachment(filename, buffer) {
  return { filename, content: buffer, contentType: 'application/pdf' };
}