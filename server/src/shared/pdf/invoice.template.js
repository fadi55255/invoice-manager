import fs from 'node:fs';
import PDFDocument from 'pdfkit';

const PURPLE = '#897DF9', TEXT = '#171717', MUTED = '#6B7280', BORDER = '#E5E7EB', HEAD_BG = '#F5F5F7';

// Intl uses narrow no-break spaces that the built-in PDF font cannot draw -> plain spaces.
const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => `${nf.format(Number(n || 0)).replace(/[\u202f\u00a0]/g, ' ')} DA`;
const date = (d) => (d ? new Date(d).toLocaleDateString('fr-FR') : '-');
const STATUS_FR = { draft: 'Brouillon', sent: 'Envoyée', partially_paid: 'Partiellement payée', paid: 'Payée', overdue: 'En retard', void: 'Annulée' };

export function buildInvoicePdf({ company, invoice, items }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // ---- Header: logo + company (left), invoice info (right)
    let x = 50;
    if (company.logoPath && fs.existsSync(company.logoPath)) {
      try { doc.image(company.logoPath, 50, 45, { fit: [60, 60] }); x = 120; } catch { /* unsupported image: skip logo */ }
    }
    doc.font('Helvetica-Bold').fontSize(16).fillColor(TEXT).text(company.name, x, 50, { width: 230 });
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(company.address || '', x, 72, { width: 230 });

    doc.font('Helvetica-Bold').fontSize(24).fillColor(PURPLE).text('FACTURE', 345, 50, { width: 200, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(MUTED);
    doc.text(`N° ${invoice.number}`, 345, 82, { width: 200, align: 'right' });
    doc.text(`Date d'émission : ${date(invoice.issue_date)}`, 345, 97, { width: 200, align: 'right' });
    doc.text(`Échéance : ${date(invoice.due_date)}`, 345, 112, { width: 200, align: 'right' });
    doc.text(`Statut : ${STATUS_FR[invoice.status] || invoice.status}`, 345, 127, { width: 200, align: 'right' });
    if (invoice.status === 'draft') {
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#B91C1C')
        .text('BROUILLON', 345, 140, { width: 200, align: 'right' });
    }

    // ---- Bill to
    doc.moveTo(50, 155).lineTo(545, 155).strokeColor(BORDER).stroke();
    doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text('Facturé à', 50, 168);
    doc.font('Helvetica-Bold').fontSize(12).fillColor(TEXT).text(invoice.contact_name, 50, 183);
    const lines = [
      invoice.contact_address,
      [invoice.contact_postal_code, invoice.contact_city].filter(Boolean).join(' '),
      invoice.contact_email,
      invoice.contact_phone,
      invoice.contact_nif ? `NIF : ${invoice.contact_nif}` : '',
    ].filter(Boolean);
    doc.font('Helvetica').fontSize(10).fillColor(MUTED);
    let by = 201;
    for (const l of lines) { doc.text(l, 50, by, { width: 280 }); by += 14; }

    // ---- Items table
    const col = { desc: 58, qty: 270, price: 315, vat: 390, total: 430, totalTax: 495 };
    let y = Math.max(by + 20, 270);
    const header = (yy) => {
      doc.rect(50, yy, 495, 24).fill(HEAD_BG);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED);
      doc.text('Description', col.desc, yy + 8).text('Qté', col.qty, yy + 8)
        .text('Prix unitaire', col.price, yy + 8).text('TVA', col.vat, yy + 8)
        .text('Total HT', col.total, yy + 8, { width: 55, align: 'right' })
        .text('Total TTC', col.totalTax, yy + 8, { width: 50, align: 'right' });
    };
    header(y);
    y += 32;

    doc.font('Helvetica').fontSize(10).fillColor(TEXT);
    for (const it of items) {
      const h = Math.max(doc.heightOfString(it.description, { width: 195 }), 14);
      if (y + h > 700) { doc.addPage(); y = 50; header(y); y += 32; doc.font('Helvetica').fontSize(10).fillColor(TEXT); }
      doc.text(it.description, col.desc, y, { width: 195 });
      doc.text(String(Number(it.quantity)), col.qty, y);
      doc.text(money(it.unit_price), col.price, y, { width: 70 });
      doc.text(`${Number(it.tax_rate)} %`, col.vat, y);
      doc.text(money(it.line_total), col.total, y, { width: 55, align: 'right' });
      doc.text(money(Number(it.line_total) + Number(it.line_tax)), col.totalTax, y, { width: 50, align: 'right' });
      y += h + 8;
      doc.moveTo(50, y - 3).lineTo(545, y - 3).strokeColor(BORDER).stroke();
    }

    // ---- Totals
    if (y > 640) { doc.addPage(); y = 50; }
    y += 12;
    const paid = Number(invoice.paid_amount || 0);
    const due = Number(invoice.balance ?? Number(invoice.total) - paid);
    const row = (label, value, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10).fillColor(bold ? TEXT : MUTED);
      doc.text(label, 320, y, { width: 120 });
      doc.text(value, 440, y, { width: 105, align: 'right' });
      y += bold ? 22 : 18;
    };
    row('Sous-total HT', money(invoice.subtotal));
    row('TVA', money(invoice.tax_total));
    row('Total TTC', money(invoice.total), true);
    if (paid > 0) row('Déjà payé', money(paid));
    row('Reste à payer', money(due), true);

    if (invoice.notes) {
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(invoice.notes, 50, y + 20, { width: 495 });
    }
    doc.end();
  });
}
