const test = require('node:test');
const assert = require('node:assert/strict');
const { quartersOverCap, diffStates, inputBlocked, monthAfterTermination, monthOverCap } = require('../data/masterData');
const { planReferenceValue } = require('../data/referenceValues');
const { AccessError } = require('../data/access');
const { HttpError } = require('../data/repository');
const defs = require('../data/definitions');

test('the annual cap is the contracted FTE, per quarter, across all cost centres (§10.1)', () => {
  const others = { q1_fte: 0.4, q2_fte: 0.4, q3_fte: 0, q4_fte: 0.6 };
  assert.deepEqual(quartersOverCap({ q1_fte: 0.2, q2_fte: 0.2, q3_fte: 0.6, q4_fte: 0 }, others, 0.6), []);
  assert.deepEqual(quartersOverCap({ q1_fte: 0.3, q2_fte: 0.2, q3_fte: 0.6, q4_fte: 0.1 }, others, 0.6).map(o => o.quarter), ['Q1', 'Q4']);
  assert.deepEqual(quartersOverCap({ q1_fte: 1 }, {}, 1), [], 'a full-time employee may be allocated 1.0');
  assert.deepEqual(quartersOverCap({ q2_fte: 1.2 }, {}, 1.2), [], 'the ceiling is contracted FTE, not a literal 1.0');
});

test('input blocks are conflicts that bulk creation can recognise', () => {
  const err = inputBlocked('retired');
  assert.ok(err instanceof AccessError);
  assert.equal(err.status, 409);
  assert.equal(err.inputBlock, true);
});

test('history shows field changes only, ignoring timestamps (§10.6)', () => {
  const prev = { id: 'a', name: 'Old', status: 'active', updated_date: '2026-01-01' };
  const next = { id: 'a', name: 'New', status: 'active', updated_date: '2026-02-01' };
  assert.deepEqual(diffStates(prev, next), [{ field: 'name', from: 'Old', to: 'New' }]);
  assert.deepEqual(diffStates(null, { id: 'a', code: 'X', legend: null }), [{ field: 'id', from: null, to: 'a' }, { field: 'code', from: null, to: 'X' }]);
});

test('reference values: fixed tiers keep their codes, and a new value needs category, code and label', () => {
  assert.deepEqual(planReferenceValue({ category: 'project_stage', code: ' Hybrid ', label: 'Hybrid' }, { creating: true }),
    { category: 'project_stage', code: 'Hybrid', label: 'Hybrid' });
  assert.throws(() => planReferenceValue({ category: 'criteria_tier', code: 'XX', label: 'x' }, { creating: true }), err => err instanceof HttpError && err.status === 400);
  assert.throws(() => planReferenceValue({ category: 'department', code: 'x', label: 'x' }, { creating: true }), /category must be one of/);
  assert.throws(() => planReferenceValue({ label: '' }, { creating: false }), /label is required/);
  assert.deepEqual(planReferenceValue({ is_active: false, sort_order: '3' }, { creating: false }), { is_active: 0, sort_order: 3 });
});

test('departments are retired, not deleted, and the head is set by email', () => {
  assert.equal(defs.Department.onDeleteAction, 'deactivate');
  assert.deepEqual(defs.Department.refs, { head_email: { col: 'head_employee_id' } });
  assert.equal(defs.Employee.referenceValues.department, undefined, 'department is checked against the Department table');
});

test('a leaver takes actuals up to the month after their termination month (FR-37(b), decision 32)', () => {
  const left = new Date(Date.UTC(2026, 9, 28)); // 28 October 2026
  assert.equal(monthAfterTermination(2026, 10, left), false, 'the termination month is still on the payroll list');
  assert.equal(monthAfterTermination(2026, 5, left), false);
  assert.equal(monthAfterTermination(2026, 11, left), false, 'the month after carries the termination payment');
  assert.equal(monthAfterTermination(2026, 12, left), true);
  assert.equal(monthAfterTermination(2027, 1, left), true);
  assert.equal(monthAfterTermination(2027, 1, new Date(Date.UTC(2026, 11, 3))), false, 'a December leaver carries into January');
  assert.equal(monthAfterTermination(2026, 1, null), true, 'no termination date means no month is open');
});

test('a month may not exceed contracted FTE, and less is accepted (decision 32)', () => {
  assert.equal(monthOverCap(0.6, 0.4, 1), false);
  assert.equal(monthOverCap(0.6, 0.5, 1), true);
  assert.equal(monthOverCap(0, 0.3, 0.6), false, 'under-allocation is accepted');
  assert.equal(monthOverCap(0.3, 0.4, 0.6), true);
});

test('the HR employee-records capability reads the whole directory', () => {
  const { readScope } = require('../data/access');
  const me = '11111111-1111-4111-8111-111111111111';
  assert.equal(readScope('Employee', { isAdmin: false, employeeId: me, capabilities: ['employee_records'] }), null);
  assert.notEqual(readScope('Employee', { isAdmin: false, employeeId: me, capabilities: ['cost_centre_register'] }), null);
  assert.notEqual(readScope('FTEActual', { isAdmin: false, employeeId: me, capabilities: ['employee_records'] }), null, 'it widens nothing else');
});
