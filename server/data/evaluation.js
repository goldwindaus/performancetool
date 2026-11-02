// Stage 8 (guide §13; Build Decision Register decisions 29 and 33): the planned-versus-actual FTE split per
// employee and year. It shows how a person's year was forecast across cost centres against what was
// approved month by month. It decides no rating (PCR-C-06 is not approved).
const { getPool } = require('./pool');
const { HttpError, readRows, makeRepository, GUID_RE } = require('./repository');

const yearlyAverage = a => (Number(a.q1_fte) + Number(a.q2_fte) + Number(a.q3_fte) + Number(a.q4_fte)) / 4;
const DECIDED = ['approved', 'adjusted'];
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

// Pure: each cost centre's share of the forecast and of the approved actuals.
function split(allocations, actuals) {
  const lines = new Map();
  const line = (a) => {
    if (!lines.has(a.project_id)) {
      lines.set(a.project_id, { project_id: a.project_id, project_code: a.project_code, project_name: a.project_name, forecast_fte: 0, actual_fte_months: 0 });
    }
    return lines.get(a.project_id);
  };
  for (const a of allocations) line(a).forecast_fte += yearlyAverage(a);
  const decided = actuals.filter(a => DECIDED.includes(a.status));
  for (const a of decided) line(a).actual_fte_months += Number(a.adjusted_fte ?? a.actual_fte);
  const forecastTotal = [...lines.values()].reduce((s, l) => s + l.forecast_fte, 0);
  const actualTotal = [...lines.values()].reduce((s, l) => s + l.actual_fte_months, 0);
  return {
    months_counted: new Set(decided.map(a => a.month)).size,
    lines: [...lines.values()]
      .map(l => ({ ...l, forecast_share: pct(l.forecast_fte, forecastTotal), actual_share: pct(l.actual_fte_months, actualTotal) }))
      .sort((a, b) => b.actual_share - a.actual_share || b.forecast_share - a.forecast_share),
  };
}

// The caller sees the split for someone whose record they can read, built only from the allocations and
// actuals their own scope shows (a Budget Owner sees their cost centres' lines). An administrator, and HR
// holding employee_records, see the whole split.
async function getSplit(query, ctx) {
  const employeeId = String(query.employee_id || '');
  const year = Number(query.year);
  if (!GUID_RE.test(employeeId)) throw new HttpError(400, 'employee_id is required');
  if (!Number.isInteger(year)) throw new HttpError(400, 'year is required');
  const { Employee, FTEAllocation, FTEActual } = require('./definitions');
  const whole = ctx.isAdmin || (ctx.capabilities || []).includes('employee_records');
  const employee = await makeRepository(Employee).get(employeeId, ctx);
  if (!employee) throw new HttpError(404, 'Not found');
  const filters = [{ field: 'employee_id', type: 'guid', value: employeeId }, { field: 'year', type: 'int', value: year }];
  const pool = await getPool();
  const [allocations, actuals] = whole
    ? await Promise.all([readRows(FTEAllocation, pool, filters), readRows(FTEActual, pool, filters)])
    : await Promise.all([
        makeRepository(FTEAllocation).filter({ employee_id: employeeId, year: String(year) }, ctx),
        makeRepository(FTEActual).filter({ employee_id: employeeId, year: String(year) }, ctx),
      ]);
  return { employee_id: employeeId, employee_name: employee.full_name, year, ...split(allocations, actuals) };
}

module.exports = { split, getSplit };
