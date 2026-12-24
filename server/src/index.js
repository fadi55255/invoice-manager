import 'dotenv/config';
import app from './app.js';
import { startOverdueInvoicesJob } from './jobs/overdueInvoices.job.js';
import { startInvoiceRemindersJob } from './jobs/invoiceReminders.job.js';
import { verifyEmailConnection } from './shared/email/email.service.js';

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  verifyEmailConnection();
});

startOverdueInvoicesJob();
startInvoiceRemindersJob();
