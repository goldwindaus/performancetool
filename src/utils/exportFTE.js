import * as XLSX from 'xlsx';

export function exportActualsToSheet(actuals) {
  if (!actuals || actuals.length === 0) return null;
  const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const rows = actuals.map(a => ({
    'Year': a.year || '',
    'Month': MONTH_NAMES[(a.month || 1) - 1] || '',
    'Month No.': a.month || '',
    'Employee OA': a.employee_oa || '',
    'Employee Name': a.employee_name || '',
    'Project Code': a.project_code || '',
    'Project Name': a.project_name || '',
    'Forecast FTE': a.forecast_fte ?? '',
    'Actual FTE': a.actual_fte ?? '',
    'Adjusted FTE': a.adjusted_fte ?? '',
    'Final FTE': a.adjusted_fte ?? a.actual_fte ?? '',
    'Status': a.status || '',
    'Employee Notes': a.notes || '',
    // §11.2: decided by the Department Head; the Budget Owner is shown for the cost centre only.
    'Approver Note': a.adjustment_note || '',
    'Department Head (approver)': a.approver_name || '',
    'Decided By': a.decided_by_name || '',
    'Decided At': a.decided_at ? String(a.decided_at).slice(0, 10) : '',
    'Budget Owner': a.budget_owner_2_name || '',
    'Budget Owner Email': a.budget_owner_2_email || '',
  }));
  rows.sort((a, b) => {
    if (a['Year'] !== b['Year']) return a['Year'] - b['Year'];
    if (a['Month No.'] !== b['Month No.']) return a['Month No.'] - b['Month No.'];
    return (a['Project Code'] || '').localeCompare(b['Project Code'] || '');
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const colWidths = Object.keys(rows[0] || {}).map(key => ({
    wch: Math.max(key.length, ...rows.map(r => String(r[key] ?? '').length)) + 2
  }));
  ws['!cols'] = colWidths;
  return ws;
}

function getYearlyAvg(a) {
  if (a.q1_fte != null || a.q2_fte != null || a.q3_fte != null || a.q4_fte != null) {
    return ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4;
  }
  return a.yearly_average_fte || a.fte_value || 0;
}

export function exportFTEToExcel({ allocations, employees, projects, actuals = [] }) {
  const empMap = {};
  employees.forEach(e => { empMap[e.id] = e; });

  const projMap = {};
  projects.forEach(p => { projMap[p.id] = p; });

  // Build rows grouped by project
  const rows = allocations.map(a => {
    const emp = empMap[a.employee_id] || {};
    const proj = projMap[a.project_id] || {};
    const avg = getYearlyAvg(a);

    return {
      'Project Code': proj.code || a.project_code || '',
      'Project Name': proj.name || a.project_name || '',
      'Project Type 1': proj.project_type_1 || '',
      'Project Type 2': proj.project_type_2 || '',
      'Project Stage': proj.project_stage || '',
      'Project Status': proj.status || '',
      'Budget Owner 1': proj.budget_owner_1_name || '',
      'Budget Owner 1 Email': proj.budget_owner_1_email || '',
      'Budget Owner 2': proj.budget_owner_2_name || '',
      'Budget Owner 2 Email': proj.budget_owner_2_email || '',
      'Employee OA': emp.oa_number || a.employee_oa || '',
      'Employee Name': emp.full_name || a.employee_name || '',
      'Position': emp.position || '',
      'Department': emp.department || '',
      'Function': emp.function || '',
      'Line Manager': emp.line_manager_name || '',
      'Line Manager Email': emp.line_manager_email || '',
      'Employee Status': emp.status || '',
      'Q1 FTE (Jan–Mar)': a.q1_fte ?? 0,
      'Q2 FTE (Apr–Jun)': a.q2_fte ?? 0,
      'Q3 FTE (Jul–Sep)': a.q3_fte ?? 0,
      'Q4 FTE (Oct–Dec)': a.q4_fte ?? 0,
      'Annual Average FTE': parseFloat(avg.toFixed(4)),
      'Annual Average %': Math.round(avg * 100),
      'Year': a.year || '',
    };
  });

  // Sort by project code, then employee name
  rows.sort((a, b) => {
    const pc = (a['Project Code'] || '').localeCompare(b['Project Code'] || '');
    if (pc !== 0) return pc;
    return (a['Employee Name'] || '').localeCompare(b['Employee Name'] || '');
  });

  const ws = XLSX.utils.json_to_sheet(rows);

  // Auto-width columns
  const colWidths = Object.keys(rows[0] || {}).map(key => ({
    wch: Math.max(key.length, ...rows.map(r => String(r[key] ?? '').length)) + 2
  }));
  ws['!cols'] = colWidths;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'FTE Allocations');

  const actualsSheet = exportActualsToSheet(actuals);
  if (actualsSheet) XLSX.utils.book_append_sheet(wb, actualsSheet, 'Monthly Actuals');

  const fileName = `FTE_Allocations_${new Date().getFullYear()}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
// Decision 29: Finance's month-end export, after entry and Department Head approval close on the 25th.
export function exportMonthActualsToExcel(actuals, year, month) {
  const ws = exportActualsToSheet(actuals);
  if (!ws) return false;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Actuals');
  XLSX.writeFile(wb, `FTE_Actuals_${year}-${String(month).padStart(2, '0')}.xlsx`);
  return true;
}
