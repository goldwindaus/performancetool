import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { CheckCircle2, XCircle, MessageSquare, ThumbsUp, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import { useTierLabels } from '@/hooks/useReferenceData';

const STATUS_CONFIG = {
  pending_line_manager_review:     { label: 'Awaiting Line Manager',     color: 'bg-blue-100 text-blue-700' },
  pending_budget_owner_2_review:   { label: 'Awaiting Budget Owner',     color: 'bg-chart-3/15 text-chart-3' },
  lm_adjustment_proposed:          { label: 'LM Adjustment → BO Review', color: 'bg-orange-100 text-orange-700' },
  bo2_adjustment_proposed:         { label: 'BO Adjustment → LM Review', color: 'bg-orange-100 text-orange-700' },
  pending_employee_acknowledgment: { label: 'Pending Acknowledgment',     color: 'bg-yellow-100 text-yellow-700' },
  approved:                        { label: 'Approved',                   color: 'bg-accent/15 text-accent' },
  rejected_by_line_manager:        { label: 'Rejected by Line Manager',   color: 'bg-destructive/15 text-destructive' },
  rejected_by_budget_owner_2:      { label: 'Rejected by Budget Owner',   color: 'bg-destructive/15 text-destructive' },
  pending:                         { label: 'Pending',                    color: 'bg-muted text-muted-foreground' },
  adjustment_proposed:             { label: 'Adjustment Proposed',        color: 'bg-chart-3/15 text-chart-3' },
  adjustment_accepted:             { label: 'Adjustment Accepted',        color: 'bg-accent/15 text-accent' },
  rejected:                        { label: 'Rejected',                   color: 'bg-destructive/15 text-destructive' },
};

function AdjustmentForm({ objective, onSubmit, onCancel, isLoading }) {
  const tiers = useTierLabels();
  const [note, setNote] = useState('');
  const [title, setTitle] = useState(objective.title || '');
  const [kpi, setKpi] = useState(objective.kpi_target || '');
  const [weight, setWeight] = useState(objective.weighting || '');
  const [meeting, setMeeting] = useState(objective.eval_meeting_expectations || '');
  const [exceeds, setExceeds] = useState(objective.eval_exceeds_expectations || '');
  const [outstanding, setOutstanding] = useState(objective.eval_outstanding || '');

  const handleSubmit = () => {
    onSubmit({
      adjustment_note: note,
      adjusted_title: title !== objective.title ? title : undefined,
      adjusted_kpi_target: kpi !== objective.kpi_target ? kpi : undefined,
      adjusted_weighting: Number(weight) !== objective.weighting ? Number(weight) : undefined,
      adjusted_eval_meeting: meeting !== objective.eval_meeting_expectations ? meeting : undefined,
      adjusted_eval_exceeds: exceeds !== objective.eval_exceeds_expectations ? exceeds : undefined,
      adjusted_eval_outstanding: outstanding !== objective.eval_outstanding ? outstanding : undefined,
    });
  };

  return (
    <div className="space-y-3 pt-2 border-t">
      <p className="text-xs font-medium">Propose adjustments:</p>
      <div className="space-y-2">
        <div className="space-y-1">
          <Label className="text-xs">Title</Label>
          <Input value={title} onChange={e => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">KPI Target</Label>
          <Input value={kpi} onChange={e => setKpi(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Weighting (%)</Label>
          <Input type="number" value={weight} onChange={e => setWeight(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="space-y-1">
            <Label className="text-xs text-blue-700">{tiers.ME}</Label>
            <Textarea value={meeting} onChange={e => setMeeting(e.target.value)} rows={2} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-green-700">{tiers.EE}</Label>
            <Textarea value={exceeds} onChange={e => setExceeds(e.target.value)} rows={2} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-purple-700">{tiers.OS}</Label>
            <Textarea value={outstanding} onChange={e => setOutstanding(e.target.value)} rows={2} />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Note (required) *</Label>
          <Textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Explain the proposed changes..." rows={2} required />
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={handleSubmit} disabled={!note || isLoading} className="gap-1">
          <MessageSquare className="w-3.5 h-3.5" /> Send Proposal
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function AdjustmentDisplay({ objective }) {
  const tiers = useTierLabels();
  return (
    <div className="p-3 border border-chart-3/30 rounded-lg bg-chart-3/5 space-y-2">
      <p className="text-xs font-medium text-chart-3">
        Proposed Adjustment {objective.adjustment_by === 'line_manager' ? '(by Line Manager)' : '(by Budget Owner)'}:
      </p>
      {objective.adjustment_note && <p className="text-sm">{objective.adjustment_note}</p>}
      {objective.adjusted_title && <p className="text-xs"><strong>Title:</strong> {objective.adjusted_title}</p>}
      {objective.adjusted_kpi_target && <p className="text-xs"><strong>KPI:</strong> {objective.adjusted_kpi_target}</p>}
      {objective.adjusted_weighting != null && <p className="text-xs"><strong>Weighting:</strong> {objective.adjusted_weighting}%</p>}
      {(objective.adjusted_eval_meeting || objective.adjusted_eval_exceeds || objective.adjusted_eval_outstanding) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2">
          {objective.adjusted_eval_meeting && (
            <div className="p-2 rounded-lg bg-blue-50 border border-blue-100">
              <p className="text-[10px] font-semibold text-blue-700 uppercase mb-1">{tiers.ME}</p>
              <p className="text-xs text-blue-900">{objective.adjusted_eval_meeting}</p>
            </div>
          )}
          {objective.adjusted_eval_exceeds && (
            <div className="p-2 rounded-lg bg-green-50 border border-green-100">
              <p className="text-[10px] font-semibold text-green-700 uppercase mb-1">{tiers.EE}</p>
              <p className="text-xs text-green-900">{objective.adjusted_eval_exceeds}</p>
            </div>
          )}
          {objective.adjusted_eval_outstanding && (
            <div className="p-2 rounded-lg bg-purple-50 border border-purple-100">
              <p className="text-[10px] font-semibold text-purple-700 uppercase mb-1">{tiers.OS}</p>
              <p className="text-xs text-purple-900">{objective.adjusted_eval_outstanding}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ApprovalCard({ objective, project, viewerRole, viewerEmail, viewerEmployeeId }) {
  const tiers = useTierLabels();
  const [showAdjustForm, setShowAdjustForm] = useState(false);
  const queryClient = useQueryClient();

  const updateMutation = useMutation({
    mutationFn: (data) => apiClient.entities.Objective.update(objective.id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['objectives'] });
      queryClient.invalidateQueries({ queryKey: ['plans'] });
      setShowAdjustForm(false);
    },
    onError: (e) => toast.error(e.message),
  });

  const status = objective.approval_status;
  // Approval steps need the named relationship, and only once the plan is submitted (§12.5, decision 22).
  const inApproval = ['submitted', 'under_review'].includes(objective.plan_status);

  const lmEmailMatch = viewerEmail === objective.line_manager_email;
  const bo2EmailMatch = viewerEmail === objective.budget_owner_2_email || viewerEmail === objective.approver_email;
  const empMatch = viewerEmployeeId === objective.employee_id;

  const canLMAct = inApproval && viewerRole === 'line_manager' && lmEmailMatch &&
    ['pending_line_manager_review', 'bo2_adjustment_proposed'].includes(status);

  const canBO2Act = inApproval && viewerRole === 'budget_owner' && bo2EmailMatch &&
    ['pending_budget_owner_2_review', 'lm_adjustment_proposed'].includes(status);

  const canEmpAck = inApproval && viewerRole === 'employee' && empMatch &&
    status === 'pending_employee_acknowledgment';

  const sc = STATUS_CONFIG[status] || STATUS_CONFIG.pending;

  // Workflow stage indicator
  const stages = [
    { key: 'lm', label: 'Line Manager' },
    { key: 'bo2', label: 'Budget Owner' },
    { key: 'ack', label: 'Acknowledgment' },
    { key: 'done', label: 'Approved' },
  ];
  const stageIndex = {
    pending_line_manager_review: 0,
    lm_adjustment_proposed: 0,
    bo2_adjustment_proposed: 1,
    pending_budget_owner_2_review: 1,
    pending_employee_acknowledgment: 2,
    approved: 3,
    adjustment_accepted: 3,
    pending: 0,
    adjustment_proposed: 1,
    rejected_by_line_manager: 0,
    rejected_by_budget_owner_2: 1,
    rejected: 1,
  }[status] ?? 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <Badge variant="outline" className="text-[10px] font-mono">{objective.project_code}</Badge>
              <Badge className={`${sc.color} text-[10px]`}>{sc.label}</Badge>
              <Badge variant="secondary" className="text-[10px]">{objective.weighting}% weight</Badge>
            </div>
            <h3 className="font-semibold text-sm">{objective.title}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {objective.employee_name} · {objective.project_name}
            </p>
          </div>
        </div>

        {/* Workflow progress */}
        {!['rejected_by_line_manager', 'rejected_by_budget_owner_2', 'rejected'].includes(status) && (
          <div className="flex items-center gap-1 mt-2">
            {stages.map((s, i) => (
              <React.Fragment key={s.key}>
                <div className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                  i < stageIndex ? 'bg-accent/20 text-accent' :
                  i === stageIndex ? 'bg-primary text-primary-foreground' :
                  'bg-muted text-muted-foreground'
                }`}>{s.label}</div>
                {i < stages.length - 1 && <ArrowRight className="w-3 h-3 text-muted-foreground flex-shrink-0" />}
              </React.Fragment>
            ))}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {objective.description && <p className="text-sm text-muted-foreground">{objective.description}</p>}

        <div className="p-3 bg-muted/40 rounded-lg">
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">KPI Target</p>
          <p className="text-sm">{objective.kpi_target}</p>
        </div>

        {(objective.eval_meeting_expectations || objective.eval_exceeds_expectations || objective.eval_outstanding) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-100">
              <p className="text-[10px] font-semibold text-blue-700 uppercase tracking-wider mb-1">{tiers.ME}</p>
              <p className="text-xs text-blue-900">{objective.eval_meeting_expectations || '—'}</p>
            </div>
            <div className="p-3 rounded-lg bg-green-50 border border-green-100">
              <p className="text-[10px] font-semibold text-green-700 uppercase tracking-wider mb-1">{tiers.EE}</p>
              <p className="text-xs text-green-900">{objective.eval_exceeds_expectations || '—'}</p>
            </div>
            <div className="p-3 rounded-lg bg-purple-50 border border-purple-100">
              <p className="text-[10px] font-semibold text-purple-700 uppercase tracking-wider mb-1">{tiers.OS}</p>
              <p className="text-xs text-purple-900">{objective.eval_outstanding || '—'}</p>
            </div>
          </div>
        )}

        {/* Show existing adjustment proposals */}
        {['lm_adjustment_proposed', 'bo2_adjustment_proposed', 'adjustment_proposed'].includes(status) && objective.adjustment_note && (
          <AdjustmentDisplay objective={objective} />
        )}

        {/* Approver info */}
        {objective.line_manager_name && (
          <div className="text-xs text-muted-foreground flex gap-4">
            <span>Line Manager: <strong>{objective.line_manager_name}</strong></span>
            {objective.budget_owner_2_name && <span>Budget Owner: <strong>{objective.budget_owner_2_name}</strong></span>}
          </div>
        )}

        {/* === LINE MANAGER ACTIONS === */}
        {canLMAct && !showAdjustForm && (
          <div className="flex gap-2 pt-2 border-t flex-wrap">
            {status === 'pending_line_manager_review' && (
              <>
                <Button size="sm" onClick={() => { updateMutation.mutate({ approval_status: 'pending_budget_owner_2_review' }, { onSuccess: () => toast.success('Approved — forwarded to Budget Owner') }); }} className="gap-1 bg-accent hover:bg-accent/90" disabled={updateMutation.isPending}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAdjustForm(true)} className="gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> Propose Adjustment
                </Button>
                <Button size="sm" variant="outline" onClick={() => { updateMutation.mutate({ approval_status: 'rejected_by_line_manager' }, { onSuccess: () => toast.success('Objective rejected') }); }} className="gap-1 text-destructive hover:text-destructive" disabled={updateMutation.isPending}>
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </Button>
              </>
            )}
            {status === 'bo2_adjustment_proposed' && (
              <>
                <p className="text-xs text-muted-foreground w-full">Budget Owner proposed adjustments above. You can accept or counter-propose.</p>
                <Button size="sm" onClick={() => { updateMutation.mutate({ approval_status: 'pending_employee_acknowledgment' }, { onSuccess: () => toast.success('Adjustment accepted — forwarded to employee') }); }} className="gap-1 bg-accent hover:bg-accent/90" disabled={updateMutation.isPending}>
                  <ThumbsUp className="w-3.5 h-3.5" /> Accept & Forward to Employee
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAdjustForm(true)} className="gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> Counter-Propose to BO
                </Button>
              </>
            )}
          </div>
        )}

        {canLMAct && showAdjustForm && (
          <AdjustmentForm
            objective={objective}
            isLoading={updateMutation.isPending}
            onCancel={() => setShowAdjustForm(false)}
            onSubmit={(adjustData) => {
              updateMutation.mutate({ ...adjustData, approval_status: 'lm_adjustment_proposed', adjustment_by: 'line_manager' }, { onSuccess: () => toast.success('Adjustment proposed to Budget Owner') });
            }}
          />
        )}

        {/* === BUDGET OWNER 2 ACTIONS === */}
        {canBO2Act && !showAdjustForm && (
          <div className="flex gap-2 pt-2 border-t flex-wrap">
            {['pending_budget_owner_2_review', 'lm_adjustment_proposed', 'pending', 'adjustment_proposed'].includes(status) && (
              <>
                {status === 'lm_adjustment_proposed' && (
                  <p className="text-xs text-muted-foreground w-full">Line Manager proposed adjustments above.</p>
                )}
                <Button size="sm" onClick={() => { updateMutation.mutate({ approval_status: 'pending_employee_acknowledgment' }, { onSuccess: () => toast.success('Approved — forwarded to employee for acknowledgment') }); }} className="gap-1 bg-accent hover:bg-accent/90" disabled={updateMutation.isPending}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowAdjustForm(true)} className="gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> Propose Adjustment
                </Button>
                <Button size="sm" variant="outline" onClick={() => { updateMutation.mutate({ approval_status: status === 'pending' || status === 'adjustment_proposed' ? 'rejected' : 'rejected_by_budget_owner_2' }, { onSuccess: () => toast.success('Objective rejected') }); }} className="gap-1 text-destructive hover:text-destructive" disabled={updateMutation.isPending}>
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </Button>
              </>
            )}
          </div>
        )}

        {canBO2Act && showAdjustForm && (
          <AdjustmentForm
            objective={objective}
            isLoading={updateMutation.isPending}
            onCancel={() => setShowAdjustForm(false)}
            onSubmit={(adjustData) => {
              updateMutation.mutate({ ...adjustData, approval_status: 'bo2_adjustment_proposed', adjustment_by: 'budget_owner_2' }, { onSuccess: () => toast.success('Adjustment proposed — sent back to Line Manager') });
            }}
          />
        )}

        {/* === EMPLOYEE ACKNOWLEDGMENT === */}
        {canEmpAck && (
          <div className="pt-2 border-t space-y-2">
            <p className="text-xs text-muted-foreground">
              This objective has been approved{objective.adjustment_note ? ' with adjustments' : ''}. Please acknowledge to finalise.
            </p>
            {objective.adjustment_note && <AdjustmentDisplay objective={objective} />}
            <Button size="sm" onClick={() => { updateMutation.mutate({ approval_status: 'approved' }, { onSuccess: () => toast.success('Acknowledged — objective finalised') }); }} className="gap-1 bg-accent hover:bg-accent/90" disabled={updateMutation.isPending}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Acknowledge & Finalise
            </Button>
          </div>
        )}

        {/* Rejected state */}
        {['rejected', 'rejected_by_line_manager', 'rejected_by_budget_owner_2'].includes(status) && (
          <div className="pt-2 border-t">
            <p className="text-xs text-destructive font-medium">
              {status === 'rejected_by_line_manager' ? `Rejected by Line Manager (${objective.line_manager_name || 'LM'})` :
               status === 'rejected_by_budget_owner_2' ? `Rejected by Budget Owner (${objective.budget_owner_2_name || 'BO2'})` :
               'Rejected'}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}