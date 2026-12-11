import { Router } from 'express';
import { authenticate, requireCompany, requirePermission } from '../../middleware/auth.js';
import { dashboardService } from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.use(authenticate, requireCompany);

// GET /api/dashboard — totals of the logged-in user's company (every role can read it).
dashboardRouter.get('/', requirePermission('reports.read'), async (req, res, next) => {
  try {
    res.json({ data: await dashboardService.getDashboard(req.user.company_id) });
  } catch (error) {
    next(error);
  }
});
