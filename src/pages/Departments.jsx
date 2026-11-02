import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import PageHeader from '@/components/shared/PageHeader';
import HistoryDialog from '@/components/shared/HistoryDialog';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Pencil, History, Building2, Archive, ArchiveRestore } from 'lucide-react';
import { toast } from 'sonner';

const NO_HEAD = '__none__';

function DepartmentForm({ initial, employees, onSubmit, isLoading }) {
  const [form, setForm] = useState({
    code: initial?.code || '',
    name: initial?.name || '',
    head_email: initial?.head_email || '',
  });
  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));
  const heads = employees.filter(e => e.status !== 'inactive' || e.email === initial?.head_email)
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSubmit({ ...form, head_email: form.head_email || null }); }}
      className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Code *</Label>
          <Input value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="e.g. grid" required disabled={!!initial} />
        </div>
        <div className="space-y-1.5">
          <Label>Name *</Label>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Grid" required />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Department Head</Label>
        <Select value={form.head_email || NO_HEAD} onValueChange={(v) => set('head_email', v === NO_HEAD ? '' : v)}>
          <SelectTrigger><SelectValue placeholder="Select head..." /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_HEAD}>No head assigned</SelectItem>
            {heads.map(e => <SelectItem key={e.id} value={e.email}>{e.full_name} ({e.oa_number})</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">The head approves the department's monthly FTE actuals.</p>
      </div>
      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading ? 'Saving...' : (initial ? 'Update Department' : 'Create Department')}
      </Button>
    </form>
  );
}

// Guide §10.9 [PCR-FIN-01 #5 · APPROVED 2026-10-28]: maintained here until SuccessFactors supplies it.
export default function Departments() {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [historyFor, setHistoryFor] = useState(null);
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();
  const isAdmin = !proxyUser;

  const { data: departments = [], isLoading } = useQuery({ queryKey: ['departments'], queryFn: () => apiClient.entities.Department.list() });
  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list(), enabled: isAdmin });

  const done = (message) => () => {
    queryClient.invalidateQueries({ queryKey: ['departments'] });
    queryClient.invalidateQueries({ queryKey: ['history'] });
    toast.success(message);
  };
  const onError = (err) => toast.error(err.message);

  const createMutation = useMutation({
    mutationFn: (data) => apiClient.entities.Department.create(data),
    onSuccess: () => { done('Department created')(); setShowForm(false); },
    onError,
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => apiClient.entities.Department.update(id, data),
    onSuccess: () => { done('Department updated')(); setEditing(null); },
    onError,
  });
  const retireMutation = useMutation({
    mutationFn: (id) => apiClient.entities.Department.delete(id),
    onSuccess: done('Department retired — its employees keep it, and no one new can be placed in it'),
    onError,
  });
  const restoreMutation = useMutation({
    mutationFn: (id) => apiClient.entities.Department.update(id, { is_active: 1 }),
    onSuccess: done('Department reactivated'),
    onError,
  });

  const sorted = [...departments].sort((a, b) => (b.is_active - a.is_active) || a.name.localeCompare(b.name));

  return (
    <div>
      <PageHeader title="Departments" description="Departments and the Department Heads who approve their monthly FTE actuals">
        {isAdmin && (
          <Button onClick={() => setShowForm(true)} className="gap-2">
            <Plus className="w-4 h-4" /> Add Department
          </Button>
        )}
      </PageHeader>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Department Head</TableHead>
                  <TableHead>Active employees</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-28"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
                ) : sorted.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    <Building2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                    No departments found
                  </TableCell></TableRow>
                ) : sorted.map(d => (
                  <TableRow key={d.id} className="hover:bg-muted/40">
                    <TableCell className="font-mono text-xs font-medium">{d.code}</TableCell>
                    <TableCell className="font-medium">{d.name}</TableCell>
                    <TableCell className="text-sm">
                      {d.head_name
                        ? <span className={d.head_status === 'inactive' ? 'text-destructive' : ''}>{d.head_name}{d.head_status === 'inactive' ? ' (inactive)' : ''}</span>
                        : <span className="text-chart-3">Not assigned</span>}
                    </TableCell>
                    <TableCell className="text-sm">{d.employee_count}</TableCell>
                    <TableCell>
                      <Badge className={`text-[10px] ${d.is_active ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground'}`}>
                        {d.is_active ? 'active' : 'retired'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {isAdmin && (
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" onClick={() => setEditing(d)}>
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" title="History" onClick={() => setHistoryFor(d)}>
                            <History className="w-3.5 h-3.5" />
                          </Button>
                          {d.is_active
                            ? <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="Retire" onClick={() => retireMutation.mutate(d.id)}><Archive className="w-3.5 h-3.5" /></Button>
                            : <Button variant="ghost" size="icon" className="h-8 w-8" title="Reactivate" onClick={() => restoreMutation.mutate(d.id)}><ArchiveRestore className="w-3.5 h-3.5" /></Button>}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Add Department</DialogTitle></DialogHeader>
          <DepartmentForm employees={employees} onSubmit={(data) => createMutation.mutate(data)} isLoading={createMutation.isPending} />
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Department</DialogTitle></DialogHeader>
          {editing && (
            <DepartmentForm
              initial={editing}
              employees={employees}
              onSubmit={(data) => updateMutation.mutate({ id: editing.id, data: { name: data.name, head_email: data.head_email } })}
              isLoading={updateMutation.isPending} />
          )}
        </DialogContent>
      </Dialog>

      <HistoryDialog entity="Department" record={historyFor} title={historyFor?.name} onClose={() => setHistoryFor(null)} />
    </div>
  );
}
