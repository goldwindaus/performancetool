import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import PageHeader from '@/components/shared/PageHeader';
import EmployeeForm from '@/components/employees/EmployeeForm';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle
} from '@/components/ui/dialog';
import { Plus, Search, Pencil, Trash2, Users, Filter, ChevronsUpDown, ChevronUp, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';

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

const functionLabels = {
  technical: 'Technical', commercial: 'Commercial', project_management: 'Project Mgmt',
  finance: 'Finance', legal: 'Legal', hse: 'HSE', hr: 'HR', it: 'IT',
  executive: 'Executive', operations: 'Operations', engineering: 'Engineering', procurement: 'Procurement'
};

export default function Employees() {
  const [search, setSearch] = useState('');
  const [selectedDepts, setSelectedDepts] = useState([]);
  const [statusFilter, setStatusFilter] = useState('active');
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('asc');

  const handleSort = (key) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };

  const SortIcon = ({ col }) => {
    if (sortKey !== col) return <ChevronsUpDown className="w-3 h-3 ml-1 opacity-40" />;
    return sortDir === 'asc' ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />;
  };
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();
  const isAdmin = !proxyUser;

  const toggleDept = (val) => setSelectedDepts(prev =>
    prev.includes(val) ? prev.filter(d => d !== val) : [...prev, val]
  );

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ['employees'],
    queryFn: () => apiClient.entities.Employee.list(),
  });

  const { data: allocations = [] } = useQuery({
    queryKey: ['allocations'],
    queryFn: () => apiClient.entities.FTEAllocation.list(),
  });

  const createMutation = useMutation({
    mutationFn: (data) => apiClient.entities.Employee.create(data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['employees'] }); setShowForm(false); toast.success('Employee added'); },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => apiClient.entities.Employee.update(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['employees'] }); setEditing(null); toast.success('Employee updated'); },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      const deletedEmp = employees.find(e => e.id === id);

      if (deletedEmp) {
        // Reassign direct reports to the deleted employee's own line manager
        const directReports = employees.filter(e => e.line_manager_email === deletedEmp.email && e.id !== id);
        await Promise.all(directReports.map(report =>
          apiClient.entities.Employee.update(report.id, {
            line_manager_email: deletedEmp.line_manager_email,
            line_manager_name: deletedEmp.line_manager_name,
          })
        ));

        // Update objectives that reference this employee as line manager
        const allObjectives = await apiClient.entities.Objective.list();
        const affectedObjectives = allObjectives.filter(o => o.line_manager_email === deletedEmp.email);
        await Promise.all(affectedObjectives.map(o =>
          apiClient.entities.Objective.update(o.id, {
            line_manager_email: deletedEmp.line_manager_email,
            line_manager_name: deletedEmp.line_manager_name,
          })
        ));
      }

      // Delete all FTE allocations for this employee
      const empAllocations = allocations.filter(a => a.employee_id === id);
      await Promise.all(empAllocations.map(a => apiClient.entities.FTEAllocation.delete(a.id)));

      // Delete all FTE actuals for this employee
      const empActuals = await apiClient.entities.FTEActual.filter({ employee_id: id });
      await Promise.all(empActuals.map(a => apiClient.entities.FTEActual.delete(a.id)));

      // Delete performance plans for this employee
      const empPlans = await apiClient.entities.PerformancePlan.filter({ employee_id: id });
      await Promise.all(empPlans.map(p => apiClient.entities.PerformancePlan.delete(p.id)));

      return apiClient.entities.Employee.delete(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['allocations'] });
      queryClient.invalidateQueries({ queryKey: ['objectives'] });
      queryClient.invalidateQueries({ queryKey: ['fte-actuals-year'] });
      queryClient.invalidateQueries({ queryKey: ['fte-actuals-month'] });
      toast.success('Employee removed — direct reports reassigned to next line manager');
    },
  });

  // Calculate allocated FTE per employee
  const allocationMap = {};
  allocations.forEach(a => {
    if (!allocationMap[a.employee_id]) allocationMap[a.employee_id] = 0;
    // Recompute from quarters to avoid rounding artifacts
    const avg = (a.q1_fte != null || a.q2_fte != null)
      ? ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4
      : (a.fte_value || 0);
    allocationMap[a.employee_id] += avg;
  });

  const filtered = employees
    .filter(e =>
      (selectedDepts.length === 0 || selectedDepts.includes(e.department)) &&
      (statusFilter === 'all' || (e.status || 'active') === statusFilter) &&
      (e.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      e.oa_number?.toLowerCase().includes(search.toLowerCase()) ||
      e.position?.toLowerCase().includes(search.toLowerCase()))
    )
    .sort((a, b) => {
      if (!sortKey) return 0;
      let aVal, bVal;
      if (sortKey === 'allocated') {
        aVal = allocationMap[a.id] || 0;
        bVal = allocationMap[b.id] || 0;
      } else {
        aVal = (a[sortKey] || '').toString().toLowerCase();
        bVal = (b[sortKey] || '').toString().toLowerCase();
      }
      if (aVal < bVal) return sortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

  return (
    <div>
      <PageHeader title="Employee Directory" description="Manage employees, OA numbers, and track FTE allocation status">
        {isAdmin && (
          <Button onClick={() => setShowForm(true)} className="gap-2">
            <Plus className="w-4 h-4" /> Add Employee
          </Button>
        )}
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-3 items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search employees..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2">
              <Filter className="w-3.5 h-3.5" /> Department
              {selectedDepts.length > 0 && <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">{selectedDepts.length}</Badge>}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-52 p-2" align="start">
            {DEPARTMENTS.map(d => (
              <div key={d.value} className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleDept(d.value)}>
                <Checkbox checked={selectedDepts.includes(d.value)} onCheckedChange={() => toggleDept(d.value)} />
                <span className="text-sm">{d.label}</span>
              </div>
            ))}
            {selectedDepts.length > 0 && (
              <div className="border-t mt-1 pt-1">
                <button className="text-xs text-muted-foreground hover:text-foreground px-2 py-1" onClick={() => setSelectedDepts([])}>Clear all</button>
              </div>
            )}
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex items-center gap-1 border rounded-md p-0.5">
          {['active', 'inactive', 'all'].map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1 text-xs rounded font-medium transition-colors ${
                statusFilter === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  {[['oa_number','OA Number'],['full_name','Name'],['position','Position'],['department','Department'],['function','Function'],['total_fte','Total FTE'],['allocated','Allocated'],['status','Status']].map(([key, label]) => (
                    <TableHead key={key} className="cursor-pointer select-none hover:text-foreground" onClick={() => handleSort(key)}>
                      <span className="inline-flex items-center">{label}<SortIcon col={key} /></span>
                    </TableHead>
                  ))}
                  <TableHead className="w-20"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                    <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                    No employees found
                  </TableCell></TableRow>
                ) : (
                  filtered.map(emp => {
                    const allocated = allocationMap[emp.id] || 0;
                    const total = emp.total_fte || 1;
                    const pct = Math.min((allocated / total) * 100, 100);
                    const fullyAllocated = Math.abs(allocated - total) < 0.01;

                    return (
                      <TableRow key={emp.id} className="hover:bg-muted/40">
                        <TableCell className="font-mono text-xs font-medium">{emp.oa_number}</TableCell>
                        <TableCell className="font-medium">{emp.full_name}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{emp.position}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-xs">{deptLabels[emp.department] || emp.department}</Badge>
                        </TableCell>
                        <TableCell>
                          {(emp['function'] || emp.fte_function)
                            ? <Badge variant="secondary" className="text-xs">{functionLabels[emp['function'] || emp.fte_function] || emp['function'] || emp.fte_function}</Badge>
                            : <span className="text-muted-foreground text-sm">—</span>
                          }
                        </TableCell>
                        <TableCell className="text-sm">{total.toFixed(1)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2 min-w-[120px]">
                            <Progress value={pct} className="h-1.5 flex-1" />
                            <span className={`text-xs font-medium ${fullyAllocated ? 'text-accent' : 'text-chart-3'}`}>
                              {allocated.toFixed(1)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge className={`text-[10px] ${emp.status === 'active' ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground'}`}>
                            {emp.status || 'active'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {isAdmin && (
                            <div className="flex gap-1">
                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing(emp)}>
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => deleteMutation.mutate(emp.id)}>
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Add Employee</DialogTitle></DialogHeader>
          <EmployeeForm onSubmit={(data) => createMutation.mutate(data)} isLoading={createMutation.isPending} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit Employee</DialogTitle></DialogHeader>
          {editing && (
            <EmployeeForm initial={editing} onSubmit={(data) => updateMutation.mutate({ id: editing.id, data })} isLoading={updateMutation.isPending} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}