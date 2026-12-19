-- Sprint 3 (Member 3): Add supplier_reference to invoices for purchase invoices.
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS supplier_reference VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_invoices_company_supplier_ref
  ON invoices (company_id, supplier_reference)
  WHERE supplier_reference IS NOT NULL;
