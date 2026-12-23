import { Router } from 'express';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import {
  invoiceIdParamSchema,
  listInvoicesQuerySchema,
  voidRequestSchema,
  voidApproveSchema,
  voidRejectSchema,
  resendInvoiceSchema,
} from './invoices.schema.js';
import { invoicesService } from './invoices.service.js';
import { csvFilename, sendCsv } from '../../shared/csv.js';
import { invoiceDraftRouter } from './invoices.draft.routes.js';
import { attachmentsService } from '../attachments/attachments.service.js';
import { uploadAttachmentFile } from '../attachments/attachments.upload.js';
import { invoiceAttachmentsParamSchema } from '../attachments/attachments.schema.js';

export const invoicesRouter = Router();

invoicesRouter.use(authenticate, requireCompany);
invoicesRouter.use('/', invoiceDraftRouter);

invoicesRouter.post('/', requirePermission('invoices.create'), async (req, res, next) => {
  try {
    const invoice = await invoicesService.createInvoice(req.body, req.user);
    res.status(201).json({ data: invoice });
  } catch (err) {
    next(err);
  }
});

invoicesRouter.post('/:id/reminder', requirePermission('reminders.send'), async (req, res, next) => {
  try {
    const { id } = invoiceIdParamSchema.parse(req.params);
    const result = await invoicesService.sendReminder(req.user.company_id, id, req.user);
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});

invoicesRouter.post('/:id/send', requirePermission('invoices.send'), async (req, res, next) => {
  try { const { id } = invoiceIdParamSchema.parse(req.params); res.json({ data: await invoicesService.sendInvoice(req.user.company_id, id, req.user) }); }
  catch (err) { next(err); }
});

invoicesRouter.patch('/:id/archive', requirePermission('invoices.update'), async (req, res, next) => {
  try {
    const { id } = invoiceIdParamSchema.parse(req.params);
    res.json({ data: await invoicesService.setInvoiceArchived(req.user.company_id, id, true, req.user) });
  } catch (err) { next(err); }
});

invoicesRouter.patch('/:id/restore', requirePermission('invoices.update'), async (req, res, next) => {
  try {
    const { id } = invoiceIdParamSchema.parse(req.params);
    res.json({ data: await invoicesService.setInvoiceArchived(req.user.company_id, id, false, req.user) });
  } catch (err) { next(err); }
});

invoicesRouter.get('/:id/pdf', requirePermission('invoices.read'), async (req, res, next) => {
  try {
    const { id } = invoiceIdParamSchema.parse(req.params);
    const { buffer, filename } = await invoicesService.getSentInvoicePdf(req.user.company_id, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) { next(err); }
});

invoicesRouter.post('/:id/resend', requirePermission('invoices.send'), async (req, res, next) => {
  try {
    const { id } = invoiceIdParamSchema.parse(req.params);
    const body = resendInvoiceSchema.parse(req.body || {});
    res.json({ data: await invoicesService.resendInvoice(req.user.company_id, id, body, req.user) });
  } catch (err) { next(err); }
});

invoicesRouter.post('/:id/attachments', requirePermission('invoices.update'), uploadAttachmentFile, async (req, res, next) => {
  try { const { id } = invoiceAttachmentsParamSchema.parse(req.params); res.status(201).json({ data: await attachmentsService.upload(id, req.file, req.user) }); }
  catch (err) { next(err); }
});

invoicesRouter.get('/:id/attachments', requirePermission('invoices.read'), async (req, res, next) => {
  try { const { id } = invoiceAttachmentsParamSchema.parse(req.params); res.json({ data: await attachmentsService.list(id, req.user.company_id) }); }
  catch (err) { next(err); }
});

invoicesRouter.post('/:id/void-request', requirePermission('invoices.void_request'), async (req, res, next) => {
  try { const { id } = invoiceIdParamSchema.parse(req.params); const body = voidRequestSchema.parse(req.body); res.json({ data: await invoicesService.requestVoid(req.user.company_id, id, req.user, body.reason) }); }
  catch (err) { next(err); }
});

invoicesRouter.post('/:id/void-approve', requirePermission('invoices.void'), async (req, res, next) => {
  try { const { id } = invoiceIdParamSchema.parse(req.params); const body = voidApproveSchema.parse(req.body || {}); res.json({ data: await invoicesService.approveVoid(req.user.company_id, id, req.user, body.reason) }); }
  catch (err) { next(err); }
});

invoicesRouter.post('/:id/void-reject', requirePermission('invoices.void'), async (req, res, next) => {
  try { const { id } = invoiceIdParamSchema.parse(req.params); const body = voidRejectSchema.parse(req.body || {}); res.json({ data: await invoicesService.rejectVoid(req.user.company_id, id, req.user, body.rejection_reason) }); }
  catch (err) { next(err); }
});

invoicesRouter.get(
  '/statuses',
  requirePermission('invoices.read'),
  (_req, res) => {
    res.json({ data: invoicesService.getStatusesMetadata() });
  }
);

// GET /api/invoices/export — CSV of every invoice matching the list's current
// filters (status, type, search, dates, period, sort), not only the visible page.
invoicesRouter.get(
  '/export',
  requirePermission('invoices.export'),
  async (req, res, next) => {
    try {
      const filters = listInvoicesQuerySchema.parse({ ...req.query, page: 1, limit: 100 });
      const { csv, count, truncated } = await invoicesService.exportInvoicesCsv(
        req.user.company_id,
        filters
      );
      res.setHeader('X-Export-Count', String(count));
      res.setHeader('X-Export-Truncated', truncated ? 'true' : 'false');
      sendCsv(res, csvFilename('factures'), csv);
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.get(
  '/',
  requirePermission('invoices.read'),
  async (req, res, next) => {
    try {
      const filters = listInvoicesQuerySchema.parse(req.query);
      const result = await invoicesService.listInvoices(req.user.company_id, filters);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.get(
  '/:id',
  requirePermission('invoices.read'),
  async (req, res, next) => {
    try {
      const { id } = invoiceIdParamSchema.parse(req.params);
      const invoice = await invoicesService.getInvoiceById(req.user.company_id, id);
      res.json({ data: invoice });
    } catch (err) {
      next(err);
    }
  }
);
