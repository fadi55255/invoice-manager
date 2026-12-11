import { computeTotals } from './dashboard.calculations.js';
import { dashboardRepository } from './dashboard.repository.js';

export const dashboardService = {
  /** Dashboard numbers of one company (see docs/design/DASHBOARD.md). */
  async getDashboard(companyId, now = new Date()) {
    const invoices = await dashboardRepository.listInvoices(companyId);
    return {
      totals: computeTotals(invoices),
      generatedAt: now.toISOString(),
    };
  },
};
