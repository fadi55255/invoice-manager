import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { resendInvoiceSchema } from '../src/modules/invoices/invoices.schema.js';
import { invoicesService } from '../src/modules/invoices/invoices.service.js';
import { attachmentsService } from '../src/modules/attachments/attachments.service.js';
import {
  detectAttachmentType,
  MAX_ATTACHMENT_SIZE,
  sanitizeOriginalName,
} from '../src/modules/attachments/attachments.storage.js';
import { uploadAttachmentFile } from '../src/modules/attachments/attachments.upload.js';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  findInvoice: vi.fn(),
  generatePdf: vi.fn(),
  sendEmail: vi.fn(),
  pdfAttachment: vi.fn((filename, content) => ({ filename, content })),
  buildEmail: vi.fn(() => ({ subject: 'Invoice', html: '<p>Invoice</p>', text: 'Invoice' })),
  logActivity: vi.fn(),
  writeStorage: vi.fn(),
  readStorage: vi.fn(),
  removeStorage: vi.fn(),
}));

vi.mock('../src/config/pool.js', () => ({
  query: mocks.query,
  pool: {},
}));

vi.mock('../src/modules/invoices/invoices.repository.js', () => ({
  invoicesRepository: { findByIdWithDetails: mocks.findInvoice },
}));

vi.mock('../src/shared/pdf/pdf.service.js', () => ({
  generateInvoicePdf: mocks.generatePdf,
}));

vi.mock('../src/shared/email/email.service.js', () => ({
  sendEmail: mocks.sendEmail,
  pdfAttachment: mocks.pdfAttachment,
}));

vi.mock('../src/shared/email/email.templates.js', () => ({
  buildInvoiceEmail: mocks.buildEmail,
}));

vi.mock('../src/modules/activity-logs/activityLog.js', () => ({
  logActivity: mocks.logActivity,
}));

vi.mock('../src/modules/attachments/attachments.storage.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    writeAttachment: mocks.writeStorage,
    readAttachment: mocks.readStorage,
    removeAttachment: mocks.removeStorage,
  };
});

const sentInvoice = {
  id: '00000000-0000-4000-8000-000000000001',
  number: 'INV-2026-0001',
  status: 'sent',
  issueDate: '2026-12-01',
  dueDate: '2026-12-31',
  total: 125,
  contactName: 'Customer',
  contact: { name: 'Customer', email: 'customer@example.com' },
  company: { name: 'Example Company' },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query.mockResolvedValue({ rows: [], rowCount: 0 });
  mocks.generatePdf.mockResolvedValue({
    buffer: Buffer.from('%PDF-1.7'),
    filename: 'INV-2026-0001.pdf',
  });
  mocks.sendEmail.mockResolvedValue({ messageId: 'test-message' });
  mocks.writeStorage.mockResolvedValue(
    '00000000-0000-4000-8000-000000000003/00000000-0000-4000-8000-000000000004.pdf'
  );
  mocks.removeStorage.mockResolvedValue(undefined);
});

