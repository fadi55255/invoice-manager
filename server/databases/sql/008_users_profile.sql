-- =============================================================================
-- Migration 008: Users management & profile
--
-- NO new table: this only extends the existing "users" table (migration 005).
--   phone              -> editable on the profile page
--   last_login_at      -> shown on the users screen
--   deactivated_at     -> when an admin deactivated the account
--   created_by         -> admin who created the account from the users screen
--   membership_status  -> new value 'deactivated' (account kept, login blocked,
--                         can be reactivated by an admin)
--
-- Safe to run more than once. Target: PostgreSQL 15+ / Supabase.
-- =============================================================================

BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone          VARCHAR(50) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_login_at  TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS created_by     UUID        NULL REFERENCES users(id) ON DELETE SET NULL;

-- Allow the new 'deactivated' status (the old values are unchanged).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_membership_status_check;
ALTER TABLE users
  ADD CONSTRAINT users_membership_status_check
  CHECK (membership_status IN ('pending', 'active', 'rejected', 'left', 'deactivated'));

-- A user's e-mail must look like an e-mail (it is the login).
ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_email;
ALTER TABLE users
  ADD CONSTRAINT chk_users_email
  CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$') NOT VALID;

-- Users screen: list the members of one company, filtered by status.
CREATE INDEX IF NOT EXISTS idx_users_company_status
  ON users (company_id, membership_status);

COMMENT ON COLUMN users.phone          IS 'Optional phone number, edited by the user on the profile page.';
COMMENT ON COLUMN users.last_login_at  IS 'Updated at each successful login.';
COMMENT ON COLUMN users.deactivated_at IS 'Set when an admin deactivates the account; NULL when active.';
COMMENT ON COLUMN users.created_by     IS 'Admin who created this account from the users screen (NULL for self-registration).';

COMMIT;
