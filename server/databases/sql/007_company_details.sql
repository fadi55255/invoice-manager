-- =============================================================================
-- Migration 007: Company details (shown on the settings page and on invoices)
--   name        -> already exists (migration 005)
--   address     -> address, city, postal_code, country
--   contact     -> phone, email
--   legal       -> tax_id (NIF / RC)
--   logo        -> logo_url: an https:// URL or a small data:image/... URL (max ~700 KB)
--
-- Safe to run more than once. Target: PostgreSQL 15+ / Supabase.
-- =============================================================================

BEGIN;

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS address     TEXT         NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city        VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20)  NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country     VARCHAR(120) NOT NULL DEFAULT 'Algérie',
  ADD COLUMN IF NOT EXISTS phone       VARCHAR(50)  NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email       VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tax_id      VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS logo_url    TEXT         NULL,
  ADD COLUMN IF NOT EXISTS updated_by  UUID         NULL REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE companies DROP CONSTRAINT IF EXISTS chk_companies_email;
ALTER TABLE companies
  ADD CONSTRAINT chk_companies_email
  CHECK (email = '' OR email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$');

ALTER TABLE companies DROP CONSTRAINT IF EXISTS chk_companies_logo_url;
ALTER TABLE companies
  ADD CONSTRAINT chk_companies_logo_url
  CHECK (
    logo_url IS NULL
    OR (
      char_length(logo_url) <= 1000000
      AND (logo_url LIKE 'https://%' OR logo_url ~ '^data:image/(png|jpeg|webp);base64,')
    )
  );

COMMENT ON COLUMN companies.address  IS 'Street address printed on invoices.';
COMMENT ON COLUMN companies.tax_id   IS 'NIF / Registre de commerce, printed on invoices.';
COMMENT ON COLUMN companies.logo_url IS 'Company logo: https URL or base64 data URL (png, jpeg, webp).';

COMMIT;
