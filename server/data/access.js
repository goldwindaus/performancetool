// Server-side role and ownership enforcement (guide §9, §11; SR-5, C-3). Build Decision Register decisions 22, 23 and 27.
// Two authentication roles exist (admin, general user). Within the general role, access follows the
// ownership chain: self, line manager, and budget owner of the cost centre. A line manager sees the
// whole reporting chain but writes on someone's behalf only as their nearest active line manager (§9.5).
// Approvals, feedback and grades always need the real relationship; the admin role does not bypass them.
const { sql } = require('./pool');

class AccessError extends Error {
  constructor(message, status = 403) {
    super(message);
    this.status = status;
  }
}

const CHAIN = 'SELECT employee_id FROM dbo.fn_ReportingChain(@me)';
const MY_CCS = 'SELECT cost_centre_id FROM dbo.fn_BudgetOwnerCostCentres(@me)';
// The employees whose monthly actuals the caller approves as Department Head (§11.2).
const APPROVES = 'SELECT employee_id FROM dbo.vw_EmployeeActualApprover WHERE approver_id = @me';
const BO_EMPLOYEES = `SELECT a.employee_id FROM dbo.FteAllocation a WHERE a.cost_centre_id IN (${MY_CCS})
  UNION SELECT p.employee_id FROM dbo.Objective o JOIN dbo.PerformancePlan p ON p.plan_id = o.plan_id WHERE o.cost_centre_id IN (${MY_CCS})`;

// Read scope per entity, as a predicate over the entity's API view (alias v). null = everyone sees all rows.
const READ_SCOPES = {
  Employee: `v.id = @me OR v.id IN (${CHAIN}) OR v.id IN (${BO_EMPLOYEES}) OR v.id IN (${APPROVES})`,
  Project: null,
  Department: null,
  FTEAllocation: `v.employee_id = @me OR v.employee_id IN (${CHAIN}) OR v.project_id IN (${MY_CCS})`,
  FTEActual: `v.employee_id = @me OR v.employee_id IN (${CHAIN}) OR v.project_id IN (${MY_CCS}) OR v.employee_id IN (${APPROVES})`,
  PerformancePlan: `v.employee_id = @me OR v.employee_id IN (${CHAIN}) OR v.employee_id IN (${BO_EMPLOYEES})`,
  Objective: `v.employee_id = @me OR v.employee_id IN (${CHAIN}) OR v.project_id IN (${MY_CCS})`,
};

// Decision 32: the HR employee-records capability reads the whole directory it maintains.
const SCOPE_CAPABILITIES = { Employee: 'employee_records' };

function readScope(entityName, ctx) {
  if (ctx.isAdmin) return null;
  if (SCOPE_CAPABILITIES[entityName] && (ctx.capabilities || []).includes(SCOPE_CAPABILITIES[entityName])) return null;
  const predicate = READ_SCOPES[entityName];
  if (predicate === null) return null;
  if (!ctx.employeeId) return { where: '1 = 0', me: null };
  return { where: `(${predicate})`, me: ctx.employeeId };
}

// ---- Pure rules -------------------------------------------------------------------------------

