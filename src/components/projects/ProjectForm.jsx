import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useReferenceData } from '@/hooks/useReferenceData';

// Stage and type lists are maintained on the Reference Data screen (guide §10.5).
export default function ProjectForm({ initial, onSubmit, isLoading }) {
  const ref = useReferenceData();
  const [form, setForm] = useState({
    code: initial?.code || '',
    name: initial?.name || '',
    project_stage: initial?.project_stage || '',
    legend: initial?.legend || '',
    budget_owner_1_name: initial?.budget_owner_1_name || initial?.owner_name || '',
    budget_owner_1_email: initial?.budget_owner_1_email || initial?.owner_email || '',
    budget_owner_2_name: initial?.budget_owner_2_name || '',
    budget_owner_2_email: initial?.budget_owner_2_email || '',
    project_type_1: initial?.project_type_1 || initial?.type || '',
    project_type_2: initial?.project_type_2 || '',
    capitalisation: initial?.capitalisation ?? 0,
    status: initial?.status || 'active',
    total_fte_budget: initial?.total_fte_budget || '',
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.project_stage || !form.project_type_1 || !form.project_type_2 || !form.status || form.capitalisation === '' || !form.budget_owner_2_name || !form.budget_owner_2_email) {
      return;
    }
    onSubmit({
      ...form,
      capitalisation: Number(form.capitalisation),
      total_fte_budget: form.total_fte_budget ? Number(form.total_fte_budget) : undefined,
      owner_name: form.budget_owner_1_name,
      owner_email: form.budget_owner_1_email,
    });
  };

  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Code + Name */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Code *</Label>
          <Input value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="e.g. CC-001" required />
        </div>
        <div className="space-y-1.5">
          <Label>Cost Centre Name *</Label>
          <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. North Sea Wind Farm" required />
        </div>
      </div>

      {initial && initial.project_stage && (
        <p className="text-xs text-muted-foreground -mb-2">
          Once a cost centre carries FTE or objectives its stage is fixed: create a new cost centre for the new stage and set this one to Completed.
        </p>
      )}

      {/* Stage + Legend */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Project Stage *</Label>
          <Select value={form.project_stage} onValueChange={(v) => set('project_stage', v)}>
            <SelectTrigger><SelectValue placeholder="Select stage..." /></SelectTrigger>
            <SelectContent>
              {ref.options('project_stage', initial?.project_stage).map(s => <SelectItem key={s.code} value={s.code}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Legend</Label>
          <Input value={form.legend} onChange={(e) => set('legend', e.target.value)} placeholder="e.g. Capex" />
        </div>
      </div>

      {/* Budget Owner 1 */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Budget Owner 1 *</p>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.budget_owner_1_name} onChange={(e) => set('budget_owner_1_name', e.target.value)} placeholder="Jane Smith" required />
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input type="email" value={form.budget_owner_1_email} onChange={(e) => set('budget_owner_1_email', e.target.value)} placeholder="jane@company.com" required />
          </div>
        </div>
      </div>

      {/* Budget Owner 2 */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Budget Owner 2 *</p>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={form.budget_owner_2_name} onChange={(e) => set('budget_owner_2_name', e.target.value)} placeholder="John Doe" required />
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input type="email" value={form.budget_owner_2_email} onChange={(e) => set('budget_owner_2_email', e.target.value)} placeholder="john@company.com" required />
          </div>
        </div>
      </div>

      {/* Project Type 1 + 2 */}
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Project Type 1 *</Label>
          <Select value={form.project_type_1} onValueChange={(v) => set('project_type_1', v)}>
            <SelectTrigger><SelectValue placeholder="Select type..." /></SelectTrigger>
            <SelectContent>
              {ref.options('project_type_1', initial?.project_type_1).map(o => <SelectItem key={o.code} value={o.code}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Project Type 2 *</Label>
          <Select value={form.project_type_2} onValueChange={(v) => set('project_type_2', v)}>
            <SelectTrigger><SelectValue placeholder="Select type..." /></SelectTrigger>
            <SelectContent>
              {ref.options('project_type_2', initial?.project_type_2).map(o => <SelectItem key={o.code} value={o.code}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Capitalisation + Status + FTE Budget */}
      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label>Capitalisation *</Label>
          <Select value={String(form.capitalisation)} onValueChange={(v) => set('capitalisation', Number(v))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Yes</SelectItem>
              <SelectItem value="0">No</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Status *</Label>
          <Select value={form.status} onValueChange={(v) => set('status', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="planned">Planned</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="on_hold">On Hold</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>FTE Budget</Label>
          <Input type="number" step="0.1" min="0" value={form.total_fte_budget} onChange={(e) => set('total_fte_budget', e.target.value)} placeholder="e.g. 5.0" />
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading ? 'Saving...' : (initial ? 'Update Cost Centre' : 'Create Cost Centre')}
      </Button>
    </form>
  );
}