import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiClient } from '@/api/apiClient';
import { useAuth } from '@/lib/AuthContext';
import { useProxy } from '@/lib/ProxyContext';
import { getEmployeesInReportingChain } from '@/utils/employeeHierarchy';
import PageHeader from '@/components/shared/PageHeader';
import EmployeeActualsCard from '@/components/actuals/EmployeeActualsCard';
import ProjectActualsTable from '@/components/actuals/ProjectActualsTable';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, User, FolderOpen, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { useReferenceData } from '@/hooks/useReferenceData';
import { exportMonthActualsToExcel } from '@/utils/exportFTE';

const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December'
];

// A leaver stays on the template up to the month after their termination month, for the termination
// payment (FR-37(b), decision 32); later months take no actuals.
function leftBefore(emp, year, month) {
  if (emp.status !== 'inactive') return false;
  if (!emp.termination_date) return true;
  const t = new Date(emp.termination_date);
  return year * 12 + month > t.getUTCFullYear() * 12 + t.getUTCMonth() + 2;
}

function monthToQKey(m) {
  if (m <= 3) return 'q1_fte';
  if (m <= 6) return 'q2_fte';
  if (m <= 9) return 'q3_fte';
  return 'q4_fte';
}

const currentYear = new Date().getFullYear();
const currentMonth = new Date().getMonth() + 1;

