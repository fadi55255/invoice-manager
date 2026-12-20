import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import {
  getInvoiceReminderLog,
  sendManualReminder,
} from './reminders.service.js';

export const remindersRouter = Router();

remindersRouter.use(requireAuth);

// GET /api/reminders/invoice/:invoiceId — Reminder log + last sent date
remindersRouter.get('/invoice/:invoiceId', async (req, res, next) => {
  try {
    const data = await getInvoiceReminderLog({
      companyId: req.user.companyId,
      invoiceId: req.params.invoiceId,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

// POST /api/reminders/invoice/:invoiceId — Send manual reminder
remindersRouter.post('/invoice/:invoiceId', async (req, res, next) => {
  try {
    const data = await sendManualReminder({
      companyId: req.user.companyId,
      invoiceId: req.params.invoiceId,
      userId: req.user.id,
      message: typeof req.body?.message === 'string' ? req.body.message.trim() : '',
    });
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
});