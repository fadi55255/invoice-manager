import { query } from '../../config/pool.js';

function mapAttachment(row, includeStoragePath = false) {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    uploadedBy: row.uploaded_by
      ? {
          id: row.uploaded_by,
          name: row.uploader_username || row.uploader_email || 'Utilisateur',
          email: row.uploader_email,
        }
      : null,
    createdAt: row.created_at,
    ...(includeStoragePath ? { storagePath: row.storage_path } : {}),
  };
}

const SELECT_ATTACHMENT = `
  SELECT a.id, a.invoice_id, a.company_id, a.original_name, a.storage_path,
         a.mime_type, a.size_bytes, a.uploaded_by, a.created_at,
         u.username AS uploader_username, u.email AS uploader_email
  FROM invoice_attachments a
  LEFT JOIN users u ON u.id = a.uploaded_by AND u.company_id = a.company_id
`;

export const attachmentsRepository = {
  async invoiceExists(invoiceId, companyId) {
    const result = await query(
      'SELECT id FROM invoices WHERE id = $1 AND company_id = $2',
      [invoiceId, companyId]
    );
    return result.rowCount > 0;
  },

  async create(invoiceId, companyId, userId, data) {
    const result = await query(
      `INSERT INTO invoice_attachments
         (invoice_id, company_id, original_name, storage_path, mime_type, size_bytes, uploaded_by)
       SELECT i.id, i.company_id, $3, $4, $5, $6, $7
       FROM invoices i
       WHERE i.id = $1 AND i.company_id = $2
       RETURNING id, invoice_id, company_id, original_name, storage_path,
                 mime_type, size_bytes, uploaded_by, created_at`,
      [
        invoiceId,
        companyId,
        data.originalName,
        data.storagePath,
        data.mimeType,
        data.sizeBytes,
        userId,
      ]
    );
    return result.rows[0] ? mapAttachment(result.rows[0]) : null;
  },

  async listForInvoice(invoiceId, companyId) {
    const result = await query(
      `${SELECT_ATTACHMENT}
       WHERE a.invoice_id = $1 AND a.company_id = $2
       ORDER BY a.created_at DESC, a.id`,
      [invoiceId, companyId]
    );
    return result.rows.map((row) => mapAttachment(row));
  },

  async findById(id, companyId) {
    const result = await query(
      `${SELECT_ATTACHMENT}
       WHERE a.id = $1 AND a.company_id = $2`,
      [id, companyId]
    );
    return result.rows[0] ? mapAttachment(result.rows[0], true) : null;
  },

  async deleteById(id, companyId) {
    const result = await query(
      `DELETE FROM invoice_attachments
       WHERE id = $1 AND company_id = $2
       RETURNING id, invoice_id, company_id, original_name, storage_path,
                 mime_type, size_bytes, uploaded_by, created_at`,
      [id, companyId]
    );
    return result.rows[0] ? mapAttachment(result.rows[0], true) : null;
  },
};
