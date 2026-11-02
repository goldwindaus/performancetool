import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/shared/PageHeader';
import EmployeeForm from '@/components/employees/EmployeeForm';
import HistoryDialog from '@/components/shared/HistoryDialog';
import { useReferenceData } from '@/hooks/useReferenceData';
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
import { Plus, Search, Pencil, Trash2, Users, Filter, ChevronsUpDown, ChevronUp, ChevronDown, History, Upload, CalendarCheck, FolderKanban, UserCog } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';

export default function Employees() {
  const ref = useReferenceData();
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
  const [historyFor, setHistoryFor] = useState(null);
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();
  const { user } = useAuth();
  // Decision 32: HR holding the employee records permission maintains the directory; granting
  // permissions stays with the administrator.
  const isAdmin = !proxyUser || !!user?.canMaintainEmployees;
  const canGrant = !proxyUser && !!user?.isAdmin;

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
    onError: (err) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => apiClient.entities.Employee.update(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['employees'] }); queryClient.invalidateQueries({ queryKey: ['history'] }); setEditing(null); toast.success('Employee updated'); },
    onError: (err) => toast.error(err.message),
  });

  // Decisions 26 and 30: the forecast upload and running the month are capabilities granted inside the
  // general role, never EPMT.Admin.
  const CAPABILITY_LABELS = {
    forecast_upload: 'Forecast upload', month_end: 'Month-end',
    cost_centre_register: 'Cost centre register', employee_records: 'Employee records',
  };
  const holds = (emp, capability) => (emp.capabilities || '').split(',').includes(capability);
  const capabilityMutation = useMutation({
    mutationFn: ({ emp, capability = 'forecast_upload', grant }) => grant
      ? apiClient.fte.grant(emp.id, capability)
      : apiClient.fte.revoke(emp.id, capability),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      toast.success(`${CAPABILITY_LABELS[r.capability]} permission ${r.held ? 'granted' : 'removed'}`);
    },
    onError: (err) => toast.error(err.message),
  });

  // The server deactivates rather than deletes (FR-29); history stays, and approvals route past the inactive manager.
  const deleteMutation = useMutation({
    mutationFn: (id) => apiClient.entities.Employee.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['objectives'] });
      toast.success('Employee deactivated — their records are kept, no further FTE can be recorded for them, and approvals route to the next active line manager');
    },
    onError: (err) => toast.error(err.message),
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
            {ref.options('department').map(d => (
              <div key={d.code} className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleDept(d.code)}>
                <Checkbox checked={selectedDepts.includes(d.code)} onCheckedChange={() => toggleDept(d.code)} />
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
                  <TableHead className="w-56"></TableHead>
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
                          <Badge variant="outline" className="text-xs">{emp.department_name || ref.label('department', emp.department)}</Badge>
                        </TableCell>
                        <TableCell>
                          {(emp['function'] || emp.fte_function)
                            ? <Badge variant="secondary" className="text-xs">{ref.label('fte_function', emp['function'] || emp.fte_function)}</Badge>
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
                              <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" onClick={() => setEditing(emp)}>
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-8 w-8" title="History" onClick={() => setHistoryFor(emp)}>
                                <History className="w-3.5 h-3.5" />
                              </Button>
                              {canGrant && (<>
                              <Button
                                variant="ghost" size="icon"
                                className={`h-8 w-8 ${emp.can_upload_forecast ? 'text-accent' : 'text-muted-foreground/50'}`}
                                title={emp.can_upload_forecast ? 'Can upload the forecast — click to remove' : 'Allow this person to upload the forecast'}
                                disabled={emp.status === 'inactive' && !emp.can_upload_forecast}
                                onClick={() => capabilityMutation.mutate({ emp, grant: !emp.can_upload_forecast })}>
                                <Upload className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="ghost" size="icon"
                                className={`h-8 w-8 ${emp.can_run_month_end ? 'text-accent' : 'text-muted-foreground/50'}`}
                                title={emp.can_run_month_end ? 'Can open and export the month — click to remove' : 'Allow this person to open and export the month'}
                                disabled={emp.status === 'inactive' && !emp.can_run_month_end}
                                onClick={() => capabilityMutation.mutate({ emp, capability: 'month_end', grant: !emp.can_run_month_end })}>
                                <CalendarCheck className="w-3.5 h-3.5" />
                              </Button>
                              {[['cost_centre_register', FolderKanban, 'maintain the cost centre register'], ['employee_records', UserCog, 'maintain employee records']].map(([cap, Icon, what]) => (
                                <Button
                                  key={cap}
                                  variant="ghost" size="icon"
                                  className={`h-8 w-8 ${holds(emp, cap) ? 'text-accent' : 'text-muted-foreground/50'}`}
                                  title={holds(emp, cap) ? `Can ${what} — click to remove` : `Allow this person to ${what}`}
                                  disabled={emp.status === 'inactive' && !holds(emp, cap)}
                                  onClick={() => capabilityMutation.mutate({ emp, capability: cap, grant: !holds(emp, cap) })}>
                                  <Icon className="w-3.5 h-3.5" />
                                </Button>
                              ))}
                              </>)}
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

      <HistoryDialog entity="Employee" record={historyFor} title={historyFor ? `${historyFor.full_name} (${historyFor.oa_number})` : ''} onClose={() => setHistoryFor(null)} />
    </div>
  );
}