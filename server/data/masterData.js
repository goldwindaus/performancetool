// Stage 5 master data rules (guide §10; Build Decision Register decisions 23 and 24): the contracted-FTE
// cap on annual allocations, no new input against a retired cost centre or an inactive employee, the
// project stage rule, and the administrative history view read from AuditLog. There is no effective
// dating (PCR-FIN-01 #4 not approved): a change overwrites the record and AuditLog keeps what it was.
const { sql } = require('./pool');
const { AccessError, classifyActualUpdate } = require('./access');

const QUARTERS = ['q1_fte', 'q2_fte', 'q3_fte', 'q4_fte'];
const FTE_TOLERANCE = 0.0005;

// Refusals that bulk creation skips rather than fails on, like rows the caller may not create.
function inputBlocked(message) {
  return Object.assign(new AccessError(message, 409), { inputBlock: true });
}

async function employeeFacts(tx, employeeId) {
  const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, employeeId)
    .query('SELECT full_name, status, total_fte, termination_date FROM dbo.Employee WHERE employee_id = @id');
  if (!r.recordset[0]) throw new AccessError('Unknown employee', 400);
  return r.recordset[0];
}

async function costCentreFacts(tx, ccId) {
  const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, ccId)
    .query('SELECT code, status, project_stage FROM dbo.CostCentre WHERE cost_centre_id = @id');
  if (!r.recordset[0]) throw new AccessError('Unknown cost centre', 400);
  return r.recordset[0];
}

function requireActive(employee, cc) {
  if (employee && employee.status === 'inactive') {
    throw inputBlocked(`${employee.full_name} is inactive; no further FTE input is recorded for them`);
  }
  if (cc && cc.status !== 'active') {
    throw inputBlocked(`Cost centre ${cc.code} is ${cc.status}; it accepts no new input`);
  }
}

// Pure: the quarters where this allocation plus the employee's other allocations that year exceed contracted FTE.
function quartersOverCap(allocation, otherTotals, totalFte) {
  return QUARTERS
    .map((q, i) => ({ quarter: `Q${i + 1}`, total: Number(otherTotals[q] || 0) + Number(allocation[q] || 0) }))
    .filter(({ total }) => total > Number(totalFte) + FTE_TOLERANCE);
}

// §10.1, §10.7, §10.8. `merged` is the allocation as it will stand after the write, in API field names.
async function validateAllocation(tx, merged, { previous }) {
  const employee = await employeeFacts(tx, merged.employee_id);
  const cc = await costCentreFacts(tx, merged.project_id);
  requireActive(employee, cc);
  const r = await new sql.Request(tx)
    .input('employee_id', sql.UniqueIdentifier, merged.employee_id)
    .input('year', sql.SmallInt, merged.year)
    .input('self', sql.UniqueIdentifier, previous?.id || null)
    .query(`SELECT COALESCE(SUM(q1_fte), 0) AS q1_fte, COALESCE(SUM(q2_fte), 0) AS q2_fte,
                   COALESCE(SUM(q3_fte), 0) AS q3_fte, COALESCE(SUM(q4_fte), 0) AS q4_fte
            FROM dbo.FteAllocation
            WHERE employee_id = @employee_id AND year = @year AND (@self IS NULL OR allocation_id <> @self)`);
  const over = quartersOverCap(merged, r.recordset[0], employee.total_fte);
  if (over.length) {
    const detail = over.map(o => `${o.quarter} ${o.total.toFixed(2)}`).join(', ');
    throw new AccessError(`${employee.full_name} is contracted for ${Number(employee.total_fte).toFixed(2)} FTE; this allocation would total ${detail}`, 409);
  }
}

// Pure: whether a calendar month is past a leaver's last month. A leaver stays on the template for their
// termination month and the month after it, so the termination payment is allocated (decision 32).
function monthAfterTermination(year, month, terminationDate) {
  if (!terminationDate) return true;
  const t = new Date(terminationDate);
  return Number(year) * 12 + Number(month) > t.getUTCFullYear() * 12 + t.getUTCMonth() + 2;
}

// Pure (decision 32): an employee's actuals across cost centres may not
// exceed contracted FTE. Less is accepted, as the cap-only rule (PCR-FIN-01 #3 not approved) has it.
function monthOverCap(otherTotal, value, totalFte) {
  return Number(otherTotal || 0) + Number(value || 0) > Number(totalFte) + FTE_TOLERANCE;
}

