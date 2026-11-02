const test = require('node:test');
const assert = require('node:assert/strict');
const { mapLegacy } = require('../data/legacyMapping');

const E1 = '11111111-1111-4111-8111-111111111111';
const E2 = '22222222-2222-4222-8222-222222222222';
const P1 = '33333333-3333-4333-8333-333333333333';
const PL = '44444444-4444-4444-8444-444444444444';
const O1 = '55555555-5555-4555-8555-555555555555';

function fixture() {
  return {
    Employee: [
      { id: E1, oa_number: 'OA-1', full_name: 'Manager', email: 'LM@X.com', position: 'Lead', department: 'grid', total_fte: 1, status: 'active' },
      { id: E2, oa_number: 'OA-2', full_name: 'Staff', email: 'staff@x.com', position: 'Eng', department: 'grid',
        line_manager_email: 'lm@x.com', total_fte: 0.6, status: 'active', function: 'technical', year: 2026 },
    ],
    Project: [{ id: P1, code: 'WF-001', name: 'Farm', project_stage: 'Soluitions Factory', budget_owner_1_email: 'lm@x.com',
      budget_owner_2_email: 'nobody@x.com', capitalisation: 1, status: 'active' }],
    FTEAllocation: [{ id: 'a1', employee_id: E2, project_id: P1, year: 2026, q1_fte: 0.6, q2_fte: 0.6, q3_fte: 0.5, q4_fte: 0.5 }],
    FTEActual: [
      { id: 't1', employee_id: E2, project_id: P1, year: 2026, month: 3, actual_fte: 0.6, status: 'submitted' },
      { id: 't2', employee_id: E2, project_id: P1, year: 2026, month: 3, actual_fte: 0.4, status: 'draft' },
      { id: 't3', employee_id: 'gone', project_id: P1, year: 2026, month: 4 },
    ],
    PerformancePlan: [{ id: PL, employee_id: E2, year: 2026, status: 'submitted', alignment_valid: true }],
    Objective: [{ id: O1, plan_id: PL, project_id: P1, title: 'Deliver', weighting: 100, approval_status: 'pending',
      specific: 'dormant', lm_feedback_history: [{ text: 'Good start', date: '2026-05-01T00:00:00.000Z' }],
      lm_performance_score: 'Outstanding', bo2_performance_score: 'Brilliant' }],
  };
}

test('employees map with email-keyed line managers resolved to ids', () => {
  const { rows } = mapLegacy(fixture());
  const staff = rows.Employee.find(e => e.employee_id === E2);
  assert.equal(staff.line_manager_id, E1);
  assert.equal(staff.position_title, 'Eng');
  assert.equal(staff.fte_function, 'technical');
  assert.equal('year' in staff, false);
  assert.equal(rows.Employee.find(e => e.employee_id === E1).email, 'lm@x.com');
});

test('cost centres fix the stage typo and leave unresolvable budget owners blank with a note', () => {
  const { rows, notes } = mapLegacy(fixture());
  const cc = rows.CostCentre[0];
  assert.equal(cc.project_stage, 'Solutions Factory');
  assert.equal(cc.bo1_id, E1);
  assert.equal(cc.bo2_id, null);
  assert.equal(cc.capitalisation_flag, 1);
  assert.ok(notes.some(n => /nobody@x.com/.test(n)));
});

test('duplicate and orphaned actuals are skipped with reasons, not dropped silently', () => {
  const { rows, skipped } = mapLegacy(fixture());
  assert.deepEqual(rows.FteActual.map(t => t.actual_id), ['t1']);
  assert.deepEqual(skipped.filter(s => s.entity === 'FTEActual').map(s => s.id).sort(), ['t2', 't3']);
});

test('objective feedback and grades move to their own tables; legacy status and SMART fields are handled', () => {
  const { rows, skipped, notes } = mapLegacy(fixture());
  assert.equal(rows.Objective[0].approval_status, 'pending_line_manager_review');
  assert.equal('specific' in rows.Objective[0], false);
  assert.ok(notes.some(n => /SMART/.test(n)));
  assert.deepEqual(rows.Feedback, [{ objective_id: O1, author_id: E1, author_role: 'LM', entry_text: 'Good start', created_at: '2026-05-01T00:00:00.000Z' }]);
  assert.deepEqual(rows.EvaluationGrade, [{ objective_id: O1, grader_id: E1, grader_role: 'LM', grade: 'Outstanding' }]);
  assert.ok(skipped.some(s => s.entity === 'EvaluationGrade' && /Brilliant/.test(s.reason)));
});

test('plans keep their alignment flag as a bit', () => {
  const { rows } = mapLegacy(fixture());
  assert.equal(rows.PerformancePlan[0].alignment_valid, 1);
});
