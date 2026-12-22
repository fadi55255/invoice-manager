import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import {
  getInvoiceReminderLog,
  sendManualReminder,
} from './reminders.service.js';

const reminderInvoiceIdParamSchema = z.object({
  invoiceId: z.string().uuid('Identifiant de facture invalide.'),
});

export const remindersRouter = Router();

remindersRouter.use(authenticate, requireCompany);

// GET /api/reminders/invoice/:invoiceId — Reminder log + last sent date
remindersRouter.get(
  '/invoice/:invoiceId',
  requirePermission('invoices.read'),
  async (req, res, next) => {
    try {
      const { invoiceId } = reminderInvoiceIdParamSchema.parse(req.params);
      const data = await getInvoiceReminderLog({
        companyId: req.user.company_id,
        invoiceId,
      });
      res.json({ data });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/reminders/invoice/:invoiceId — Send manual reminder
remindersRouter.post(
  '/invoice/:invoiceId',
  requirePermission('reminders.send'),
  async (req, res, next) => {
    try {
      const { invoiceId } = reminderInvoiceIdParamSchema.parse(req.params);
      const data = await sendManualReminder({
        companyId: req.user.company_id,
        invoiceId,
        userId: req.user.id,
        message: typeof req.body?.message === 'string' ? req.body.message.trim() : '',
      });
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  }
);