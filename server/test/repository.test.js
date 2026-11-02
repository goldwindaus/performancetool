const test = require('node:test');
const assert = require('node:assert/strict');
const { planWrite, planFilter, normaliseRow, mapSqlError, HttpError } = require('../data/repository');
const defs = require('../data/definitions');

test('planWrite maps whitelisted fields, resolves refs separately and reports unknown fields', () => {
  const plan = planWrite(defs.Employee, {
    oa_number: 'OA-1', full_name: 'A', email: 'a@x', position: 'Eng', department: 'grid',
    line_manager_email: 'lm@x', line_manager_name: 'LM', year: 2026, salary: 1,
  }, { partial: false });
  assert.deepEqual(Object.keys(plan.columns).sort(), ['department', 'email', 'full_name', 'oa_number', 'position']);
  assert.deepEqual(plan.refs, { line_manager_email: 'lm@x' });
  assert.deepEqual(plan.unknown, ['salary']);
});

test('planWrite rejects a create missing a required field', () => {
  assert.throws(() => planWrite(defs.Employee, { email: 'a@x' }, { partial: false }),
    err => err instanceof HttpError && err.status === 400 && /oa_number/.test(err.message));
});

test('planWrite allows a partial update without required fields but not blanking one', () => {
  assert.doesNotThrow(() => planWrite(defs.Employee, { status: 'on_leave' }, { partial: true }));
  assert.throws(() => planWrite(defs.Employee, { full_name: '' }, { partial: true }), /cannot be empty/);
});

test('planWrite enforces enumerated values', () => {
  assert.throws(() => planWrite(defs.FTEActual, { status: 'paid' }, { partial: true }), /status must be one of/);
  assert.throws(() => planWrite(defs.Objective, { approval_status: 'pending' }, { partial: true }), /approval_status/);
});

test('planWrite never writes feedback, grades or SMART fields through Objective', () => {
  const plan = planWrite(defs.Objective, {
    lm_feedback_history: [], lm_performance_score: 'Outstanding', specific: 'x', title: 'T',
  }, { partial: true });
  assert.deepEqual(Object.keys(plan.columns), ['title']);
  assert.deepEqual(plan.unknown, []);
});

test('planWrite turns empty strings into null where declared', () => {
  const plan = planWrite(defs.FTEActual, { adjustment_note: '' }, { partial: true });
  assert.equal(plan.columns.adjustment_note, null);
});

test('planFilter coerces declared types and rejects undeclared filters', () => {
  const filters = planFilter(defs.FTEActual, { month: '3', year: '2026' });
  assert.deepEqual(filters.map(f => f.value), [3, 2026]);
  assert.throws(() => planFilter(defs.FTEActual, { notes: 'x' }), /Cannot filter/);
  assert.throws(() => planFilter(defs.FTEActual, { month: 'March' }), /integer/);
  assert.throws(() => planFilter(defs.FTEActual, { employee_id: "1' OR 1=1" }), /must be an id/);
});

test('normaliseRow lower-cases GUID ids only', () => {
  const row = normaliseRow({ id: 'AB1E0C3C-1111-4AAA-8BBB-0123456789AB', plan_id: 'X', title: 'AB1E0C3C-1111-4AAA-8BBB-0123456789AB' });
  assert.equal(row.id, 'ab1e0c3c-1111-4aaa-8bbb-0123456789ab');
  assert.equal(row.plan_id, 'X');
  assert.equal(row.title, 'AB1E0C3C-1111-4AAA-8BBB-0123456789AB');
});

test('mapSqlError maps constraint and trigger errors to HTTP statuses', () => {
  assert.equal(mapSqlError({ number: 2627 }).status, 409);
  assert.equal(mapSqlError({ number: 547 }).status, 409);
  assert.equal(mapSqlError({ originalError: { info: { number: 51001 } } }).status, 405);
  const other = new Error('boom');
  assert.equal(mapSqlError(other), other);
});

test('Employee.beforeWrite stamps a termination date on deactivation and clears it on reactivation', () => {
  const deactivated = defs.Employee.beforeWrite({ status: 'inactive' }, { status: 'active' });
  assert.match(deactivated.termination_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(defs.Employee.beforeWrite({ status: 'active' }, { status: 'inactive' }).termination_date, null);
  assert.equal('termination_date' in defs.Employee.beforeWrite({ full_name: 'B', termination_date: '2020-01-01' }, {}), false);
});

test('Employee has no hard-delete path', () => {
  assert.equal(defs.Employee.onDeleteAction, 'deactivate');
  assert.equal(typeof defs.Employee.onDelete, 'function');
});
