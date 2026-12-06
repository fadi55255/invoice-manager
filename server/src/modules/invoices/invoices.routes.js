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
} from './invoices.schema.js';
import { invoicesService } from './invoices.service.js';
import { invoiceDraftRouter } from './invoices.draft.routes.js';

export const invoicesRouter = Router();

// Every invoice route: logged in + active member of a company.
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

invoicesRouter.post(
  '/:id/send',
  requirePermission('invoices.send'),
  async (req, res, next) => {
    try {
      const { id } = invoiceIdParamSchema.parse(req.params);
      const invoice = await invoicesService.sendInvoice(req.user.company_id, id, req.user);
      res.json({ data: invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/:id/void-request',
  requirePermission('invoices.void_request'),
  async (req, res, next) => {
    try {
      const { id } = invoiceIdParamSchema.parse(req.params);
      const body = voidRequestSchema.parse(req.body);
      const invoice = await invoicesService.requestVoid(
        req.user.company_id,
        id,
        req.user,
        body.reason
      );
      res.json({ data: invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/:id/void-approve',
  requirePermission('invoices.void'),
  async (req, res, next) => {
    try {
      const { id } = invoiceIdParamSchema.parse(req.params);
      const body = voidApproveSchema.parse(req.body || {});
      const invoice = await invoicesService.approveVoid(
        req.user.company_id,
        id,
        req.user,
        body.reason
      );
      res.json({ data: invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.post(
  '/:id/void-reject',
  requirePermission('invoices.void'),
  async (req, res, next) => {
    try {
      const { id } = invoiceIdParamSchema.parse(req.params);
      const body = voidRejectSchema.parse(req.body || {});
      const invoice = await invoicesService.rejectVoid(
        req.user.company_id,
        id,
        req.user,
        body.rejection_reason
      );
      res.json({ data: invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoicesRouter.get(
  '/statuses',
  requirePermission('invoices.read'),
  (_req, res) => {
    res.json({ data: invoicesService.getStatusesMetadata() });
  }
);

invoicesRouter.get(
  '/export',
  requirePermission('invoices.export'),
  async (req, res, next) => {
    try {
      const filters = listInvoicesQuerySchema.parse({
        ...req.query,
        page: 1,
        limit: 100,
      });
      const result = await invoicesService.listInvoices(req.user.company_id, filters);
      const csv = invoicesService.buildCsvExport(result.data);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="factures-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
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