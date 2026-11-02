// Stage 6 FTE workflow (guide §11; Build Decision Register decisions 23, 25, 26 and 27): submission
// periods with the server-side auto-fill, the Finance forecast upload, and the delegated capability that
// permits it. The forecast takes no Budget Owner approval or dispute [PCR-FIN-03 · APPROVED 2026-10-28].
const { sql, getPool } = require('./pool');
const { appendAudit } = require('./audit');
const { HttpError, inTransaction, readOne, readRows } = require('./repository');
const { AccessError, todayInSydney } = require('./access');
const { FTEAllocation, FTEActual, Employee } = require('./definitions');

const actorOf = ctx => ({ oid: ctx.oid, employeeId: ctx.employeeId || null });
const QUARTERS = ['q1_fte', 'q2_fte', 'q3_fte', 'q4_fte'];
const CAPABILITIES = ['forecast_upload', 'month_end', 'cost_centre_register', 'employee_records'];
const pad = n => String(n).padStart(2, '0');
const isoDate = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

function requireAdmin(ctx, what) {
  if (!ctx.isAdmin) throw new HttpError(403, `Only an administrator can ${what}`);
}

function parseYearMonth(year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'year must be a four-digit year');
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new HttpError(400, 'month must be 1 to 12');
  return { year: y, month: m };
}

// ---- Submission periods (§11.4, §11.5) ----------------------------------------------------------

function periodRow(r, today = todayInSydney()) {
  const closesOn = isoDate(r.closes_on);
  return { year: r.year, month: r.month, closes_on: closesOn, opened_at: r.opened_at.toISOString(), is_open: today <= closesOn };
}

async function listPeriods() {
  const pool = await getPool();
  const r = await pool.request().query('SELECT year, month, closes_on, opened_at FROM dbo.SubmissionPeriod ORDER BY year DESC, month DESC');
  return r.recordset.map(row => periodRow(row));
}

// Pure: the default close is the 25th of the period's own month (Sesame Cai, 28 October 2026).
function defaultClosesOn(year, month) {
  return `${year}-${pad(month)}-25`;
}

// Creates the month's draft rows from the forecast allocations, once per employee, cost centre and month,
// for employees still on the payroll that month and active cost centres. Replaces the client auto-fill.
async function autofill(tx, year, month, actor) {
  const quarter = QUARTERS[Math.floor((month - 1) / 3)];
  const r = await new sql.Request(tx)
    .input('year', sql.SmallInt, year)
    .input('month', sql.TinyInt, month)
    .query(`INSERT INTO dbo.FteActual (employee_id, cost_centre_id, year, month, forecast_fte, actual_fte, status)
            OUTPUT INSERTED.actual_id, INSERTED.employee_id, INSERTED.cost_centre_id, INSERTED.forecast_fte
            SELECT a.employee_id, a.cost_centre_id, @year, @month, a.${quarter}, a.${quarter}, 'draft'
            FROM dbo.FteAllocation a
            JOIN dbo.Employee e ON e.employee_id = a.employee_id
            JOIN dbo.CostCentre c ON c.cost_centre_id = a.cost_centre_id
            WHERE a.year = @year AND a.${quarter} > 0
              AND c.status = 'active'
              AND (e.status <> 'inactive'
                   OR YEAR(e.termination_date) * 12 + MONTH(e.termination_date) + 1 >= @year * 12 + @month)
              AND NOT EXISTS (SELECT 1 FROM dbo.FteActual t
                              WHERE t.employee_id = a.employee_id AND t.cost_centre_id = a.cost_centre_id
                                AND t.year = @year AND t.month = @month)`);
  for (const row of r.recordset) {
    await appendAudit(tx, {
      actor, entityType: 'FTEActual', entityId: row.actual_id.toLowerCase(), action: 'autofill', previous: null,
      next: { employee_id: row.employee_id.toLowerCase(), project_id: row.cost_centre_id.toLowerCase(), year, month, forecast_fte: row.forecast_fte, status: 'draft' },
    });
  }
  return r.recordset.length;
}

