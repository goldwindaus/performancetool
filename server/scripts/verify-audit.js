// Guide §14.1 and §14.2 (NFR-08, C-7): every record the application holds has at least one audit entry,
// and nothing outside the audit write function touches AuditLog. Read-only; run as the Entra administrator.
// Records created before the audit log existed (the Stage 2 migration) are reported separately.
// Usage: SQL_SERVER=... SQL_DATABASE=... node scripts/verify-audit.js
const { getPool, closePool } = require('../data/pool');

// table, audit entity_type, id expression as written by the application
const ENTITIES = [
  ['dbo.Employee', 'Employee', 'LOWER(CONVERT(NVARCHAR(36), t.employee_id))'],
  ['dbo.CostCentre', 'Project', 'LOWER(CONVERT(NVARCHAR(36), t.cost_centre_id))'],
  ['dbo.Department', 'Department', 'LOWER(CONVERT(NVARCHAR(36), t.department_id))'],
  ['dbo.FteAllocation', 'FTEAllocation', 'LOWER(CONVERT(NVARCHAR(36), t.allocation_id))'],
  ['dbo.FteActual', 'FTEActual', 'LOWER(CONVERT(NVARCHAR(36), t.actual_id))'],
  ['dbo.PerformancePlan', 'PerformancePlan', 'LOWER(CONVERT(NVARCHAR(36), t.plan_id))'],
  ['dbo.Objective', 'Objective', 'LOWER(CONVERT(NVARCHAR(36), t.objective_id))'],
  ['dbo.Feedback', 'Feedback', 'LOWER(CONVERT(NVARCHAR(36), t.feedback_id))'],
  ['dbo.EvaluationGrade', 'EvaluationGrade', "LOWER(CONVERT(NVARCHAR(36), t.objective_id)) + ':' + t.grader_role"],
  ['dbo.SubmissionPeriod', 'SubmissionPeriod', "CONVERT(NVARCHAR(4), t.year) + '-' + RIGHT('0' + CONVERT(NVARCHAR(2), t.month), 2)", 'opened_at'],
];

async function main() {
  const pool = await getPool();
  const migratedAt = (await pool.request().query(
    "SELECT MAX(occurred_at) AS at FROM dbo.AuditLog WHERE entity_type = 'Migration'")).recordset[0].at;
  let ok = true;
  for (const [table, type, idExpr, created = 'created_at'] of ENTITIES) {
    const r = await pool.request().query(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN a.hit IS NULL AND t.${created} > ISNULL(@migrated, '1900-01-01') THEN 1 ELSE 0 END) AS missing,
             SUM(CASE WHEN a.hit IS NULL AND t.${created} <= ISNULL(@migrated, '1900-01-01') THEN 1 ELSE 0 END) AS pre_audit
      FROM ${table} t
      OUTER APPLY (SELECT TOP 1 1 AS hit FROM dbo.AuditLog l WHERE l.entity_type = '${type}' AND l.entity_id = ${idExpr}) a`
      .replace(/@migrated/g, migratedAt ? `'${migratedAt.toISOString()}'` : 'NULL'));
    const { total, missing, pre_audit: preAudit } = r.recordset[0];
    const pass = (missing || 0) === 0;
    ok = ok && pass;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${type}: ${total} records, ${missing || 0} without an audit entry${preAudit ? `, ${preAudit} migrated before the audit log` : ''}`);
  }
  // Every application write goes through data/audit.js, which only inserts. The database refuses the rest (verify-schema.js).
  const actions = (await pool.request().query('SELECT action, COUNT(*) AS n FROM dbo.AuditLog GROUP BY action ORDER BY n DESC')).recordset;
  console.log('      actions logged:', actions.map(a => `${a.action} ${a.n}`).join(', '));
  return ok;
}

main()
  .then(ok => { console.log(ok ? 'ALL CHECKS PASSED' : 'CHECKS FAILED'); process.exitCode = ok ? 0 : 1; })
  .catch(err => { console.error(err.message); process.exitCode = 1; })
  .finally(closePool);
