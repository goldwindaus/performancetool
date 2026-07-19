import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import PageHeader from '@/components/shared/PageHeader';
import AllocationForm from '@/components/allocation/AllocationForm';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, Search, Trash2, Users, FolderKanban, CalendarDays, BarChart2, Filter, Download } from 'lucide-react';
import { exportFTEToExcel } from '@/utils/exportFTE';
import { useState, useMemo } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';

const DEPARTMENTS = [
  { value: 'corporate_services', label: 'Corporate Services' },
  { value: 'development', label: 'Development' },
  { value: 'executive', label: 'Executive' },
  { value: 'finance', label: 'Finance' },
  { value: 'grid', label: 'Grid' },
  { value: 'hseq', label: 'HSEQ' },
  { value: 'project_delivery', label: 'Project Delivery' },
  { value: 'service', label: 'Service' },
  { value: 'sales_marketing', label: 'Sales & Marketing' },
  { value: 'technical_services', label: 'Technical Services' },
];
const deptLabels = Object.fromEntries(DEPARTMENTS.map(d => [d.value, d.label]));
const functionLabels = { technical: 'Technical', commercial: 'Commercial', project_management: 'Project Mgmt', finance: 'Finance', legal: 'Legal', hse: 'HSE', hr: 'HR', it: 'IT', executive: 'Executive', operations: 'Operations', engineering: 'Engineering', procurement: 'Procurement' };
import { toast } from 'sonner';

const QUARTERS = ['q1', 'q2', 'q3', 'q4'];
const Q_LABELS = ['Q1', 'Q2', 'Q3', 'Q4'];

function getYearlyAvg(a) {
  // Recompute from quarters to avoid rounding artifacts from stored values
  if (a.q1_fte != null || a.q2_fte != null || a.q3_fte != null || a.q4_fte != null) {
    return ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4;
  }
  return a.yearly_average_fte || a.fte_value || 0;
}

