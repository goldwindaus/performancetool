const { sql, getPool } = require('./pool');
const { appendAudit } = require('./audit');
const access = require('./access');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    if (details) this.details = details;
  }
}

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normaliseRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = (k === 'id' || k.endsWith('_id')) && typeof v === 'string' && GUID_RE.test(v) ? v.toLowerCase() : v;
  }
  return out;
}

const warnedUnknown = new Set();

// Pure: splits an API payload into column writes, email references to resolve, and ignored fields.
function planWrite(def, payload, { partial }) {
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError(400, 'Body must be an object');
  }
  const columns = {};
  const refs = {};
  const unknown = [];
  for (const [field, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (def.writable[field]) {
      columns[field] = value === '' && def.writable[field].emptyAsNull ? null : value;
    } else if (def.refs?.[field]) {
      refs[field] = value || null;
    } else if (!def.ignored.includes(field) && field !== 'id' && field !== 'created_date' && field !== 'updated_date') {
      unknown.push(field);
    }
  }
  if (!partial) {
    const missing = Object.entries(def.writable)
      .filter(([f, spec]) => spec.required && (columns[f] === undefined || columns[f] === null || columns[f] === ''))
      .map(([f]) => f);
    if (missing.length) throw new HttpError(400, `Missing required field(s): ${missing.join(', ')}`);
  }
  for (const [field, value] of Object.entries(columns)) {
    const spec = def.writable[field];
    if (spec.required && partial && (value === null || value === '')) {
      throw new HttpError(400, `${field} cannot be empty`);
    }
    if (spec.oneOf && value !== null && !spec.oneOf.includes(value)) {
      throw new HttpError(400, `${field} must be one of: ${spec.oneOf.join(', ')}`);
    }
  }
  return { columns, refs, unknown };
}

// Pure: coerces query-string filter values to the declared filter types and rejects undeclared filters.
function planFilter(def, query) {
  const filters = [];
  for (const [field, raw] of Object.entries(query || {})) {
    const type = def.filterable[field];
    if (!type) throw new HttpError(400, `Cannot filter ${def.name} by ${field}`);
    let value = raw;
    if (type === 'int') {
      value = Number(raw);
      if (!Number.isInteger(value)) throw new HttpError(400, `${field} must be an integer`);
    } else if (type === 'guid') {
      if (!GUID_RE.test(raw)) throw new HttpError(400, `${field} must be an id`);
    }
    filters.push({ field, type, value });
  }
  return filters;
}

const SQL_TYPES = { int: sql.Int, guid: sql.UniqueIdentifier, text: sql.NVarChar(400) };

function bindFilters(request, filters) {
  return filters.map((f, i) => {
    request.input(`f${i}`, SQL_TYPES[f.type], f.value);
    return `v.[${f.field}] = @f${i}`;
  });
}

async function readRows(def, executor, filters = [], scope = null) {
  const request = new sql.Request(executor);
  const where = bindFilters(request, filters);
  if (scope) {
    request.input('me', sql.UniqueIdentifier, scope.me);
    where.push(scope.where);
  }
  const result = await request.query(
    `SELECT * FROM (${def.select}) AS v${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY v.created_date`
  );
  let rows = result.recordset.map(normaliseRow);
  if (def.afterRead && rows.length) rows = await def.afterRead(rows, executor);
  return rows;
}

async function readOne(def, executor, id, scope = null) {
  if (!GUID_RE.test(String(id))) return null;
  const rows = await readRows(def, executor, [{ field: 'id', type: 'guid', value: id }], scope);
  return rows[0] || null;
}

// Only the fields the entity can store take part in authorisation; display-only fields are ignored as before.
function writableSubset(def, payload) {
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError(400, 'Body must be an object');
  }
  return Object.fromEntries(Object.entries(payload).filter(([k, v]) =>
    v !== undefined && ((def.writable[k] && !def.writable[k].serverOnly) || def.refs?.[k])));
}

const actorOf = ctx => ({ oid: ctx.oid, employeeId: ctx.employeeId || null });

