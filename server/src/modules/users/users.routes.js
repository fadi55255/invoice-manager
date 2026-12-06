import { Router } from 'express';
import {
  authenticate,
  requireCompany,
  requirePermission,
} from '../../middleware/auth.js';
import { usersService } from './users.service.js';
import {
  changeRoleSchema,
  createUserSchema,
  userIdParamSchema,
} from './users.validation.js';

/**
 * /api/users — users screen (admin only, see docs/PERMISSIONS.md).
 * Every route works only inside the admin's own company.
 */
export const usersRouter = Router();

usersRouter.use(authenticate, requireCompany);

// List the company's users (active, pending, deactivated).
usersRouter.get('/', requirePermission('members.read'), async (req, res, next) => {
  try {
    res.json({ data: await usersService.listUsers(req.user) });
  } catch (err) {
    next(err);
  }
});

// Create a user directly in the company.
usersRouter.post('/', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const input = createUserSchema.parse(req.body);
    const { user, temporaryPassword } = await usersService.createUser(req.user, input);
    res.status(201).json({ data: user, temporaryPassword });
  } catch (err) {
    next(err);
  }
});

// Change a user's role.
usersRouter.patch('/:id/role', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const { id } = userIdParamSchema.parse(req.params);
    const { role } = changeRoleSchema.parse(req.body);
    res.json({ data: await usersService.changeRole(req.user, id, role) });
  } catch (err) {
    next(err);
  }
});

// Deactivate: the account is kept but can no longer log in.
usersRouter.patch('/:id/deactivate', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const { id } = userIdParamSchema.parse(req.params);
    res.json({ data: await usersService.deactivateUser(req.user, id) });
  } catch (err) {
    next(err);
  }
});

// Reactivate a deactivated account.
usersRouter.patch('/:id/reactivate', requirePermission('members.manage'), async (req, res, next) => {
  try {
    const { id } = userIdParamSchema.parse(req.params);
    res.json({ data: await usersService.reactivateUser(req.user, id) });
  } catch (err) {
    next(err);
  }
});
