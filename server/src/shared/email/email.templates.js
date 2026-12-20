function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// "2026-12-08" -> "08/12/2026" (string-based: no timezone shifting)
function formatDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function formatAmount(value) {
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
  return `${formatted} DA`.replace(/[\u202f\u00a0]/g, ' ');
}

export function buildInvoiceEmail({
  customerName,
  invoiceNumber,
  issueDate,
  dueDate,
  total,
  companyName,
  message = '',
}) {
  const subject = `Facture ${invoiceNumber} – ${companyName}`;
  const issue = formatDate(issueDate);
  const due = formatDate(dueDate);
  const amount = formatAmount(total);

  const text = [
    `Bonjour ${customerName},`,
    '',
    `Veuillez trouver ci-joint votre facture ${invoiceNumber}.`,
    '',
    `Numéro de facture : ${invoiceNumber}`,
    `Date d'émission   : ${issue}`,
    `Date d'échéance   : ${due}`,
    `Montant total     : ${amount}`,
    '',
    ...(message ? [message, ''] : []),
    'La facture est jointe à cet e-mail au format PDF.',
    '',
    'Cordialement,',
    companyName,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="fr">
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
        <tr>
          <td style="background:#1e3a8a;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:bold;">
            ${escapeHtml(companyName)}
          </td>
        </tr>
        <tr>
          <td style="padding:28px;font-size:15px;line-height:1.6;">
            <p style="margin:0 0 16px;">Bonjour ${escapeHtml(customerName)},</p>
            <p style="margin:0 0 20px;">Veuillez trouver ci-joint votre facture <strong>${escapeHtml(invoiceNumber)}</strong>.</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:6px;font-size:14px;">
              <tr>
                <td style="padding:10px 14px;color:#6b7280;">Numéro de facture</td>
                <td style="padding:10px 14px;text-align:right;font-weight:bold;">${escapeHtml(invoiceNumber)}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;color:#6b7280;border-top:1px solid #e5e7eb;">Date d'émission</td>
                <td style="padding:10px 14px;text-align:right;border-top:1px solid #e5e7eb;">${issue}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;color:#6b7280;border-top:1px solid #e5e7eb;">Date d'échéance</td>
                <td style="padding:10px 14px;text-align:right;border-top:1px solid #e5e7eb;">${due}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;color:#6b7280;border-top:1px solid #e5e7eb;">Montant total</td>
                <td style="padding:10px 14px;text-align:right;border-top:1px solid #e5e7eb;font-weight:bold;font-size:16px;">${escapeHtml(amount)}</td>
              </tr>
            </table>
            ${message ? `<p style="margin:20px 0 0;color:#4b5563;">${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>` : ''}
            <p style="margin:20px 0 0;color:#4b5563;">La facture est jointe à cet e-mail au format PDF.</p>
            <p style="margin:24px 0 0;">Cordialement,<br>${escapeHtml(companyName)}</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}

export function buildReminderEmail({
  customerName,
  invoiceNumber,
  dueDate,
  balance,
  companyName,
  reminderPeriod = 'manual',
  message = '',
}) {
  const isPreventive = reminderPeriod === 'before_3d';
  const isDueToday = reminderPeriod === 'on_due';

  const heading = isPreventive
    ? 'Rappel préventif de paiement'
    : isDueToday
      ? "Échéance de votre facture aujourd'hui"
      : 'Relance de paiement';

  const subject = isPreventive
    ? `Rappel : facture ${invoiceNumber} à échéance le ${formatDate(dueDate)} – ${companyName}`
    : isDueToday
      ? `Échéance aujourd'hui : facture ${invoiceNumber} – ${companyName}`
      : `Relance de facture ${invoiceNumber} – ${companyName}`;

  const intro = isPreventive
    ? `Nous vous rappelons que votre facture ${invoiceNumber} arrivera prochainement à échéance.`
    : isDueToday
      ? `Nous vous rappelons que votre facture ${invoiceNumber} arrive à échéance aujourd'hui.`
      : `Sauf erreur de notre part, la facture ${invoiceNumber} reste impayée à ce jour.`;

  const due = formatDate(dueDate);
  const amount = formatAmount(balance);

  const text = [
    `Bonjour ${customerName},`,
    '',
    intro,
    '',
    `Numéro de facture : ${invoiceNumber}`,
    `Date d'échéance   : ${due}`,
    `Solde restant dû  : ${amount}`,
    '',
    ...(message ? [message, ''] : []),
    'Merci de procéder au règlement dans les meilleurs délais.',
    '',
    'Cordialement,',
    companyName,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="fr">
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
        <tr>
          <td style="background:#1e3a8a;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:bold;">
            ${escapeHtml(companyName)}
          </td>
        </tr>
        <tr>
          <td style="padding:28px;font-size:15px;line-height:1.6;">
            <h2 style="margin:0 0 16px;font-size:18px;color:#111827;">${escapeHtml(heading)}</h2>
            <p style="margin:0 0 16px;">Bonjour ${escapeHtml(customerName)},</p>
            <p style="margin:0 0 20px;">${escapeHtml(intro)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:6px;font-size:14px;">
              <tr>
                <td style="padding:10px 14px;color:#6b7280;">Numéro de facture</td>
                <td style="padding:10px 14px;text-align:right;font-weight:bold;">${escapeHtml(invoiceNumber)}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;color:#6b7280;border-top:1px solid #e5e7eb;">Date d'échéance</td>
                <td style="padding:10px 14px;text-align:right;border-top:1px solid #e5e7eb;">${due}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;color:#6b7280;border-top:1px solid #e5e7eb;">Solde restant dû</td>
                <td style="padding:10px 14px;text-align:right;border-top:1px solid #e5e7eb;font-weight:bold;font-size:16px;">${escapeHtml(amount)}</td>
              </tr>
            </table>
            ${message ? `<p style="margin:20px 0 0;color:#4b5563;">${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>` : ''}
            <p style="margin:20px 0 0;color:#4b5563;">Merci de procéder au règlement dans les meilleurs délais.</p>
            <p style="margin:24px 0 0;">Cordialement,<br>${escapeHtml(companyName)}</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}