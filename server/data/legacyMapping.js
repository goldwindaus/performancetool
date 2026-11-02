// Pure mapping from the pre-P3 JSON-blob store (data.db) to the Phase 1 schema (guide §7.2).
// Every row either maps or is reported as skipped with a reason; nothing is dropped silently.

const PROJECT_STAGE_FIXES = { 'Soluitions Factory': 'Solutions Factory' };

// Objective statuses from before the two-stage LM/BO workflow, mapped to the nearest current state.
const LEGACY_APPROVAL = {
  pending: 'pending_line_manager_review',
  adjustment_proposed: 'bo2_adjustment_proposed',
  adjustment_accepted: 'pending_employee_acknowledgment',
  rejected: 'rejected_by_budget_owner_2',
};

const GRADES = new Set(['Outstanding', 'Exceeds Expectations', 'Meeting Expectations', 'Needs Improvement', 'Unsatisfactory']);

const lower = v => (typeof v === 'string' ? v.trim().toLowerCase() : v);
const num = (v, fallback) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v));
const text = v => (v === undefined || v === null || v === '' ? null : String(v));

function mapLegacy(legacy, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const out = { Employee: [], CostCentre: [], FteAllocation: [], FteActual: [], PerformancePlan: [], Objective: [], Feedback: [], EvaluationGrade: [] };
  const skipped = [];
  const notes = [];
  const skip = (entity, id, reason) => skipped.push({ entity, id, reason });

  const empByEmail = new Map();
  const empIds = new Set();
  for (const e of legacy.Employee || []) {
    const email = lower(e.email);
    if (!email) { skip('Employee', e.id, 'no email'); continue; }
    if (empByEmail.has(email)) { skip('Employee', e.id, `duplicate email ${email}`); continue; }
    const status = ['active', 'inactive', 'on_leave'].includes(e.status) ? e.status : 'active';
    if (e.status && e.status !== status) notes.push(`Employee ${e.id}: status '${e.status}' mapped to 'active'`);
    const row = {
      employee_id: e.id,
      oa_number: text(e.oa_number) || `MIGRATED-${e.id.slice(0, 8)}`,
      full_name: text(e.full_name) || email,
      email,
      position_title: text(e.position) || '',
      department: text(e.department) || 'development',
      fte_function: text(e.function ?? e.fte_function),
      line_manager_email: lower(e.line_manager_email) || null,
      total_fte: num(e.total_fte, 1),
      status,
      termination_date: status === 'inactive' ? today : null,
    };
    if (!e.oa_number) notes.push(`Employee ${e.id}: no oa_number, set to ${row.oa_number}`);
    empByEmail.set(email, row);
    empIds.add(e.id);
    out.Employee.push(row);
  }
  for (const row of out.Employee) {
    const lm = row.line_manager_email ? empByEmail.get(row.line_manager_email) : null;
    row.line_manager_id = lm && lm.employee_id !== row.employee_id ? lm.employee_id : null;
    if (row.line_manager_email && !row.line_manager_id) {
      notes.push(`Employee ${row.employee_id}: line manager ${row.line_manager_email} is not an employee; left blank`);
    }
    delete row.line_manager_email;
  }
  const empId = email => (email ? empByEmail.get(lower(email))?.employee_id || null : null);

  const ccIds = new Set();
  const ccRow = new Map();
  const codes = new Set();
  for (const p of legacy.Project || []) {
    const code = text(p.code);
    if (!code) { skip('Project', p.id, 'no code'); continue; }
    if (codes.has(code)) { skip('Project', p.id, `duplicate code ${code}`); continue; }
    const bo1Email = p.budget_owner_1_email || p.owner_email;
    const row = {
      cost_centre_id: p.id,
      code,
      name: text(p.name) || code,
      project_stage: PROJECT_STAGE_FIXES[p.project_stage] || text(p.project_stage),
      legend: text(p.legend),
      project_type_1: text(p.project_type_1 ?? p.type),
      project_type_2: text(p.project_type_2),
      capitalisation_flag: p.capitalisation ? 1 : 0,
      status: ['active', 'planned', 'completed', 'on_hold'].includes(p.status) ? p.status : 'active',
      bo1_id: empId(bo1Email),
      bo2_id: empId(p.budget_owner_2_email),
      total_fte_budget: num(p.total_fte_budget, null),
    };
    if (bo1Email && !row.bo1_id) notes.push(`Project ${code}: budget owner 1 ${bo1Email} is not an employee; left blank`);
    if (p.budget_owner_2_email && !row.bo2_id) notes.push(`Project ${code}: budget owner 2 ${p.budget_owner_2_email} is not an employee; left blank`);
    codes.add(code);
    ccIds.add(p.id);
    ccRow.set(p.id, row);
    out.CostCentre.push(row);
  }

  const refsOk = (entity, r) => {
    if (!empIds.has(r.employee_id)) { skip(entity, r.id, `employee ${r.employee_id} not migrated`); return false; }
    if (!ccIds.has(r.project_id)) { skip(entity, r.id, `project ${r.project_id} not migrated`); return false; }
    return true;
  };

  const allocKeys = new Set();
  for (const a of legacy.FTEAllocation || []) {
    if (!refsOk('FTEAllocation', a)) continue;
    const year = num(a.year, null);
    if (!year) { skip('FTEAllocation', a.id, 'no year'); continue; }
    const key = `${a.employee_id}|${a.project_id}|${year}`;
    if (allocKeys.has(key)) { skip('FTEAllocation', a.id, `duplicate employee/project/year ${key}`); continue; }
    allocKeys.add(key);
    const flat = num(a.fte_value ?? a.yearly_average_fte, 0);
    out.FteAllocation.push({
      allocation_id: a.id, employee_id: a.employee_id, cost_centre_id: a.project_id, year,
      q1_fte: num(a.q1_fte, flat), q2_fte: num(a.q2_fte, flat), q3_fte: num(a.q3_fte, flat), q4_fte: num(a.q4_fte, flat),
      status: 'submitted',
    });
  }

  const actualKeys = new Set();
  for (const t of legacy.FTEActual || []) {
    if (!refsOk('FTEActual', t)) continue;
    const year = num(t.year, null);
    const month = num(t.month, null);
    if (!year || !month || month < 1 || month > 12) { skip('FTEActual', t.id, 'invalid year/month'); continue; }
    const key = `${t.employee_id}|${t.project_id}|${year}|${month}`;
    if (actualKeys.has(key)) { skip('FTEActual', t.id, `duplicate employee/project/month ${key}`); continue; }
    actualKeys.add(key);
    out.FteActual.push({
      actual_id: t.id, employee_id: t.employee_id, cost_centre_id: t.project_id, year, month,
      forecast_fte: num(t.forecast_fte, 0), actual_fte: num(t.actual_fte, 0), adjusted_fte: num(t.adjusted_fte, null),
      adjustment_note: text(t.adjustment_note), notes: text(t.notes),
      status: ['draft', 'submitted', 'approved', 'rejected', 'adjusted'].includes(t.status) ? t.status : 'draft',
    });
  }

  const planIds = new Set();
  const planEmployee = new Map();
  const planKeys = new Set();
  for (const p of legacy.PerformancePlan || []) {
    if (!empIds.has(p.employee_id)) { skip('PerformancePlan', p.id, `employee ${p.employee_id} not migrated`); continue; }
    const year = num(p.year, null);
    if (!year) { skip('PerformancePlan', p.id, 'no year'); continue; }
    const key = `${p.employee_id}|${year}`;
    if (planKeys.has(key)) { skip('PerformancePlan', p.id, `duplicate employee/year ${key}`); continue; }
    planKeys.add(key);
    planIds.add(p.id);
    planEmployee.set(p.id, p.employee_id);
    out.PerformancePlan.push({
      plan_id: p.id, employee_id: p.employee_id, year,
      status: ['draft', 'submitted', 'under_review', 'approved', 'revision_requested'].includes(p.status) ? p.status : 'draft',
      alignment_valid: typeof p.alignment_valid === 'boolean' ? (p.alignment_valid ? 1 : 0) : null,
    });
  }

  const empById = new Map(out.Employee.map(e => [e.employee_id, e]));
  for (const o of legacy.Objective || []) {
    if (!planIds.has(o.plan_id)) { skip('Objective', o.id, `plan ${o.plan_id} not migrated`); continue; }
    if (!ccIds.has(o.project_id)) { skip('Objective', o.id, `project ${o.project_id} not migrated`); continue; }
    if (!text(o.title)) { skip('Objective', o.id, 'no title'); continue; }
    const approval = LEGACY_APPROVAL[o.approval_status] || o.approval_status || 'pending_line_manager_review';
    if (LEGACY_APPROVAL[o.approval_status]) notes.push(`Objective ${o.id}: legacy status '${o.approval_status}' mapped to '${approval}'`);
    out.Objective.push({
      objective_id: o.id, plan_id: o.plan_id, cost_centre_id: o.project_id,
      title: o.title, description: text(o.description), kpi_target: text(o.kpi_target),
      weighting: Math.max(0, Math.min(100, Math.round(num(o.weighting, 0)))),
      eval_meeting_expectations: text(o.eval_meeting_expectations),
      eval_exceeds_expectations: text(o.eval_exceeds_expectations),
      eval_outstanding: text(o.eval_outstanding),
      approval_status: approval,
      adjustment_note: text(o.adjustment_note),
      adjustment_by: ['line_manager', 'budget_owner_2'].includes(o.adjustment_by) ? o.adjustment_by : null,
      adjusted_title: text(o.adjusted_title), adjusted_kpi_target: text(o.adjusted_kpi_target),
      adjusted_weighting: o.adjusted_weighting == null ? null : Math.max(0, Math.min(100, Math.round(num(o.adjusted_weighting, 0)))),
      adjusted_eval_meeting: text(o.adjusted_eval_meeting), adjusted_eval_exceeds: text(o.adjusted_eval_exceeds),
      adjusted_eval_outstanding: text(o.adjusted_eval_outstanding),
    });
    if ([o.specific, o.measurable, o.achievable, o.relevant, o.time_bound].some(v => v)) {
      notes.push(`Objective ${o.id}: non-empty SMART dimension field(s) dropped (NFR-11)`);
    }

    const employee = empById.get(planEmployee.get(o.plan_id));
    const cc = ccRow.get(o.project_id);
    const holders = {
      LM: empId(o.line_manager_email) || employee?.line_manager_id || null,
      BO: empId(o.budget_owner_2_email) || cc?.bo2_id || cc?.bo1_id || null,
    };
    const history = {
      LM: Array.isArray(o.lm_feedback_history) && o.lm_feedback_history.length ? o.lm_feedback_history
        : o.lm_feedback ? [{ text: o.lm_feedback, date: o.lm_feedback_updated }] : [],
      BO: Array.isArray(o.bo2_feedback_history) && o.bo2_feedback_history.length ? o.bo2_feedback_history
        : o.bo2_feedback ? [{ text: o.bo2_feedback, date: o.bo2_feedback_updated }] : [],
    };
    for (const role of ['LM', 'BO']) {
      for (const entry of history[role]) {
        if (!text(entry?.text)) continue;
        if (!holders[role]) { skip('Feedback', o.id, `${role} feedback has no resolvable author`); continue; }
        out.Feedback.push({ objective_id: o.id, author_id: holders[role], author_role: role, entry_text: entry.text, created_at: entry.date || null });
      }
      const grade = role === 'LM' ? o.lm_performance_score : o.bo2_performance_score;
      if (!grade) continue;
      if (!GRADES.has(grade)) { skip('EvaluationGrade', o.id, `${role} grade '${grade}' is not on the scale`); continue; }
      if (!holders[role]) { skip('EvaluationGrade', o.id, `${role} grade has no resolvable grader`); continue; }
      out.EvaluationGrade.push({ objective_id: o.id, grader_id: holders[role], grader_role: role, grade });
    }
  }

  const sourceCounts = Object.fromEntries(Object.entries(legacy).map(([k, v]) => [k, (v || []).length]));
  return { rows: out, skipped, notes, sourceCounts };
}

module.exports = { mapLegacy, LEGACY_APPROVAL, PROJECT_STAGE_FIXES };
