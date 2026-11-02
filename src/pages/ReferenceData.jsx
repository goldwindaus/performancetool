import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { useReferenceData } from '@/hooks/useReferenceData';
import PageHeader from '@/components/shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, Check, Archive, ArchiveRestore } from 'lucide-react';
import { toast } from 'sonner';

const CATEGORIES = [
  { value: 'project_stage', label: 'Project Stage' },
  { value: 'project_type_1', label: 'Project Type 1' },
  { value: 'project_type_2', label: 'Project Type 2' },
  { value: 'fte_function', label: 'FTE Function' },
  { value: 'criteria_tier', label: 'Criteria Tiers', fixed: true },
];

function ValueRow({ value, fixed, isAdmin, onSave, onToggle }) {
  const [label, setLabel] = useState(value.label);
  const [sortOrder, setSortOrder] = useState(String(value.sort_order));
  const dirty = label !== value.label || sortOrder !== String(value.sort_order);

  return (
    <TableRow className={value.is_active ? '' : 'opacity-60'}>
      <TableCell className="font-mono text-xs">{value.code}</TableCell>
      <TableCell>
        {isAdmin ? <Input value={label} onChange={(e) => setLabel(e.target.value)} className="h-8" /> : value.label}
      </TableCell>
      <TableCell className="w-24">
        {isAdmin ? <Input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="h-8" /> : value.sort_order}
      </TableCell>
      <TableCell>
        <Badge className={`text-[10px] ${value.is_active ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground'}`}>
          {value.is_active ? 'active' : 'retired'}
        </Badge>
      </TableCell>
      <TableCell className="w-28">
        {isAdmin && (
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" className="h-8 w-8" title="Save" disabled={!dirty}
              onClick={() => onSave(value, { label, sort_order: Number(sortOrder) })}>
              <Check className="w-3.5 h-3.5" />
            </Button>
            {!fixed && (value.is_active
              ? <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="Retire" onClick={() => onToggle(value, false)}><Archive className="w-3.5 h-3.5" /></Button>
              : <Button variant="ghost" size="icon" className="h-8 w-8" title="Reactivate" onClick={() => onToggle(value, true)}><ArchiveRestore className="w-3.5 h-3.5" /></Button>)}
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

// Guide §10.5 (FR-31): the lists the forms offer, maintained here instead of in code. A value in use is
// retired rather than deleted, so existing records keep it.
export default function ReferenceData() {
  const [category, setCategory] = useState('project_stage');
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();
  const isAdmin = !proxyUser;
  const { values } = useReferenceData();
  const current = CATEGORIES.find(c => c.value === category);
  const rows = values.filter(v => v.category === category);

  const refresh = (message) => { queryClient.invalidateQueries({ queryKey: ['reference-values'] }); toast.success(message); };
  const onError = (err) => toast.error(err.message);

  const createMutation = useMutation({
    mutationFn: (data) => apiClient.referenceValues.create(data),
    onSuccess: () => { refresh('Value added'); setNewCode(''); setNewLabel(''); },
    onError,
  });
  const updateMutation = useMutation({
    mutationFn: ({ value, data }) => apiClient.referenceValues.update(value.category, value.code, data),
    onSuccess: () => refresh('Value updated'),
    onError,
  });

  const add = (e) => {
    e.preventDefault();
    const sortOrder = rows.reduce((m, v) => Math.max(m, v.sort_order), 0) + 1;
    createMutation.mutate({ category, code: newCode.trim(), label: (newLabel || newCode).trim(), sort_order: sortOrder });
  };

  return (
    <div>
      <PageHeader title="Reference Data" description="Project stages, project types and FTE functions offered by the forms" />

      <Tabs value={category} onValueChange={setCategory} className="mb-4">
        <TabsList>
          {CATEGORIES.map(c => <TabsTrigger key={c.value} value={c.value}>{c.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      {isAdmin && !current.fixed && (
        <form onSubmit={add} className="flex flex-wrap gap-2 mb-4 items-center">
          <Input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="Code (permanent)" className="max-w-xs" required />
          <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label (defaults to the code)" className="max-w-xs" />
          <Button type="submit" className="gap-2" disabled={createMutation.isPending}><Plus className="w-4 h-4" /> Add</Button>
        </form>
      )}
      {current.fixed && (
        <p className="text-xs text-muted-foreground mb-4">The three criteria tiers are fixed; only their labels can change.</p>
      )}

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Label</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Status</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No values</TableCell></TableRow>
              ) : rows.map(v => (
                <ValueRow
                  key={`${v.code}:${v.label}:${v.sort_order}`}
                  value={v}
                  fixed={current.fixed}
                  isAdmin={isAdmin}
                  onSave={(value, data) => updateMutation.mutate({ value, data })}
                  onToggle={(value, active) => updateMutation.mutate({ value, data: { is_active: active } })} />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