export default function FTEAllocation() {
  const [view, setView] = useState('by-project');

  const [displayMode, setDisplayMode] = useState('quarterly');
  const [search, setSearch] = useState('');
  const [selectedDepts, setSelectedDepts] = useState([]);
  const [selectedStages, setSelectedStages] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [editingAllocation, setEditingAllocation] = useState(null);
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();

  const toggleDept = (val) => setSelectedDepts(prev => prev.includes(val) ? prev.filter(d => d !== val) : [...prev, val]);
  const toggleStage = (val) => setSelectedStages(prev => prev.includes(val) ? prev.filter(s => s !== val) : [...prev, val]);
  const isAdmin = !proxyUser;

  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });
  const { data: allocations = [] } = useQuery({ queryKey: ['allocations'], queryFn: () => apiClient.entities.FTEAllocation.list() });
  const { data: allActuals = [] } = useQuery({ queryKey: ['fte-actuals-all'], queryFn: () => apiClient.entities.FTEActual.list() });

  const deleteMutation = useMutation({
    mutationFn: (id) => apiClient.entities.FTEAllocation.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['allocations'] });
      queryClient.invalidateQueries({ queryKey: ['fte-actuals-year'] });
      queryClient.invalidateQueries({ queryKey: ['fte-actuals-month'] });
      toast.success('Allocation removed');
    },
  });


  // Build employee allocation summary using yearly_average_fte
  const employeeSummary = useMemo(() => {
    const map = {};
    employees.forEach(e => {
      map[e.id] = { employee: e, allocations: [], totalAllocated: 0 };
    });
    allocations.forEach(a => {
      if (map[a.employee_id]) {
        map[a.employee_id].allocations.push(a);
        map[a.employee_id].totalAllocated += getYearlyAvg(a);
      }
    });
    return Object.values(map);
  }, [employees, allocations]);

  // Build project allocation summary using yearly_average_fte
  const projectSummary = useMemo(() => {
    const map = {};
    projects.forEach(p => {
      map[p.id] = { project: p, allocations: [], totalAllocated: 0 };
    });
    allocations.forEach(a => {
      if (map[a.project_id]) {
        map[a.project_id].allocations.push(a);
        map[a.project_id].totalAllocated += getYearlyAvg(a);
      }
    });
    return Object.values(map);
  }, [projects, allocations]);

  // Proxy visibility scoping
  const visibleProjectIds = useMemo(() => {
    if (!proxyUser) return null;
    if (proxyUser.role === 'budget_owner' || (proxyUser.role !== 'employee' && proxyUser.role !== 'line_manager')) {
      const myProjects = projects.filter(p => p.budget_owner_2_email === proxyUser.email || p.budget_owner_1_email === proxyUser.email);
      if (myProjects.length > 0) return new Set(myProjects.map(p => p.id));
    }
    return null;
  }, [proxyUser, projects]);

  const visibleEmployeeIds = useMemo(() => {
    if (!proxyUser) return null;
    if (proxyUser.role === 'employee') {
      const emp = employees.find(e => e.email === proxyUser.email);
      return emp ? new Set([emp.id]) : new Set();
    }
    const ids = new Set();
    // Line Manager: direct reports + self
    if (proxyUser.role === 'line_manager') {
      const self = employees.find(e => e.email === proxyUser.email);
      employees.filter(e => e.line_manager_email === proxyUser.email).forEach(e => ids.add(e.id));
      if (self) ids.add(self.id);
    }
    // Budget Owner (always check — user may be both LM and BO):
    // add employees allocated to their projects
    if (visibleProjectIds) {
      allocations.forEach(a => { if (visibleProjectIds.has(a.project_id)) ids.add(a.employee_id); });
    }
    return ids.size > 0 ? ids : new Set();
  }, [proxyUser, employees, visibleProjectIds, allocations]);

  const empMap = useMemo(() => { const m = {}; employees.forEach(e => { m[e.id] = e; }); return m; }, [employees]);

  const projMap = useMemo(() => { const m = {}; projects.forEach(p => { m[p.id] = p; }); return m; }, [projects]);

  const projectStages = useMemo(() => {
    const stages = new Set(projects.filter(p => p.project_stage).map(p => p.project_stage));
    return Array.from(stages).sort().map(stage => ({ value: stage, label: stage }));
  }, [projects]);

  const filteredEmployees = employeeSummary.filter(s => {
    if (visibleEmployeeIds !== null && !visibleEmployeeIds.has(s.employee.id)) return false;
    if (selectedDepts.length > 0 && !selectedDepts.includes(s.employee.department)) return false;
    const searchMatch = !search.trim() || s.employee.full_name?.toLowerCase().includes(search.toLowerCase()) || s.employee.oa_number?.toLowerCase().includes(search.toLowerCase());
    if (!searchMatch) return false;
    if (selectedStages.length > 0) {
      const hasStageAlloc = s.allocations.some(a => {
        const proj = projMap[a.project_id];
        return proj && selectedStages.includes(proj.project_stage);
      });
      return hasStageAlloc;
    }
    return true;
  });

  const filteredProjects = projectSummary.filter(s => {
    if (visibleProjectIds !== null && !visibleProjectIds.has(s.project.id)) return false;
    if (selectedStages.length > 0 && !selectedStages.includes(s.project.project_stage)) return false;
    if (selectedDepts.length > 0) {
      const hasDeptAlloc = s.allocations.some(a => {
        const emp = empMap[a.employee_id];
        return emp && selectedDepts.includes(emp.department);
      });
      if (!hasDeptAlloc) return false;
    }
    const searchMatch = !search.trim() || s.project.name?.toLowerCase().includes(search.toLowerCase()) || s.project.code?.toLowerCase().includes(search.toLowerCase());
    return searchMatch;
  });

  return (
    <div>
      <PageHeader title="Annual FTE Forecast" description="Allocate employees to projects and overheads">
        {isAdmin && (
          <Button variant="outline" onClick={() => exportFTEToExcel({ allocations, employees, projects, actuals: allActuals })} className="gap-2">
            <Download className="w-4 h-4" /> Export Excel
          </Button>
        )}
        {isAdmin && (
          <Button onClick={() => { setSelectedEmployee(null); setShowForm(true); }} className="gap-2">
            <Plus className="w-4 h-4" /> Add Allocation
          </Button>
        )}
      </PageHeader>

      <div className="flex flex-col sm:flex-row gap-3 mb-6 items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="flex gap-2 items-center">
          <Tabs value={view} onValueChange={setView}>
            <TabsList>
              <TabsTrigger value="by-employee" className="gap-2"><Users className="w-3.5 h-3.5" /> By Employee</TabsTrigger>
              <TabsTrigger value="by-project" className="gap-2"><FolderKanban className="w-3.5 h-3.5" /> By Project</TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs value={displayMode} onValueChange={setDisplayMode}>
            <TabsList>
              <TabsTrigger value="annual" className="gap-2"><BarChart2 className="w-3.5 h-3.5" /> Annual</TabsTrigger>
              <TabsTrigger value="quarterly" className="gap-2"><CalendarDays className="w-3.5 h-3.5" /> Quarterly</TabsTrigger>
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
              {DEPARTMENTS.map(d => (
                <div key={d.value} className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleDept(d.value)}>
                  <Checkbox checked={selectedDepts.includes(d.value)} onCheckedChange={() => toggleDept(d.value)} />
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

      {view === 'by-employee' ? (
        <div className="space-y-4">
          {filteredEmployees.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No employees found</CardContent></Card>
          ) : (
            filteredEmployees.map(({ employee, allocations: allEmpAllocs, totalAllocated }) => {
              // Filter allocations by BO's projects and selected project stage
              let empAllocs = allEmpAllocs;
              if (visibleProjectIds !== null) {
                empAllocs = empAllocs.filter(a => visibleProjectIds.has(a.project_id));
              }
              if (selectedStages.length > 0) {
                empAllocs = empAllocs.filter(a => selectedStages.includes(projMap[a.project_id]?.project_stage));
              }
              if (empAllocs.length === 0) return null;
              const total = employee.total_fte || 1;
              const filteredAllocated = empAllocs.reduce((s, a) => s + getYearlyAvg(a), 0);
              const pct = Math.min((filteredAllocated / total) * 100, 100);
              const remaining = Math.max(total - filteredAllocated, 0);

              // Quarterly totals for the employee header
              const qTotals = QUARTERS.map(q => empAllocs.reduce((s, a) => s + (a[`${q}_fte`] || 0), 0));

              return (
                <Card key={employee.id}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">
                          {employee.full_name?.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-sm">{employee.full_name}</p>
                            {employee.department && <Badge variant="outline" className="text-[10px]">{deptLabels[employee.department] || employee.department}</Badge>}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <p className="text-xs text-muted-foreground">{employee.oa_number} · {employee.position}</p>
                            {(employee['function'] || employee.fte_function) && <Badge variant="secondary" className="text-[10px]">{functionLabels[employee['function'] || employee.fte_function] || employee['function'] || employee.fte_function}</Badge>}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {displayMode === 'annual' ? (
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground">Annual Avg Allocated</p>
                            <p className={`text-sm font-bold ${Math.abs(filteredAllocated - total) < 0.01 ? 'text-accent' : 'text-chart-3'}`}>
                              {filteredAllocated.toFixed(2)} / {total.toFixed(1)} FTE
                            </p>
                          </div>
                        ) : (
                          <div className="text-right">
                            <p className="text-xs text-muted-foreground mb-1">Quarterly Totals</p>
                            <div className="flex gap-1.5">
                              {qTotals.map((qt, i) => (
                                <div key={i} className="text-center">
                                  <p className="text-[9px] text-muted-foreground">{Q_LABELS[i]}</p>
                                  <p className={`text-xs font-bold ${qt > 1 ? 'text-destructive' : qt >= 0.99 ? 'text-accent' : 'text-chart-3'}`}>{qt.toFixed(2)}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {isAdmin && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => { setSelectedEmployee(employee); setShowForm(true); }}
                            disabled={remaining < 0.01}
                          >
                            <Plus className="w-3.5 h-3.5 mr-1" /> Allocate
                          </Button>
                        )}
                      </div>
                    </div>
                    {displayMode === 'annual' && <Progress value={pct} className="h-2 mt-2" />}
                    {displayMode === 'quarterly' && (
                      <div className="grid grid-cols-4 gap-1.5 mt-3">
                        {qTotals.map((qt, i) => (
                          <div key={i}>
                            <div className="flex justify-between text-[10px] text-muted-foreground mb-0.5">
                              <span>{Q_LABELS[i]}</span>
                              <span>{qt.toFixed(2)}/1.0</span>
                            </div>
                            <Progress value={Math.min(qt * 100, 100)} className="h-1.5" />
                          </div>
                        ))}
                      </div>
                    )}
                  </CardHeader>
                  {empAllocs.length > 0 && (
                    <CardContent className="pt-0">
                      <div className="space-y-2">
                        {empAllocs.map(a => (
                          <div key={a.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/50 text-sm">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <Badge variant="outline" className="text-[10px] font-mono flex-shrink-0">{a.project_code}</Badge>
                              <span className="truncate">{a.project_name}</span>
                            </div>
                            {displayMode === 'annual' ? (
                              <div className="flex items-center gap-3 flex-shrink-0">
                                <span className="font-medium text-xs">{getYearlyAvg(a).toFixed(3)} FTE/yr avg</span>
                                {isAdmin && (
                                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setEditingAllocation(a); setShowForm(true); }}>
                                    Edit
                                  </Button>
                                )}
                                {isAdmin && (
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteMutation.mutate(a.id)}>
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <div className="flex gap-2">
                                  {QUARTERS.map((q, i) => (
                                    <div key={q} className="text-center min-w-[36px]">
                                      <p className="text-[9px] text-muted-foreground">{Q_LABELS[i]}</p>
                                      <p className="text-xs font-medium">{(a[`${q}_fte`] || 0).toFixed(2)}</p>
                                    </div>
                                  ))}
                                </div>
                                <div className="text-center min-w-[48px] border-l pl-2">
                                  <p className="text-[9px] text-muted-foreground">Avg</p>
                                  <p className="text-xs font-bold text-primary">{getYearlyAvg(a).toFixed(3)}</p>
                                </div>
                                {isAdmin && (
                                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setEditingAllocation(a); setShowForm(true); }}>
                                    Edit
                                  </Button>
                                )}
                                {isAdmin && (
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteMutation.mutate(a.id)}>
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  )}
                </Card>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredProjects.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No projects found</CardContent></Card>
          ) : (
            filteredProjects.map(({ project, allocations: projAllocs, totalAllocated }) => {
              const budget = project.total_fte_budget || 0;
              const pct = budget > 0 ? Math.min((totalAllocated / budget) * 100, 100) : 0;

              return (
                <Card key={project.id}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[10px] font-mono">{project.code}</Badge>
                          <p className="font-semibold text-sm">{project.name}</p>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">Owner: {project.owner_name || '—'}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">{projAllocs.length} people</p>
                        <p className="text-sm font-bold">
                          {totalAllocated.toFixed(2)} {budget > 0 ? `/ ${budget.toFixed(1)}` : ''} FTE{displayMode === 'annual' ? ' (avg)' : ''}
                        </p>
                      </div>
                    </div>
                    {budget > 0 && displayMode === 'annual' && <Progress value={pct} className="h-2 mt-2" />}
                  </CardHeader>
                  {projAllocs.length > 0 && (
                    <CardContent className="pt-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Employee</TableHead>
                              <TableHead>Department</TableHead>
                              <TableHead>Position</TableHead>
                              <TableHead>OA</TableHead>
                            {displayMode === 'quarterly' ? (
                              <>
                                <TableHead className="text-right">Q1</TableHead>
                                <TableHead className="text-right">Q2</TableHead>
                                <TableHead className="text-right">Q3</TableHead>
                                <TableHead className="text-right">Q4</TableHead>
                                <TableHead className="text-right">Avg</TableHead>
                              </>
                            ) : (
                              <TableHead className="text-right">Annual Avg FTE</TableHead>
                            )}
                            <TableHead className="w-10"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                           {projAllocs.filter(a => selectedDepts.length === 0 || selectedDepts.includes(empMap[a.employee_id]?.department)).map(a => (
                             <TableRow key={a.id}>
                              <TableCell className="font-medium text-sm">{a.employee_name}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">{deptLabels[empMap[a.employee_id]?.department] || '—'}</TableCell>
                              <TableCell className="text-xs text-muted-foreground">{empMap[a.employee_id]?.position || '—'}</TableCell>
                              <TableCell className="text-xs font-mono text-muted-foreground">{a.employee_oa}</TableCell>
                              {displayMode === 'quarterly' ? (
                                <>
                                  {QUARTERS.map(q => (
                                    <TableCell key={q} className="text-right text-sm">{(a[`${q}_fte`] || 0).toFixed(2)}</TableCell>
                                  ))}
                                  <TableCell className="text-right text-sm font-bold text-primary">{getYearlyAvg(a).toFixed(3)}</TableCell>
                                </>
                              ) : (
                                <TableCell className="text-right text-sm font-medium">{getYearlyAvg(a).toFixed(3)}</TableCell>
                              )}
                              <TableCell>
                                {isAdmin && (
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteMutation.mutate(a.id)}>
                                    <Trash2 className="w-3 h-3" />
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </CardContent>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={(open) => { setShowForm(open); if (!open) setEditingAllocation(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{editingAllocation ? 'Edit FTE Allocation' : 'Add FTE Allocation'}</DialogTitle></DialogHeader>
          <AllocationForm
            employees={employees}
            projects={projects}
            allocations={allocations}
            preSelectedEmployee={selectedEmployee}
            initial={editingAllocation}
            onClose={() => { setShowForm(false); setEditingAllocation(null); }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}