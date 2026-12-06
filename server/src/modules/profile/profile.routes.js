import { Router } from 'express';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import { profileService } from './profile.service.js';
import {
  changePasswordSchema,
  updateProfileSchema,
} from './profile.validation.js';

/**
 * /api/profile — the logged-in user's OWN account.
 * On purpose there is no "/:id" route: the user is always req.user, so nobody
 * can read or change another user's profile through this API.
 */
export const profileRouter = Router();

profileRouter.use(authenticate, requireCompany);

profileRouter.get('/', requirePermission('profile.read'), async (req, res, next) => {
  try {
    res.json({ data: await profileService.getProfile(req.user) });
  } catch (err) {
    next(err);
  }
});

profileRouter.patch('/', requirePermission('profile.update'), async (req, res, next) => {
  try {
    const input = updateProfileSchema.parse(req.body);
    res.json({ data: await profileService.updateProfile(req.user, input) });
  } catch (err) {
    next(err);
  }
});

profileRouter.patch('/password', requirePermission('profile.update'), async (req, res, next) => {
  try {
    const input = changePasswordSchema.parse(req.body);
    await profileService.changePassword(req.user, input);
    res.json({ success: true, message: 'Mot de passe mis à jour.' });
  } catch (err) {
    next(err);
  }
});
