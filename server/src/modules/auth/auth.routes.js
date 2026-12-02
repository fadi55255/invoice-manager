import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { authService } from './auth.service.js';
import { loginSchema, registerSchema } from './auth.validation.js';

export const authRouter = Router();

authRouter.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse({
      ...req.body,
      mode: req.body.mode || (req.body.businessName ? 'create_business' : req.body.businessIdentifier ? 'join_business' : undefined),
      business_name: req.body.business_name ?? req.body.businessName,
      business_identifier: req.body.business_identifier ?? req.body.businessIdentifier,
    });
    const result = await authService.register(data);
    res.status(result.status === 'pending' ? 202 : 201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const result = await authService.login(data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const result = await authService.getCurrentUser(req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', authenticate, async (req, res, next) => {
  try {
    await logActivity({
      entityType: 'user',
      entityId: req.user.id,
      action: 'auth.logout',
      actor: req.user,
    });
    res.json({ success: true, message: 'Déconnexion effectuée.' });
  } catch (err) {
    next(err);
  }
});
