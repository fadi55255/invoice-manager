import { defineConfig } from 'vitest/config';

// These suites use node:test and run after Vitest through `npm test`.
const nodeTestFiles = [
  'tests/contacts.test.js',
  'tests/dashboard.metrics.test.js',
  'tests/dashboard.totals.test.js',
  'tests/invoice.calculations.test.js',
  'tests/invoice.numbering.test.js',
  'tests/invoice.validation.test.js',
  'tests/invoices.test.js',
  'tests/invoices.export.test.js',
  'tests/payments.export.test.js',
  'tests/reminders.manual-log.test.js',
  'tests/search.escaping.test.js',
  'tests/profile.isolation.test.js',
  'tests/profile.test.js',
  'tests/purchase-invoices.test.js',
];

export default defineConfig({
  test: {
    exclude: [...nodeTestFiles, '**/node_modules/**', '**/dist/**'],
  },
});
