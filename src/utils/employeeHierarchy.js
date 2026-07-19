/**
 * Recursively finds all employees in a given line manager's reporting chain.
 * Includes direct reports and all indirect reports below them.
 */
export function getEmployeesInReportingChain(lineManagerEmail, allEmployees) {
  const reportingChainIds = new Set();
  const directReports = allEmployees.filter(emp => emp.line_manager_email === lineManagerEmail);

  directReports.forEach(dr => {
    reportingChainIds.add(dr.id);
    // Recursively find reports of direct reports
    const indirectReports = getEmployeesInReportingChain(dr.email, allEmployees);
    indirectReports.forEach(id => reportingChainIds.add(id));
  });

  return reportingChainIds;
}