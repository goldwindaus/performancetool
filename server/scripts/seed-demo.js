// Demonstration data for walking feedback, grading and the FTE split in the browser (decision 37).
// Builds, through the application's own rules, a DEMO- employee whose line manager, Budget Owner and
// Department Head is the administrator below, with an agreed 2026 plan and approved July to September
// actuals. Runs the app in-process with a stand-in token verifier, like access-harness.js, so it needs
// SQL_SERVER / SQL_DATABASE and an administrator `az login`. Creates DEMO- records; never run on production.
// Usage: SQL_SERVER=... SQL_DATABASE=... DEMO_ADMIN_EMAIL=you@goldwindaustralia.com node scripts/seed-demo.js
process.env.ENTRA_TENANT_ID ||= '00000000-0000-4000-8000-000000000000';
process.env.ENTRA_CLIENT_ID ||= '00000000-0000-4000-8000-000000000001';

const { setVerifier } = require('../auth');
const app = require('../app');
const { closePool } = require('../data/pool');

const ADMIN = (process.env.DEMO_ADMIN_EMAIL || '').toLowerCase();
const run = Date.now().toString(36);
const EMPLOYEE = `demo-${run}-employee@example.invalid`;
setVerifier(async token => token === 'admin'
  ? { oid: '00000000-0000-4000-8000-00000000d0a1', email: ADMIN, name: 'Demo admin', isAdmin: true, roles: [] }
  : { oid: '00000000-0000-4000-8000-00000000d0e1', email: EMPLOYEE, name: 'Demo Employee', isAdmin: false, roles: [] });

let base;
async function as(who, method, path, body, expected) {
  const res = await fetch(`${base}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (expected && res.status !== expected) throw new Error(`${method} ${path}: expected ${expected}, got ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  if (!ADMIN) throw new Error('Set DEMO_ADMIN_EMAIL to the administrator who will walk the demo');
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const opened = [];
  try {
    const me = await as('admin', 'GET', '/auth/me', undefined, 200);
    if (!me.employee) throw new Error(`${ADMIN} has no employee record in this database`);

    // A department, two cost centres and an employee, all owned by the administrator.
    const dept = await as('admin', 'POST', '/entities/Department', { code: `DEMO-${run}`, name: 'Demo Department', head_email: ADMIN }, 201);
    const ccA = await as('admin', 'POST', '/entities/Project', { code: `DEMO-${run}-A`, name: 'Demo Wind Farm', project_stage: 'Construction', status: 'active', budget_owner_1_email: ADMIN }, 201);
    const ccB = await as('admin', 'POST', '/entities/Project', { code: `DEMO-${run}-B`, name: 'Demo Overhead', project_stage: 'Overhead', status: 'active', budget_owner_1_email: ADMIN }, 201);
    const emp = await as('admin', 'POST', '/entities/Employee', {
      oa_number: `DEMO-${run}`, full_name: 'Demo Employee', email: EMPLOYEE, position: 'Project Engineer',
      department: dept.code, total_fte: 1, status: 'active', line_manager_email: ADMIN,
    }, 201);
    await as('admin', 'POST', '/fte/forecast-upload', { year: 2026, rows: [
      { email: EMPLOYEE, cost_centre_code: ccA.code, q1_fte: 0.6, q2_fte: 0.6, q3_fte: 0.6, q4_fte: 0.6 },
      { email: EMPLOYEE, cost_centre_code: ccB.code, q1_fte: 0.4, q2_fte: 0.4, q3_fte: 0.4, q4_fte: 0.4 },
    ] }, 201);

    // The plan: written and submitted by the employee, approved by the administrator as line manager and
    // Budget Owner, acknowledged by the employee. Both objectives end agreed.
    const plan = await as('employee', 'POST', '/entities/PerformancePlan', { employee_id: emp.id, year: 2026 }, 201);
    const objectives = [];
    for (const [cc, title, kpi, weighting] of [
      [ccA, 'Deliver turbine installation on schedule', '30 turbines commissioned by 30 November 2026', 60],
      [ccB, 'Improve site safety reporting', 'All near-miss reports closed within 5 working days', 40],
    ]) {
      objectives.push(await as('employee', 'POST', '/entities/Objective', {
        plan_id: plan.id, project_id: cc.id, title, kpi_target: kpi, weighting,
        eval_meeting_expectations: 'Target met within the agreed timeframe',
        eval_exceeds_expectations: 'Target met early, with no rework',
        eval_outstanding: 'Target met early and the approach adopted by other sites',
      }, 201));
    }
    await as('employee', 'POST', `/plans/${plan.id}/submit`, undefined, 200);
    for (const o of objectives) {
      await as('admin', 'PUT', `/entities/Objective/${o.id}`, { approval_status: 'pending_budget_owner_2_review' }, 200);
      await as('admin', 'PUT', `/entities/Objective/${o.id}`, { approval_status: 'pending_employee_acknowledgment' }, 200);
      await as('employee', 'PUT', `/entities/Objective/${o.id}`, { approval_status: 'approved' }, 200);
    }
    // One feedback entry already given, so there is a history to see; grading is left to do in the browser.
    await as('admin', 'POST', `/entities/Objective/${objectives[0].id}/feedback`, { role: 'LM', text: 'Good progress on the first ten turbines; keep the crane schedule tight.' }, 201);

    // July to September actuals at 70/30 against the 60/40 forecast, approved by the administrator as
    // Department Head. The months are opened only for this and put back to their 25th afterwards.
    for (const month of [7, 8, 9]) {
      await as('admin', 'PUT', `/fte/periods/2026/${month}`, { closes_on: '2099-12-31' }, 200);
      opened.push(month);
      await as('employee', 'POST', '/fte/actuals/submit-month', { employee_id: emp.id, year: 2026, month, rows: [
        { project_id: ccA.id, actual_fte: 0.7 }, { project_id: ccB.id, actual_fte: 0.3 },
      ] }, 200);
      const rows = await as('admin', 'GET', `/entities/FTEActual/filter?employee_id=${emp.id}&year=2026&month=${month}`, undefined, 200);
      for (const r of rows) await as('admin', 'PUT', `/entities/FTEActual/${r.id}`, { status: 'approved' }, 200);
    }
    const split = await as('admin', 'GET', `/fte/split?employee_id=${emp.id}&year=2026`, undefined, 200);
    console.log(`Demo employee ${emp.full_name} (${emp.oa_number}), plan ${plan.id}`);
    console.log(`Split: ${split.lines.map(l => `${l.project_code} forecast ${l.forecast_share}% actual ${l.actual_share}%`).join('; ')}`);
  } finally {
    for (const month of opened) {
      await as('admin', 'PUT', `/fte/periods/2026/${month}`, { closes_on: `2026-${String(month).padStart(2, '0')}-25` }).catch(() => {});
    }
    server.close();
    await closePool();
  }
}

main().catch(err => { console.error(err.message); process.exitCode = 1; });
