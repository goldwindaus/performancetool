const test = require('node:test');
const assert = require('node:assert/strict');
const { alignment, criteriaErrors, derivePlanStatus } = require('../data/plans');
const { planObjectiveUpdate, acceptedProposal } = require('../data/access');

const alloc = (project_id, q) => ({ project_id, project_code: project_id.toUpperCase(), project_name: project_id, q1_fte: q, q2_fte: q, q3_fte: q, q4_fte: q });
const obj = (project_id, weighting, extra = {}) => ({ project_id, project_code: project_id.toUpperCase(), weighting, title: `${project_id} objective`, ...extra });

test('alignment: weightings follow the forecast split within five points and total 100 (§12.2)', () => {
  const allocations = [alloc('a', 0.6), alloc('b', 0.4)];
  assert.equal(alignment(allocations, [obj('a', 60), obj('b', 40)]).aligned, true);
  assert.equal(alignment(allocations, [obj('a', 64), obj('b', 36)]).aligned, true, 'four points off is inside the tolerance');
  const off = alignment(allocations, [obj('a', 70), obj('b', 30)]);
  assert.equal(off.aligned, false);
  assert.match(off.errors.join(' '), /A: objectives weigh 70% against an FTE share of 60%/);
  assert.match(alignment(allocations, [obj('a', 60), obj('b', 30)]).errors.join(' '), /total 90%/);
});

test('alignment: an under-allocated employee still totals 100, and unforecast cost centres or no forecast fail', () => {
  assert.equal(alignment([alloc('a', 0.3), alloc('b', 0.5)], [obj('a', 38), obj('b', 62)]).aligned, true, '0.3 of 0.8 is 37.5%');
  assert.match(alignment([alloc('a', 1)], [obj('a', 90), obj('z', 10)]).errors.join(' '), /Z: objectives weigh 10% against an FTE share of 0%/);
  assert.match(alignment([], [obj('a', 100)]).errors.join(' '), /no FTE forecast/);
});

test('criteria: every objective needs all three tiers (FR-06)', () => {
  assert.deepEqual(criteriaErrors([obj('a', 100, { eval_meeting_expectations: 'm', eval_exceeds_expectations: 'e', eval_outstanding: 'o' })]), []);
  assert.deepEqual(criteriaErrors([obj('a', 100, { eval_meeting_expectations: ' ', eval_outstanding: 'o' })]), ['"a objective": missing ME, EE criteria']);
  assert.deepEqual(criteriaErrors([]), ['The plan has no objectives']);
});

test('plan status follows its objectives once submitted', () => {
  assert.equal(derivePlanStatus('draft', ['approved']), 'draft');
  assert.equal(derivePlanStatus('submitted', ['pending_line_manager_review']), 'submitted');
  assert.equal(derivePlanStatus('submitted', ['pending_budget_owner_2_review', 'pending_line_manager_review']), 'under_review');
  assert.equal(derivePlanStatus('under_review', ['approved', 'rejected_by_line_manager']), 'revision_requested');
  assert.equal(derivePlanStatus('under_review', ['approved', 'approved']), 'approved');
  assert.equal(derivePlanStatus('revision_requested', ['pending_line_manager_review']), 'revision_requested', 'only resubmission leaves revision');
});

test('accepting a counter-proposal applies it to the objective (§12.5)', () => {
  const previous = { approval_status: 'lm_adjustment_proposed', adjusted_title: 'New title', adjusted_weighting: 40, adjusted_kpi_target: null, adjustment_note: 'agreed' };
  const { actor, payload } = planObjectiveUpdate(previous, { approval_status: 'pending_employee_acknowledgment' });
  assert.equal(actor, 'BO');
  assert.equal(payload.title, 'New title');
  assert.equal(payload.weighting, 40);
  assert.equal(payload.adjusted_title, null);
  assert.equal('kpi_target' in payload, false, 'a value not proposed is left alone');
  assert.equal('adjustment_note' in payload, false, 'the note stays for the employee');
  assert.deepEqual(planObjectiveUpdate({ approval_status: 'pending_budget_owner_2_review' }, { approval_status: 'pending_employee_acknowledgment' }).payload,
    { approval_status: 'pending_employee_acknowledgment' }, 'a plain approval copies nothing');
  assert.equal(acceptedProposal({ adjusted_eval_meeting: 'M' }).eval_meeting_expectations, 'M');
});
