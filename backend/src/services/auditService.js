import { db } from '../config/db.js';
import { getClientIp } from './authService.js';

export async function logAudit(
  txOrNull,
  {
    req = null,
    user = null,
    caveId = null,
    action,
    entityType = '',
    entityId = null,
    summary,
    oldData = null,
    newData = null,
  }
) {
  const executor = txOrNull || db;
  const effectiveUser = user || req?.user || null;
  const ip = req ? getClientIp(req) : '';

  try {
    await executor.query(
      `INSERT INTO audit_logs
       (user_id, user_name, user_role, cave_id, action, entity_type, entity_id, summary, old_data, new_data, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        effectiveUser?.id || null,
        effectiveUser?.full_name || 'Système',
        effectiveUser?.role || '',
        caveId ?? effectiveUser?.cave_id ?? null,
        String(action),
        String(entityType || ''),
        entityId ? Number(entityId) : null,
        String(summary),
        oldData ? JSON.stringify(oldData) : null,
        newData ? JSON.stringify(newData) : null,
        ip,
      ]
    );
  } catch (err) {
    console.error('[AUDIT_ERROR]', err.message);
  }
}