// Today's date in Sydney as YYYY-MM-DD. A submission month closes at the end of its close date there.
function todayInSydney(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Pure: whether a period row (or none) is open for entry today.
function isPeriodOpen(period, today = todayInSydney()) {
  if (!period) return false;
  const closesOn = period.closes_on instanceof Date ? period.closes_on.toISOString().slice(0, 10) : String(period.closes_on).slice(0, 10);
  return today <= closesOn;
}

const ACTUAL_CORRECTION_FIELDS = ['actual_fte', 'adjusted_fte', 'adjustment_note', 'notes', 'status'];
// Decision 32: a month is submitted whole, through POST /api/fte/actuals/submit-month, so its total can be checked.
const MONTH_ROUTE = 'An employee\'s month is submitted as a whole through the month submission, which checks its total';
const ACTUAL_SERVER_FIELDS = { decided_by_id: null, decided_at: null };

const ACTUAL_SUBMITTER_FIELDS = ['actual_fte', 'notes', 'forecast_fte', 'status', 'adjusted_fte', 'adjustment_note'];
const ACTUAL_APPROVER_FIELDS = ['status', 'adjusted_fte', 'adjustment_note'];
const ACTUAL_SUBMIT_STATUSES = ['draft', 'submitted'];
const ACTUAL_DECISION_STATUSES = ['approved', 'rejected', 'adjusted'];

// An update to an actual is either the submitter's (value, note, draft/submit) or the approver's decision.
function classifyActualUpdate(fields) {
  const decides = ACTUAL_DECISION_STATUSES.includes(fields.status)
    || (fields.adjusted_fte !== undefined && fields.adjusted_fte !== null)
    || (fields.adjustment_note !== undefined && fields.adjustment_note !== null && fields.adjustment_note !== '');
  if (!decides) {
    if (fields.status !== undefined && !ACTUAL_SUBMIT_STATUSES.includes(fields.status)) {
      throw new AccessError(`status '${fields.status}' cannot be set here`, 400);
    }
    assertOnly(fields, ACTUAL_SUBMITTER_FIELDS, 'a submitter');
    return 'submit';
  }
  if (!ACTUAL_DECISION_STATUSES.includes(fields.status)) {
    throw new AccessError('An adjustment must come with an approval decision', 400);
  }
  assertOnly(fields, ACTUAL_APPROVER_FIELDS, 'an approver');
  return 'decide';
}

const OBJECTIVE_CONTENT_FIELDS = ['plan_id', 'project_id', 'title', 'description', 'kpi_target', 'weighting',
  'eval_meeting_expectations', 'eval_exceeds_expectations', 'eval_outstanding'];
const OBJECTIVE_PROPOSAL_FIELDS = ['adjustment_note', 'adjusted_title', 'adjusted_kpi_target', 'adjusted_weighting',
  'adjusted_eval_meeting', 'adjusted_eval_exceeds', 'adjusted_eval_outstanding'];
const OBJECTIVE_PROPOSAL_CLEAR = Object.fromEntries([...OBJECTIVE_PROPOSAL_FIELDS, 'adjustment_by'].map(f => [f, null]));

// from → to → acting relationship. Mirrors ApprovalCard.jsx; anything not listed is refused.
const OBJECTIVE_TRANSITIONS = {
  pending_line_manager_review: {
    pending_budget_owner_2_review: 'LM', lm_adjustment_proposed: 'LM', rejected_by_line_manager: 'LM',
  },
  bo2_adjustment_proposed: {
    pending_employee_acknowledgment: 'LM', lm_adjustment_proposed: 'LM',
  },
  pending_budget_owner_2_review: {
    pending_employee_acknowledgment: 'BO', bo2_adjustment_proposed: 'BO', rejected_by_budget_owner_2: 'BO',
  },
  lm_adjustment_proposed: {
    pending_employee_acknowledgment: 'BO', bo2_adjustment_proposed: 'BO', rejected_by_budget_owner_2: 'BO',
  },
  pending_employee_acknowledgment: {
    approved: 'EMPLOYEE',
  },
};
const PROPOSAL_TARGETS = { lm_adjustment_proposed: 'line_manager', bo2_adjustment_proposed: 'budget_owner_2' };
// §12.5: accepting a counter-proposal copies its values onto the objective itself (the defect left from Stage 2).
const PROPOSAL_TO_FIELD = {
  adjusted_title: 'title', adjusted_kpi_target: 'kpi_target', adjusted_weighting: 'weighting',
  adjusted_eval_meeting: 'eval_meeting_expectations', adjusted_eval_exceeds: 'eval_exceeds_expectations',
  adjusted_eval_outstanding: 'eval_outstanding',
};

// Pure: the fields an accepted proposal writes, and the proposal values it clears. The note stays, so
// the employee sees what was agreed when they acknowledge.
function acceptedProposal(previous) {
  const applied = {};
  for (const [from, to] of Object.entries(PROPOSAL_TO_FIELD)) {
    if (previous[from] !== null && previous[from] !== undefined && previous[from] !== '') applied[to] = previous[from];
    applied[from] = null;
  }
  return applied;
}

function objectiveTransitionActor(from, to) {
  const actor = OBJECTIVE_TRANSITIONS[from]?.[to];
  if (!actor) throw new AccessError(`An objective cannot move from ${from} to ${to}`, 409);
  return actor;
}

// Classifies an objective update and returns the payload to write.
function planObjectiveUpdate(previous, fields) {
  const hasContent = OBJECTIVE_CONTENT_FIELDS.some(f => fields[f] !== undefined);
  if (hasContent) {
    if (fields.approval_status !== undefined && fields.approval_status !== 'pending_line_manager_review') {
      throw new AccessError('Editing an objective returns it to line manager review; it cannot also change its approval', 400);
    }
    assertOnly(fields, [...OBJECTIVE_CONTENT_FIELDS, 'approval_status'], 'an objective edit');
    if (fields.plan_id !== undefined && fields.plan_id !== previous.plan_id) {
      throw new AccessError('An objective cannot move to another plan', 400);
    }
    return { mode: 'content', payload: { ...fields, approval_status: 'pending_line_manager_review', ...OBJECTIVE_PROPOSAL_CLEAR } };
  }
  if (fields.approval_status === undefined || fields.approval_status === previous.approval_status) {
    throw new AccessError('Nothing to change', 400);
  }
  const actor = objectiveTransitionActor(previous.approval_status, fields.approval_status);
  const proposalBy = PROPOSAL_TARGETS[fields.approval_status];
  assertOnly(fields, proposalBy ? ['approval_status', 'adjustment_by', ...OBJECTIVE_PROPOSAL_FIELDS] : ['approval_status', 'adjustment_by'], 'this approval step');
  const accepting = PROPOSAL_TARGETS[previous.approval_status] && fields.approval_status === 'pending_employee_acknowledgment';
  const payload = proposalBy
    ? { ...fields, adjustment_by: proposalBy }
    : accepting
      ? { approval_status: fields.approval_status, ...acceptedProposal(previous) }
      : { approval_status: fields.approval_status };
  return { mode: 'transition', actor, payload };
}

function assertOnly(fields, allowed, who) {
  const extra = Object.keys(fields).filter(f => fields[f] !== undefined && !allowed.includes(f));
  if (extra.length) throw new AccessError(`${who} cannot change: ${extra.join(', ')}`);
}

const EDITABLE_PLAN_STATUSES = ['draft', 'revision_requested'];

// ---- Facts from the database -------------------------------------------------------------------

function facts(tx, me) {
  const q = () => new sql.Request(tx).input('me', sql.UniqueIdentifier, me);
  return {
    async isActiveLineManagerOf(employeeId) {
      if (!me || !employeeId) return false;
      const r = await q().input('e', sql.UniqueIdentifier, employeeId)
        .query('SELECT 1 AS hit FROM dbo.vw_EmployeeActiveLineManager WHERE employee_id = @e AND active_line_manager_id = @me');
      return r.recordset.length > 0;
    },
    async actualApprover(employeeId) {
      const r = await new sql.Request(tx).input('e', sql.UniqueIdentifier, employeeId)
        .query('SELECT approver_id FROM dbo.vw_EmployeeActualApprover WHERE employee_id = @e');
      return lower(r.recordset[0]?.approver_id);
    },
    async period(year, month) {
      const r = await new sql.Request(tx).input('y', sql.SmallInt, year).input('m', sql.TinyInt, month)
        .query('SELECT closes_on FROM dbo.SubmissionPeriod WHERE year = @y AND month = @m');
      return r.recordset[0] || null;
    },
    async costCentre(ccId) {
      const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, ccId)
        .query('SELECT bo1_id, bo2_id FROM dbo.CostCentre WHERE cost_centre_id = @id');
      const row = r.recordset[0];
      if (!row) throw new AccessError('Unknown cost centre', 400);
      return { bo1: lower(row.bo1_id), bo2: lower(row.bo2_id) };
    },
    async plan(planId) {
      const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, planId)
        .query(`SELECT p.employee_id, p.status, v.active_line_manager_id
                FROM dbo.PerformancePlan p
                LEFT JOIN dbo.vw_EmployeeActiveLineManager v ON v.employee_id = p.employee_id
                WHERE p.plan_id = @id`);
      const row = r.recordset[0];
      if (!row) throw new AccessError('Unknown performance plan', 400);
      return { employeeId: lower(row.employee_id), status: row.status, activeLineManagerId: lower(row.active_line_manager_id) };
    },
  };
}

