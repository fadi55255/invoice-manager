import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import { businessesService } from './businesses.service.js';
import { updateCompanySchema } from './businesses.validation.js';

export const businessesRouter = Router();

const uuidSchema = z.string().uuid();
const roleSchema = z.object({
  role: z.enum(['admin', 'accountant', 'viewer'], {
    error: 'Rôle invalide.',
  }),
});

businessesRouter.use(authenticate, requireCompany);

businessesRouter.get('/me', requirePermission('company.read'), async (req, res, next) => {
  try {
    res.json({ data: await businessesService.getBusiness(req.user.company_id) });
  } catch (err) {
    next(err);
  }
});

// Company details: name, address, logo... (settings page, admin only)
businessesRouter.patch('/me', requirePermission('company.update'), async (req, res, next) => {
  try {
    const input = updateCompanySchema.parse(req.body);
    res.json({ data: await businessesService.updateBusiness(req.user, input) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.get('/members', requirePermission('members.read'), async (req, res, next) => {
  try {
    res.json({ data: await businessesService.listMembers(req.user.company_id) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/requests/:userId/approve', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    const { role } = roleSchema.parse(req.body);
    res.json({ data: await businessesService.approveRequest(req.user, userId, role) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/requests/:userId/reject', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    res.json({ data: await businessesService.rejectRequest(req.user, userId) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.patch('/members/:userId/role', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    const { role } = roleSchema.parse(req.body);
    res.json({ data: await businessesService.changeRole(req.user, userId, role) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.delete('/members/:userId', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const userId = uuidSchema.parse(req.params.userId);
    res.json({ data: await businessesService.removeMember(req.user, userId) });
  } catch (err) {
    next(err);
  }
});

businessesRouter.post('/leave', requirePermission('business.leave'), async (req, res, next) => {
  try {
    res.json({ data: await businessesService.leaveBusiness(req.user) });
  } catch (err) {
    next(err);
  }
});
