import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { useSmartFieldFeedback } from '@/hooks/useSmartFieldFeedback';
import { findActiveLineManager } from '@/utils/approvalHelpers';
import SmartFieldFeedback from '@/components/plans/SmartFieldFeedback';

export default function ObjectiveForm({ planId, employeeId, employeeName, employee, employees = [], projects, allocations, existingObjectives, initial, year, onClose }) {
  const [form, setForm] = useState({
    project_id: initial?.project_id || '',
    title: initial?.title || '',
    description: initial?.description || '',
    weighting: initial?.weighting || '',
    kpi_target: initial?.kpi_target || '',
    specific: initial?.specific || '',
    measurable: initial?.measurable || '',
    achievable: initial?.achievable || '',
    relevant: initial?.relevant || '',
    time_bound: initial?.time_bound || '',
    eval_meeting_expectations: initial?.eval_meeting_expectations || '',
    eval_exceeds_expectations: initial?.eval_exceeds_expectations || '',
    eval_outstanding: initial?.eval_outstanding || '',
  });

  const queryClient = useQueryClient();
  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  const meetingFeedback = useSmartFieldFeedback(form.eval_meeting_expectations, 'meeting_expectations');
  const exceedsFeedback = useSmartFieldFeedback(form.eval_exceeds_expectations, 'exceeds_expectations');
  const outstandingFeedback = useSmartFieldFeedback(form.eval_outstanding, 'outstanding');

  const selectedProject = projects.find(p => p.id === form.project_id);

  // Recompute FTE % from quarterly values (consistent with FTEAllocation page)
  const getYearlyAvg = (a) => {
    if (a.q1_fte != null || a.q2_fte != null || a.q3_fte != null || a.q4_fte != null) {
      return ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4;
    }
    return a.yearly_average_fte || a.fte_value || 0;
  };

  // Show allocation info for selected project
  const allocation = allocations.find(a => a.project_id === form.project_id);
  const totalEmpFte = 1; // employees are normalised to 1.0 FTE
  const projectFtePct = allocation ? Math.round((getYearlyAvg(allocation) / totalEmpFte) * 100) : 100;

  // Weighting already used on THIS project by other objectives (excluding current if editing)
  const usedOnProject = existingObjectives
    .filter(o => o.project_id === form.project_id && (initial ? o.id !== initial.id : true))
    .reduce((s, o) => s + (o.weighting || 0), 0);
  const projectMaxWeighting = projectFtePct - usedOnProject;

  // Overall remaining weighting across all projects
  const usedWeighting = existingObjectives
    .filter(o => initial ? o.id !== initial.id : true)
    .reduce((s, o) => s + (o.weighting || 0), 0);
  const maxWeighting = Math.min(100 - usedWeighting, projectMaxWeighting);

  const currentWeighting = Number(form.weighting) || 0;
  const exceedsProjectFte = form.project_id && currentWeighting > projectMaxWeighting;

  const createMutation = useMutation({
    mutationFn: (data) => initial
      ? apiClient.entities.Objective.update(initial.id, data)
      : apiClient.entities.Objective.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['objectives', planId] });
      toast.success(initial ? 'Objective updated' : 'Objective added');
      onClose();
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    const weighting = Number(form.weighting);

    if (!form.project_id) {
      toast.error('Please select a project');
      return;
    }
    if (weighting > projectMaxWeighting) {
      toast.error(`Weighting cannot exceed the project's FTE allocation of ${projectFtePct}% (max ${projectMaxWeighting}% remaining)`);
      return;
    }
    if (weighting > 100 - usedWeighting) {
      toast.error(`Maximum total remaining weighting is ${100 - usedWeighting}%`);
      return;
    }

    // Find active line manager (recursive)
    const activeLM = findActiveLineManager(employees, employee?.email || '');

    createMutation.mutate({
      plan_id: planId,
      employee_id: employeeId,
      employee_name: employeeName,
      project_id: form.project_id,
      project_code: selectedProject?.code,
      project_name: selectedProject?.name,
      title: form.title,
      description: form.description,
      weighting,
      kpi_target: form.kpi_target,
      specific: form.specific,
      measurable: form.measurable,
      achievable: form.achievable,
      relevant: form.relevant,
      time_bound: form.time_bound,
      eval_meeting_expectations: form.eval_meeting_expectations,
      eval_exceeds_expectations: form.eval_exceeds_expectations,
      eval_outstanding: form.eval_outstanding,
      approval_status: 'pending_line_manager_review',
      line_manager_email: activeLM?.email || employee?.line_manager_email,
      line_manager_name: activeLM?.full_name || employee?.line_manager_name,
      budget_owner_2_email: selectedProject?.budget_owner_2_email,
      budget_owner_2_name: selectedProject?.budget_owner_2_name,
      approver_email: selectedProject?.owner_email || selectedProject?.budget_owner_1_email,
      approver_name: selectedProject?.owner_name || selectedProject?.budget_owner_1_name,
      year,
    });
  };

  // Filter projects to those the employee is allocated to
  const allocatedProjectIds = new Set(allocations.map(a => a.project_id));
  const availableProjects = projects.filter(p => allocatedProjectIds.has(p.id));

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label>Project / Cost Code *</Label>
        <Select value={form.project_id} onValueChange={(v) => set('project_id', v)}>
          <SelectTrigger><SelectValue placeholder="Select the project this objective supports" /></SelectTrigger>
          <SelectContent>
            {availableProjects.map(p => (
              <SelectItem key={p.id} value={p.id}>{p.code} — {p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {allocation && (
          <p className="text-xs text-muted-foreground">
            FTE allocation: <strong>{projectFtePct}%</strong> · Remaining weighting for this project: <strong className={projectMaxWeighting <= 0 ? 'text-destructive' : ''}>{projectMaxWeighting}%</strong>
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Objective Title *</Label>
          <Input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Clear, concise title" required />
        </div>
        <div className="space-y-1.5">
          <Label>Weighting (%) * <span className="text-muted-foreground font-normal">(max {maxWeighting}%)</span></Label>
          <Input type="number" min="1" max={maxWeighting} value={form.weighting} onChange={(e) => set('weighting', e.target.value)} placeholder="e.g. 25" required className={exceedsProjectFte ? 'border-destructive focus-visible:ring-destructive' : ''} />
          {exceedsProjectFte && (
            <p className="text-xs text-destructive font-medium">Exceeds this project's FTE allocation ({projectFtePct}% max, {projectMaxWeighting}% remaining)</p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Description</Label>
        <Textarea value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Detailed description of the objective..." rows={2} />
      </div>

      <div className="space-y-1.5">
        <Label>KPI Target *</Label>
        <Input value={form.kpi_target} onChange={(e) => set('kpi_target', e.target.value)} placeholder="e.g. Complete commissioning by Q3 2026" required />
      </div>

      {/* Evaluation Criteria */}
      <div className="border rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-semibold">Evaluation Criteria</span>
          <Badge variant="outline" className="text-[10px]">Performance Levels</Badge>
        </div>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs flex items-center gap-2">
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-700">Meeting Expectations</span>
              What does meeting expectations look like?
            </Label>
            <Textarea value={form.eval_meeting_expectations} onChange={(e) => set('eval_meeting_expectations', e.target.value)} rows={2} placeholder="Describe the standard required to meet expectations..." />
            <SmartFieldFeedback feedback={meetingFeedback.feedback} loading={meetingFeedback.loading} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs flex items-center gap-2">
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-green-100 text-green-700">Exceeds Expectations</span>
              What does exceeding expectations look like?
            </Label>
            <Textarea value={form.eval_exceeds_expectations} onChange={(e) => set('eval_exceeds_expectations', e.target.value)} rows={2} placeholder="Describe what going above and beyond looks like..." />
            <SmartFieldFeedback feedback={exceedsFeedback.feedback} loading={exceedsFeedback.loading} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs flex items-center gap-2">
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-100 text-purple-700">Outstanding</span>
              What does outstanding performance look like?
            </Label>
            <Textarea value={form.eval_outstanding} onChange={(e) => set('eval_outstanding', e.target.value)} rows={2} placeholder="Describe truly exceptional delivery..." />
            <SmartFieldFeedback feedback={outstandingFeedback.feedback} loading={outstandingFeedback.loading} />
          </div>
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={createMutation.isPending || exceedsProjectFte}>
        {createMutation.isPending ? 'Saving...' : (initial ? 'Update Objective' : 'Add Objective')}
      </Button>
    </form>
  );
}