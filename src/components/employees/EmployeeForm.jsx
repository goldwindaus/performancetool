import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const functions = [
  { value: 'technical', label: 'Technical' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'project_management', label: 'Project Management' },
  { value: 'finance', label: 'Finance' },
  { value: 'legal', label: 'Legal' },
  { value: 'hse', label: 'HSE' },
  { value: 'hr', label: 'HR' },
  { value: 'it', label: 'IT' },
  { value: 'executive', label: 'Executive' },
  { value: 'operations', label: 'Operations' },
  { value: 'engineering', label: 'Engineering' },
  { value: 'procurement', label: 'Procurement' },
];

const departments = [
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

export default function EmployeeForm({ initial, onSubmit, isLoading }) {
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
              {departments.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Function *</Label>
          <Select value={form['function']} onValueChange={(v) => set('function', v)}>
            <SelectTrigger><SelectValue placeholder="Select function..." /></SelectTrigger>
            <SelectContent>
              {functions.map(f => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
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