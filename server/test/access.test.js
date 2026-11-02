const test = require('node:test');
const assert = require('node:assert/strict');
const { readScope, classifyActualUpdate, planObjectiveUpdate, objectiveTransitionActor, OBJECTIVE_TRANSITIONS, AccessError } = require('../data/access');

const ME = '11111111-1111-4111-8111-111111111111';
const isAccess = (status, pattern) => err => err instanceof AccessError && err.status === status && (!pattern || pattern.test(err.message));

test('admins read everything; general users are scoped; cost centres are readable by all', () => {
  assert.equal(readScope('Employee', { isAdmin: true, employeeId: ME }), null);
  assert.equal(readScope('Project', { isAdmin: false, employeeId: ME }), null);
  const scope = readScope('Objective', { isAdmin: false, employeeId: ME });
  assert.equal(scope.me, ME);
  assert.match(scope.where, /fn_ReportingChain\(@me\)/);
  assert.match(scope.where, /fn_BudgetOwnerCostCentres\(@me\)/);
});

test('a general user with no employee record sees nothing', () => {
  assert.deepEqual(readScope('FTEActual', { isAdmin: false, employeeId: null }), { where: '1 = 0', me: null });
});

test('actual updates split into submitting and deciding', () => {
  assert.equal(classifyActualUpdate({ actual_fte: 0.6, adjusted_fte: null, adjustment_note: null, status: 'submitted' }), 'submit');
  assert.equal(classifyActualUpdate({ actual_fte: 0.5, notes: 'x' }), 'submit');
  assert.equal(classifyActualUpdate({ status: 'approved' }), 'decide');
  assert.equal(classifyActualUpdate({ status: 'rejected', adjustment_note: 'wrong project' }), 'decide');
  assert.equal(classifyActualUpdate({ adjusted_fte: 0.4, adjustment_note: 'cut', status: 'approved' }), 'decide');
});

test('an approver cannot change the submitted value, and a submitter cannot approve', () => {
  assert.throws(() => classifyActualUpdate({ status: 'approved', actual_fte: 1 }), isAccess(403, /approver cannot change: actual_fte/));
  assert.throws(() => classifyActualUpdate({ adjusted_fte: 0.4 }), isAccess(400, /approval decision/));
  assert.throws(() => classifyActualUpdate({ status: 'paid' }), isAccess(400));
});

test('editing an objective resets it to line manager review and clears any proposal', () => {
  const prev = { plan_id: 'p1', approval_status: 'approved' };
  const { mode, payload } = planObjectiveUpdate(prev, { title: 'New', weighting: 50, approval_status: 'pending_line_manager_review' });
  assert.equal(mode, 'content');
  assert.equal(payload.approval_status, 'pending_line_manager_review');
  assert.equal(payload.adjusted_title, null);
  assert.equal(payload.adjustment_by, null);
});

test('an edit cannot also approve, change plan, or touch proposal fields', () => {
  const prev = { plan_id: 'p1', approval_status: 'pending_line_manager_review' };
  assert.throws(() => planObjectiveUpdate(prev, { title: 'x', approval_status: 'approved' }), isAccess(400));
  assert.throws(() => planObjectiveUpdate(prev, { title: 'x', plan_id: 'p2' }), isAccess(400, /another plan/));
  assert.throws(() => planObjectiveUpdate(prev, { title: 'x', adjusted_title: 'y' }), isAccess(403));
});

test('approval steps name the acting relationship and force adjustment_by', () => {
  const lm = planObjectiveUpdate({ approval_status: 'pending_line_manager_review' }, { approval_status: 'lm_adjustment_proposed', adjusted_title: 'T', adjustment_note: 'n', adjustment_by: 'budget_owner_2' });
  assert.equal(lm.actor, 'LM');
  assert.equal(lm.payload.adjustment_by, 'line_manager');
  const bo = planObjectiveUpdate({ approval_status: 'pending_budget_owner_2_review' }, { approval_status: 'pending_employee_acknowledgment' });
  assert.equal(bo.actor, 'BO');
  assert.deepEqual(bo.payload, { approval_status: 'pending_employee_acknowledgment' });
  assert.equal(planObjectiveUpdate({ approval_status: 'pending_employee_acknowledgment' }, { approval_status: 'approved' }).actor, 'EMPLOYEE');
});

test('steps outside the workflow are refused', () => {
  assert.throws(() => objectiveTransitionActor('pending_line_manager_review', 'approved'), isAccess(409));
  assert.throws(() => objectiveTransitionActor('pending_line_manager_review', 'pending_employee_acknowledgment'), isAccess(409));
  assert.throws(() => objectiveTransitionActor('rejected_by_line_manager', 'pending_budget_owner_2_review'), isAccess(409));
  assert.throws(() => objectiveTransitionActor('approved', 'pending_line_manager_review'), isAccess(409));
  assert.throws(() => planObjectiveUpdate({ approval_status: 'pending_budget_owner_2_review' }, { approval_status: 'pending_budget_owner_2_review' }), isAccess(400));
});

test('a non-proposal approval step cannot carry proposal fields', () => {
  assert.throws(() => planObjectiveUpdate({ approval_status: 'pending_line_manager_review' },
    { approval_status: 'pending_budget_owner_2_review', adjusted_weighting: 90 }), isAccess(403));
});

test('only the employee completes an objective, and only from acknowledgment', () => {
  const into = Object.entries(OBJECTIVE_TRANSITIONS).flatMap(([from, tos]) => Object.entries(tos).map(([to, who]) => ({ from, to, who })));
  assert.deepEqual(into.filter(t => t.to === 'approved'), [{ from: 'pending_employee_acknowledgment', to: 'approved', who: 'EMPLOYEE' }]);
});