// §10.7, §10.8 (FR-37(b), refined by Sesame Cai on 28 October 2026, decision 32). An inactive employee
// takes no actual past the month after their termination month. A retired cost centre takes no new or
// resubmitted actual, but a month already submitted can still be decided. A new or changed value may
// not take the employee's month above contracted FTE.
async function validateActual(tx, merged, { previous, payload }) {
  const employee = await employeeFacts(tx, merged.employee_id);
  if (employee.status === 'inactive' && monthAfterTermination(merged.year, merged.month, employee.termination_date)) {
    throw inputBlocked(`${employee.full_name} left before ${merged.year}-${String(merged.month).padStart(2, '0')}; no FTE is recorded for them after the month following their termination`);
  }
  const fields = { ...payload };
  ['employee_id', 'project_id', 'year', 'month', 'decided_by_id', 'decided_at'].forEach(k => delete fields[k]);
  const correction = previous && ['approved', 'adjusted'].includes(previous.status);
  const submitting = !previous || (!correction && classifyActualUpdate(fields) === 'submit');
  if (submitting) {
    requireActive(null, await costCentreFacts(tx, merged.project_id));
  }
  if (submitting || (correction && (fields.actual_fte !== undefined || fields.adjusted_fte !== undefined))) {
    const r = await new sql.Request(tx)
      .input('e', sql.UniqueIdentifier, merged.employee_id).input('y', sql.SmallInt, merged.year)
      .input('m', sql.TinyInt, merged.month).input('self', sql.UniqueIdentifier, previous?.id || null)
      .query(`SELECT COALESCE(SUM(COALESCE(adjusted_fte, actual_fte)), 0) AS total FROM dbo.FteActual
              WHERE employee_id = @e AND year = @y AND month = @m AND (@self IS NULL OR actual_id <> @self)`);
    const value = merged.adjusted_fte ?? merged.actual_fte;
    if (monthOverCap(r.recordset[0].total, value, employee.total_fte)) {
      const total = Number(r.recordset[0].total) + Number(value || 0);
      throw new AccessError(`${employee.full_name} is contracted for ${Number(employee.total_fte).toFixed(2)} FTE; this month would total ${total.toFixed(2)}`, 409);
    }
  }
}

// §10.6: a change of stage is a new cost centre, so a stage already charged is never reinterpreted.
async function validateCostCentre(tx, merged, { previous }) {
  if (!previous || merged.project_stage === previous.project_stage) return;
  const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, previous.id)
    .query(`SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.FteAllocation WHERE cost_centre_id = @id)
                          OR EXISTS (SELECT 1 FROM dbo.FteActual WHERE cost_centre_id = @id)
                          OR EXISTS (SELECT 1 FROM dbo.Objective WHERE cost_centre_id = @id)
                        THEN 1 ELSE 0 END AS used`);
  if (r.recordset[0].used) {
    throw new AccessError('This cost centre already carries FTE or objectives. Create a new cost centre for the new stage and retire this one', 409);
  }
}

// §10.9. Only an active department can be given to an employee; an existing one stays if it is retired later.
async function validateEmployee(tx, merged, { previous }) {
  if (previous && merged.department === previous.department) return;
  const r = await new sql.Request(tx).input('code', sql.NVarChar(80), merged.department)
    .query('SELECT is_active FROM dbo.Department WHERE code = @code');
  if (!r.recordset[0] || !r.recordset[0].is_active) {
    throw new AccessError(`department '${merged.department}' is not an active department`, 400);
  }
}

// The head approves the department's monthly actuals (§11.2), so it must be someone who can act.
async function validateDepartment(tx, merged, { previous }) {
  if (previous && merged.code !== previous.code) throw new AccessError('A department code cannot be changed', 400);
  if (!merged.head_email || merged.head_email === previous?.head_email) return;
  const r = await new sql.Request(tx).input('email', sql.NVarChar(254), merged.head_email)
    .query('SELECT status FROM dbo.Employee WHERE email = @email');
  if (r.recordset[0] && r.recordset[0].status === 'inactive') {
    throw new AccessError('An inactive employee cannot be a Department Head', 400);
  }
}

// ---- History view (§10.6) ----------------------------------------------------------------------

const HISTORY_ENTITIES = ['Employee', 'Project', 'Department'];
const NOT_COMPARED = new Set(['created_date', 'updated_date']);

// Pure: field-level changes between two audited states.
function diffStates(previous, next) {
  const before = previous || {};
  const after = next || {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => !NOT_COMPARED.has(k));
  return keys
    .filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
    .map(k => ({ field: k, from: before[k] ?? null, to: after[k] ?? null }));
}

async function history(executor, entityName, id) {
  const r = await new sql.Request(executor)
    .input('type', sql.NVarChar(40), entityName)
    .input('id', sql.NVarChar(64), String(id).toLowerCase())
    .query(`SELECT l.log_id, l.occurred_at, l.action, l.actor_oid, a.full_name AS actor_name, l.previous_state, l.new_state
            FROM dbo.AuditLog l
            LEFT JOIN dbo.Employee a ON a.employee_id = l.actor_employee_id
            WHERE l.entity_type = @type AND l.entity_id = @id
            ORDER BY l.occurred_at DESC, l.log_id DESC`);
  return r.recordset.map(row => ({
    id: String(row.log_id),
    at: row.occurred_at.toISOString(),
    action: row.action,
    actor_name: row.actor_name || null,
    actor_oid: row.actor_oid,
    changes: diffStates(row.previous_state && JSON.parse(row.previous_state), row.new_state && JSON.parse(row.new_state)),
  }));
}

module.exports = {
  inputBlocked,
  quartersOverCap,
  monthAfterTermination,
  monthOverCap,
  validateAllocation,
  validateActual,
  validateCostCentre,
  validateEmployee,
  validateDepartment,
  diffStates,
  history,
  HISTORY_ENTITIES,
};
