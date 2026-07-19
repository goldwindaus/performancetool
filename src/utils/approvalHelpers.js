/**
 * Recursively search up the management chain to find the nearest active line manager.
 * Protects against cycles with a visited set.
 */
export function findActiveLineManager(employees, employeeEmail, visited = new Set()) {
  if (visited.has(employeeEmail)) return null; // cycle guard
  visited.add(employeeEmail);

  const emp = employees.find(e => e.email === employeeEmail);
  if (!emp || !emp.line_manager_email) return null;

  const lm = employees.find(e => e.email === emp.line_manager_email);
  if (!lm) return null;

  if (!lm.status || lm.status === 'active') return lm;

  // LM is inactive — search further up
  return findActiveLineManager(employees, lm.email, visited);
}