// Stage 7 performance plans (guide §12; Build Decision Register decision 28): the plan submission gate
// (FR-04 alignment, FR-06 criteria), run identically on first submission and every resubmission (C-14),
// and the plan status derived from its objectives (decision 12: approval is held per objective).
const { sql } = require('./pool');
const { appendAudit } = require('./audit');
const { HttpError, inTransaction, readOne, readRows } = require('./repository');
const access = require('./access');

const TOLERANCE = 5;
const SUBMITTABLE = ['draft', 'revision_requested'];
const IN_APPROVAL = ['submitted', 'under_review', 'approved'];
const REJECTED = ['rejected_by_line_manager', 'rejected_by_budget_owner_2'];
const CRITERIA = [['eval_meeting_expectations', 'ME'], ['eval_exceeds_expectations', 'EE'], ['eval_outstanding', 'OS']];
const actorOf = ctx => ({ oid: ctx.oid, employeeId: ctx.employeeId || null });
const yearlyAverage = a => (Number(a.q1_fte) + Number(a.q2_fte) + Number(a.q3_fte) + Number(a.q4_fte)) / 4;

// Pure (§12.2). The FTE split is each cost centre's share of the employee's forecast for the plan year,
// so an under-allocated employee's plan still totals 100%. Each cost centre's objectives must weigh
// within five points of its share, and the plan must total exactly 100%.
function alignment(allocations, objectives) {
  const totalFte = allocations.reduce((s, a) => s + yearlyAverage(a), 0);
  const byCc = new Map();
  for (const a of allocations) {
    byCc.set(a.project_id, { project_id: a.project_id, project_code: a.project_code, project_name: a.project_name, fte: yearlyAverage(a), weighting: 0 });
  }
  for (const o of objectives) {
    const line = byCc.get(o.project_id) || { project_id: o.project_id, project_code: o.project_code, project_name: o.project_name, fte: 0, weighting: 0 };
    line.weighting += Number(o.weighting) || 0;
    byCc.set(o.project_id, line);
  }
  const lines = [...byCc.values()].map(l => {
    const expected = totalFte > 0 ? (l.fte / totalFte) * 100 : 0;
    return { ...l, expected: Math.round(expected * 10) / 10, aligned: Math.abs(l.weighting - expected) <= TOLERANCE };
  });
  const total = objectives.reduce((s, o) => s + (Number(o.weighting) || 0), 0);
  const errors = [];
  if (totalFte <= 0) errors.push('The employee has no FTE forecast for the plan year, so the plan has nothing to align to');
  if (total !== 100) errors.push(`Objective weightings total ${total}%, not 100%`);
  for (const l of lines.filter(x => !x.aligned)) {
    errors.push(`${l.project_code}: objectives weigh ${l.weighting}% against an FTE share of ${l.expected}% (allowed ±${TOLERANCE})`);
  }
  return { lines, total, aligned: errors.length === 0, errors };
}

// Pure (§12.3, FR-06): every objective needs all three criteria, independent of the SMART advice (Phase 2).
function criteriaErrors(objectives) {
  if (!objectives.length) return ['The plan has no objectives'];
  const errors = [];
  for (const o of objectives) {
    const missing = CRITERIA.filter(([f]) => !(typeof o[f] === 'string' && o[f].trim())).map(([, tier]) => tier);
    if (missing.length) errors.push(`"${o.title}": missing ${missing.join(', ')} criteria`);
  }
  return errors;
}

// Pure: the plan's position from its objectives, once the plan has been submitted.
function derivePlanStatus(current, objectiveStatuses) {
  if (!IN_APPROVAL.includes(current)) return current;
  if (objectiveStatuses.some(s => REJECTED.includes(s))) return 'revision_requested';
  if (objectiveStatuses.length && objectiveStatuses.every(s => s === 'approved')) return 'approved';
  if (objectiveStatuses.some(s => s !== 'pending_line_manager_review')) return 'under_review';
  return 'submitted';
}

