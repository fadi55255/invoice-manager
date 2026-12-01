import { query } from '../../config/pool.js';

export async function logActivity({
  entityType,
  entityId,
  action,
  actor,
  companyId,
  metadata = {},
}) {
  try {
    await query(
      `INSERT INTO activity_logs (entity_type, entity_id, action, actor_id, actor_email, actor_role, metadata, company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        entityType,
        entityId,
        action,
        actor?.id ?? null,
        actor?.email ?? null,
        actor?.role ?? null,
        JSON.stringify(metadata),
        // Logs are company-scoped like everything else.
        companyId ?? actor?.company_id ?? null,
      ]
    );
  } catch (err) {
    console.warn('Activity log write skipped:', err?.message || err);
  }
}
