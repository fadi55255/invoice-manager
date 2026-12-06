import { Router } from 'express';
import { authenticate, requireCompany, requirePermission } from '../../middleware/auth.js';
import { paymentsService } from './payments.service.js';

export const paymentsRouter = Router();

paymentsRouter.use(authenticate, requireCompany);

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
