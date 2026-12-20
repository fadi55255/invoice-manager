import express from 'express';
import cors from 'cors';
import { contactsRouter } from './modules/contacts/contacts.routes.js';
import { invoicesRouter } from './modules/invoices/invoices.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { paymentsRouter } from './modules/payments/payments.routes.js';
import { businessesRouter } from './modules/businesses/businesses.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { profileRouter } from './modules/profile/profile.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { attachmentsRouter } from './modules/attachments/attachments.routes.js';
import { remindersRouter } from './modules/reminders/reminders.routes.js';

const app = express();

// 1. Global middleware (always before routes)
app.use(
  cors({
    origin: process.env.CLIENT_URL || process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// 2. Routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api/contacts', contactsRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/attachments', attachmentsRouter);
app.use('/api/auth', authRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/business', businessesRouter);
app.use('/api/users', usersRouter);
app.use('/api/profile', profileRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/reminders', remindersRouter);

// 3. Error handlers (always after all routes)
app.use(notFoundHandler);
app.use(errorHandler);

export default app;