async function resolveEmployeeIdByEmail(transaction, email) {
  if (!email) return null;
  const r = await new sql.Request(transaction)
    .input('email', sql.NVarChar(254), email)
    .query('SELECT employee_id FROM dbo.Employee WHERE email = @email');
  if (!r.recordset.length) throw new HttpError(400, `No employee with email ${email}`);
  return r.recordset[0].employee_id;
}

async function validateReferenceValues(def, transaction, columns) {
  for (const [field, category] of Object.entries(def.referenceValues || {})) {
    const value = columns[field];
    if (value === undefined || value === null || value === '') continue;
    const r = await new sql.Request(transaction)
      .input('category', sql.NVarChar(40), category)
      .input('code', sql.NVarChar(80), value)
      .query('SELECT 1 AS ok FROM dbo.ReferenceValue WHERE category = @category AND code = @code AND is_active = 1');
    if (!r.recordset.length) throw new HttpError(400, `${field} '${value}' is not a maintained ${category} value`);
  }
}

async function buildAssignments(def, transaction, plan) {
  if (plan.unknown.length) {
    const fresh = plan.unknown.filter(f => !warnedUnknown.has(`${def.name}.${f}`));
    fresh.forEach(f => warnedUnknown.add(`${def.name}.${f}`));
    if (fresh.length) console.warn(`[${def.name}] ignored unknown field(s): ${fresh.join(', ')}`);
  }
  await validateReferenceValues(def, transaction, plan.columns);
  const assignments = [];
  for (const [field, value] of Object.entries(plan.columns)) {
    const spec = def.writable[field];
    assignments.push({ column: spec.col || field, type: spec.type, value });
  }
  for (const [field, email] of Object.entries(plan.refs)) {
    const spec = def.refs[field];
    assignments.push({ column: spec.col, type: sql.UniqueIdentifier, value: await resolveEmployeeIdByEmail(transaction, email) });
  }
  return assignments;
}

function bindAssignments(request, assignments) {
  assignments.forEach((a, i) => request.input(`a${i}`, a.type, a.value));
}

function mapSqlError(err) {
  if (err instanceof HttpError) return err;
  if (err instanceof access.AccessError) return new HttpError(err.status, err.message);
  const n = err.number ?? err.originalError?.info?.number;
  if (n === 2627 || n === 2601) return new HttpError(409, 'A record with the same key already exists');
  if (n === 547) return new HttpError(409, 'The change conflicts with a related record');
  if (n === 51001) return new HttpError(405, 'Employees are deactivated, not deleted');
  return err;
}

async function inTransaction(fn) {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw mapSqlError(err);
  }
}

