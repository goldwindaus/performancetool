// Entity definitions behind /api/entities/:name. Read queries return the field names the frontend
// already uses (Build Decision Register decision 12); writes are whitelisted per field.
const { sql } = require('./pool');
const masterData = require('./masterData');

const STAMPS = (alias) => `${alias}.created_at AS created_date, ${alias}.updated_at AS updated_date`;
const FTE = sql.Decimal(4, 3);

const Employee = {
  name: 'Employee',
  table: 'dbo.Employee',
  pk: 'employee_id',
  select: `
    SELECT e.employee_id AS id, e.oa_number, e.full_name, e.email, e.position_title AS position,
           e.department, d.name AS department_name, e.fte_function AS [function], e.total_fte, e.status, e.termination_date,
           lm.email AS line_manager_email, lm.full_name AS line_manager_name,
           (SELECT ap.email FROM dbo.vw_EmployeeActualApprover va JOIN dbo.Employee ap ON ap.employee_id = va.approver_id
             WHERE va.employee_id = e.employee_id) AS actual_approver_email,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id AND k.capability = 'forecast_upload')
                     THEN 1 ELSE 0 END AS INT) AS can_upload_forecast,
           CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id AND k.capability = 'month_end')
                     THEN 1 ELSE 0 END AS INT) AS can_run_month_end,
           (SELECT STRING_AGG(k.capability, ',') FROM dbo.EmployeeCapability k WHERE k.employee_id = e.employee_id) AS capabilities, ${STAMPS('e')}
    FROM dbo.Employee e
    LEFT JOIN dbo.Department d ON d.code = e.department
    LEFT JOIN dbo.Employee lm ON lm.employee_id = e.line_manager_id`,
  writable: {
    oa_number: { type: sql.NVarChar(40), required: true },
    full_name: { type: sql.NVarChar(200), required: true },
    email: { type: sql.NVarChar(254), required: true },
    position: { col: 'position_title', type: sql.NVarChar(200), required: true },
    department: { type: sql.NVarChar(80), required: true },
    function: { col: 'fte_function', type: sql.NVarChar(80), emptyAsNull: true },
    total_fte: { type: FTE },
    status: { type: sql.NVarChar(20), oneOf: ['active', 'inactive', 'on_leave'] },
    termination_date: { type: sql.Date, emptyAsNull: true },
  },
  refs: { line_manager_email: { col: 'line_manager_id' } },
  // can_upload_forecast is granted through /api/fte/capabilities (decision 26), never here.
  ignored: ['line_manager_name', 'department_name', 'actual_approver_email', 'can_upload_forecast', 'can_run_month_end', 'capabilities', 'year', 'fte_function'],
  // department is checked against the Department list (§10.9), not the reference values.
  referenceValues: { function: 'fte_function' },
  validate: masterData.validateEmployee,
  filterable: { id: 'guid', email: 'text', status: 'text', department: 'text' },
  // Keeps CK_Employee_termination satisfied when status is edited directly.
  beforeWrite(payload, previous) {
    const out = { ...payload };
    delete out.termination_date;
    if (out.status === 'inactive' && !(previous && previous.status === 'inactive')) {
      out.termination_date = new Date().toISOString().slice(0, 10);
    } else if (out.status && out.status !== 'inactive') {
      out.termination_date = null;
    }
    return out;
  },
  // Guide §10.3 / FR-29: delete is a status transition; history stays queryable.
  onDeleteAction: 'deactivate',
  async onDelete(tx, id) {
    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, id)
      .query(`UPDATE dbo.Employee
              SET status = 'inactive', termination_date = COALESCE(termination_date, CAST(SYSUTCDATETIME() AS DATE)),
                  updated_at = SYSUTCDATETIME()
              WHERE employee_id = @id`);
    const { readOne } = require('./repository');
    return readOne(Employee, tx, id);
  },
};

