-- =============================================================================
-- Migration 009: Invoice void workflow and send tracking
-- Supports the Member 5 invoice status lifecycle and Admin void approvals
-- Safe to run more than once. Target: PostgreSQL 15+ / Supabase.
-- =============================================================================

BEGIN;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS void_status VARCHAR(20) NOT NULL DEFAULT 'none'
    CHECK (void_status IN ('none', 'pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS void_requested_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_requested_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS void_approved_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_approved_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS void_rejection_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ NULL;

UPDATE invoices
SET
  void_status = 'approved',
  voided_at = COALESCE(voided_at, updated_at)
WHERE status = 'void'
  AND void_status = 'none';

CREATE INDEX IF NOT EXISTS idx_invoices_company_void_status
  ON invoices (company_id, void_status)
  WHERE void_status = 'pending';

COMMIT;