const lower = v => (typeof v === 'string' ? v.toLowerCase() : v ?? null);
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

// ---- Write authorisation, per entity ------------------------------------------------------------

// Decision 29: a month's actuals are entered by the employee, their nearest active line manager, or their
// Department Head (who also approves them, as in Finance's spreadsheet process), or an administrator.
async function requireActualEnterer(ctx, f, employeeId, what) {
  if (ctx.isAdmin || same(ctx.employeeId, employeeId)) return;
  if (await f.isActiveLineManagerOf(employeeId)) return;
  if (ctx.employeeId && same(await f.actualApprover(employeeId), ctx.employeeId)) return;
  throw new AccessError(`You can only ${what} for yourself, someone you are the line manager of, or your department`);
}

// §11.4: outside an open month only the administrative role enters actuals (a late or leaver's month).
async function requireOpenPeriod(f, year, month, what = 'entry') {
  if (!isPeriodOpen(await f.period(year, month))) {
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    const message = what === 'approval' ? `${ym} has closed, so its actuals can no longer be approved or rejected` : `${ym} is not open for entry`;
    throw Object.assign(new AccessError(message, 409), { inputBlock: true });
  }
}

function requireAdmin(ctx, what) {
  if (!ctx.isAdmin) throw new AccessError(`Only an administrator can ${what}`);
}