async function planFacts(executor, planId) {
  const { PerformancePlan, Objective, FTEAllocation } = require('./definitions');
  const plan = await readOne(PerformancePlan, executor, planId);
  if (!plan) throw new HttpError(404, 'Not found');
  const objectives = await readRows(Objective, executor, [{ field: 'plan_id', type: 'guid', value: planId }]);
  const allocations = await readRows(FTEAllocation, executor, [
    { field: 'employee_id', type: 'guid', value: plan.employee_id },
    { field: 'year', type: 'int', value: plan.year },
  ]);
  return { plan, objectives, allocations };
}

// The same check the gate runs, for the plan screen to display; read access follows the plan's scope.
async function getAlignment(planId, ctx) {
  const { PerformancePlan } = require('./definitions');
  const { makeRepository } = require('./repository');
  if (!(await makeRepository(PerformancePlan).get(planId, ctx))) throw new HttpError(404, 'Not found');
  const { getPool } = require('./pool');
  const { objectives, allocations } = await planFacts(await getPool(), planId);
  const result = alignment(allocations, objectives);
  return { ...result, criteria_errors: criteriaErrors(objectives) };
}

// §12.1: the only way a plan is submitted. One code path for first submission and resubmission.
function submitPlan(planId, ctx) {
  return inTransaction(async tx => {
    const { plan, objectives, allocations } = await planFacts(tx, planId);
    await access.requirePlanSubmitter(ctx, tx, plan);
    if (!SUBMITTABLE.includes(plan.status)) throw new HttpError(409, `A plan that is ${plan.status} cannot be submitted`);
    const errors = [...criteriaErrors(objectives), ...alignment(allocations, objectives).errors];
    if (errors.length) throw new HttpError(409, 'The plan cannot be submitted', errors);
    await new sql.Request(tx).input('id', sql.UniqueIdentifier, plan.id)
      .query(`UPDATE dbo.PerformancePlan SET status = 'submitted', alignment_valid = 1, updated_at = SYSUTCDATETIME() WHERE plan_id = @id`);
    // Objectives already approved stay approved; the plan's position is then derived from all of them.
    await recomputePlanStatus(tx, plan.id, actorOf(ctx), { force: true });
    const { PerformancePlan } = require('./definitions');
    const next = await readOne(PerformancePlan, tx, plan.id);
    await appendAudit(tx, { actor: actorOf(ctx), entityType: 'PerformancePlan', entityId: plan.id, action: plan.status === 'draft' ? 'submit' : 'resubmit', previous: plan, next });
    return next;
  });
}

// Called after every objective write (definitions.js), inside the same transaction.
async function recomputePlanStatus(tx, planId, actor, { force = false } = {}) {
  const r = await new sql.Request(tx).input('id', sql.UniqueIdentifier, planId)
    .query(`SELECT p.status, (SELECT o.approval_status AS s FROM dbo.Objective o WHERE o.plan_id = p.plan_id FOR JSON PATH) AS statuses
            FROM dbo.PerformancePlan p WHERE p.plan_id = @id`);
  const row = r.recordset[0];
  if (!row) return;
  const statuses = JSON.parse(row.statuses || '[]').map(x => x.s);
  const next = derivePlanStatus(row.status, statuses);
  if (next === row.status) return;
  await new sql.Request(tx).input('id', sql.UniqueIdentifier, planId).input('status', sql.NVarChar(30), next)
    .query('UPDATE dbo.PerformancePlan SET status = @status, updated_at = SYSUTCDATETIME() WHERE plan_id = @id');
  if (!force) {
    await appendAudit(tx, { actor, entityType: 'PerformancePlan', entityId: String(planId).toLowerCase(), action: 'status', previous: { status: row.status }, next: { status: next } });
  }
}

module.exports = { alignment, criteriaErrors, derivePlanStatus, getAlignment, submitPlan, recomputePlanStatus, TOLERANCE };
