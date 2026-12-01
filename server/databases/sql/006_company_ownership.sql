-- =============================================================================
-- Migration 006: Company ownership of users and business records
--
-- Every business record now belongs to exactly one company:
--   companies 1 ─┬─ * users           (already had company_id, migration 005)
--                ├─ * contacts        (company_id NOT NULL)
--                ├─ * invoices        (company_id NOT NULL, contact must be in the same company)
--                ├─ * payments        (company_id NOT NULL, invoice must be in the same company)
--                ├─ * invoice_counters(numbering restarts per company: INV-2026-0001 for each)
--                └─ * activity_logs   (company_id NULL for events with no company, e.g. rejected request)
-- invoice_items belong to their invoice, so they inherit its company.
--
-- Existing rows without a company (the seed data of migration 003) are moved to
-- a "demo" company with identifier BIZ-DEMO00 so that nothing becomes orphaned.
--
-- Safe to run more than once. Target: PostgreSQL 15+ / Supabase.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Company owner (the user who created the company)
-- -----------------------------------------------------------------------------
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS owner_id UUID NULL REFERENCES users(id) ON DELETE SET NULL;

-- Existing companies: the oldest admin is the owner.
UPDATE companies c
SET owner_id = (
  SELECT u.id FROM users u
  WHERE u.company_id = c.id AND u.role = 'admin'
  ORDER BY u.created_at ASC
  LIMIT 1
)
WHERE c.owner_id IS NULL;

COMMENT ON COLUMN companies.owner_id IS 'User who created the company. Kept for history; permissions come from users.role.';

-- -----------------------------------------------------------------------------
-- 2. company_id column on every business table (nullable while we backfill)
-- -----------------------------------------------------------------------------
ALTER TABLE contacts      ADD COLUMN IF NOT EXISTS company_id UUID NULL;
ALTER TABLE invoices      ADD COLUMN IF NOT EXISTS company_id UUID NULL;
ALTER TABLE payments      ADD COLUMN IF NOT EXISTS company_id UUID NULL;
ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS company_id UUID NULL;

-- -----------------------------------------------------------------------------
-- 3. Backfill: rows created before this migration go to the demo company
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  demo_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM contacts WHERE company_id IS NULL)
     OR EXISTS (SELECT 1 FROM invoices WHERE company_id IS NULL) THEN

    INSERT INTO companies (name, identifier)
    VALUES ('Entreprise de démonstration', 'BIZ-DEMO00')
    ON CONFLICT (identifier) DO NOTHING;

    SELECT id INTO demo_id FROM companies WHERE identifier = 'BIZ-DEMO00';

    UPDATE contacts SET company_id = demo_id WHERE company_id IS NULL;
  END IF;
END $$;

-- An invoice belongs to the company of its contact.
UPDATE invoices i
SET company_id = c.company_id
FROM contacts c
WHERE i.contact_id = c.id AND i.company_id IS NULL;

-- A payment belongs to the company of its invoice.
UPDATE payments p
SET company_id = i.company_id
FROM invoices i
WHERE p.invoice_id = i.id AND p.company_id IS NULL;

-- Activity logs: use the actor's company when we know it.
UPDATE activity_logs a
SET company_id = u.company_id
FROM users u
WHERE a.actor_id = u.id AND a.company_id IS NULL;

-- -----------------------------------------------------------------------------
-- 4. Make ownership mandatory + foreign keys to companies
--    (RESTRICT: a company that still has financial records cannot be deleted)
-- -----------------------------------------------------------------------------
ALTER TABLE contacts ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE invoices ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE payments ALTER COLUMN company_id SET NOT NULL;

-- Drop dependent constraints first so the script can be re-run.
ALTER TABLE payments      DROP CONSTRAINT IF EXISTS fk_payments_invoice_same_company;
ALTER TABLE invoices      DROP CONSTRAINT IF EXISTS fk_invoices_contact_same_company;
ALTER TABLE contacts      DROP CONSTRAINT IF EXISTS fk_contacts_company;
ALTER TABLE invoices      DROP CONSTRAINT IF EXISTS fk_invoices_company;
ALTER TABLE payments      DROP CONSTRAINT IF EXISTS fk_payments_company;
ALTER TABLE activity_logs DROP CONSTRAINT IF EXISTS fk_activity_logs_company;
ALTER TABLE contacts      DROP CONSTRAINT IF EXISTS uq_contacts_company_id_id;
ALTER TABLE invoices      DROP CONSTRAINT IF EXISTS uq_invoices_company_id_id;