const Project = {
  name: 'Project',
  table: 'dbo.CostCentre',
  pk: 'cost_centre_id',
  select: `
    SELECT c.cost_centre_id AS id, c.code, c.name, c.project_stage, c.legend, c.project_type_1, c.project_type_2,
           CAST(c.capitalisation_flag AS INT) AS capitalisation, c.status, c.total_fte_budget,
           b1.email AS budget_owner_1_email, b1.full_name AS budget_owner_1_name,
           b2.email AS budget_owner_2_email, b2.full_name AS budget_owner_2_name,
           b1.email AS owner_email, b1.full_name AS owner_name, ${STAMPS('c')}
    FROM dbo.CostCentre c
    LEFT JOIN dbo.Employee b1 ON b1.employee_id = c.bo1_id
    LEFT JOIN dbo.Employee b2 ON b2.employee_id = c.bo2_id`,
  writable: {
    code: { type: sql.NVarChar(40), required: true },
    name: { type: sql.NVarChar(200), required: true },
    project_stage: { type: sql.NVarChar(80), emptyAsNull: true },
    legend: { type: sql.NVarChar(200), emptyAsNull: true },
    project_type_1: { type: sql.NVarChar(80), emptyAsNull: true },
    project_type_2: { type: sql.NVarChar(80), emptyAsNull: true },
    capitalisation: { col: 'capitalisation_flag', type: sql.Bit },
    status: { type: sql.NVarChar(20), oneOf: ['active', 'planned', 'completed', 'on_hold'] },
    total_fte_budget: { type: sql.Decimal(8, 3), emptyAsNull: true },
  },
  refs: {
    budget_owner_1_email: { col: 'bo1_id' },
    budget_owner_2_email: { col: 'bo2_id' },
  },
  ignored: ['budget_owner_1_name', 'budget_owner_2_name', 'owner_name', 'owner_email', 'type'],
  referenceValues: { project_stage: 'project_stage', project_type_1: 'project_type_1', project_type_2: 'project_type_2' },
  validate: masterData.validateCostCentre,
  filterable: { id: 'guid', code: 'text', status: 'text' },
};

// §10.9 [PCR-FIN-01 #5 · APPROVED 2026-10-28]: maintained by the administrative role until SuccessFactors
// supplies it (Phase 3). The head approves the department's monthly actuals (§11.2).
const Department = {
  name: 'Department',
  table: 'dbo.Department',
  pk: 'department_id',
  select: `
    SELECT d.department_id AS id, d.code, d.name, CAST(d.is_active AS INT) AS is_active,
           h.email AS head_email, h.full_name AS head_name, h.status AS head_status,
           (SELECT COUNT(*) FROM dbo.Employee e WHERE e.department = d.code AND e.status <> 'inactive') AS employee_count,
           ${STAMPS('d')}
    FROM dbo.Department d
    LEFT JOIN dbo.Employee h ON h.employee_id = d.head_employee_id`,
  writable: {
    code: { type: sql.NVarChar(80), required: true },
    name: { type: sql.NVarChar(200), required: true },
    is_active: { type: sql.Bit },
  },
  refs: { head_email: { col: 'head_employee_id' } },
  ignored: ['head_name', 'head_status', 'employee_count'],
  validate: masterData.validateDepartment,
  filterable: { id: 'guid', code: 'text' },
  // Employees keep their department, so a department is retired, never deleted.
  onDeleteAction: 'deactivate',
  async onDelete(tx, id) {
    await new sql.Request(tx)
      .input('id', sql.UniqueIdentifier, id)
      .query('UPDATE dbo.Department SET is_active = 0, updated_at = SYSUTCDATETIME() WHERE department_id = @id');
    const { readOne } = require('./repository');
    return readOne(Department, tx, id);
  },
};

