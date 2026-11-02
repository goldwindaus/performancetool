// Guide §9.4, §10 and §11: ownership enforcement, the Stage 5 master data rules and the Stage 6 FTE
// workflow, exercised as several people at once against a real database. It opens the submission months
// it needs with a far close date and puts each back to its 25th at the end.
// Runs the app in-process with a stand-in token verifier (no HTTP route can do this), so it needs
// SQL_SERVER / SQL_DATABASE and an administrator `az login`. Creates SMOKE- records; never run on production.
// Usage: SQL_SERVER=... SQL_DATABASE=... node scripts/access-harness.js
process.env.ENTRA_TENANT_ID ||= '00000000-0000-4000-8000-000000000000';
process.env.ENTRA_CLIENT_ID ||= '00000000-0000-4000-8000-000000000001';

const { setVerifier } = require('../auth');
const app = require('../app');
const { closePool } = require('../data/pool');

const run = Date.now().toString(36);
const email = who => `smoke-${run}-${who}@example.invalid`;
setVerifier(async token => {
  const [who, admin] = token.split(':');
  return { oid: `00000000-0000-4000-8000-${Buffer.from(who).toString('hex').padEnd(12, '0').slice(0, 12)}`,
    email: who === 'admin' ? 'bryan.sun@goldwindaustralia.com' : email(who), name: who, isAdmin: admin === 'admin', roles: [] };
});

let base;
let failures = 0;