// Decision 32: master data maintained by Finance and HR through a capability, or by an administrator.
function requireAdminOrCapability(ctx, capability, what) {
  if (ctx.isAdmin || (ctx.capabilities || []).includes(capability)) return;
  throw new AccessError(`Only an administrator, or someone given the ${capability.replace(/_/g, ' ')} permission, can ${what}`);
}

// On-behalf writes follow the direct relationship (§9.5): an indirect manager can see the record but not change it.
async function requireSelfOrManager(ctx, f, employeeId, what) {
  if (ctx.isAdmin) return;
  if (same(ctx.employeeId, employeeId)) return;
  if (await f.isActiveLineManagerOf(employeeId)) return;
  throw new AccessError(`You can only ${what} for yourself or someone you are the line manager of`);
}

// Returns the payload to write (possibly rewritten), or throws AccessError.
async function authorizeWrite(entityName, op, { ctx, tx, previous, payload }) {
  const f = facts(tx, ctx.employeeId);
  switch (entityName) {
    case 'Employee':
      requireAdminOrCapability(ctx, 'employee_records', op === 'delete' ? 'deactivate an employee' : 'maintain the employee directory');
      return payload;

    case 'Project':
      requireAdminOrCapability(ctx, 'cost_centre_register', 'maintain the cost centre register');
      return payload;

    case 'Department':
      requireAdmin(ctx, 'maintain the department list');
      return payload;

    // The forecast takes no Budget Owner approval or dispute [PCR-FIN-03 · APPROVED 2026-10-28], so its
    // status is not changed through the API: a new allocation is 'submitted' and stays so.
    case 'FTEAllocation': {
      requireAdmin(ctx, 'maintain annual FTE allocations');
      if (op === 'create') return { ...payload, status: 'submitted' };
      if (payload.status !== undefined && previous && payload.status !== previous.status) {
        throw new AccessError('A forecast allocation has no approval status to change', 400);
      }
      const { status: _status, ...rest } = payload;
      return rest;
    }

    case 'FTEActual': {
      if (op === 'delete') { requireAdmin(ctx, 'delete an FTE actual'); return payload; }
      if (op === 'create') {
        await requireActualEnterer(ctx, f, payload.employee_id, 'record FTE actuals');
        const status = payload.status ?? 'draft';
        if (!ACTUAL_SUBMIT_STATUSES.includes(status)) throw new AccessError('A new actual starts as draft or submitted', 400);
        if (status === 'submitted' && !ctx.monthSubmission) throw new AccessError(MONTH_ROUTE, 400);
        if (!ctx.isAdmin) await requireOpenPeriod(f, payload.year, payload.month);
        return { ...payload, status, adjusted_fte: null, adjustment_note: null, ...ACTUAL_SERVER_FIELDS };
      }
      for (const key of ['employee_id', 'project_id', 'year', 'month']) {
        if (payload[key] !== undefined && String(payload[key]).toLowerCase() !== String(previous[key]).toLowerCase()) {
          throw new AccessError(`${key} cannot be changed on an existing actual`, 400);
        }
      }
      const fields = { ...payload };
      ['employee_id', 'project_id', 'year', 'month'].forEach(k => delete fields[k]);
      // §11.2: once approved, only the administrative role changes an actual, with no re-approval.
      if (['approved', 'adjusted'].includes(previous.status)) {
        if (!ctx.isAdmin) throw new AccessError('This actual has been approved and can no longer be changed', 409);
        if (fields.status !== undefined && fields.status !== previous.status) {
          throw new AccessError('A correction keeps the approval; change the values only', 409);
        }
        assertOnly(fields, ACTUAL_CORRECTION_FIELDS, 'an administrative correction');
        const { status: _status, ...correction } = fields;
        return correction;
      }
      const mode = classifyActualUpdate(fields);
      if (mode === 'submit') {
        // A submitted row changes only through the month submission, or by going back to draft.
        if ((fields.status ?? previous.status) === 'submitted' && !ctx.monthSubmission) throw new AccessError(MONTH_ROUTE, 400);
        await requireActualEnterer(ctx, f, previous.employee_id, 'change FTE actuals');
        if (!ctx.isAdmin) await requireOpenPeriod(f, previous.year, previous.month);
        return { ...fields, adjusted_fte: null, adjustment_note: null, ...ACTUAL_SERVER_FIELDS };
      }
      // [PCR-FIN-01 #5 · APPROVED 2026-10-28]: the employee's Department Head decides; the Budget Owner only sees.
      if (previous.status !== 'submitted') throw new AccessError('Only a submitted actual can be approved or rejected', 409);
      // Decision 29: approval also ends when the month closes (COB 25th), so Finance exports a settled month.
      await requireOpenPeriod(f, previous.year, previous.month, 'approval');
      if (same(ctx.employeeId, previous.employee_id)) throw new AccessError('You cannot approve your own actual');
      const approver = await f.actualApprover(previous.employee_id);
      if (!approver) throw new AccessError('This employee\'s department has no Department Head who can approve', 409);
      if (!same(ctx.employeeId, approver)) throw new AccessError('Only the employee\'s Department Head can decide this actual');
      return { ...fields, decided_by_id: ctx.employeeId, decided_at: new Date() };
    }

    case 'PerformancePlan': {
      if (op === 'delete') { requireAdmin(ctx, 'delete a performance plan'); return payload; }
      if (op === 'create') {
        await requireSelfOrManager(ctx, f, payload.employee_id, 'create a performance plan');
        return { ...payload, status: 'draft' };
      }
      await requireSelfOrManager(ctx, f, previous.employee_id, 'change a performance plan');
      if (payload.employee_id !== undefined && !same(payload.employee_id, previous.employee_id)) throw new AccessError('employee_id cannot be changed', 400);
      if (payload.year !== undefined && Number(payload.year) !== previous.year) throw new AccessError('year cannot be changed', 400);
      // §12.1: a plan is submitted only through POST /api/plans/:id/submit, and its later states are derived.
      if (payload.status !== undefined && payload.status !== previous.status) {
        throw new AccessError('A plan is submitted through the plan submission route; its status is not set directly', 400);
      }
      return payload;
    }

    case 'Objective': {
      if (op === 'create') {
        const plan = await f.plan(payload.plan_id);
        await requireSelfOrManager(ctx, f, plan.employeeId, 'add an objective');
        if (!EDITABLE_PLAN_STATUSES.includes(plan.status)) throw new AccessError('Objectives can only be added while the plan is in draft', 409);
        return { ...payload, approval_status: 'pending_line_manager_review', ...OBJECTIVE_PROPOSAL_CLEAR };
      }
      const plan = await f.plan(previous.plan_id);
      if (op === 'delete') {
        await requireSelfOrManager(ctx, f, plan.employeeId, 'delete an objective');
        if (!EDITABLE_PLAN_STATUSES.includes(plan.status)) throw new AccessError('Objectives can only be deleted while the plan is in draft', 409);
        return payload;
      }
      const decision = planObjectiveUpdate(previous, payload);
      if (decision.mode === 'content') {
        await requireSelfOrManager(ctx, f, plan.employeeId, 'edit an objective');
        if (!EDITABLE_PLAN_STATUSES.includes(plan.status)) throw new AccessError('Objectives can only be edited while the plan is in draft', 409);
        return decision.payload;
      }
      if (!['submitted', 'under_review'].includes(plan.status)) {
        throw new AccessError('Objectives are approved once the plan has been submitted', 409);
      }
      await requireRelationship(ctx, f, decision.actor, { plan, costCentreId: previous.project_id });
      return decision.payload;
    }

    default:
      throw new AccessError('Unknown entity', 400);
  }
}

