// Maintained reference values (FR-31, guide §10.5, §12.4). Readable by every signed-in user, because the
// forms offer them; maintained by the administrative role only. Codes are permanent once created, since
// records hold them: a value is retired by deactivating it, never deleted.
const { sql, getPool } = require('./pool');
const { appendAudit } = require('./audit');
const { HttpError, inTransaction } = require('./repository');

const CATEGORIES = ['fte_function', 'project_stage', 'project_type_1', 'project_type_2', 'criteria_tier'];
// The three criteria tiers map onto fixed objective fields, so only their labels are maintained.
const FIXED_CATEGORIES = ['criteria_tier'];

const actorOf = ctx => ({ oid: ctx.oid, employeeId: ctx.employeeId || null });

function requireAdmin(ctx) {
  if (!ctx.isAdmin) throw new HttpError(403, 'Only an administrator can maintain reference data');
}

// Pure: validates and normalises a create or update body.
function planReferenceValue(body, { creating }) {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Body must be an object');
  const out = {};
  if (creating) {
    if (!CATEGORIES.includes(body.category)) throw new HttpError(400, `category must be one of: ${CATEGORIES.join(', ')}`);
    if (FIXED_CATEGORIES.includes(body.category)) throw new HttpError(400, `${body.category} values are fixed; only their labels can change`);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 80) throw new HttpError(400, 'code is required (up to 80 characters)');
    out.category = body.category;
    out.code = code;
  }
  if (body.label !== undefined || creating) {
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    if (!label || label.length > 200) throw new HttpError(400, 'label is required (up to 200 characters)');
    out.label = label;
  }
  if (body.sort_order !== undefined) {
    if (!Number.isInteger(Number(body.sort_order))) throw new HttpError(400, 'sort_order must be an integer');
    out.sort_order = Number(body.sort_order);
  }
  if (body.is_active !== undefined) out.is_active = body.is_active === true || body.is_active === 1 ? 1 : 0;
  return out;
}

const SELECT = `SELECT category, code, label, sort_order, CAST(is_active AS INT) AS is_active FROM dbo.ReferenceValue`;

async function readValue(executor, category, code) {
  const r = await new sql.Request(executor)
    .input('category', sql.NVarChar(40), category)
    .input('code', sql.NVarChar(80), code)
    .query(`${SELECT} WHERE category = @category AND code = @code`);
  return r.recordset[0] || null;
}

async function list() {
  const pool = await getPool();
  const r = await pool.request().query(`${SELECT} ORDER BY category, sort_order, label`);
  return r.recordset;
}

function create(body, ctx) {
  requireAdmin(ctx);
  const v = planReferenceValue(body, { creating: true });
  return inTransaction(async tx => {
    if (await readValue(tx, v.category, v.code)) throw new HttpError(409, `${v.category} '${v.code}' already exists`);
    await new sql.Request(tx)
      .input('category', sql.NVarChar(40), v.category)
      .input('code', sql.NVarChar(80), v.code)
      .input('label', sql.NVarChar(200), v.label)
      .input('sort_order', sql.Int, v.sort_order ?? 0)
      .input('is_active', sql.Bit, v.is_active ?? 1)
      .query(`INSERT INTO dbo.ReferenceValue (category, code, label, sort_order, is_active)
              VALUES (@category, @code, @label, @sort_order, @is_active)`);
    const created = await readValue(tx, v.category, v.code);
    await appendAudit(tx, { actor: actorOf(ctx), entityType: 'ReferenceValue', entityId: `${v.category}:${v.code}`, action: 'create', previous: null, next: created });
    return created;
  });
}

function update(category, code, body, ctx) {
  requireAdmin(ctx);
  const v = planReferenceValue(body, { creating: false });
  if (FIXED_CATEGORIES.includes(category) && v.is_active === 0) throw new HttpError(400, `${category} values cannot be retired`);
  return inTransaction(async tx => {
    const previous = await readValue(tx, category, code);
    if (!previous) return null;
    const sets = Object.keys(v);
    if (!sets.length) throw new HttpError(400, 'Nothing to change');
    const request = new sql.Request(tx)
      .input('category', sql.NVarChar(40), category)
      .input('code', sql.NVarChar(80), code)
      .input('label', sql.NVarChar(200), v.label ?? null)
      .input('sort_order', sql.Int, v.sort_order ?? null)
      .input('is_active', sql.Bit, v.is_active ?? null);
    await request.query(`UPDATE dbo.ReferenceValue SET ${sets.map(c => `[${c}] = @${c}`).join(', ')}
                         WHERE category = @category AND code = @code`);
    const next = await readValue(tx, category, code);
    await appendAudit(tx, { actor: actorOf(ctx), entityType: 'ReferenceValue', entityId: `${category}:${code}`, action: 'update', previous, next });
    return next;
  });
}

module.exports = { list, create, update, planReferenceValue, CATEGORIES };