ALTER TABLE contacts
  ADD CONSTRAINT fk_contacts_company
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT;
ALTER TABLE invoices
  ADD CONSTRAINT fk_invoices_company
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT;
ALTER TABLE payments
  ADD CONSTRAINT fk_payments_company
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT;
ALTER TABLE activity_logs
  ADD CONSTRAINT fk_activity_logs_company
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL;

-- -----------------------------------------------------------------------------
-- 5. Cross-company protection inside the database itself:
--    an invoice can only point to a contact of the SAME company,
--    a payment can only point to an invoice of the SAME company.
-- -----------------------------------------------------------------------------
ALTER TABLE contacts ADD CONSTRAINT uq_contacts_company_id_id UNIQUE (company_id, id);
ALTER TABLE invoices ADD CONSTRAINT uq_invoices_company_id_id UNIQUE (company_id, id);

ALTER TABLE invoices
  ADD CONSTRAINT fk_invoices_contact_same_company
  FOREIGN KEY (company_id, contact_id) REFERENCES contacts(company_id, id) ON DELETE RESTRICT;
ALTER TABLE payments
  ADD CONSTRAINT fk_payments_invoice_same_company
  FOREIGN KEY (company_id, invoice_id) REFERENCES invoices(company_id, id) ON DELETE RESTRICT;

-- -----------------------------------------------------------------------------
-- 6. Uniqueness is now per company
-- -----------------------------------------------------------------------------
-- Two companies may each have an invoice INV-2026-0001.
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_company_number
  ON invoices (company_id, number);

-- Two companies may each have a contact with the same e-mail.
DROP INDEX IF EXISTS uq_contacts_active_email;
CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_company_active_email
  ON contacts (company_id, LOWER(email))
  WHERE is_archived = FALSE;

-- -----------------------------------------------------------------------------
-- 7. Indexes: every list query filters by company first
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_contacts_company_created  ON contacts (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_company_issue    ON invoices (company_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_company_status   ON invoices (company_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_company_id       ON payments (company_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_company     ON activity_logs (company_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 8. Invoice numbering restarts for each company
--    Old key: (prefix, year)   New key: (company_id, prefix, year)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoice_counters'
      AND column_name = 'company_id'
  ) THEN
    ALTER TABLE invoice_counters DROP CONSTRAINT IF EXISTS invoice_counters_pkey;
    ALTER TABLE invoice_counters ADD COLUMN company_id UUID NULL;

    -- Old global counters are replaced by per-company counters rebuilt from
    -- the invoices that exist, so the next number follows each company's last one.
    DELETE FROM invoice_counters;
    INSERT INTO invoice_counters (company_id, prefix, year, last_number)
    SELECT company_id,
           split_part(number, '-', 1),
           split_part(number, '-', 2)::int,
           MAX(split_part(number, '-', 3)::int)
    FROM invoices
    WHERE number ~ '^(INV|PUR)-[0-9]{4}-[0-9]+$'
    GROUP BY 1, 2, 3;

    ALTER TABLE invoice_counters ALTER COLUMN company_id SET NOT NULL;
    ALTER TABLE invoice_counters
      ADD CONSTRAINT invoice_counters_pkey PRIMARY KEY (company_id, prefix, year);
    ALTER TABLE invoice_counters
      ADD CONSTRAINT fk_invoice_counters_company
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 9. Supabase: block direct access through the public REST API (anon key).
--    The Express server connects as the table owner, which is not affected.
-- -----------------------------------------------------------------------------
ALTER TABLE companies     ENABLE ROW LEVEL SECURITY;
ALTER TABLE users         ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices      ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

COMMENT ON COLUMN contacts.company_id IS 'Owning company. Every query must filter on it (company isolation).';
COMMENT ON COLUMN invoices.company_id IS 'Owning company. Must equal the company of contact_id (enforced by FK).';
COMMENT ON COLUMN payments.company_id IS 'Owning company. Must equal the company of invoice_id (enforced by FK).';

COMMIT;