// Decision 30: an administrator, or the holder of the month_end capability (Finance), runs the month.
async function requireMonthEnd(executor, ctx, what) {
  if (ctx.isAdmin) return;
  if (await hasCapability(executor, ctx.employeeId, 'month_end')) return;
  throw new HttpError(403, `You do not have the month-end permission to ${what}`);
}

// Opens a month, or changes its close date. Re-running it fills rows for allocations added since.
function openPeriod(yearParam, monthParam, body, ctx) {
  const { year, month } = parseYearMonth(yearParam, monthParam);
  const closesOn = body?.closes_on ?? defaultClosesOn(year, month);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(closesOn) || Number.isNaN(Date.parse(closesOn))) throw new HttpError(400, 'closes_on must be a date (YYYY-MM-DD)');
  return inTransaction(async tx => {
    await requireMonthEnd(tx, ctx, 'open a submission month');
    // Opening a month after its 25th needs a close date chosen on purpose; a past date given explicitly closes it.
    if (body?.closes_on === undefined && closesOn < todayInSydney()) {
      throw new HttpError(409, `The default close date ${closesOn} has passed; choose a later close date to open ${year}-${pad(month)}`);
    }
    const prev = await new sql.Request(tx).input('year', sql.SmallInt, year).input('month', sql.TinyInt, month)
      .query('SELECT year, month, closes_on, opened_at FROM dbo.SubmissionPeriod WHERE year = @year AND month = @month');
    const previous = prev.recordset[0] ? periodRow(prev.recordset[0]) : null;
    const request = new sql.Request(tx).input('year', sql.SmallInt, year).input('month', sql.TinyInt, month)
      .input('closes_on', sql.Date, closesOn).input('oid', sql.NVarChar(64), ctx.oid);
    await request.query(previous
      ? 'UPDATE dbo.SubmissionPeriod SET closes_on = @closes_on, updated_at = SYSUTCDATETIME() WHERE year = @year AND month = @month'
      : 'INSERT INTO dbo.SubmissionPeriod (year, month, closes_on, opened_by_oid) VALUES (@year, @month, @closes_on, @oid)');
    const r = await new sql.Request(tx).input('year', sql.SmallInt, year).input('month', sql.TinyInt, month)
      .query('SELECT year, month, closes_on, opened_at FROM dbo.SubmissionPeriod WHERE year = @year AND month = @month');
    const period = periodRow(r.recordset[0]);
    const actor = actorOf(ctx);
    await appendAudit(tx, { actor, entityType: 'SubmissionPeriod', entityId: `${year}-${pad(month)}`, action: previous ? 'update' : 'open', previous, next: period });
    const created = period.is_open ? await autofill(tx, year, month, actor) : 0;
    return { ...period, rows_created: created };
  });
}

// The month-end export (decision 29): every actual for the month, to the administrator or month_end holder
// only. It does not widen what the holder reads anywhere else.
async function monthActuals(yearParam, monthParam, ctx) {
  const { year, month } = parseYearMonth(yearParam, monthParam);
  const pool = await getPool();
  await requireMonthEnd(pool, ctx, 'export a month');
  return readRows(FTEActual, pool, [
    { field: 'year', type: 'int', value: year },
    { field: 'month', type: 'int', value: month },
  ]);
}