describe('invoice attachment upload validation', () => {
  it('accepts a file of exactly 5 MB and rejects 5 MB plus one byte in middleware', async () => {
    const app = express();
    app.post('/upload', uploadAttachmentFile, (_req, res) => res.sendStatus(204));
    app.use(errorHandler);
    const exactLimit = Buffer.concat([
      Buffer.from('%PDF-1.7\n'),
      Buffer.alloc(MAX_ATTACHMENT_SIZE - 9),
    ]);
    const overLimit = Buffer.concat([exactLimit, Buffer.from('x')]);

    const accepted = await request(app).post('/upload').attach('file', exactLimit, {
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
    });
    const rejected = await request(app).post('/upload').attach('file', overLimit, {
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
    });

    expect(accepted.status).toBe(204);
    expect(rejected.status).toBe(413);
    expect(rejected.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('checks size again in the service before writing a file', async () => {
    await expect(
      attachmentsService.upload(
        '00000000-0000-4000-8000-000000000001',
        {
          originalname: 'large.pdf',
          size: MAX_ATTACHMENT_SIZE + 1,
          buffer: Buffer.from('%PDF-1.7'),
        },
        { id: 'user-id', company_id: 'company-id' }
      )
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', statusCode: 413 });
  });

  it('recognizes only PDF, PNG and JPEG signatures, not a renamed file extension', async () => {
    expect(detectAttachmentType(Buffer.from('%PDF-1.7'))).toMatchObject({
      mimeType: 'application/pdf',
    });
    expect(
      detectAttachmentType(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    ).toMatchObject({ mimeType: 'image/png' });
    expect(detectAttachmentType(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toMatchObject({
      mimeType: 'image/jpeg',
    });
    expect(detectAttachmentType(Buffer.from('not a PDF, despite the .pdf name'))).toBeNull();
    await expect(
      attachmentsService.upload(
        '00000000-0000-4000-8000-000000000001',
        { originalname: 'renamed.pdf', size: 15, buffer: Buffer.from('not a PDF') },
        { id: 'user-id', company_id: 'company-id' }
      )
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE', statusCode: 400 });
    await expect(
      attachmentsService.upload(
        '00000000-0000-4000-8000-000000000001',
        { originalname: 'word.docx', size: 4, buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04]) },
        { id: 'user-id', company_id: 'company-id' }
      )
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE', statusCode: 400 });
  });

  it('sanitizes path segments and control characters from the original name', () => {
    expect(sanitizeOriginalName('../../folder\\bad:name\u0000.pdf')).toBe('bad_name.pdf');
    expect(sanitizeOriginalName('')).toBe('attachment');
  });
});

describe('company isolation and invoice documents', () => {
  it('returns not found when an attachment is queried under another company', async () => {
    await expect(
      attachmentsService.download(
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000003'
      )
    ).rejects.toMatchObject({ code: 'ATTACHMENT_NOT_FOUND', statusCode: 404 });
    expect(mocks.query.mock.calls[0][0]).toContain('WHERE a.id = $1 AND a.company_id = $2');
    expect(mocks.query.mock.calls[0][1]).toEqual([
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    ]);
  });

  it('stores the file under a generated path and keeps a sanitized original name in metadata', async () => {
    const companyId = '00000000-0000-4000-8000-000000000003';
    const invoiceId = '00000000-0000-4000-8000-000000000001';
    const buffer = Buffer.from('%PDF-1.7');
    mocks.query
      .mockResolvedValueOnce({ rows: [{ id: invoiceId }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{
          id: '00000000-0000-4000-8000-000000000005',
          invoice_id: invoiceId,
          company_id: companyId,
          original_name: 'invoice_final.pdf',
          storage_path: `${companyId}/00000000-0000-4000-8000-000000000004.pdf`,
          mime_type: 'application/pdf',
          size_bytes: buffer.length,
          uploaded_by: null,
          created_at: '2026-12-01T10:00:00.000Z',
        }],
        rowCount: 1,
      });

    const result = await attachmentsService.upload(
      invoiceId,
      { originalname: '../../invoice_final.pdf', size: buffer.length, buffer },
      { id: null, company_id: companyId }
    );

    expect(mocks.writeStorage).toHaveBeenCalledWith(
      companyId,
      { mimeType: 'application/pdf', extension: 'pdf' },
      buffer
    );
    expect(mocks.query.mock.calls[1][0]).toContain(
      'WHERE i.id = $1 AND i.company_id = $2'
    );
    expect(mocks.query.mock.calls[1][1]).toEqual([
      invoiceId,
      companyId,
      'invoice_final.pdf',
      `${companyId}/00000000-0000-4000-8000-000000000004.pdf`,
      'application/pdf',
      buffer.length,
      null,
    ]);
    expect(result).not.toHaveProperty('storagePath');
  });

  it('decodes Multer latin1 filenames and preserves already-correct French names', async () => {
    const companyId = '00000000-0000-4000-8000-000000000003';
    const invoiceId = '00000000-0000-4000-8000-000000000001';
    const correctFilename = "capture d'écran.pdf";
    const multerFilename = Buffer.from(correctFilename, 'utf8').toString('latin1');

    for (const originalname of [multerFilename, correctFilename]) {
      mocks.query
        .mockResolvedValueOnce({ rows: [{ id: invoiceId }], rowCount: 1 })
        .mockImplementationOnce(async (_sql, params) => ({
          rows: [{
            id: '00000000-0000-4000-8000-000000000005',
            invoice_id: invoiceId,
            company_id: companyId,
            original_name: params[2],
            storage_path: params[3],
            mime_type: params[4],
            size_bytes: params[5],
            uploaded_by: null,
            created_at: '2026-12-01T10:00:00.000Z',
          }],
          rowCount: 1,
        }));
      const buffer = Buffer.from('%PDF-1.7');

      const result = await attachmentsService.upload(
        invoiceId,
        { originalname, size: buffer.length, buffer },
        { id: null, company_id: companyId }
      );

      expect(result.originalName).toBe(correctFilename);
      expect(mocks.query.mock.calls.at(-1)[1][2]).toBe(correctFilename);
    }
  });

  it('generates a draft PDF without sending the invoice or changing its status', async () => {
    mocks.findInvoice.mockResolvedValue({ ...sentInvoice, status: 'draft' });
    await expect(
      invoicesService.getSentInvoicePdf('company-id', sentInvoice.id)
    ).resolves.toMatchObject({ filename: 'INV-2026-0001.pdf' });
    expect(mocks.generatePdf).toHaveBeenCalledWith(sentInvoice.id, 'company-id');
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('generates a PDF for an invoice that has been sent', async () => {
    mocks.findInvoice.mockResolvedValue(sentInvoice);
    await expect(
      invoicesService.getSentInvoicePdf('company-id', sentInvoice.id)
    ).resolves.toMatchObject({ filename: 'INV-2026-0001.pdf' });
    expect(mocks.generatePdf).toHaveBeenCalledWith(sentInvoice.id, 'company-id');
  });

  it('validates resend email addresses with Zod', () => {
    expect(resendInvoiceSchema.safeParse({ to: 'not-an-email' }).success).toBe(false);
    expect(resendInvoiceSchema.safeParse({ to: 'valid@example.com' }).success).toBe(true);
  });

  it('reports a missing customer email and does not send', async () => {
    mocks.findInvoice.mockResolvedValue({
      ...sentInvoice,
      contact: { name: 'Customer', email: null },
    });
    await expect(
      invoicesService.resendInvoice('company-id', sentInvoice.id, {}, { id: 'user-id' })
    ).rejects.toMatchObject({ code: 'CUSTOMER_EMAIL_MISSING', statusCode: 400 });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('rejects resend for a draft invoice', async () => {
    mocks.findInvoice.mockResolvedValue({ ...sentInvoice, status: 'draft' });
    await expect(
      invoicesService.resendInvoice('company-id', sentInvoice.id, {}, { id: 'user-id' })
    ).rejects.toMatchObject({ code: 'INVOICE_NOT_SENT', statusCode: 400 });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
