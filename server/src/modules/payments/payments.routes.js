import { Router } from 'express';
import { authenticate, requireCompany, requirePermission } from '../../middleware/auth.js';
import { paymentsService } from './payments.service.js';
import { listPaymentsQuerySchema } from './payments.schema.js';
import { csvFilename, sendCsv } from '../../shared/csv.js';

export const paymentsRouter = Router();

paymentsRouter.use(authenticate, requireCompany);

// GET /api/payments — payment history (filters: dateFrom, dateTo, method, direction, q).
paymentsRouter.get('/', requirePermission('payments.read'), async (req, res, next) => {
  try {
    const filters = listPaymentsQuerySchema.parse(req.query);
    res.json(await paymentsService.listPayments(req.user.company_id, filters));
  } catch (error) {
    next(error);
  }
});

// GET /api/payments/export — CSV of every payment matching the same filters.
paymentsRouter.get('/export', requirePermission('payments.export'), async (req, res, next) => {
  try {
    const filters = listPaymentsQuerySchema.parse({ ...req.query, page: 1, limit: 100 });
    const { csv, count, truncated } = await paymentsService.exportPaymentsCsv(req.user.company_id, filters);
    res.setHeader('X-Export-Count', String(count));
    res.setHeader('X-Export-Truncated', truncated ? 'true' : 'false');
    sendCsv(res, csvFilename('paiements'), csv);
  } catch (error) {
    next(error);
  }
});

paymentsRouter.get(
  '/overview',
  requirePermission('payments.read'),
  async (req, res, next) => {
    try {
      res.json({ data: await paymentsService.getOverview(req.user.company_id) });
    } catch (error) {
      next(error);
    }
  }
);

paymentsRouter.get(
  '/payable-invoices',
  requirePermission('payments.read'),
  async (req, res, next) => {
    try {
      res.json({ data: await paymentsService.listPayableInvoices(req.user.company_id) });
    } catch (error) {
      next(error);
    }
  }
);

paymentsRouter.post(
  '/',
  requirePermission('payments.record'),
  async (req, res, next) => {
    try {
      const result = await paymentsService.recordPayment(req.body, req.user);
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  }
);
