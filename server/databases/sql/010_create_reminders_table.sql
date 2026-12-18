-- =============================================================================
-- Migration 010: Invoice reminders
-- Tracks one scheduled reminder period per invoice and the email delivery state.
-- Safe to run more than once. Target: PostgreSQL 15+ / Supabase.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL,
  reminder_period VARCHAR(30) NOT NULL,
  offset_days INT NOT NULL,
  scheduled_for DATE NOT NULL,
  sent_at TIMESTAMPTZ NULL,
  recipient_email VARCHAR(255) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error_message TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE reminders
  DROP CONSTRAINT IF EXISTS fk_reminders_invoice_same_company;
ALTER TABLE reminders
  ADD CONSTRAINT fk_reminders_invoice_same_company
  FOREIGN KEY (company_id, invoice_id)
  REFERENCES invoices(company_id, id)
  ON DELETE CASCADE;

ALTER TABLE reminders
  DROP CONSTRAINT IF EXISTS uq_reminders_invoice_period;
ALTER TABLE reminders
  ADD CONSTRAINT uq_reminders_invoice_period
  UNIQUE (invoice_id, reminder_period);

CREATE INDEX IF NOT EXISTS idx_reminders_company_status_scheduled
  ON reminders (company_id, status, scheduled_for);

COMMIT;