const FTEAllocation = {
  name: 'FTEAllocation',
  table: 'dbo.FteAllocation',
  pk: 'allocation_id',
  select: `
    SELECT a.allocation_id AS id, a.employee_id, a.cost_centre_id AS project_id, a.year,
           a.q1_fte, a.q2_fte, a.q3_fte, a.q4_fte, a.status,
           CAST((a.q1_fte + a.q2_fte + a.q3_fte + a.q4_fte) / 4.0 AS DECIMAL(6,4)) AS yearly_average_fte,
           CAST((a.q1_fte + a.q2_fte + a.q3_fte + a.q4_fte) / 4.0 AS DECIMAL(6,4)) AS fte_value,
           CAST(ROUND((a.q1_fte + a.q2_fte + a.q3_fte + a.q4_fte) / 4.0 / NULLIF(e.total_fte, 0) * 100, 0) AS INT) AS percentage,
           e.full_name AS employee_name, e.oa_number AS employee_oa,
           c.code AS project_code, c.name AS project_name, ${STAMPS('a')}
    FROM dbo.FteAllocation a
    JOIN dbo.Employee e ON e.employee_id = a.employee_id
    JOIN dbo.CostCentre c ON c.cost_centre_id = a.cost_centre_id`,
  writable: {
    employee_id: { type: sql.UniqueIdentifier, required: true },
    project_id: { col: 'cost_centre_id', type: sql.UniqueIdentifier, required: true },
    year: { type: sql.SmallInt, required: true },
    q1_fte: { type: FTE },
    q2_fte: { type: FTE },
    q3_fte: { type: FTE },
    q4_fte: { type: FTE },
    status: { type: sql.NVarChar(20), oneOf: ['submitted', 'approved', 'disputed', 'adjusted'] },
  },
  ignored: ['employee_name', 'employee_oa', 'project_code', 'project_name', 'yearly_average_fte', 'fte_value', 'percentage'],
  validate: masterData.validateAllocation,
  filterable: { id: 'guid', employee_id: 'guid', project_id: 'guid', year: 'int', status: 'text' },
};

const FTEActual = {
  name: 'FTEActual',
  table: 'dbo.FteActual',
  pk: 'actual_id',
  select: `
    SELECT t.actual_id AS id, t.employee_id, t.cost_centre_id AS project_id, t.year, t.month,
           t.forecast_fte, t.actual_fte, t.adjusted_fte, t.adjustment_note, t.notes, t.status,
           e.full_name AS employee_name, e.oa_number AS employee_oa, e.email AS employee_email,
           c.code AS project_code, c.name AS project_name,
           COALESCE(b2.email, b1.email) AS budget_owner_2_email,
           COALESCE(b2.full_name, b1.full_name) AS budget_owner_2_name,
           lm.email AS line_manager_email, e.department AS employee_department,
           ap.employee_id AS approver_id, ap.email AS approver_email, ap.full_name AS approver_name,
           db.full_name AS decided_by_name, t.decided_at, ${STAMPS('t')}
    FROM dbo.FteActual t
    JOIN dbo.Employee e ON e.employee_id = t.employee_id
    JOIN dbo.CostCentre c ON c.cost_centre_id = t.cost_centre_id
    LEFT JOIN dbo.Employee b1 ON b1.employee_id = c.bo1_id
    LEFT JOIN dbo.Employee b2 ON b2.employee_id = c.bo2_id
    LEFT JOIN dbo.Employee lm ON lm.employee_id = e.line_manager_id
    LEFT JOIN dbo.vw_EmployeeActualApprover va ON va.employee_id = t.employee_id
    LEFT JOIN dbo.Employee ap ON ap.employee_id = va.approver_id
    LEFT JOIN dbo.Employee db ON db.employee_id = t.decided_by_id`,
  writable: {
    employee_id: { type: sql.UniqueIdentifier, required: true },
    project_id: { col: 'cost_centre_id', type: sql.UniqueIdentifier, required: true },
    year: { type: sql.SmallInt, required: true },
    month: { type: sql.TinyInt, required: true },
    forecast_fte: { type: FTE },
    actual_fte: { type: FTE },
    adjusted_fte: { type: FTE, emptyAsNull: true },
    adjustment_note: { type: sql.NVarChar(2000), emptyAsNull: true },
    notes: { type: sql.NVarChar(2000), emptyAsNull: true },
    status: { type: sql.NVarChar(20), oneOf: ['draft', 'submitted', 'approved', 'rejected', 'adjusted'] },
    // Set by the server from the signed-in Department Head (access.js); a client never supplies them.
    decided_by_id: { type: sql.UniqueIdentifier, serverOnly: true },
    decided_at: { type: sql.DateTime2(3), serverOnly: true },
  },
  ignored: ['employee_name', 'employee_oa', 'employee_email', 'project_code', 'project_name',
    'budget_owner_2_email', 'budget_owner_2_name', 'line_manager_email', 'employee_department',
    'approver_id', 'approver_email', 'approver_name', 'decided_by_name'],
  naturalKey: ['employee_id', 'project_id', 'year', 'month'],
  validate: masterData.validateActual,
  filterable: { id: 'guid', employee_id: 'guid', project_id: 'guid', year: 'int', month: 'int', status: 'text' },
};

