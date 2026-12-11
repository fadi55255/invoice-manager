import { computeMetrics, computeTotals, monthRange, toISODate } from './dashboard.calculations.js';
import { dashboardRepository } from './dashboard.repository.js';

export const dashboardService = {
  /** Dashboard numbers of one company (see docs/design/DASHBOARD.md). */
  async getDashboard(companyId, now = new Date()) {
    const today = toISODate(now);
    const { from, to } = monthRange(today);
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
