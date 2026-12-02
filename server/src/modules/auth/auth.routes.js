import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { logActivity } from '../activity-logs/activityLog.js';
import { authService } from './auth.service.js';
import { loginSchema, registerSchema } from './auth.validation.js';

export const authRouter = Router();

authRouter.post('/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse({
      ...req.body,
      mode:
        req.body.mode ||
        (req.body.businessName
          ? 'create_business'
          : req.body.businessIdentifier
            ? 'join_business'
            : undefined),
      business_name: req.body.business_name ?? req.body.businessName,
      business_identifier:
        req.body.business_identifier ?? req.body.businessIdentifier,
    });
    const result = await authService.register(input);
    res.status(result.status === 'pending' ? 202 : 201).json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    res.json(await authService.login(input));
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    res.json(await authService.getCurrentUser(req.user.id));
  } catch (error) {
    next(error);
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
  } catch (error) {
    next(error);
  }
});