function makeRepository(def) {
  async function insertOne(tx, rawPayload, ctx) {
    const actor = actorOf(ctx);
    const payload = await access.authorizeWrite(def.name, 'create', { ctx, tx, previous: null, payload: writableSubset(def, rawPayload) });
    const toWrite = def.beforeWrite ? def.beforeWrite(payload, null) : payload;
    const plan = planWrite(def, toWrite, { partial: false });
    if (def.validate) await def.validate(tx, toWrite, { previous: null, payload: toWrite, ctx });
    const assignments = await buildAssignments(def, tx, plan);
    const request = new sql.Request(tx);
    bindAssignments(request, assignments);
    const cols = assignments.map(a => `[${a.column}]`).join(', ');
    const vals = assignments.map((_, i) => `@a${i}`).join(', ');
    const r = await request.query(
      `INSERT INTO ${def.table} (${cols}) OUTPUT INSERTED.[${def.pk}] AS id VALUES (${vals})`
    );
    const created = await readOne(def, tx, r.recordset[0].id);
    await appendAudit(tx, { actor, entityType: def.name, entityId: created.id, action: 'create', previous: null, next: created });
    if (def.afterWrite) await def.afterWrite(tx, { previous: null, next: created, actor });
    return created;
  }

  async function existsByNaturalKey(tx, payload) {
    const request = new sql.Request(tx);
    const where = def.naturalKey.map((field, i) => {
      const spec = def.writable[field];
      request.input(`k${i}`, spec.type, payload[field]);
      return `[${spec.col || field}] = @k${i}`;
    });
    const r = await request.query(`SELECT 1 AS hit FROM ${def.table} WHERE ${where.join(' AND ')}`);
    return r.recordset.length > 0;
  }

  return {
    def,

    async list(ctx) {
      const pool = await getPool();
      return readRows(def, pool, [], access.readScope(def.name, ctx));
    },

    async filter(query, ctx) {
      const filters = planFilter(def, query);
      const pool = await getPool();
      return readRows(def, pool, filters, access.readScope(def.name, ctx));
    },

    // Out of scope is 403, not 404, once the record is known to exist (guide §9 checkpoint).
    async get(id, ctx) {
      const pool = await getPool();
      const scope = access.readScope(def.name, ctx);
      const row = await readOne(def, pool, id, scope);
      if (row || !scope) return row;
      if (await readOne(def, pool, id)) throw new HttpError(403, 'You do not have access to this record');
      return null;
    },

    create(payload, ctx) {
      return inTransaction(tx => insertOne(tx, payload, ctx));
    },

    // Rows the caller may not create, or that a master data rule refuses (an inactive employee, a retired
    // cost centre), are skipped like rows that already exist; nothing is written for them.
    bulkCreate(items, ctx) {
      return inTransaction(async tx => {
        const created = [];
        for (const item of items) {
          if (def.naturalKey && (await existsByNaturalKey(tx, item))) continue;
          try {
            created.push(await insertOne(tx, item, ctx));
          } catch (err) {
            if (err instanceof access.AccessError && (err.status === 403 || err.inputBlock)) continue;
            throw err;
          }
        }
        return created;
      });
    },

    // Inside a caller's transaction, so a multi-row operation (the month submission) commits or fails as one.
    createIn(tx, payload, ctx) {
      return insertOne(tx, payload, ctx);
    },

    async updateIn(tx, id, rawPayload, ctx) {
      const actor = actorOf(ctx);
      const previous = await readOne(def, tx, id);
      if (!previous) return null;
      const payload = await access.authorizeWrite(def.name, 'update', { ctx, tx, previous, payload: writableSubset(def, rawPayload) });
      const toWrite = def.beforeWrite ? def.beforeWrite(payload, previous) : payload;
      const plan = planWrite(def, toWrite, { partial: true });
      if (def.validate) await def.validate(tx, { ...previous, ...toWrite }, { previous, payload: toWrite, ctx });
      const assignments = await buildAssignments(def, tx, plan);
      if (assignments.length) {
        const request = new sql.Request(tx);
        bindAssignments(request, assignments);
        request.input('id', sql.UniqueIdentifier, id);
        const sets = assignments.map((a, i) => `[${a.column}] = @a${i}`).join(', ');
        await request.query(
          `UPDATE ${def.table} SET ${sets}, updated_at = SYSUTCDATETIME() WHERE [${def.pk}] = @id`
        );
      }
      const next = await readOne(def, tx, id);
      await appendAudit(tx, { actor, entityType: def.name, entityId: previous.id, action: 'update', previous, next });
      if (def.afterWrite) await def.afterWrite(tx, { previous, next, actor });
      return next;
    },

    update(id, rawPayload, ctx) {
      return inTransaction(tx => this.updateIn(tx, id, rawPayload, ctx));
    },

    remove(id, ctx) {
      const actor = actorOf(ctx);
      return inTransaction(async tx => {
        const previous = await readOne(def, tx, id);
        if (!previous) return null;
        await access.authorizeWrite(def.name, 'delete', { ctx, tx, previous, payload: {} });
        if (def.onDelete) {
          const next = await def.onDelete(tx, id, previous);
          await appendAudit(tx, { actor, entityType: def.name, entityId: previous.id, action: def.onDeleteAction, previous, next });
          return next;
        }
        await new sql.Request(tx)
          .input('id', sql.UniqueIdentifier, id)
          .query(`DELETE FROM ${def.table} WHERE [${def.pk}] = @id`);
        await appendAudit(tx, { actor, entityType: def.name, entityId: previous.id, action: 'delete', previous, next: null });
        if (def.afterWrite) await def.afterWrite(tx, { previous, next: null, actor });
        return { id };
      });
    },
  };
}

module.exports = {
  HttpError,
  makeRepository,
  inTransaction,
  readOne,
  readRows,
  writableSubset,
  planWrite,
  planFilter,
  normaliseRow,
  mapSqlError,
  GUID_RE,
};
