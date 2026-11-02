// Usage: SQL_SERVER=... SQL_DATABASE=... node scripts/verify-schema.js <app-identity-user>
// Read-only check of the Phase 1 schema, then the forbidden operations attempted as the app's
// database user inside a transaction that is always rolled back. Run as the Entra administrator.
const { sql, getPool, closePool } = require('../data/pool');

const EXPECTED_TABLES = ['AuditLog', 'CostCentre', 'Department', 'DisputeLog', 'Employee', 'EvaluationGrade', 'Feedback',
  'FteActual', 'FteAllocation', 'Objective', 'PerformancePlan', 'ReferenceValue'];

async function attempt(tx, appUser, label, statement, expectAllowed) {
  const request = new sql.Request(tx);
  let outcome;
  try {
    await request.batch(`SAVE TRANSACTION probe; EXECUTE AS USER = '${appUser.replace(/'/g, "''")}'; ${statement}; REVERT;`);
    outcome = 'allowed';
  } catch (err) {
    outcome = `refused (${err.number ?? err.originalError?.info?.number}: ${err.message.split('\n')[0]})`;
    await new sql.Request(tx).batch("IF USER_NAME() <> 'dbo' REVERT; IF XACT_STATE() = 1 ROLLBACK TRANSACTION probe;").catch(() => {});
  }
  const pass = expectAllowed ? outcome === 'allowed' : outcome !== 'allowed';
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}: ${outcome}`);
  return pass;
}

async function main(appUser) {
  if (!appUser) throw new Error('Pass the app identity database user name, e.g. id-epmt-dev');
  const pool = await getPool();
  let ok = true;

  const tables = (await pool.request().query(
    "SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo') ORDER BY name")).recordset.map(r => r.name);
  const missing = EXPECTED_TABLES.filter(t => !tables.includes(t));
  ok = ok && !missing.length;
  console.log(`${missing.length ? 'FAIL' : 'PASS'}  tables: ${tables.length} present${missing.length ? `, missing ${missing.join(', ')}` : ''}`);

  const counts = (await pool.request().query(`
    SELECT (SELECT COUNT(*) FROM sys.foreign_keys) AS fks,
           (SELECT COUNT(*) FROM sys.foreign_keys WHERE delete_referential_action <> 0) AS cascading_fks,
           (SELECT COUNT(*) FROM sys.check_constraints) AS checks,
           (SELECT COUNT(*) FROM sys.triggers WHERE is_instead_of_trigger = 1 AND is_disabled = 0) AS instead_of_triggers,
           (SELECT COUNT(*) FROM sys.views WHERE name = 'vw_EmployeeActiveLineManager') AS lm_view,
           (SELECT COUNT(*) FROM dbo.ReferenceValue) AS reference_values,
           (SELECT COUNT(*) FROM sys.database_role_members rm
              JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
              JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
             WHERE r.name = 'epmt_app' AND m.name = @user) AS app_in_role`.replace('@user', `N'${appUser.replace(/'/g, "''")}'`))).recordset[0];
  console.log('      ', JSON.stringify(counts));
  const structural = counts.cascading_fks === 0 && counts.instead_of_triggers === 2 && counts.lm_view === 1 && counts.app_in_role === 1;
  ok = ok && structural;
  console.log(`${structural ? 'PASS' : 'FAIL'}  no cascading FKs, both INSTEAD OF triggers enabled, line-manager view present, app user in epmt_app`);

  // Stage 5 (006): department list, annual-only disputes, plural grade name.
  const stage5 = (await pool.request().query(`
    SELECT (SELECT COUNT(*) FROM dbo.Department) AS departments,
           (SELECT COUNT(*) FROM dbo.ReferenceValue WHERE category = 'department') AS department_ref_values,
           (SELECT COUNT(*) FROM sys.foreign_keys WHERE name = 'FK_Employee_department') AS employee_department_fk,
           COL_LENGTH('dbo.DisputeLog', 'actual_id') AS dispute_actual_col,
           (SELECT COLUMNPROPERTY(OBJECT_ID('dbo.DisputeLog'), 'allocation_id', 'AllowsNull')) AS dispute_allocation_nullable,
           (SELECT definition FROM sys.check_constraints WHERE name = 'CK_EvaluationGrade_grade') AS grade_check,
           (SELECT COUNT(*) FROM dbo.EvaluationGrade WHERE grade = 'Exceeds Expectations') AS old_grades,
           (SELECT label FROM dbo.ReferenceValue WHERE category = 'criteria_tier' AND code = 'EE') AS ee_label`)).recordset[0];
  const stage5ok = stage5.departments >= 10 && stage5.department_ref_values === 0 && stage5.employee_department_fk === 1
    && stage5.dispute_actual_col === null && stage5.dispute_allocation_nullable === 0
    && /Exceeding Expectations/.test(stage5.grade_check) && !/Exceeds Expectations/.test(stage5.grade_check)
    && stage5.old_grades === 0 && stage5.ee_label === 'Exceeding Expectations';
  ok = ok && stage5ok;
  console.log(`${stage5ok ? 'PASS' : 'FAIL'}  006: ${stage5.departments} departments, employee FK, disputes on allocations only, grade and tier renamed`);

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const probeEmployee = "INSERT INTO dbo.Employee (employee_id, oa_number, full_name, email, position_title, department) VALUES ('00000000-0000-4000-8000-0000000000aa', 'PROBE', 'Probe', 'probe@invalid', 'Probe', 'grid')";
    const checks = [
      ['app can read Employee', 'SELECT TOP 1 1 AS x FROM dbo.Employee', true],
      ['app can insert Employee', probeEmployee, true],
      ['app cannot delete Employee', "DELETE FROM dbo.Employee WHERE employee_id = '00000000-0000-4000-8000-0000000000aa'", false],
      ['app can append AuditLog', "INSERT INTO dbo.AuditLog (actor_oid, entity_type, entity_id, action) VALUES ('probe', 'Probe', 'probe', 'probe')", true],
      ['app cannot update AuditLog', "UPDATE dbo.AuditLog SET action = 'tampered' WHERE actor_oid = 'probe'", false],
      ['app cannot delete AuditLog', "DELETE FROM dbo.AuditLog WHERE actor_oid = 'probe'", false],
      ['inactive employee needs a termination date', "UPDATE dbo.Employee SET status = 'inactive' WHERE employee_id = '00000000-0000-4000-8000-0000000000aa'", false],
      ['FTE above 2.0 is refused', "INSERT INTO dbo.Employee (oa_number, full_name, email, position_title, department, total_fte) VALUES ('PROBE2', 'P', 'probe2@invalid', 'P', 'grid', 2.5)", false],
      ['five-level grade scale enforced', "INSERT INTO dbo.EvaluationGrade (objective_id, grader_id, grader_role, grade) VALUES (NEWID(), NEWID(), 'LM', 'ME')", false],
      ['app can read Department', 'SELECT TOP 1 1 AS x FROM dbo.Department', true],
      ['app cannot delete a Department', "DELETE FROM dbo.Department WHERE code = 'grid'", false],
      ['employee department must be in the list', "UPDATE dbo.Employee SET department = 'not_a_department' WHERE employee_id = '00000000-0000-4000-8000-0000000000aa'", false],
    ];
    for (const [label, statement, allowed] of checks) {
      ok = (await attempt(tx, appUser, label, statement, allowed)) && ok;
    }
    const dboDelete = await new sql.Request(tx).batch(
      "SAVE TRANSACTION dbo_probe; BEGIN TRY DELETE FROM dbo.AuditLog WHERE actor_oid = 'probe'; SELECT 'allowed' AS r; END TRY BEGIN CATCH SELECT ERROR_MESSAGE() AS r; END CATCH")
      .then(r => r.recordset[0].r).catch(err => err.message);
    const triggerHolds = dboDelete !== 'allowed';
    ok = ok && triggerHolds;
    console.log(`${triggerHolds ? 'PASS' : 'FAIL'}  administrator cannot delete AuditLog either (trigger): ${dboDelete}`);
  } finally {
    await tx.rollback().catch(() => {});
  }

  const leftover = (await pool.request().query(
    "SELECT (SELECT COUNT(*) FROM dbo.Employee WHERE oa_number LIKE 'PROBE%') + (SELECT COUNT(*) FROM dbo.AuditLog WHERE actor_oid = 'probe') AS n")).recordset[0].n;
  console.log(`${leftover === 0 ? 'PASS' : 'FAIL'}  probe rows rolled back: ${leftover} left`);
  ok = ok && leftover === 0;
  return ok;
}

if (require.main === module) {
  main(process.argv[2])
    .then(ok => { console.log(ok ? 'ALL CHECKS PASSED' : 'CHECKS FAILED'); process.exitCode = ok ? 0 : 1; })
    .catch(err => { console.error(err.message); process.exitCode = 1; })
    .finally(closePool);
}