// Decision 32: an employee's month is submitted as a whole and must total their contracted FTE. Every row
// goes through the ordinary actual rules (who may enter, the open month, input blocks, the cap); rows that
// go down are written before rows that go up, so the cap never sees a passing overshoot.
function submitMonth(body, ctx) {
  const { year, month } = parseYearMonth(body?.year, body?.month);
  const employeeId = String(body?.employee_id || '');
  const rows = Array.isArray(body?.rows) ? body.rows : null;
  if (!/^[0-9a-f-]{36}$/i.test(employeeId)) throw new HttpError(400, 'employee_id is required');
  if (!rows) throw new HttpError(400, 'rows must be a list of { project_id, actual_fte, notes }');
  const { makeRepository } = require('./repository');
  const repo = makeRepository(FTEActual);
  const submitCtx = { ...ctx, monthSubmission: true };
  return inTransaction(async tx => {
    const existing = await readRows(FTEActual, tx, [
      { field: 'employee_id', type: 'guid', value: employeeId },
      { field: 'year', type: 'int', value: year },
      { field: 'month', type: 'int', value: month },
    ]);
    const byCc = new Map(existing.map(a => [a.project_id, a]));
    const seen = new Set();
    const plan = rows.map((r, i) => {
      const projectId = String(r?.project_id || '').toLowerCase();
      const value = Number(r?.actual_fte);
      if (!projectId || seen.has(projectId)) throw new HttpError(400, `Row ${i + 1}: each cost centre appears once, with a project_id`);
      if (!Number.isFinite(value) || value < 0 || value > 2) throw new HttpError(400, `Row ${i + 1}: actual_fte must be an FTE between 0 and 2`);
      seen.add(projectId);
      const current = byCc.get(projectId);
      return { projectId, value, notes: r.notes, current, delta: value - (current ? Number(current.adjusted_fte ?? current.actual_fte) : 0) };
    });
    // Rows already in the month but not sent keep their value and are submitted with it.
    for (const a of existing) {
      if (!seen.has(a.project_id) && a.status !== 'approved' && a.status !== 'adjusted') {
        plan.push({ projectId: a.project_id, value: Number(a.actual_fte), notes: undefined, current: a, delta: 0 });
      }
    }
    plan.sort((a, b) => a.delta - b.delta);
    const written = [];
    for (const p of plan) {
      if (p.current && ['approved', 'adjusted', 'submitted'].includes(p.current.status) && p.delta === 0 && p.notes === undefined) continue;
      if (p.current && ['approved', 'adjusted'].includes(p.current.status)) throw new HttpError(409, `${p.current.project_code} is already approved for this month`);
      const fields = { actual_fte: p.value, status: 'submitted', ...(p.notes !== undefined ? { notes: p.notes } : {}) };
      written.push(p.current
        ? await repo.updateIn(tx, p.current.id, { ...fields, adjusted_fte: null, adjustment_note: null }, submitCtx)
        : await repo.createIn(tx, { employee_id: employeeId, project_id: p.projectId, year, month, forecast_fte: 0, ...fields }, submitCtx));
    }
    const emp = await readOne(Employee, tx, employeeId);
    const t = await new sql.Request(tx).input('e', sql.UniqueIdentifier, employeeId).input('y', sql.SmallInt, year).input('m', sql.TinyInt, month)
      .query('SELECT COALESCE(SUM(COALESCE(adjusted_fte, actual_fte)), 0) AS total FROM dbo.FteActual WHERE employee_id = @e AND year = @y AND month = @m');
    const total = Number(t.recordset[0].total);
    if (Math.abs(total - Number(emp.total_fte)) > 0.0005) {
      throw new HttpError(409, `${emp.full_name}'s month totals ${total.toFixed(2)} FTE; it must equal the contracted ${Number(emp.total_fte).toFixed(2)}`);
    }
    return { employee_id: employeeId, year, month, total, submitted: written.length };
  });
}

// ---- Capabilities (decisions 26, 30 and 32) -------------------------------------------------------------

async function hasCapability(executor, employeeId, capability) {
  if (!employeeId) return false;
  const r = await new sql.Request(executor)
    .input('id', sql.UniqueIdentifier, employeeId).input('cap', sql.NVarChar(40), capability)
    .query('SELECT 1 AS hit FROM dbo.EmployeeCapability WHERE employee_id = @id AND capability = @cap');
  return r.recordset.length > 0;
}