export default function FTEActuals() {
  const { user } = useAuth();
  const { proxyUser } = useProxy();
  const qc = useQueryClient();
  const ref = useReferenceData();

  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('employee');

  useEffect(() => {
    if (proxyUser?.role === 'owner') setViewMode('project');
    else if (!proxyUser) setViewMode('employee');
  }, [proxyUser]);
  const [selectedDepts, setSelectedDepts] = useState([]);
  const [selectedStages, setSelectedStages] = useState([]);

  const isAdmin = !proxyUser;
  const currentUserEmail = proxyUser?.email || user?.email;
  const toggleDept = (val) => setSelectedDepts(prev => prev.includes(val) ? prev.filter(d => d !== val) : [...prev, val]);
  const toggleStage = (val) => setSelectedStages(prev => prev.includes(val) ? prev.filter(s => s !== val) : [...prev, val]);

  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });
  const { data: allocations = [] } = useQuery({ queryKey: ['allocations'], queryFn: () => apiClient.entities.FTEAllocation.list() });
  const { data: periods = [] } = useQuery({ queryKey: ['fte-periods'], queryFn: () => apiClient.fte.periods() });
  // §11.4: the month open for entry. Periods come newest first.
  const openPeriod = periods.find(p => p.is_open) || null;
  // Finance chooses the close date (the 25th by default) when opening the month, or changes it later (§11.4).
  const default25th = `${currentYear}-${String(currentMonth).padStart(2, '0')}-25`;
  const [closeDate, setCloseDate] = useState(new Date().toISOString().slice(0, 10) <= default25th ? default25th : '');
  const openMonthMutation = useMutation({
    mutationFn: () => apiClient.fte.openPeriod(currentYear, currentMonth, { closes_on: closeDate }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['fte-periods'] });
      qc.invalidateQueries({ queryKey: ['fte-actuals-year'] });
      qc.invalidateQueries({ queryKey: ['fte-actuals-month'] });
      if (p.is_open) toast.success(`${MONTHS[p.month - 1]} ${p.year} is open until the end of ${p.closes_on}; ${p.rows_created} draft row(s) created from the forecast`);
      else toast.info(`${MONTHS[p.month - 1]} ${p.year} is closed: its close date ${p.closes_on} has passed`);
    },
    onError: (e) => toast.error(e.message),
  });

  // For "By Project" mode: fetch actuals for a specific month
  const { data: monthActuals = [], isLoading: isLoadingMonth } = useQuery({
    queryKey: ['fte-actuals-month', selectedMonth, selectedYear],
    queryFn: () => apiClient.entities.FTEActual.filter({ month: selectedMonth, year: selectedYear }),
    enabled: viewMode === 'project',
  });

  // For "By Employee" mode: fetch all actuals for the year
  const { data: yearActuals = [], isLoading: isLoadingYear } = useQuery({
    queryKey: ['fte-actuals-year', selectedYear],
    queryFn: () => apiClient.entities.FTEActual.filter({ year: selectedYear }),
    enabled: viewMode === 'employee',
  });

  const isLoading = viewMode === 'employee' ? isLoadingYear : isLoadingMonth;
  const actuals = viewMode === 'employee' ? yearActuals : monthActuals;

  const projMap = useMemo(() => { const m = {}; projects.forEach(p => { m[p.id] = p; }); return m; }, [projects]);
  const empMap = useMemo(() => { const m = {}; employees.forEach(e => { m[e.id] = e; }); return m; }, [employees]);

  // The Budget Owner's read-only view (§11.2); other roles are not narrowed to their own cost centres.
  const visibleProjectIds = useMemo(() => {
    if (!proxyUser || proxyUser.role !== 'owner') return null;
    const myProjects = projects.filter(p => p.budget_owner_2_email === proxyUser.email || p.budget_owner_1_email === proxyUser.email);
    if (myProjects.length > 0) return new Set(myProjects.map(p => p.id));
    return null;
  }, [proxyUser, projects]);

  // Finance's month-end export: the open month, or the latest one opened.
  const exportPeriod = openPeriod || periods[0] || null;
  // Decision 30: Finance runs the month through the month_end capability; an administrator can too.
  const canRunMonth = !!user?.canRunMonthEnd;
  const exportMonth = async () => {
    const rows = await apiClient.fte.monthActuals(exportPeriod.year, exportPeriod.month);
    if (!exportMonthActualsToExcel(rows, exportPeriod.year, exportPeriod.month)) toast.error('No actuals recorded for that month');
  };

  const projectStages = useMemo(() => {
    const stages = new Set(projects.filter(p => p.project_stage).map(p => p.project_stage));
    return Array.from(stages).sort().map(stage => ({ value: stage, label: stage }));
  }, [projects]);

  // §11.5: the month's draft rows are created on the server when an administrator opens the month,
  // from the forecast allocations, once per employee and month. Nothing is auto-created here.

  // Scoped employees based on proxy role
  // Note: a user can be both a line manager AND a budget owner — always check both
  const visibleEmployees = useMemo(() => {
    if (!proxyUser) return employees;

    const visibleIds = new Set();

    // Employee: see only themselves
    if (proxyUser.role === 'employee') {
      const emp = employees.find(e => e.email === proxyUser.email);
      if (emp) visibleIds.add(emp.id);
      return employees.filter(e => visibleIds.has(e.id));
    }

    // Department Head (decision 29): enters for and approves their department.
    if (proxyUser.role === 'department_head') {
      return employees.filter(e => e.actual_approver_email === proxyUser.email);
    }

    // Line Manager: see direct + indirect reports (entire reporting chain)
    if (proxyUser.role === 'line_manager') {
      const chainIds = getEmployeesInReportingChain(proxyUser.email, employees);
      chainIds.forEach(id => visibleIds.add(id));
    }

    // Budget Owner (always check regardless of role — user may be both LM and BO):
    // see all employees assigned to their projects
    const myBOProjectIds = new Set(
      projects.filter(p => p.budget_owner_2_email === proxyUser.email || p.budget_owner_1_email === proxyUser.email).map(p => p.id)
    );
    allocations.forEach(a => {
      if (myBOProjectIds.has(a.project_id)) visibleIds.add(a.employee_id);
    });

    return employees.filter(e => visibleIds.has(e.id));
  }, [employees, proxyUser, projects, allocations]);

  const visibleActuals = useMemo(() => {
    const validEmployeeIds = new Set(visibleEmployees.map(e => e.id));
    return actuals.filter(a => validEmployeeIds.has(a.employee_id));
  }, [actuals, visibleEmployees]);

  const filtered = useMemo(() => {
    let list = visibleActuals;
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(a =>
        a.employee_name?.toLowerCase().includes(q) ||
        a.project_code?.toLowerCase().includes(q) ||
        a.project_name?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [visibleActuals, search]);

  const counts = useMemo(() => ({
    draft: visibleActuals.filter(a => a.status === 'draft').length,
    submitted: visibleActuals.filter(a => a.status === 'submitted').length,
    approved: visibleActuals.filter(a => a.status === 'approved').length,
  }), [visibleActuals]);

  // For employee view: build per-employee allocations and actualsMap
  const yearRange = [currentYear - 1, currentYear, currentYear + 1];

  return (
    <div>
      <PageHeader title="Monthly FTE Actuals" description="Log, review and approve actual FTE worked each month">
        {canRunMonth && exportPeriod && (
          <Button variant="outline" onClick={exportMonth}>
            Export {MONTHS[exportPeriod.month - 1]} {exportPeriod.year}
          </Button>
        )}
        {canRunMonth && (
          <div className="flex items-center gap-2">
            <Input type="date" value={closeDate} onChange={e => setCloseDate(e.target.value)} className="w-40" title="Close date (end of day, Sydney time)" />
            <Button onClick={() => openMonthMutation.mutate()} disabled={openMonthMutation.isPending || !closeDate}>
              {openPeriod && openPeriod.year === currentYear && openPeriod.month === currentMonth ? 'Change close date' : `Open ${MONTHS[currentMonth - 1]} for entry`}
            </Button>
          </div>
        )}
      </PageHeader>

      <div className={`mb-4 rounded-lg border px-4 py-2 text-sm ${openPeriod ? 'bg-accent/10 border-accent/30' : 'bg-muted border-border text-muted-foreground'}`}>
        {openPeriod
          ? <>Entry is open for <strong>{MONTHS[openPeriod.month - 1]} {openPeriod.year}</strong> until the end of {openPeriod.closes_on}.</>
          : <>No month is open for entry. Finance opens each month once the FTE list has been updated from that month's payroll.</>}
      </div>

      {/* Top Control Bar */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6 items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={viewMode === 'employee' ? 'Search employee...' : 'Search employee or project...'}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex gap-2 items-center">
          <Tabs value={viewMode} onValueChange={setViewMode}>
            <TabsList>
              <TabsTrigger value="employee" className="gap-2"><User className="w-3.5 h-3.5" /> By Employee</TabsTrigger>
              <TabsTrigger value="project" className="gap-2"><FolderOpen className="w-3.5 h-3.5" /> By Project</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="flex gap-2 items-center ml-auto">
          <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <Filter className="w-3.5 h-3.5" /> Department
                  {selectedDepts.length > 0 && <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{selectedDepts.length}</Badge>}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-52 p-2" align="end">
                {ref.options('department').map(d => (
                  <div key={d.code} className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleDept(d.code)}>
                    <Checkbox checked={selectedDepts.includes(d.code)} onCheckedChange={() => toggleDept(d.code)} />
                    <span className="text-sm">{d.label}</span>
                  </div>
                ))}
                {selectedDepts.length > 0 && (
                  <div className="border-t mt-1 pt-1"><button className="text-xs text-muted-foreground hover:text-foreground px-2 py-1" onClick={() => setSelectedDepts([])}>Clear all</button></div>
                )}
              </PopoverContent>
            </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2">
                <Filter className="w-3.5 h-3.5" /> Project Stage
                {selectedStages.length > 0 && <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{selectedStages.length}</Badge>}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-48 p-2" align="end">
              {projectStages.map(s => (
                <div key={s.value} className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleStage(s.value)}>
                  <Checkbox checked={selectedStages.includes(s.value)} onCheckedChange={() => toggleStage(s.value)} />
                  <span className="text-sm">{s.label}</span>
                </div>
              ))}
              {selectedStages.length > 0 && (
                <div className="border-t mt-1 pt-1"><button className="text-xs text-muted-foreground hover:text-foreground px-2 py-1" onClick={() => setSelectedStages([])}>Clear all</button></div>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Year / Month Selector (Hidden, for reference) */}
      <div className="hidden">
        {viewMode === 'employee' ? (
          <Select value={String(selectedYear)} onValueChange={v => setSelectedYear(Number(v))}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {yearRange.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <>
            <Select value={String(selectedMonth)} onValueChange={v => setSelectedMonth(Number(v))}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTHS.map((m, i) => (
                  <SelectItem key={i + 1} value={String(i + 1)}>{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={String(selectedYear)} onValueChange={v => setSelectedYear(Number(v))}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {yearRange.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
      </div>





      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading...</div>
      ) : viewMode === 'employee' ? (
        // By Employee: use EmployeeActualsCard with full year data
        (() => {
          const searchLower = search.toLowerCase();
          // A leaver is offered only for years up to the one they left in (§10.8); their actuals stay in the By Project view.
          const filteredEmployees = visibleEmployees.filter(e => {
            if (leftBefore(e, selectedYear, 1)) return false;
            if (selectedDepts.length > 0 && !selectedDepts.includes(e.department)) return false;
            if (searchLower && !e.full_name?.toLowerCase().includes(searchLower)) return false;
            if (selectedStages.length > 0) {
              const empAllocs = allocations.filter(a => a.employee_id === e.id);
              const hasMatchingStage = empAllocs.some(a => selectedStages.includes(projMap[a.project_id]?.project_stage));
              if (!hasMatchingStage) return false;
            }
            return true;
          });
          if (filteredEmployees.length === 0) {
            return (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">No employees found.</CardContent>
              </Card>
            );
          }
          return (
           <div className="space-y-4">
             {filteredEmployees.map(emp => {
               let empAllocations = allocations.filter(a => a.employee_id === emp.id && a.year === selectedYear);
               if (visibleProjectIds !== null) {
                 empAllocations = empAllocations.filter(a => visibleProjectIds.has(a.project_id));
               }
               if (selectedStages.length > 0) {
                 empAllocations = empAllocations.filter(a => selectedStages.includes(projMap[a.project_id]?.project_stage));
               }
               if (empAllocations.length === 0) return null;
                const actualsMap = {};
                yearActuals
                  .filter(a => a.employee_id === emp.id && (visibleProjectIds === null || visibleProjectIds.has(a.project_id)))
                  .forEach(a => { actualsMap[`${a.project_id}_${a.month}`] = a; });
                return (
                  <EmployeeActualsCard
                    key={emp.id}
                    employee={emp}
                    allocations={empAllocations}
                    actualsMap={actualsMap}
                    year={selectedYear}
                    projMap={projMap}
                    empMap={empMap}
                    readOnly={!!visibleProjectIds}
                    period={openPeriod && openPeriod.year === selectedYear && !leftBefore(emp, openPeriod.year, openPeriod.month) ? openPeriod : null}
                    isAdmin={isAdmin}
                  />
                );
              })}
            </div>
          );
        })()
      ) : (() => {
        // By Project: always show all year data for consistency
        const projectActuals = viewMode === 'project' ? yearActuals : visibleActuals;
        const validEmployeeIds = new Set(visibleEmployees.map(e => e.id));
        const scopedProjectActuals = projectActuals.filter(a =>
          validEmployeeIds.has(a.employee_id) &&
          (visibleProjectIds === null || visibleProjectIds.has(a.project_id))
        );
        
        if (scopedProjectActuals.length === 0) {
          return (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">No actuals found.</CardContent>
            </Card>
          );
        }
        
        return (
          // By Project: table view grouped by project
          (() => {
            const byProj = {};
            scopedProjectActuals.forEach(a => {
            if (!byProj[a.project_id]) byProj[a.project_id] = { code: a.project_code, name: a.project_name, actuals: [] };
            byProj[a.project_id].actuals.push(a);
          });
          return (
            <div className="space-y-4">
              {Object.entries(byProj)
                .filter(([projId, { actuals }]) => {
                   if (selectedStages.length > 0) {
                     const stage = projMap[projId]?.project_stage;
                     if (!selectedStages.includes(stage)) return false;
                   }
                   let list = actuals;
                   if (selectedDepts.length > 0) {
                     list = list.filter(a => selectedDepts.includes(empMap[a.employee_id]?.department));
                   }
                   if (search.trim()) {
                     const q = search.toLowerCase();
                     list = list.filter(a =>
                       a.employee_name?.toLowerCase().includes(q) ||
                       a.project_code?.toLowerCase().includes(q) ||
                       a.project_name?.toLowerCase().includes(q)
                     );
                   }
                   return list.length > 0;
                 })
                 .map(([projId, { code, name, actuals }]) => {
                   let filteredActuals = actuals;
                   if (selectedDepts.length > 0) {
                     filteredActuals = filteredActuals.filter(a => selectedDepts.includes(empMap[a.employee_id]?.department));
                   }
                   if (search.trim()) {
                     const q = search.toLowerCase();
                     filteredActuals = filteredActuals.filter(a =>
                       a.employee_name?.toLowerCase().includes(q) ||
                       a.project_code?.toLowerCase().includes(q) ||
                       a.project_name?.toLowerCase().includes(q)
                     );
                   }
                  return (
                    <ProjectActualsTable
                      key={projId}
                      project={{ project_code: code, project_name: name }}
                      actuals={filteredActuals}
                      empMap={empMap}
                      selectedMonth={selectedMonth}
                      selectedYear={selectedYear}
                    />
                  );
                })}
            </div>
          );
        })())
      })()}
    </div>
  );
}