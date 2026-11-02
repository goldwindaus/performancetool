// End-to-end check of /api/entities against a running server. Creates SMOKE- prefixed records that
// stay in the target database (employees cannot be deleted). Never run against production.
// Usage: BASE_URL=http://localhost:3099 TOKEN=<bearer> node scripts/smoke-api.js
const BASE = process.env.BASE_URL;
const TOKEN = process.env.TOKEN;
const run = Date.now().toString(36);
let failures = 0;

async function call(method, path, body, expectStatus) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (expectStatus && res.status !== expectStatus) {
    throw new Error(`${method} ${path}: expected ${expectStatus}, got ${res.status} ${JSON.stringify(data)}`);
  }
  return { status: res.status, data };
}

function check(label, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
  if (!cond) failures++;
}

async function main() {
  if (!BASE || !TOKEN) throw new Error('BASE_URL and TOKEN must be set');
  const noAuth = await fetch(`${BASE}/api/entities/Employee`);
  check('request without a token is rejected', noAuth.status === 401, String(noAuth.status));

  let smokeDept = 'grid';
  const emp = (oa, name, extra = {}) => call('POST', '/entities/Employee', {
    oa_number: `SMOKE-${run}-${oa}`, full_name: name, email: `smoke-${run}-${oa}@example.invalid`,
    position: 'Smoke test', department: smokeDept, function: 'technical', total_fte: 1, status: 'active', year: 2026, ...extra,
  }, 201).then(r => r.data);

  // The caller (an administrator) heads the smoke department and is the cost centre's budget owner, so the
  // monthly approval (§11.2) and BO feedback run through real relationships; line-manager paths are
  // covered by scripts/access-harness.js.
  const me = (await call('GET', '/auth/me', undefined, 200)).data;
  check('caller is linked to an employee record', !!me.employee, me.email);
  smokeDept = (await call('POST', '/entities/Department', { code: `SMOKE-${run}`, name: 'Smoke Dept', head_email: me.email }, 201)).data.code;
  const lm = await emp('lm', 'Smoke Manager');
  const bo = { email: me.email };
  const staff = await emp('st', 'Smoke Staff', { line_manager_email: lm.email, line_manager_name: 'ignored', total_fte: 0.6 });
  check('employee line manager resolved by email', staff.line_manager_email === lm.email && staff.line_manager_name === 'Smoke Manager');
  check('employee ids are lower-case GUIDs', /^[0-9a-f-]{36}$/.test(staff.id));

  const badRef = await call('POST', '/entities/Employee', { oa_number: `SMOKE-${run}-x`, full_name: 'X', email: `smoke-${run}-x@example.invalid`,
    position: 'P', department: 'grid', line_manager_email: 'nobody@example.invalid' });
  check('unknown line manager email is rejected', badRef.status === 400, badRef.data?.error);
  const badDept = await call('POST', '/entities/Employee', { oa_number: `SMOKE-${run}-y`, full_name: 'Y', email: `smoke-${run}-y@example.invalid`,
    position: 'P', department: 'not_a_department' });
  check('unmaintained department is rejected', badDept.status === 400, badDept.data?.error);

  const cc = (await call('POST', '/entities/Project', {
    code: `SMOKE-${run}`, name: 'Smoke Cost Centre', project_stage: 'Solutions Factory', project_type_1: 'EPC', capitalisation: 1,
    status: 'active', budget_owner_1_email: bo.email, budget_owner_2_email: bo.email, owner_email: 'ignored',
  }, 201)).data;
  check('cost centre budget owners resolved', cc.budget_owner_2_email === bo.email && cc.capitalisation === 1);

  const alloc = (await call('POST', '/entities/FTEAllocation', {
    employee_id: staff.id, project_id: cc.id, year: 2026, q1_fte: 0.6, q2_fte: 0.6, q3_fte: 0.4, q4_fte: 0.4,
    employee_name: 'ignored', percentage: 999,
  }, 201)).data;
  check('allocation derives average and percentage', Math.abs(alloc.yearly_average_fte - 0.5) < 1e-9 && alloc.percentage === 83,
    `${alloc.yearly_average_fte} / ${alloc.percentage}%`);
  const dupAlloc = await call('POST', '/entities/FTEAllocation', { employee_id: staff.id, project_id: cc.id, year: 2026 });
  check('duplicate allocation is refused', dupAlloc.status === 409, String(dupAlloc.status));

  const months = [1, 2, 3].map(month => ({ employee_id: staff.id, project_id: cc.id, year: 2026, month, forecast_fte: 0.6, actual_fte: 0.6, status: 'draft' }));
  const bulk1 = (await call('POST', '/entities/FTEActual/bulk', months, 201)).data;
  const bulk2 = (await call('POST', '/entities/FTEActual/bulk', months, 201)).data;
  check('bulk actuals create once and skip existing months', bulk1.length === 3 && bulk2.length === 0, `${bulk1.length} then ${bulk2.length}`);
  check('actual shows its Department Head approver and budget owner', bulk1[0].approver_email === me.email && bulk1[0].budget_owner_2_email === bo.email && bulk1[0].line_manager_email === lm.email);
  const march = (await call('GET', `/entities/FTEActual/filter?year=2026&month=3&employee_id=${staff.id}`, undefined, 200)).data;
  check('typed filter returns the one matching month', march.length === 1 && march[0].month === 3);
  const draftApprove = await call('PUT', `/entities/FTEActual/${march[0].id}`, { status: 'approved' });
  check('a draft actual cannot be approved', draftApprove.status === 409, String(draftApprove.status));
  // Decision 32: the month is submitted whole and must equal contracted FTE (0.6 here); March is opened for it below.
  await call('PUT', '/fte/periods/2026/3', { closes_on: '2099-12-31' }, 200);
  const short = await call('POST', '/fte/actuals/submit-month', { employee_id: staff.id, year: 2026, month: 3, rows: [{ project_id: cc.id, actual_fte: 0.5 }] });
  check('a month below contracted FTE is refused', short.status === 409, String(short.status));
  await call('POST', '/fte/actuals/submit-month', { employee_id: staff.id, year: 2026, month: 3, rows: [{ project_id: cc.id, actual_fte: 0.6 }] }, 200);
  // Approval needs the month open (decision 29): March is open from the submission above; its close date goes back after.
  let approved;
  try {
    approved = (await call('PUT', `/entities/FTEActual/${march[0].id}`, { adjusted_fte: 0.5, adjustment_note: 'smoke', status: 'approved' }, 200)).data;
  } finally {
    await call('PUT', '/fte/periods/2026/3', { closes_on: '2026-03-25' });
  }
  check('actual approval with adjustment saved', approved.status === 'approved' && approved.adjusted_fte === 0.5);
  const injected = await call('GET', "/entities/FTEActual/filter?employee_id=1'%20OR%201=1--");
  check('filter injection attempt is rejected', injected.status === 400, String(injected.status));

  const plan = (await call('POST', '/entities/PerformancePlan', {
    employee_id: staff.id, employee_name: 'ignored', year: 2026, status: 'draft', total_weighting: 0, alignment_valid: false,
  }, 201)).data;
  const obj = (await call('POST', '/entities/Objective', {
    plan_id: plan.id, project_id: cc.id, employee_id: staff.id, title: 'Smoke objective', kpi_target: 'K', weighting: 100,
    eval_meeting_expectations: 'ME', eval_exceeds_expectations: 'EE', eval_outstanding: 'OS',
    approval_status: 'pending_line_manager_review', specific: 'dormant', lm_performance_score: 'Outstanding',
  }, 201)).data;
  check('objective derives line manager and budget owner', obj.line_manager_email === lm.email && obj.budget_owner_2_email === bo.email);
  check('objective ignores score written through the entity API', obj.lm_performance_score === null);
  const planAfter = (await call('GET', `/entities/PerformancePlan/${plan.id}`, undefined, 200)).data;
  check('plan total weighting derived from objectives', planAfter.total_weighting === 100);

  // Feedback and grades need an agreed objective (decision 33); the agreed path runs in scripts/access-harness.js.
  const lmAsAdmin = await call('POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'not mine to give' });
  check('administrator who is not the line manager cannot give LM feedback', lmAsAdmin.status === 403, String(lmAsAdmin.status));
  const early = await call('POST', `/entities/Objective/${obj.id}/feedback`, { role: 'BO', text: 'too early' });
  check('feedback on an objective not yet agreed is refused', early.status === 409, String(early.status));
  const earlyGrade = await call('PUT', `/entities/Objective/${obj.id}/grade`, { role: 'BO', grade: 'Outstanding' });
  check('a grade on an objective not yet agreed is refused', earlyGrade.status === 409, String(earlyGrade.status));
  const badGrade = await call('PUT', `/entities/Objective/${obj.id}/grade`, { role: 'BO', grade: 'ME' });
  check('grade off the five-level scale is rejected', badGrade.status === 400);
  const split = (await call('GET', `/fte/split?employee_id=${staff.id}&year=2026`, undefined, 200)).data;
  check('the FTE split compares forecast with approved actuals', split.lines.some(l => l.project_id === cc.id && l.forecast_share === 100));

  const deactivated = (await call('DELETE', `/entities/Employee/${lm.id}`, undefined, 200)).data;
  check('employee delete deactivates instead', deactivated.status === 'inactive' && !!deactivated.termination_date);
  const stillThere = (await call('GET', `/entities/Employee/${lm.id}`, undefined, 200)).data;
  check('deactivated employee still readable', stillThere.id === lm.id);
  const objAfter = (await call('GET', `/entities/Objective/${obj.id}`, undefined, 200)).data;
  check('objective has no active line manager once the only manager is inactive', objAfter.line_manager_email === null);
  const lmFeedback = await call('POST', `/entities/Objective/${obj.id}/feedback`, { role: 'LM', text: 'after' });
  check('LM feedback refused when there is no active line manager', lmFeedback.status === 403 || lmFeedback.status === 409, String(lmFeedback.status));

  console.log(failures ? `${failures} CHECK(S) FAILED` : 'ALL CHECKS PASSED');
  console.log(`Smoke run id: ${run}; staff ${staff.id}, objective ${obj.id}`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(err => { console.error(err.message); process.exitCode = 1; });
