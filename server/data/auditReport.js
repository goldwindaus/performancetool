// Guide §14 (NFR-08: every state change is "logged and reportable"): the administrator's audit log report.
// Read-only by construction: it only SELECTs, and AuditLog itself refuses UPDATE and DELETE (C-7).
const { sql, getPool } = require('./pool');
const { HttpError, GUID_RE } = require('./repository');
const { diffStates } = require('./masterData');

const MAX_ROWS = 2000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Pure: validates the report filters and returns the SQL conditions with their parameters.
function planAuditQuery(query) {
  const where = [];
  const params = [];
  const add = (cond, name, type, value) => { where.push(cond); params.push({ name, type, value }); };
  if (query.entity_type) add('l.entity_type = @entity_type', 'entity_type', 'text', String(query.entity_type));
  if (query.entity_id) add('l.entity_id = @entity_id', 'entity_id', 'text', String(query.entity_id).toLowerCase());
  if (query.action) add('l.action = @action', 'action', 'text', String(query.action));
  if (query.actor) add('(a.email = @actor OR a.full_name LIKE @actor_like OR l.actor_oid = @actor)', 'actor', 'text', String(query.actor).toLowerCase());
  if (query.from) {
    if (!DATE_RE.test(query.from)) throw new HttpError(400, 'from must be a date (YYYY-MM-DD)');
    add('l.occurred_at >= @from', 'from', 'date', query.from);
  }
  if (query.to) {
    if (!DATE_RE.test(query.to)) throw new HttpError(400, 'to must be a date (YYYY-MM-DD)');
    add('l.occurred_at < DATEADD(DAY, 1, CAST(@to AS DATE))', 'to', 'date', query.to);
  }
  const limit = query.limit === undefined ? 200 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS) throw new HttpError(400, `limit must be 1 to ${MAX_ROWS}`);
  return { where, params, limit };
}

async function auditReport(query, ctx) {
  if (!ctx.isAdmin) throw new HttpError(403, 'Only an administrator can read the audit log');
  const { where, params, limit } = planAuditQuery(query || {});
  const pool = await getPool();
  const request = pool.request();
  for (const p of params) request.input(p.name, p.type === 'date' ? sql.Date : sql.NVarChar(254), p.value);
  if (query.actor) request.input('actor_like', sql.NVarChar(260), `%${String(query.actor)}%`);
  const r = await request.query(`
    SELECT TOP (${limit}) l.log_id, l.occurred_at, l.actor_oid, a.full_name AS actor_name, a.email AS actor_email,
           l.entity_type, l.entity_id, l.action, l.previous_state, l.new_state
    FROM dbo.AuditLog l
    LEFT JOIN dbo.Employee a ON a.employee_id = l.actor_employee_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY l.occurred_at DESC, l.log_id DESC`);
  return r.recordset.map(row => ({
    id: String(row.log_id),
    at: row.occurred_at.toISOString(),
    actor_name: row.actor_name || null,
    actor_email: row.actor_email || null,
    actor_oid: row.actor_oid,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    action: row.action,
    changes: diffStates(row.previous_state && JSON.parse(row.previous_state), row.new_state && JSON.parse(row.new_state)),
  }));
}

module.exports = { auditReport, planAuditQuery, MAX_ROWS, GUID_RE };
