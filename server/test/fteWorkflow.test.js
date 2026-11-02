const test = require('node:test');
const assert = require('node:assert/strict');
const { todayInSydney, isPeriodOpen, authorizeWrite, AccessError } = require('../data/access');
const { checkUploadRows, defaultClosesOn } = require('../data/fteWorkflow');
const { writableSubset } = require('../data/repository');
const defs = require('../data/definitions');

const admin = { isAdmin: true, employeeId: '11111111-1111-4111-8111-111111111111', oid: 'a' };
const user = { isAdmin: false, employeeId: '22222222-2222-4222-8222-222222222222', oid: 'u' };
const isAccess = status => err => err instanceof AccessError && err.status === status;

test('the submission month closes at the end of its close date in Sydney (§11.4)', () => {
  // 14:30 UTC on 24 October is 01:30 on 25 October in Sydney (AEDT, UTC+11).
  assert.equal(todayInSydney(new Date('2026-10-24T14:30:00Z')), '2026-10-25');
  assert.equal(isPeriodOpen({ closes_on: '2026-10-25' }, '2026-10-25'), true);
  assert.equal(isPeriodOpen({ closes_on: '2026-10-25' }, '2026-10-26'), false);
  assert.equal(isPeriodOpen({ closes_on: new Date(Date.UTC(2026, 9, 25)) }, '2026-10-18'), true);
  assert.equal(isPeriodOpen(null, '2026-10-18'), false, 'a month never opened is closed');
  assert.equal(defaultClosesOn(2026, 3), '2026-03-25');
});

test('the forecast has no approval status to change through the API [PCR-FIN-03]', async () => {
  assert.deepEqual(await authorizeWrite('FTEAllocation', 'create', { ctx: admin, tx: null, previous: null, payload: { q1_fte: 1, status: 'approved' } }),
    { q1_fte: 1, status: 'submitted' });
  await assert.rejects(authorizeWrite('FTEAllocation', 'update', { ctx: admin, tx: null, previous: { status: 'submitted' }, payload: { status: 'approved' } }), isAccess(400));
  await assert.rejects(authorizeWrite('FTEAllocation', 'create', { ctx: user, tx: null, previous: null, payload: {} }), isAccess(403));
});

test('only the administrative role corrects an approved actual, and the approval stays (§11.2)', async () => {
  const previous = { employee_id: user.employeeId, project_id: 'p', year: 2026, month: 10, status: 'approved' };
  assert.deepEqual(await authorizeWrite('FTEActual', 'update', { ctx: admin, tx: null, previous, payload: { actual_fte: 0.4, notes: 'payroll' } }),
    { actual_fte: 0.4, notes: 'payroll' });
  await assert.rejects(authorizeWrite('FTEActual', 'update', { ctx: admin, tx: null, previous, payload: { status: 'rejected' } }), isAccess(409));
  await assert.rejects(authorizeWrite('FTEActual', 'update', { ctx: user, tx: null, previous, payload: { actual_fte: 0.4 } }), isAccess(409));
});

test('decision fields on an actual are never taken from the client', () => {
  const kept = writableSubset(defs.FTEActual, { actual_fte: 1, decided_by_id: admin.employeeId, decided_at: '2026-10-28' });
  assert.deepEqual(kept, { actual_fte: 1 });
});

test('an upload is checked row by row before anything is saved (§11.1)', () => {
  assert.deepEqual(checkUploadRows([{ oa_number: 'OA1', cost_centre_code: 'CC1', q1_fte: 0.5, q2_fte: '0.5' }]), []);
  const errors = checkUploadRows([
    { oa_number: 'OA1', cost_centre_code: 'CC1' },
    { email: 'a@x', cost_centre_code: 'CC1', q1_fte: 3 },
    { cost_centre_code: 'CC2', q2_fte: 'x' },
    { oa_number: 'OA1', cost_centre_code: 'CC1' },
  ]);
  assert.deepEqual(errors, [
    'Row 2: q1_fte must be an FTE between 0 and 2',
    'Row 3: oa_number or email is required',
    'Row 3: q2_fte must be an FTE between 0 and 2',
    'Row 4: OA1 on CC1 appears more than once',
  ]);
});