// LM: the plan employee's nearest active line manager. BO: budget owner 1 or 2 of the objective's
// cost centre. EMPLOYEE: the plan's own employee. Nobody acts as LM or BO on their own objective.
async function requireRelationship(ctx, f, actor, { plan, costCentreId }) {
  const me = ctx.employeeId;
  if (!me) throw new AccessError('Your account is not linked to an employee record');
  if (actor === 'EMPLOYEE') {
    if (!same(me, plan.employeeId)) throw new AccessError('Only the employee can acknowledge their own objective');
    return;
  }
  if (same(me, plan.employeeId)) throw new AccessError('You cannot approve or assess your own objective');
  if (actor === 'LM') {
    if (!same(me, plan.activeLineManagerId)) throw new AccessError('Only the employee\'s line manager can do this');
    return;
  }
  const cc = await f.costCentre(costCentreId);
  if (!same(me, cc.bo1) && !same(me, cc.bo2)) throw new AccessError('Only a budget owner of this cost centre can do this');
}

// §12.1: the employee, their nearest active line manager, or an administrator submits a plan.
async function requirePlanSubmitter(ctx, tx, plan) {
  await requireSelfOrManager(ctx, facts(tx, ctx.employeeId), plan.employee_id, 'submit a performance plan');
}

async function authorizeObjectiveRole(ctx, tx, objective, role) {
  const f = facts(tx, ctx.employeeId);
  const plan = await f.plan(objective.plan_id);
  await requireRelationship(ctx, f, role === 'LM' ? 'LM' : 'BO', { plan, costCentreId: objective.project_id });
}

module.exports = {
  AccessError,
  todayInSydney,
  isPeriodOpen,
  readScope,
  authorizeWrite,
  authorizeObjectiveRole,
  requirePlanSubmitter,
  acceptedProposal,
  classifyActualUpdate,
  planObjectiveUpdate,
  objectiveTransitionActor,
  OBJECTIVE_TRANSITIONS,
};
