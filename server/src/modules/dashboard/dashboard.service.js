import { computeMetrics, computeTotals, monthRange, toISODate } from './dashboard.calculations.js';
import { dashboardRepository } from './dashboard.repository.js';

export const dashboardService = {
  /** Dashboard numbers of one company (see docs/design/DASHBOARD.md). */
  async getDashboard(companyId, now = new Date()) {
    const today = toISODate(now);
    const { from, to } = monthRange(today);
    // Refresh overdue statuses first, otherwise a late invoice still counted as "sent"
    // in the status breakdown while the overdue card already counted it.
    await dashboardRepository.syncOverdueStatuses(companyId);
    const [invoices, payments] = await Promise.all([
      dashboardRepository.listInvoices(companyId),
      dashboardRepository.listPaymentsBetween(companyId, from, to),
    ]);
    return {
      totals: computeTotals(invoices),
      metrics: computeMetrics(invoices, payments, today),
      today,
      generatedAt: now.toISOString(),
    };
  },
};