async function as(who, method, path, body) {
  const token = who === 'admin' ? 'admin:admin' : `${who}:user`;
  const res = await fetch(`${base}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

function check(label, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
  if (!cond) failures++;
}
const expect = async (label, promise, status) => {
  const r = await promise;
  check(label, r.status === status, `${r.status}${r.status !== status && r.data?.error ? ` ${r.data.error}` : ''}`);
  return r.data;
};

async function main() {
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const now = new Date();
  const termYear = now.getUTCFullYear(); const termMonth = now.getUTCMonth() + 1;
  const opened = [];
  const openMonth = async (year, month) => {
    const r = await as('admin', 'PUT', `/fte/periods/${year}/${month}`, { closes_on: '2099-12-31' });
    opened.push([year, month]);
    return r;
  };
  try {
    // --- Set-up as administrator, in a harness department headed by H: X manages A and H, A manages B;
    // C is unrelated; D is budget owner of the cost centre.
    const hDept = (await as('admin', 'POST', '/entities/Department', { code: `SMOKE-${run}-H`, name: 'Harness Ops' })).data;
    const mk = (who, extra = {}) => as('admin', 'POST', '/entities/Employee', {
      oa_number: `SMOKE-${run}-${who}`, full_name: `Smoke ${who}`, email: email(who), position: 'Harness',
      department: hDept.code, total_fte: 1, status: 'active', ...extra }).then(r => r.data);
    const X = await mk('X');
    const A = await mk('A', { line_manager_email: email('X') });
    const B = await mk('B', { line_manager_email: email('A') });
    const C = await mk('C');
    const D = await mk('D');
    const H = await mk('H', { line_manager_email: email('X') });
    await as('admin', 'PUT', `/entities/Department/${hDept.id}`, { head_email: email('H') });
    // Months used below are opened before any harness allocation exists, so auto-fill adds nothing to them.
    await expect('a general user cannot open a submission month', as('H', 'PUT', `/fte/periods/${termYear}/${termMonth}`, {}), 403);
    await expect('a month past its 25th is not opened without a chosen close date', as('admin', 'PUT', '/fte/periods/2026/1', {}), 409);
    for (const m of [4, 5, 7]) await openMonth(2026, m);
    if (!(termYear === 2026 && [4, 5, 7].includes(termMonth))) await openMonth(termYear, termMonth);
    const cc = (await as('admin', 'POST', '/entities/Project', { code: `SMOKE-${run}`, name: 'Harness CC', status: 'active',
      budget_owner_1_email: email('D') })).data;
    await as('admin', 'POST', '/entities/FTEAllocation', { employee_id: B.id, project_id: cc.id, year: 2026, q1_fte: 1, q2_fte: 1, q3_fte: 1, q4_fte: 1 });

    // --- Master data is administrative only (§9.1)
    await expect('general user cannot create an employee', as('A', 'POST', '/entities/Employee', { oa_number: 'x', full_name: 'x', email: 'x@x', position: 'x', department: 'grid' }), 403);
    await expect('general user cannot edit the cost centre register', as('D', 'PUT', `/entities/Project/${cc.id}`, { name: 'renamed' }), 403);
    await expect('general user cannot change allocations', as('A', 'POST', '/entities/FTEAllocation', { employee_id: B.id, project_id: cc.id, year: 2027 }), 403);
    const allocB = (await as('admin', 'GET', `/entities/FTEAllocation/filter?employee_id=${B.id}`)).data[0];
    await expect('a forecast allocation has no approval to set [PCR-FIN-03]', as('admin', 'PUT', `/entities/FTEAllocation/${allocB.id}`, { status: 'approved' }), 400);
    await expect('general user cannot deactivate an employee', as('A', 'DELETE', `/entities/Employee/${B.id}`), 403);

    // --- Read scoping (§9.2, §9.3)
    const seen = async who => new Set((await as(who, 'GET', '/entities/Employee')).data.map(e => e.id));
    const seenA = await seen('A'); const seenC = await seen('C'); const seenD = await seen('D'); const seenB = await seen('B');
    check('line manager sees their report', seenA.has(B.id) && seenA.has(A.id));
    check('budget owner sees employees allocated to their cost centre', seenD.has(B.id));
    check('outsider does not see the employee', !seenC.has(B.id) && seenC.has(C.id), `${seenC.size} visible`);
    check('employee sees self but not their manager', seenB.has(B.id) && !seenB.has(A.id));
    await expect('outsider gets 403 on the employee record', as('C', 'GET', `/entities/Employee/${B.id}`), 403);
    const allocC = (await as('C', 'GET', '/entities/FTEAllocation')).data;
    check('outsider sees none of the allocations', !allocC.some(a => a.employee_id === B.id));

    // --- FTE actuals: the open month, Department Head decision, administrative correction (§11.2, §11.4)
    await expect('a month that is not open refuses entry', as('B', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 3, actual_fte: 1 }), 409);
    const actual = await expect('employee records own actual', as('B', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 4, forecast_fte: 1, actual_fte: 1, status: 'draft' }), 201);
    await expect('line manager records an actual on behalf of a report', as('A', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 5, actual_fte: 1 }), 201);
    await expect('outsider cannot record an actual for someone else', as('C', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 6, actual_fte: 1 }), 403);
    await expect('a new actual cannot start approved', as('B', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 7, actual_fte: 1, status: 'approved' }), 400);
    const bulk = (await as('D', 'POST', '/entities/FTEActual/bulk', [{ employee_id: B.id, project_id: cc.id, year: 2026, month: 8, actual_fte: 1 }]));
    check('budget owner bulk-create for others is skipped, not written', bulk.status === 201 && bulk.data.length === 0, `${bulk.status} / ${bulk.data?.length}`);
    await expect('approving a draft actual is refused', as('H', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved' }), 409);
    // Decision 32: a month is submitted whole, and must equal contracted FTE.
    const submitMonth = (who, employee, month, rows, year = 2026) => as(who, 'POST', '/fte/actuals/submit-month', { employee_id: employee.id, year, month, rows });
    await expect('a row cannot be submitted on its own', as('B', 'PUT', `/entities/FTEActual/${actual.id}`, { actual_fte: 1, status: 'submitted' }), 400);
    await expect('a month below contracted FTE cannot be submitted', submitMonth('B', B, 4, [{ project_id: cc.id, actual_fte: 0.9 }]), 409);
    const subB = await expect('employee submits the month at contracted FTE', submitMonth('B', B, 4, [{ project_id: cc.id, actual_fte: 1 }]), 200);
    check('the month total is reported', subB?.total === 1, String(subB?.total));
    await expect('a submitted row is not edited outside the month submission', as('B', 'PUT', `/entities/FTEActual/${actual.id}`, { actual_fte: 0.5 }), 400);
    check('Department Head sees the actual in their department', (await as('H', 'GET', `/entities/FTEActual/${actual.id}`)).status === 200);
    check('the actual names its approver', (await as('B', 'GET', `/entities/FTEActual/${actual.id}`)).data?.approver_name === 'Smoke H');
    await expect('employee cannot approve own actual', as('B', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved' }), 403);
    await expect('line manager cannot approve (Department Head decides)', as('A', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved' }), 403);
    await expect('budget owner sees the actual', as('D', 'GET', `/entities/FTEActual/${actual.id}`), 200);
    await expect('budget owner cannot approve it', as('D', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved' }), 403);
    await expect('administrator cannot approve without the relationship', as('admin', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved' }), 403);
    await expect('approver cannot change the submitted value', as('H', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved', actual_fte: 0.1 }), 403);
    const decided = await expect('Department Head approves with adjustment', as('H', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'approved', adjusted_fte: 0.8, adjustment_note: 'harness' }), 200);
    check('the decision is attributed to the Department Head', decided?.decided_by_name === 'Smoke H' && !!decided?.decided_at);
    await expect('approved actual cannot be edited', as('B', 'PUT', `/entities/FTEActual/${actual.id}`, { actual_fte: 0.5 }), 409);
    const corrected = await expect('administrator corrects an approved actual', as('admin', 'PUT', `/entities/FTEActual/${actual.id}`, { adjusted_fte: 0.7, adjustment_note: 'payroll correction' }), 200);
    check('the correction keeps the approval', corrected?.status === 'approved' && corrected?.adjusted_fte === 0.7);
    await expect('a correction cannot undo the approval', as('admin', 'PUT', `/entities/FTEActual/${actual.id}`, { status: 'rejected' }), 409);
    const own = await expect('Department Head records their own actual', as('H', 'POST', '/entities/FTEActual', { employee_id: H.id, project_id: cc.id, year: 2026, month: 4, actual_fte: 1 }), 201);
    await expect('and submits their month', submitMonth('H', H, 4, [{ project_id: cc.id, actual_fte: 1 }]), 200);
    await expect('Department Head cannot approve their own actual', as('H', 'PUT', `/entities/FTEActual/${own.id}`, { status: 'approved' }), 403);
    await expect('their own line manager approves it', as('X', 'PUT', `/entities/FTEActual/${own.id}`, { status: 'approved' }), 200);
    await expect('non-admin cannot delete an actual', as('B', 'DELETE', `/entities/FTEActual/${actual.id}`), 403);
    await expect('key fields cannot be moved', as('B', 'PUT', `/entities/FTEActual/${actual.id}`, { month: 9 }), 400);

    // --- Plans and objectives (§12): the submission gate, then per-objective approval
    const CRIT = { eval_meeting_expectations: 'Meets', eval_exceeds_expectations: 'Exceeds', eval_outstanding: 'Outstanding' };
    const submitPlan = (who, id) => as(who, 'POST', `/plans/${id}/submit`);
    await expect('outsider cannot create a plan for someone else', as('C', 'POST', '/entities/PerformancePlan', { employee_id: B.id, year: 2026 }), 403);
    const plan = await expect('employee creates own plan (forced to draft)', as('B', 'POST', '/entities/PerformancePlan', { employee_id: B.id, year: 2026, status: 'submitted', alignment_valid: true }), 201);
    check('new plan is draft and unvalidated whatever was sent', plan.status === 'draft' && !plan.alignment_valid, `${plan.status} / ${plan.alignment_valid}`);
    await expect('outsider cannot add an objective', as('C', 'POST', '/entities/Objective', { plan_id: plan.id, project_id: cc.id, title: 'x', weighting: 100 }), 403);
    const obj = await expect('employee adds an objective', as('B', 'POST', '/entities/Objective', { plan_id: plan.id, project_id: cc.id, title: 'Harness objective', weighting: 60, approval_status: 'approved' }), 201);
    check('new objective starts at line manager review whatever was sent', obj.approval_status === 'pending_line_manager_review', obj.approval_status);
    await expect('outsider gets 403 on the objective', as('C', 'GET', `/entities/Objective/${obj.id}`), 403);
    check('budget owner sees the objective on their cost centre', (await as('D', 'GET', `/entities/Objective/${obj.id}`)).status === 200);
    await expect('objectives are not approved while the plan is a draft', as('A', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_budget_owner_2_review' }), 409);
    await expect('a plan is not submitted by setting its status', as('B', 'PUT', `/entities/PerformancePlan/${plan.id}`, { status: 'submitted' }), 400);
    const noCrit = await expect('a plan with blank criteria cannot be submitted (FR-06)', submitPlan('B', plan.id), 409);
    check('the refusal names the missing criteria', /missing ME, EE, OS criteria/.test((noCrit?.details || []).join(' ')), JSON.stringify(noCrit?.details));
    await as('B', 'PUT', `/entities/Objective/${obj.id}`, { ...CRIT });
    const misaligned = await expect('a plan off its FTE split cannot be submitted (FR-04)', submitPlan('B', plan.id), 409);
    check('the refusal names the split and the total', /total 60%/.test((misaligned?.details || []).join(' ')) && /share of 100%/.test((misaligned?.details || []).join(' ')), JSON.stringify(misaligned?.details));
    const alignView = (await as('B', 'GET', `/plans/${plan.id}/alignment`)).data;
    check('the plan screen gets the same check the gate runs', alignView?.aligned === false && alignView?.lines?.[0]?.expected === 100);
    await expect('outsider cannot read the alignment', as('C', 'GET', `/plans/${plan.id}/alignment`), 403);
    await as('B', 'PUT', `/entities/Objective/${obj.id}`, { weighting: 100 });
    await expect('outsider cannot submit the plan', submitPlan('C', plan.id), 403);
    const submitted = await expect('employee submits the aligned plan', submitPlan('B', plan.id), 200);
    check('submitted and validated by the server', submitted?.status === 'submitted' && submitted?.alignment_valid === true, `${submitted?.status} / ${submitted?.alignment_valid}`);
    await expect('a submitted plan cannot be submitted again', submitPlan('B', plan.id), 409);
    await expect('submitted plan cannot go back to draft', as('B', 'PUT', `/entities/PerformancePlan/${plan.id}`, { status: 'draft' }), 400);
    await expect('objective cannot be edited once the plan is submitted', as('B', 'PUT', `/entities/Objective/${obj.id}`, { title: 'changed' }), 409);
    await expect('objective cannot be deleted once the plan is submitted', as('B', 'DELETE', `/entities/Objective/${obj.id}`), 409);

    await expect('employee cannot do the line manager step', as('B', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_budget_owner_2_review' }), 403);
    await expect('administrator cannot do the line manager step', as('admin', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_budget_owner_2_review' }), 403);
    await expect('skipping straight to approved is refused', as('A', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'approved' }), 409);
    await expect('line manager approves to budget owner', as('A', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_budget_owner_2_review' }), 200);
    check('the plan is under review', (await as('B', 'GET', `/entities/PerformancePlan/${plan.id}`)).data?.status === 'under_review');
    await expect('line manager cannot do the budget owner step', as('A', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_employee_acknowledgment' }), 403);
    await expect('budget owner approves to acknowledgment', as('D', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'pending_employee_acknowledgment' }), 200);
    await expect('line manager cannot acknowledge for the employee', as('A', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'approved' }), 403);
    const done = await expect('employee acknowledges', as('B', 'PUT', `/entities/Objective/${obj.id}`, { approval_status: 'approved' }), 200);
    check('objective is approved', done?.approval_status === 'approved');
    check('the plan is approved once every objective is', (await as('B', 'GET', `/entities/PerformancePlan/${plan.id}`)).data?.status === 'approved');

    // --- §12.5: counter-proposal applied on acceptance; rejection, revision and the same gate on resubmission
    const P = await mk('P', { line_manager_email: email('A') });
    await as('admin', 'POST', '/entities/FTEAllocation', { employee_id: P.id, project_id: cc.id, year: 2026, q1_fte: 1, q2_fte: 1, q3_fte: 1, q4_fte: 1 });
    const planP = (await as('P', 'POST', '/entities/PerformancePlan', { employee_id: P.id, year: 2026 })).data;
    const p1 = (await as('P', 'POST', '/entities/Objective', { plan_id: planP.id, project_id: cc.id, title: 'P one', weighting: 50, ...CRIT })).data;
    const p2 = (await as('P', 'POST', '/entities/Objective', { plan_id: planP.id, project_id: cc.id, title: 'P two', weighting: 50, ...CRIT })).data;
    await expect('P submits a two-objective plan', submitPlan('P', planP.id), 200);
    await expect('line manager proposes an adjustment', as('A', 'PUT', `/entities/Objective/${p1.id}`, { approval_status: 'lm_adjustment_proposed', adjusted_title: 'P one, adjusted', adjustment_note: 'sharper target' }), 200);
    const accepted = await expect('budget owner accepts it', as('D', 'PUT', `/entities/Objective/${p1.id}`, { approval_status: 'pending_employee_acknowledgment' }), 200);
    check('the accepted proposal is now the objective', accepted?.title === 'P one, adjusted' && accepted?.adjusted_title === null && accepted?.adjustment_note === 'sharper target', `${accepted?.title} / ${accepted?.adjusted_title}`);
    await expect('line manager rejects the second objective', as('A', 'PUT', `/entities/Objective/${p2.id}`, { approval_status: 'rejected_by_line_manager' }), 200);
    check('a rejection sends the plan back for revision', (await as('P', 'GET', `/entities/PerformancePlan/${planP.id}`)).data?.status === 'revision_requested');
    await expect('the employee revises the rejected objective', as('P', 'PUT', `/entities/Objective/${p2.id}`, { weighting: 40 }), 200);
    const resub = await expect('resubmission runs the same alignment gate', submitPlan('P', planP.id), 409);
    check('the resubmission refusal names the total', /total 90%/.test((resub?.details || []).join(' ')), JSON.stringify(resub?.details));
    await as('P', 'PUT', `/entities/Objective/${p2.id}`, { weighting: 50 });
    const resubOk = await expect('the corrected plan is resubmitted', submitPlan('P', planP.id), 200);
    check('resubmitted plan is back in approval, with the acknowledged step kept', resubOk?.status === 'under_review', resubOk?.status);
    check('the accepted objective kept its place', (await as('P', 'GET', `/entities/Objective/${p1.id}`)).data?.approval_status === 'pending_employee_acknowledgment');
    await expect('feedback waits until the objective is agreed (decision 33)', as('A', 'POST', `/entities/Objective/${p1.id}/feedback`, { role: 'LM', text: 'early' }), 409);
    await expect('so does a grade', as('A', 'PUT', `/entities/Objective/${p1.id}/grade`, { role: 'LM', grade: 'Outstanding' }), 409);

    // --- Feedback and grades: the real relationship, attributed to the signed-in person
    await expect('outsider cannot give LM feedback', as('C', 'POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'x' }), 403);
    await expect('budget owner cannot give LM feedback', as('D', 'POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'x' }), 403);
    await expect('employee cannot give feedback on own objective', as('B', 'POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'x' }), 403);
    const withLm = await expect('line manager gives LM feedback', as('A', 'POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'From A' }), 201);
    check('feedback attributed to the line manager', withLm?.lm_feedback_history?.[0]?.author_name === 'Smoke A');
    await expect('budget owner gives BO feedback', as('D', 'POST', `/entities/Objective/${obj.id}/feedback`, { role: 'BO', text: 'From D' }), 201);
    const fbId = withLm.lm_feedback_history[0].id;
    await expect('someone else cannot delete the entry', as('D', 'DELETE', `/entities/Objective/${obj.id}/feedback/${fbId}`), 403);
    await expect('administrator cannot grade as line manager', as('admin', 'PUT', `/entities/Objective/${obj.id}/grade`, { role: 'LM', grade: 'Outstanding' }), 403);
    const graded = await expect('line manager grades', as('A', 'PUT', `/entities/Objective/${obj.id}/grade`, { role: 'LM', grade: 'Exceeding Expectations', comments: 'strong year' }), 200);
    check('the grade names its grader and keeps the objective as graded', graded?.lm_grader_name === 'Smoke A' && graded?.lm_graded_title === 'Harness objective' && graded?.lm_grade_comments === 'strong year');
    await expect('budget owner grades', as('D', 'PUT', `/entities/Objective/${obj.id}/grade`, { role: 'BO', grade: 'Meeting Expectations' }), 200);
    const seenByB = (await as('B', 'GET', `/entities/Objective/${obj.id}`)).data;
    check('the employee sees both grades', seenByB?.lm_performance_score === 'Exceeding Expectations' && seenByB?.bo2_performance_score === 'Meeting Expectations');
    await expect('author deletes own entry', as('A', 'DELETE', `/entities/Objective/${obj.id}/feedback/${fbId}`), 200);

    // --- §9.5: an indirect manager sees the chain but writes only for direct reports
    check('indirect manager sees a report two levels down', (await seen('X')).has(B.id));
    await expect('indirect manager cannot record an actual for them', as('X', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: 2026, month: 10, actual_fte: 1 }), 403);
    await expect('indirect manager cannot create their plan', as('X', 'POST', '/entities/PerformancePlan', { employee_id: B.id, year: 2027 }), 403);
    await expect('direct manager can still create their plan', as('A', 'POST', '/entities/PerformancePlan', { employee_id: B.id, year: 2027 }), 201);

    // --- §10.1: allocations are capped at contracted FTE, per quarter, across cost centres, within a year
    const mkCc = (suffix, extra = {}) => as('admin', 'POST', '/entities/Project', { code: `SMOKE-${run}-${suffix}`, name: `Harness CC ${suffix}`, status: 'active', ...extra }).then(r => r.data);
    const cc2 = await mkCc('2');
    const E = await mk('E', { total_fte: 0.6 });
    await expect('a full-time employee already at 1.0 cannot be allocated more', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: B.id, project_id: cc2.id, year: 2026, q1_fte: 0.1 }), 409);
    const allocE = await expect('a 0.6 FTE employee takes 0.6', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: E.id, project_id: cc.id, year: 2026, q1_fte: 0.6, q2_fte: 0.6, q3_fte: 0.4, q4_fte: 0.4 }), 201);
    await expect('nor more than 0.6 across all cost centres', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: E.id, project_id: cc2.id, year: 2026, q1_fte: 0.1 }), 409);
    await expect('the remaining 0.2 in Q3 is allowed elsewhere', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: E.id, project_id: cc2.id, year: 2026, q3_fte: 0.2 }), 201);
    await expect('another year has its own cap', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: E.id, project_id: cc2.id, year: 2027, q1_fte: 0.6 }), 201);
    await expect('an edit above the cap is refused', as('admin', 'PUT', `/entities/FTEAllocation/${allocE.id}`, { q3_fte: 0.5 }), 409);

    // --- §10.7: a retired cost centre accepts no input; its records stay readable
    const ccDone = await mkCc('done', { status: 'completed' });
    await expect('no allocation against a completed cost centre', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: C.id, project_id: ccDone.id, year: 2026, q1_fte: 0.5 }), 409);
    await expect('no actual against a completed cost centre', as('C', 'POST', '/entities/FTEActual', { employee_id: C.id, project_id: ccDone.id, year: 2026, month: 4, actual_fte: 0.5 }), 409);
    const bulkDone = await as('C', 'POST', '/entities/FTEActual/bulk', [{ employee_id: C.id, project_id: ccDone.id, year: 2026, month: 5, actual_fte: 0.5 }]);
    check('bulk rows against a completed cost centre are skipped', bulkDone.status === 201 && bulkDone.data.length === 0, `${bulkDone.status} / ${bulkDone.data?.length}`);
    const eActual = await expect('employee records an actual while the cost centre is active', as('E', 'POST', '/entities/FTEActual', { employee_id: E.id, project_id: cc2.id, year: 2026, month: 7, actual_fte: 0.6 }), 201);
    await expect('and submits the month at contracted FTE', submitMonth('E', E, 7, [{ project_id: cc2.id, actual_fte: 0.6 }]), 200);
    await expect('administrator puts the cost centre on hold', as('admin', 'PUT', `/entities/Project/${cc2.id}`, { status: 'on_hold' }), 200);
    await expect('a month on a retired cost centre can no longer be resubmitted with a change', submitMonth('E', E, 7, [{ project_id: cc2.id, actual_fte: 0.5 }, { project_id: cc.id, actual_fte: 0.1 }]), 409);
    await expect('its allocation is still readable', as('admin', 'GET', `/entities/FTEAllocation/${allocE.id}`), 200);

    // --- §11.5: opening a month creates its draft rows from the forecast, once
    const sep = await expect('administrator opens September', openMonth(2026, 9), 200);
    check('opening the month created draft rows', sep?.rows_created >= 2, String(sep?.rows_created));
    const sepRows = (await as('admin', 'GET', '/entities/FTEActual/filter?year=2026&month=9')).data;
    const bSep = sepRows.find(r => r.employee_id === B.id && r.project_id === cc.id);
    check('B has a draft for September at the forecast value', bSep?.status === 'draft' && bSep?.forecast_fte === 1);
    check('E has a row on the active cost centre', sepRows.some(r => r.employee_id === E.id && r.project_id === cc.id));
    check('no row is created on a cost centre on hold', !sepRows.some(r => r.employee_id === E.id && r.project_id === cc2.id));
    const again = (await openMonth(2026, 9)).data;
    check('opening it again creates nothing twice', again?.rows_created === 0, String(again?.rows_created));

    // --- §10.6: a stage already charged is not amended; the change is a new cost centre
    await expect('a cost centre carrying FTE cannot change stage', as('admin', 'PUT', `/entities/Project/${cc.id}`, { project_stage: 'Construction' }), 409);
    const ccFresh = await mkCc('fresh', { project_stage: 'Sales' });
    await expect('an unused cost centre can change stage', as('admin', 'PUT', `/entities/Project/${ccFresh.id}`, { project_stage: 'Construction' }), 200);
    const ccHistory = await expect('administrator reads the cost centre history', as('admin', 'GET', `/entities/Project/${ccFresh.id}/history`), 200);
    check('history shows the stage change and the creation', ccHistory?.length === 2 && ccHistory[0].action === 'update'
      && ccHistory[0].changes.some(c => c.field === 'project_stage' && c.from === 'Sales' && c.to === 'Construction'), JSON.stringify(ccHistory?.[0]?.changes));
    await expect('a general user cannot read master data history', as('D', 'GET', `/entities/Project/${ccFresh.id}/history`), 403);

    // --- §11.1, decision 26: the Finance forecast upload, as a capability inside the general role
    const upload = (who, body) => as(who, 'POST', '/fte/forecast-upload', body);
    const rowsC = [
      { oa_number: C.oa_number, cost_centre_code: cc.code, q1_fte: 0.5, q2_fte: 0.5, q3_fte: 0.5, q4_fte: 0.5 },
      { email: email('C'), cost_centre_code: ccFresh.code, q1_fte: 0.5 },
    ];
    await expect('a general user without the capability cannot upload', upload('D', { year: 2029, rows: rowsC }), 403);
    await expect('a general user cannot grant the capability', as('D', 'PUT', `/fte/capabilities/${D.id}/forecast_upload`), 403);
    await expect('administrator grants the upload capability', as('admin', 'PUT', `/fte/capabilities/${D.id}/forecast_upload`), 200);
    check('the employee record shows the capability', (await as('admin', 'GET', `/entities/Employee/${D.id}`)).data?.can_upload_forecast === 1);
    const up1 = await expect('the capability holder uploads a forecast', upload('D', { year: 2029, rows: rowsC }), 201);
    check('two allocations created', up1?.created === 2 && up1?.updated === 0, JSON.stringify(up1));
    const up2 = await expect('the same file again changes nothing', upload('D', { year: 2029, rows: rowsC }), 201);
    check('two rows unchanged', up2?.unchanged === 2, JSON.stringify(up2));
    const over = await expect('a file that breaks the cap is refused', upload('D', { year: 2029, rows: [{ ...rowsC[1], q1_fte: 0.6 }] }), 409);
    check('the refusal names the cap', /contracted for 1.00 FTE/.test((over?.details || []).join(' ')), JSON.stringify(over?.details));
    const c2029 = (await as('admin', 'GET', `/entities/FTEAllocation/filter?employee_id=${C.id}&year=2029`)).data;
    check('nothing from the refused file was saved', c2029.find(a => a.project_id === ccFresh.id)?.q1_fte === 0.5);
    await expect('a row on a completed cost centre refuses the whole file', upload('D', { year: 2029, rows: [rowsC[0], { oa_number: C.oa_number, cost_centre_code: ccDone.code, q1_fte: 0.1 }] }), 409);
    await expect('a malformed file is refused before anything is read', upload('D', { year: 2029, rows: [{ cost_centre_code: cc.code, q1_fte: 'x' }] }), 400);
    await expect('administrator revokes the capability', as('admin', 'DELETE', `/fte/capabilities/${D.id}/forecast_upload`), 200);
    await expect('without it the upload is refused again', upload('D', { year: 2029, rows: rowsC }), 403);

    // --- Decision 30: Finance runs the month through the month_end capability, not the administrative role
    await expect('a general user cannot export a month', as('D', 'GET', '/fte/periods/2026/9/actuals'), 403);
    await expect('nor open one', as('D', 'PUT', '/fte/periods/2026/9', { closes_on: '2099-12-31' }), 403);
    await expect('administrator grants the month-end capability', as('admin', 'PUT', `/fte/capabilities/${D.id}/month_end`), 200);
    check('the employee record shows it', (await as('admin', 'GET', `/entities/Employee/${D.id}`)).data?.can_run_month_end === 1);
    const opened9 = await expect('the holder opens a month', as('D', 'PUT', '/fte/periods/2026/9', { closes_on: '2099-12-31' }), 200);
    check('opening by the holder still runs the auto-fill', typeof opened9?.rows_created === 'number');
    const sepAll = await expect('the holder exports the whole month', as('D', 'GET', '/fte/periods/2026/9/actuals'), 200);
    const dScope = new Set((await as('D', 'GET', '/entities/FTEActual/filter?year=2026&month=9')).data.map(r => r.id));
    check('the export covers rows outside the holder’s own read scope', sepAll?.some(r => !dScope.has(r.id)), `${sepAll?.length} exported, ${dScope.size} in scope`);
    check('and ordinary reads stay within that scope', sepAll?.length > dScope.size);
    await expect('the holder still cannot approve an actual', as('D', 'PUT', `/entities/FTEActual/${bSep.id}`, { status: 'approved' }), 409);
    await expect('administrator revokes it', as('admin', 'DELETE', `/fte/capabilities/${D.id}/month_end`), 200);
    await expect('without it the export is refused again', as('D', 'GET', '/fte/periods/2026/9/actuals'), 403);

    // --- §10.9: departments with heads, maintained by the administrator
    const deptCode = `SMOKE-${run}`;
    await expect('a general user cannot create a department', as('D', 'POST', '/entities/Department', { code: deptCode, name: 'x' }), 403);
    const dept = await expect('administrator creates a department with a head', as('admin', 'POST', '/entities/Department', { code: deptCode, name: 'Harness Dept', head_email: email('D') }), 201);
    check('department shows its head', dept?.head_name === 'Smoke D', dept?.head_name);
    check('every signed-in user can read the department list', (await as('C', 'GET', '/entities/Department')).data.some(d => d.code === deptCode));
    const F = await mk('F', { department: deptCode });
    check('an employee can be placed in the new department', F?.department === deptCode && F?.department_name === 'Harness Dept');
    await expect('department code cannot be changed', as('admin', 'PUT', `/entities/Department/${dept.id}`, { code: `${deptCode}-x` }), 400);
    const retired = await expect('deleting a department retires it', as('admin', 'DELETE', `/entities/Department/${dept.id}`), 200);
    check('retired department is inactive and kept', retired?.is_active === 0);
    await expect('no new employee in a retired department', as('admin', 'POST', '/entities/Employee', { oa_number: `SMOKE-${run}-G`, full_name: 'Smoke G', email: email('G'), position: 'Harness', department: deptCode }), 400);

    // --- §10.5: reference data maintained by the administrator
    const stageCode = `SMOKE-${run}`;
    await expect('a general user cannot add a reference value', as('D', 'POST', '/entities/ReferenceValue', { category: 'project_stage', code: stageCode, label: 'x' }), 403);
    await expect('administrator adds a project stage', as('admin', 'POST', '/entities/ReferenceValue', { category: 'project_stage', code: stageCode, label: 'Harness stage' }), 201);
    await expect('a cost centre can use the new stage', as('admin', 'PUT', `/entities/Project/${ccDone.id}`, { project_stage: stageCode }), 200);
    await expect('administrator retires it', as('admin', 'PUT', `/entities/ReferenceValue/project_stage/${encodeURIComponent(stageCode)}`, { is_active: false }), 200);
    const ccUnused = await mkCc('unused', { project_stage: 'Sales' });
    await expect('a retired stage is no longer accepted', as('admin', 'PUT', `/entities/Project/${ccUnused.id}`, { project_stage: stageCode }), 400);
    await expect('criteria tiers cannot be retired', as('admin', 'PUT', '/entities/ReferenceValue/criteria_tier/EE', { is_active: false }), 400);
    const tiers = (await as('C', 'GET', '/entities/ReferenceValue')).data.filter(v => v.category === 'criteria_tier').map(v => v.label);
    check('criteria tier labels are plural', JSON.stringify(tiers) === JSON.stringify(['Meeting Expectations', 'Exceeding Expectations', 'Outstanding']), tiers.join(' / '));

    // --- §10.8: a leaver takes actuals up to their termination month (today), nothing after; their history stays
    const draftB = (await as('B', 'GET', `/entities/FTEActual/filter?employee_id=${B.id}&month=5`)).data[0];
    await expect('administrator deactivates B', as('admin', 'DELETE', `/entities/Employee/${B.id}`), 200);
    // Decision 32: the month after the termination month still takes the termination payment; the one after that does not.
    const plus = n => { const t = termYear * 12 + termMonth - 1 + n; return { year: Math.floor(t / 12), month: (t % 12) + 1 }; };
    const after = plus(2);
    await expect('an earlier payroll month can still be corrected', as('A', 'PUT', `/entities/FTEActual/${draftB.id}`, { actual_fte: 0.5 }), 200);
    await expect('the line manager records the termination month', as('A', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, year: termYear, month: termMonth, actual_fte: 0.5 }), 201);
    await expect('the month after the termination month takes the termination payment', as('admin', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, ...plus(1), actual_fte: 0.2 }), 201);
    await expect('nobody can record a month after they left', as('admin', 'POST', '/entities/FTEActual', { employee_id: B.id, project_id: cc.id, ...after, actual_fte: 1 }), 409);
    await expect('nor allocate them', as('admin', 'POST', '/entities/FTEAllocation', { employee_id: B.id, project_id: ccFresh.id, year: 2027, q1_fte: 0.5 }), 409);
    await expect('their actuals stay readable', as('A', 'GET', `/entities/FTEActual/${draftB.id}`), 200);
    const empHistory = await expect('administrator reads the employee history', as('admin', 'GET', `/entities/Employee/${B.id}/history`), 200);
    check('employee history shows the deactivation', empHistory?.[0]?.action === 'deactivate' && empHistory[0].changes.some(c => c.field === 'status' && c.to === 'inactive'));
    await expect('an inactive employee cannot be a Department Head', as('admin', 'POST', '/entities/Department', { code: `${deptCode}-2`, name: 'Harness Dept 2', head_email: email('B') }), 400);

    // --- Decision 29: the Department Head enters for their department and approves, until the month closes
    const forC = await expect('Department Head records an actual for someone in their department', as('H', 'POST', '/entities/FTEActual', { employee_id: C.id, project_id: cc.id, year: 2026, month: 5, actual_fte: 1 }), 201);
    await expect('and submits their month', submitMonth('H', C, 5, [{ project_id: cc.id, actual_fte: 1 }]), 200);
    await expect('administrator closes May', as('admin', 'PUT', '/fte/periods/2026/5', { closes_on: '2026-05-25' }), 200);
    await expect('approval ends when the month closes', as('H', 'PUT', `/entities/FTEActual/${forC.id}`, { status: 'approved' }), 409);
    await openMonth(2026, 5);
    await expect('the head approves the row they entered while the month is open', as('H', 'PUT', `/entities/FTEActual/${forC.id}`, { status: 'approved' }), 200);
    check('the employee record names the actuals approver', (await as('H', 'GET', `/entities/Employee/${C.id}`)).data?.actual_approver_email === email('H'));

    // --- Decision 32: the month total is capped at contracted FTE on the server; less is accepted
    await expect('a month above contracted FTE is refused by the server', as('H', 'POST', '/entities/FTEActual', { employee_id: C.id, project_id: ccUnused.id, year: 2026, month: 5, actual_fte: 0.1 }), 409);
    await expect('an administrator correction above it is refused too', as('admin', 'PUT', `/entities/FTEActual/${forC.id}`, { adjusted_fte: 1.2 }), 409);

    // --- Decision 32: Finance maintains the cost centre register, HR the employee records, by capability
    await expect('a general user cannot edit a cost centre', as('D', 'PUT', `/entities/Project/${ccFresh.id}`, { legend: 'x' }), 403);
    await expect('administrator grants the cost centre capability', as('admin', 'PUT', `/fte/capabilities/${D.id}/cost_centre_register`), 200);
    await expect('the holder edits a cost centre', as('D', 'PUT', `/entities/Project/${ccFresh.id}`, { legend: 'Finance maintained' }), 200);
    await expect('the holder reads its history', as('D', 'GET', `/entities/Project/${ccFresh.id}/history`), 200);
    await expect('but cannot edit employees', as('D', 'PUT', `/entities/Employee/${C.id}`, { position: 'x' }), 403);
    await expect('nor departments', as('D', 'PUT', `/entities/Department/${hDept.id}`, { name: 'x' }), 403);
    await expect('administrator revokes it', as('admin', 'DELETE', `/fte/capabilities/${D.id}/cost_centre_register`), 200);
    await expect('without it the edit is refused again', as('D', 'PUT', `/entities/Project/${ccFresh.id}`, { legend: 'y' }), 403);
    await expect('administrator grants the employee records capability', as('admin', 'PUT', `/fte/capabilities/${C.id}/employee_records`), 200);
    check('the holder sees the whole directory', (await seen('C')).has(B.id));
    await expect('the holder updates an employee', as('C', 'PUT', `/entities/Employee/${A.id}`, { position: 'Harness lead' }), 200);
    await expect('the holder reads the employee history', as('C', 'GET', `/entities/Employee/${A.id}/history`), 200);
    check('the capability does not widen other reads', !(await as('C', 'GET', '/entities/FTEActual')).data.some(r => r.employee_id === B.id));
    await expect('nor allow cost centre edits', as('C', 'PUT', `/entities/Project/${ccFresh.id}`, { legend: 'z' }), 403);
    await expect('administrator revokes it', as('admin', 'DELETE', `/fte/capabilities/${C.id}/employee_records`), 200);
    check('without it the directory is scoped again', !(await seen('C')).has(B.id));

    // --- §13, decision 29: the planned-versus-actual split, within each viewer's own scope
    const splitB = await expect('the employee reads their own split', as('B', 'GET', `/fte/split?employee_id=${B.id}&year=2026`), 200);
    check('B\u2019s forecast is all on the harness cost centre', splitB?.lines?.find(l => l.project_id === cc.id)?.forecast_share === 100);
    check('approved months are counted', splitB?.months_counted >= 1, String(splitB?.months_counted));
    await expect('an outsider cannot read it', as('C', 'GET', `/fte/split?employee_id=${B.id}&year=2026`), 403);
    const splitE = await expect('the budget owner reads it for someone on their cost centre', as('D', 'GET', `/fte/split?employee_id=${E.id}&year=2026`), 200);
    check('and sees only their own cost centres', splitE?.lines?.every(l => l.project_id === cc.id), JSON.stringify(splitE?.lines?.map(l => l.project_code)));
    const splitAdmin = (await as('admin', 'GET', `/fte/split?employee_id=${E.id}&year=2026`)).data;
    check('the administrator sees the whole split', splitAdmin?.lines?.some(l => l.project_id === cc2.id));

    // --- §14, NFR-08: the audit log is reportable to the administrator only, and records who did what
    await expect('a general user cannot read the audit log', as('D', 'GET', '/fte/audit'), 403);
    const trail = await expect('administrator reads one actual’s trail', as('admin', 'GET', `/fte/audit?entity_type=FTEActual&entity_id=${actual.id}`), 200);
    const actions = (trail || []).map(r => r.action);
    check('the trail holds the creation, the submission, the decision and the correction', actions.includes('create') && actions.filter(x => x === 'update').length >= 3, actions.join(','));
    check('each entry names its actor', (trail || []).every(r => r.actor_oid));
    await expect('a bad filter is refused', as('admin', 'GET', '/fte/audit?from=yesterday'), 400);
  } finally {
    // Each harness month goes back to closing on its own 25th, which has passed for every month used here.
    for (const [y, m] of opened.filter(([y, m], i, all) => all.findIndex(([y2, m2]) => y2 === y && m2 === m) === i)) {
      await as('admin', 'PUT', `/fte/periods/${y}/${m}`, { closes_on: `${y}-${String(m).padStart(2, '0')}-25` }).catch(() => {});
    }
    server.close();
    await closePool();
  }
  console.log(failures ? `${failures} CHECK(S) FAILED` : 'ALL CHECKS PASSED');
  console.log(`Harness run id: ${run}`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(err => { console.error(err); process.exitCode = 1; });