function setCapability(employeeId, capability, grant, ctx) {
  requireAdmin(ctx, 'grant or revoke a capability');
  if (!CAPABILITIES.includes(capability)) throw new HttpError(400, `capability must be one of: ${CAPABILITIES.join(', ')}`);
  return inTransaction(async tx => {
    const e = await new sql.Request(tx).input('id', sql.UniqueIdentifier, employeeId)
      .query('SELECT status FROM dbo.Employee WHERE employee_id = @id');
    if (!e.recordset[0]) throw new HttpError(404, 'Not found');
    if (grant && e.recordset[0].status === 'inactive') throw new HttpError(400, 'An inactive employee cannot be given a capability');
    const held = await hasCapability(tx, employeeId, capability);
    if (grant && !held) {
      await new sql.Request(tx).input('id', sql.UniqueIdentifier, employeeId).input('cap', sql.NVarChar(40), capability)
        .input('oid', sql.NVarChar(64), ctx.oid)
        .query('INSERT INTO dbo.EmployeeCapability (employee_id, capability, granted_by_oid) VALUES (@id, @cap, @oid)');
    } else if (!grant && held) {
      await new sql.Request(tx).input('id', sql.UniqueIdentifier, employeeId).input('cap', sql.NVarChar(40), capability)
        .query('DELETE FROM dbo.EmployeeCapability WHERE employee_id = @id AND capability = @cap');
    }
    if (grant !== held) {
      await appendAudit(tx, {
        actor: actorOf(ctx), entityType: 'Employee', entityId: String(employeeId).toLowerCase(), action: grant ? 'grant' : 'revoke',
        previous: { [capability]: held }, next: { [capability]: grant },
      });
    }
    return { employee_id: String(employeeId).toLowerCase(), capability, held: grant };
  });
}

// ---- Forecast upload (§11.1, decision 26) -----------------------------------------------------------

// Pure: checks the shape of each uploaded row and returns the errors, numbered from row 1.
function checkUploadRows(rows) {
  const errors = [];
  const seen = new Set();
  rows.forEach((row, i) => {
    const n = i + 1;
    const who = String(row?.oa_number || row?.email || '').trim();
    const cc = String(row?.cost_centre_code || '').trim();
    if (!who) errors.push(`Row ${n}: oa_number or email is required`);
    if (!cc) errors.push(`Row ${n}: cost_centre_code is required`);
    QUARTERS.forEach(q => {
      const v = row?.[q] === undefined || row[q] === null || row[q] === '' ? 0 : Number(row[q]);
      if (!Number.isFinite(v) || v < 0 || v > 2) errors.push(`Row ${n}: ${q} must be an FTE between 0 and 2`);
    });
    const key = `${who.toLowerCase()}|${cc.toLowerCase()}`;
    if (who && cc && seen.has(key)) errors.push(`Row ${n}: ${who} on ${cc} appears more than once`);
    seen.add(key);
  });
  return errors;
}

const fte = v => (v === undefined || v === null || v === '' ? 0 : Math.round(Number(v) * 1000) / 1000);