const PerformancePlan = {
  name: 'PerformancePlan',
  table: 'dbo.PerformancePlan',
  pk: 'plan_id',
  select: `
    SELECT p.plan_id AS id, p.employee_id, p.year, p.status, p.alignment_valid,
           e.full_name AS employee_name, e.oa_number AS employee_oa,
           COALESCE((SELECT SUM(CAST(o.weighting AS INT)) FROM dbo.Objective o WHERE o.plan_id = p.plan_id), 0) AS total_weighting,
           ${STAMPS('p')}
    FROM dbo.PerformancePlan p
    JOIN dbo.Employee e ON e.employee_id = p.employee_id`,
  writable: {
    employee_id: { type: sql.UniqueIdentifier, required: true },
    year: { type: sql.SmallInt, required: true },
    status: { type: sql.NVarChar(30), oneOf: ['draft', 'submitted', 'under_review', 'approved', 'revision_requested'] },
    // Set by the submission gate only (§12.1); a client's own alignment result is never stored.
    alignment_valid: { type: sql.Bit, serverOnly: true },
  },
  ignored: ['employee_name', 'employee_oa', 'total_weighting'],
  filterable: { id: 'guid', employee_id: 'guid', year: 'int', status: 'text' },
};

const OBJECTIVE_APPROVAL = [
  'pending_line_manager_review', 'pending_budget_owner_2_review', 'lm_adjustment_proposed',
  'bo2_adjustment_proposed', 'pending_employee_acknowledgment', 'approved',
  'rejected_by_line_manager', 'rejected_by_budget_owner_2',
];

