import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireActiveMember, requireRole } from '../../middleware/auth.js';
import { businessesService } from './businesses.service.js';

export const businessesRouter = Router();

const uuidSchema = z.string().uuid();
const roleSchema = z.object({
  role: z.enum(['admin', 'accountant', 'viewer'], {
    error: 'Rôle invalide.',
  }),
});

businessesRouter.use(authenticate, requireActiveMember);

businessesRouter.get('/me', async (req, res, next) => {
  try {
    res.json({ data: await businessesService.getBusiness(req.user.company_id) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.get('/members', requireRole('admin'), async (req, res, next) => {
  try {
    res.json({ data: await businessesService.listMembers(req.user.company_id) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/requests/:userId/approve', requireRole('admin'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    const { role } = roleSchema.parse(req.body);
    res.json({ data: await businessesService.approveRequest(req.user, userId, role) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/requests/:userId/reject', requireRole('admin'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    res.json({ data: await businessesService.rejectRequest(req.user, userId) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/members/:userId/role', requireRole('admin'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    const { role } = roleSchema.parse(req.body);
    res.json({ data: await businessesService.changeRole(req.user, userId, role) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.delete('/members/:userId', requireRole('admin'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    res.json({ data: await businessesService.removeMember(req.user, userId) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.post('/leave', async (req, res, next) => {
  try {
    res.json({ data: await businessesService.leaveBusiness(req.user) });
  } catch (err) {
    next(err);
  }
});