function uploadForecast(body, ctx) {
  const year = Number(body?.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'year must be a four-digit year');
  const rows = Array.isArray(body?.rows) ? body.rows : null;
  if (!rows || !rows.length) throw new HttpError(400, 'rows must be a non-empty list');
  if (rows.length > 5000) throw new HttpError(400, 'An upload is limited to 5,000 rows');
  const shapeErrors = checkUploadRows(rows);
  if (shapeErrors.length) throw Object.assign(new HttpError(400, 'The upload has errors; nothing was saved'), { details: shapeErrors });

  return inTransaction(async tx => {
    if (!ctx.isAdmin && !(await hasCapability(tx, ctx.employeeId, 'forecast_upload'))) {
      throw new HttpError(403, 'You do not have the forecast upload permission');
    }
    const errors = [];
    const actor = actorOf(ctx);
    const touched = new Set();
    const counts = { created: 0, updated: 0, unchanged: 0 };
    for (const [i, row] of rows.entries()) {
      const n = i + 1;
      const who = String(row.oa_number || row.email).trim();
      const e = await new sql.Request(tx).input('key', sql.NVarChar(254), who)
        .query('SELECT employee_id, full_name, status FROM dbo.Employee WHERE oa_number = @key OR email = @key');
      const c = await new sql.Request(tx).input('code', sql.NVarChar(40), String(row.cost_centre_code).trim())
        .query('SELECT cost_centre_id, code, status FROM dbo.CostCentre WHERE code = @code');
      const emp = e.recordset[0];
      const cc = c.recordset[0];
      if (!emp) { errors.push(`Row ${n}: no employee ${who}`); continue; }
      if (!cc) { errors.push(`Row ${n}: no cost centre ${row.cost_centre_code}`); continue; }
      if (emp.status === 'inactive') { errors.push(`Row ${n}: ${emp.full_name} is inactive`); continue; }
      if (cc.status !== 'active') { errors.push(`Row ${n}: cost centre ${cc.code} is ${cc.status}`); continue; }
      const values = Object.fromEntries(QUARTERS.map(q => [q, fte(row[q])]));
      const existing = await new sql.Request(tx)
        .input('e', sql.UniqueIdentifier, emp.employee_id).input('c', sql.UniqueIdentifier, cc.cost_centre_id).input('y', sql.SmallInt, year)
        .query('SELECT allocation_id FROM dbo.FteAllocation WHERE employee_id = @e AND cost_centre_id = @c AND year = @y');
      const request = new sql.Request(tx)
        .input('e', sql.UniqueIdentifier, emp.employee_id).input('c', sql.UniqueIdentifier, cc.cost_centre_id).input('y', sql.SmallInt, year);
      QUARTERS.forEach(q => request.input(q, sql.Decimal(4, 3), values[q]));
      touched.add(emp.employee_id.toLowerCase());
      if (existing.recordset[0]) {
        const id = existing.recordset[0].allocation_id.toLowerCase();
        const previous = await readOne(FTEAllocation, tx, id);
        if (QUARTERS.every(q => Math.abs(Number(previous[q]) - values[q]) < 0.0005)) { counts.unchanged++; continue; }
        await request.input('id', sql.UniqueIdentifier, id).query(`UPDATE dbo.FteAllocation
          SET q1_fte = @q1_fte, q2_fte = @q2_fte, q3_fte = @q3_fte, q4_fte = @q4_fte, updated_at = SYSUTCDATETIME()
          WHERE allocation_id = @id`);
        const next = await readOne(FTEAllocation, tx, id);
        await appendAudit(tx, { actor, entityType: 'FTEAllocation', entityId: id, action: 'upload', previous, next });
        counts.updated++;
      } else {
        const r = await request.query(`INSERT INTO dbo.FteAllocation (employee_id, cost_centre_id, year, q1_fte, q2_fte, q3_fte, q4_fte, status)
          OUTPUT INSERTED.allocation_id VALUES (@e, @c, @y, @q1_fte, @q2_fte, @q3_fte, @q4_fte, 'submitted')`);
        const id = r.recordset[0].allocation_id.toLowerCase();
        const next = await readOne(FTEAllocation, tx, id);
        await appendAudit(tx, { actor, entityType: 'FTEAllocation', entityId: id, action: 'upload', previous: null, next });
        counts.created++;
      }
    }
    // §10.1: the cap is checked on the year as it stands after the whole file, so row order does not matter.
    for (const employeeId of touched) {
      const r = await new sql.Request(tx).input('e', sql.UniqueIdentifier, employeeId).input('y', sql.SmallInt, year)
        .query(`SELECT e.full_name, e.total_fte, SUM(a.q1_fte) AS q1_fte, SUM(a.q2_fte) AS q2_fte, SUM(a.q3_fte) AS q3_fte, SUM(a.q4_fte) AS q4_fte
                FROM dbo.FteAllocation a JOIN dbo.Employee e ON e.employee_id = a.employee_id
                WHERE a.employee_id = @e AND a.year = @y GROUP BY e.full_name, e.total_fte`);
      const t = r.recordset[0];
      const over = QUARTERS.map((q, i) => ({ q: `Q${i + 1}`, v: Number(t[q]) })).filter(x => x.v > Number(t.total_fte) + 0.0005);
      if (over.length) errors.push(`${t.full_name} is contracted for ${Number(t.total_fte).toFixed(2)} FTE; ${year} would total ${over.map(x => `${x.q} ${x.v.toFixed(2)}`).join(', ')}`);
    }
    if (errors.length) throw Object.assign(new HttpError(409, 'The upload has errors; nothing was saved'), { details: errors });
    return { year, rows: rows.length, ...counts };
  });
}

module.exports = {
  listPeriods,
  openPeriod,
  monthActuals,
  submitMonth,
  defaultClosesOn,
  hasCapability,
  setCapability,
  checkUploadRows,
  uploadForecast,
  AccessError,
};
