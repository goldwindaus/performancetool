const test = require('node:test');
const assert = require('node:assert/strict');
const { split } = require('../data/evaluation');
const { snapshotOf } = require('../data/objectiveFeedback');

const alloc = (project_id, q) => ({ project_id, project_code: project_id, project_name: project_id, q1_fte: q, q2_fte: q, q3_fte: q, q4_fte: q });
const act = (project_id, month, v, status = 'approved', adjusted = null) => ({ project_id, project_code: project_id, month, actual_fte: v, adjusted_fte: adjusted, status });

test('the split compares forecast shares with approved actual shares (decision 29)', () => {
  const r = split([alloc('dev', 0.3), alloc('ops', 0.7)], [
    act('dev', 1, 0.5), act('ops', 1, 0.5),
    act('dev', 2, 0.5, 'approved', 0.4), act('ops', 2, 0.6),
    act('dev', 3, 1, 'submitted'),
  ]);
  const dev = r.lines.find(l => l.project_id === 'dev');
  assert.equal(dev.forecast_share, 30);
  assert.equal(dev.actual_share, 45, 'approved months only, adjusted values first: 0.9 of 2.0');
  assert.equal(r.months_counted, 2, 'a submitted month is not counted yet');
});

test('an actual on a cost centre with no forecast still shows, and an empty year is all zeros', () => {
  const r = split([alloc('dev', 1)], [act('dev', 1, 0.8), act('bid', 1, 0.2)]);
  assert.deepEqual(r.lines.map(l => [l.project_id, l.forecast_share, l.actual_share]), [['dev', 100, 80], ['bid', 0, 20]]);
  assert.deepEqual(split([], []), { months_counted: 0, lines: [] });
});

test('a grade keeps the objective exactly as graded (FR-09, FR-10)', () => {
  const o = { id: 'x', title: 'T', kpi_target: 'K', weighting: 40, eval_meeting_expectations: 'M', eval_exceeds_expectations: 'E', eval_outstanding: 'O', approval_status: 'approved' };
  assert.deepEqual(snapshotOf(o), { title: 'T', kpi_target: 'K', weighting: 40, eval_meeting_expectations: 'M', eval_exceeds_expectations: 'E', eval_outstanding: 'O' });
});
