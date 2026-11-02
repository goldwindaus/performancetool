import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useReferenceData } from '@/hooks/useReferenceData';

// Departments come from the department list and functions from the reference data (guide §10.5, §10.9).
export default function EmployeeForm({ initial, onSubmit, isLoading }) {
  const ref = useReferenceData();
  const [form, setForm] = useState({
    oa_number: initial?.oa_number || '',
    full_name: initial?.full_name || '',
    email: initial?.email || '',
    position: initial?.position || '',
    department: initial?.department || 'development',
    line_manager_name: initial?.line_manager_name || '',
    line_manager_email: initial?.line_manager_email || '',
    total_fte: initial?.total_fte ?? 1.0,
    function: initial?.function || initial?.fte_function || '',
    status: initial?.status || 'active',
    year: initial?.year || new Date().getFullYear(),
  });

  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.line_manager_email || !form.line_manager_name || !form.department || !form['function'] || !form.status) {
      return;
    }
    onSubmit({ ...form, total_fte: Number(form.total_fte), year: Number(form.year) });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>OA Number *</Label>
          <Input value={form.oa_number} onChange={(e) => set('oa_number', e.target.value)} placeholder="e.g. OA-001" required />
        </div>
        <div className="space-y-1.5">
          <Label>Full Name *</Label>
          <Input value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="John Smith" required />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Email *</Label>
          <Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="john@company.com" required />
        </div>
        <div className="space-y-1.5">
          <Label>Position *</Label>
          <Input value={form.position} onChange={(e) => set('position', e.target.value)} placeholder="e.g. Site Construction Manager" required />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Department *</Label>
          <Select value={form.department} onValueChange={(v) => set('department', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {ref.options('department', initial?.department).map(d => <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Function *</Label>
          <Select value={form['function']} onValueChange={(v) => set('function', v)}>
            <SelectTrigger><SelectValue placeholder="Select function..." /></SelectTrigger>
            <SelectContent>
              {ref.options('fte_function', initial?.function).map(f => <SelectItem key={f.code} value={f.code}>{f.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Total FTE *</Label>
          <Input type="number" step="0.1" min="0" max="2" value={form.total_fte} onChange={(e) => set('total_fte', e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>Status *</Label>
          <Select value={form.status} onValueChange={(v) => set('status', v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="on_leave">On Leave</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Line Manager *</Label>
          <Input value={form.line_manager_name} onChange={(e) => set('line_manager_name', e.target.value)} placeholder="Manager name" required />
        </div>
        <div className="space-y-1.5">
          <Label>Manager Email *</Label>
          <Input type="email" value={form.line_manager_email} onChange={(e) => set('line_manager_email', e.target.value)} placeholder="manager@company.com" required />
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading ? 'Saving...' : (initial ? 'Update Employee' : 'Add Employee')}
      </Button>
    </form>
  );
}