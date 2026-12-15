-- Invoice attachments are stored on the application server in the git-ignored
-- uploads directory. This table stores metadata and company-scoped file paths.

BEGIN;

CREATE TABLE IF NOT EXISTS invoice_attachments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id    UUID NOT NULL,
  company_id    UUID NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  storage_path  VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL
                CHECK (mime_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes    BIGINT NOT NULL
                CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  uploaded_by   UUID NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_invoice_attachments_company
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT,
  CONSTRAINT fk_invoice_attachments_invoice_same_company
    FOREIGN KEY (company_id, invoice_id)
    REFERENCES invoices(company_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_invoice_attachments_company_invoice_created
  ON invoice_attachments (company_id, invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoice_attachments_company_id
  ON invoice_attachments (company_id, id);

ALTER TABLE invoice_attachments ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE invoice_attachments IS
  'Metadata for private invoice files stored on the application server; all API reads are company-scoped.';

COMMIT;