const Objective = {
  name: 'Objective',
  table: 'dbo.Objective',
  pk: 'objective_id',
  select: `
    SELECT o.objective_id AS id, o.plan_id, p.employee_id, o.cost_centre_id AS project_id, p.year, p.status AS plan_status,
           o.title, o.description, o.kpi_target, o.weighting,
           o.eval_meeting_expectations, o.eval_exceeds_expectations, o.eval_outstanding,
           o.approval_status, o.adjustment_note, o.adjustment_by, o.adjusted_title, o.adjusted_kpi_target,
           o.adjusted_weighting, o.adjusted_eval_meeting, o.adjusted_eval_exceeds, o.adjusted_eval_outstanding,
           e.full_name AS employee_name, c.code AS project_code, c.name AS project_name,
           alm.email AS line_manager_email, alm.full_name AS line_manager_name,
           COALESCE(b2.email, b1.email) AS budget_owner_2_email,
           COALESCE(b2.full_name, b1.full_name) AS budget_owner_2_name,
           lmg.grade AS lm_performance_score, bog.grade AS bo2_performance_score,
           lmg.comments AS lm_grade_comments, bog.comments AS bo_grade_comments,
           lmgr.full_name AS lm_grader_name, bogr.full_name AS bo_grader_name,
           JSON_VALUE(lmg.objective_snapshot, '$.title') AS lm_graded_title,
           JSON_VALUE(bog.objective_snapshot, '$.title') AS bo_graded_title, ${STAMPS('o')}
    FROM dbo.Objective o
    JOIN dbo.PerformancePlan p ON p.plan_id = o.plan_id
    JOIN dbo.Employee e ON e.employee_id = p.employee_id
    JOIN dbo.CostCentre c ON c.cost_centre_id = o.cost_centre_id
    LEFT JOIN dbo.vw_EmployeeActiveLineManager v ON v.employee_id = p.employee_id
    LEFT JOIN dbo.Employee alm ON alm.employee_id = v.active_line_manager_id
    LEFT JOIN dbo.Employee b1 ON b1.employee_id = c.bo1_id
    LEFT JOIN dbo.Employee b2 ON b2.employee_id = c.bo2_id
    LEFT JOIN dbo.EvaluationGrade lmg ON lmg.objective_id = o.objective_id AND lmg.grader_role = 'LM'
    LEFT JOIN dbo.EvaluationGrade bog ON bog.objective_id = o.objective_id AND bog.grader_role = 'BO'
    LEFT JOIN dbo.Employee lmgr ON lmgr.employee_id = lmg.grader_id
    LEFT JOIN dbo.Employee bogr ON bogr.employee_id = bog.grader_id`,
  writable: {
    plan_id: { type: sql.UniqueIdentifier, required: true },
    project_id: { col: 'cost_centre_id', type: sql.UniqueIdentifier, required: true },
    title: { type: sql.NVarChar(400), required: true },
    description: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    kpi_target: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    weighting: { type: sql.TinyInt, required: true },
    eval_meeting_expectations: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    eval_exceeds_expectations: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    eval_outstanding: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    approval_status: { type: sql.NVarChar(40), oneOf: OBJECTIVE_APPROVAL },
    adjustment_note: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    adjustment_by: { type: sql.NVarChar(20), oneOf: ['line_manager', 'budget_owner_2', null], emptyAsNull: true },
    adjusted_title: { type: sql.NVarChar(400), emptyAsNull: true },
    adjusted_kpi_target: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    adjusted_weighting: { type: sql.TinyInt, emptyAsNull: true },
    adjusted_eval_meeting: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    adjusted_eval_exceeds: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
    adjusted_eval_outstanding: { type: sql.NVarChar(sql.MAX), emptyAsNull: true },
  },
  // Feedback and grades are written through /api/objectives/:id/feedback and /grade, not here.
  ignored: ['employee_id', 'employee_name', 'project_code', 'project_name', 'year', 'plan_status',
    'line_manager_email', 'line_manager_name', 'budget_owner_2_email', 'budget_owner_2_name',
    'approver_email', 'approver_name', 'created_by',
    'specific', 'measurable', 'achievable', 'relevant', 'time_bound',
    'lm_feedback', 'lm_feedback_updated', 'lm_feedback_history', 'lm_performance_score',
    'bo2_feedback', 'bo2_feedback_updated', 'bo2_feedback_history', 'bo2_performance_score',
    'lm_grade_comments', 'bo_grade_comments', 'lm_grader_name', 'bo_grader_name', 'lm_graded_title', 'bo_graded_title'],
  filterable: { id: 'guid', plan_id: 'guid', employee_id: 'guid', project_id: 'guid', year: 'int', approval_status: 'text' },
  // The plan's position follows its objectives (decision 12, §12.5).
  async afterWrite(tx, { previous, next, actor }) {
    const planId = next?.plan_id || previous?.plan_id;
    if (planId) await require('./plans').recomputePlanStatus(tx, planId, actor);
  },
  async afterRead(rows, executor) {
    const r = await new sql.Request(executor)
      .input('ids', sql.NVarChar(sql.MAX), JSON.stringify(rows.map(o => o.id)))
      .query(`SELECT f.feedback_id, f.objective_id, f.author_role, f.entry_text, f.created_at, a.full_name AS author_name
              FROM dbo.Feedback f
              JOIN dbo.Employee a ON a.employee_id = f.author_id
              WHERE f.objective_id IN (SELECT CAST(value AS UNIQUEIDENTIFIER) FROM OPENJSON(@ids))
              ORDER BY f.created_at DESC`);
    const byObjective = new Map();
    for (const f of r.recordset) {
      const key = f.objective_id.toLowerCase();
      if (!byObjective.has(key)) byObjective.set(key, { LM: [], BO: [] });
      byObjective.get(key)[f.author_role].push({
        id: f.feedback_id.toLowerCase(),
        text: f.entry_text,
        date: f.created_at.toISOString(),
        author_name: f.author_name,
      });
    }
    return rows.map(o => {
      const fb = byObjective.get(o.id) || { LM: [], BO: [] };
      return {
        ...o,
        lm_feedback_history: fb.LM,
        lm_feedback: fb.LM[0]?.text || '',
        lm_feedback_updated: fb.LM[0]?.date || null,
        bo2_feedback_history: fb.BO,
        bo2_feedback: fb.BO[0]?.text || '',
        bo2_feedback_updated: fb.BO[0]?.date || null,
      };
    });
  },
};

module.exports = { Employee, Project, Department, FTEAllocation, FTEActual, PerformancePlan, Objective };
