import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { CheckCircle2, XCircle, AlertCircle, Clock, Edit2, Send } from 'lucide-react';

const STATUS_CONFIG = {
  draft:     { label: 'Draft',     color: 'secondary', icon: Edit2 },
  submitted: { label: 'Submitted', color: 'outline',   icon: Clock },
  approved:  { label: 'Approved',  color: 'default',   icon: CheckCircle2 },
  rejected:  { label: 'Rejected',  color: 'destructive', icon: XCircle },
  adjusted:  { label: 'Adjusted',  color: 'outline',   icon: AlertCircle },
};

export default function ActualCard({ actual, currentUserEmail, isAdmin, canDecide = true }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [actualFte, setActualFte] = useState(actual.actual_fte ?? actual.forecast_fte ?? 0);
  const [notes, setNotes] = useState(actual.notes || '');
  const [adjFte, setAdjFte] = useState(actual.actual_fte ?? actual.forecast_fte ?? 0);
  const [adjNote, setAdjNote] = useState('');
  const [showAdjForm, setShowAdjForm] = useState(false);

  const isLocked = actual.status === 'approved';
  // §11.2: the employee's Department Head decides; the Budget Owner and the administrator only see.
  const isApprover = canDecide && !!currentUserEmail && currentUserEmail === actual.approver_email && currentUserEmail !== actual.employee_email;
  const isEmployee = currentUserEmail === actual.employee_email || isAdmin;
  const canEdit = !isLocked && actual.status === 'draft' && isEmployee;
  const canSubmit = !isLocked && actual.status === 'draft' && isEmployee;
  const canApprove = actual.status === 'submitted' && isApprover;

  const update = useMutation({
    mutationFn: (data) => apiClient.entities.FTEActual.update(actual.id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['fte-actuals'] }); setEditing(false); setShowAdjForm(false); },
    onError: (e) => toast.error(e.message),
  });

  const handleSave = () => {
    const val = parseFloat(actualFte);
    if (isNaN(val) || val < 0 || val > 1) { toast.error('Actual FTE must be between 0 and 1'); return; }
    update.mutate({ actual_fte: val, notes }, { onSuccess: () => toast.success('Saved') });
  };

  // Decision 32: submitting sends the employee's whole month, which must total contracted FTE.
  const submitMonth = useMutation({
    mutationFn: (val) => apiClient.fte.submitMonth(actual.employee_id, actual.year, actual.month, [{ project_id: actual.project_id, actual_fte: val, notes }]),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['fte-actuals'] }); setEditing(false); toast.success('Month submitted for approval'); },
    onError: (e) => toast.error(e.message),
  });
  const handleSubmit = () => {
    const val = parseFloat(actualFte);
    if (isNaN(val) || val < 0 || val > 2) { toast.error('Actual FTE must be between 0 and 2'); return; }
    submitMonth.mutate(val);
  };

  const handleApprove = () => { update.mutate({ status: 'approved' }, { onSuccess: () => toast.success('Approved') }); };
  const handleReject = () => { update.mutate({ status: 'rejected', adjustment_note: adjNote }, { onSuccess: () => toast.success('Rejected') }); setShowAdjForm(false); };
  const handleAdjust = () => {
    const val = parseFloat(adjFte);
    if (isNaN(val) || val < 0 || val > 1) { toast.error('FTE must be between 0 and 1'); return; }
    update.mutate({ adjusted_fte: val, adjustment_note: adjNote, status: 'approved' }, { onSuccess: () => toast.success('Adjusted and approved') });
  };

  const cfg = STATUS_CONFIG[actual.status] || STATUS_CONFIG.draft;
  const Icon = cfg.icon;
  const finalFte = actual.status === 'approved' && actual.adjusted_fte != null ? actual.adjusted_fte : actual.actual_fte;

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          {/* Project info */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <Badge variant="outline" className="text-[10px] font-mono">{actual.project_code}</Badge>
              <span className="text-sm font-medium truncate">{actual.project_name}</span>
              <Badge variant={cfg.color} className="text-[10px] flex items-center gap-1 flex-shrink-0">
                <Icon className="w-2.5 h-2.5" /> {cfg.label}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{actual.employee_name} · {actual.employee_oa}</p>
            {actual.notes && <p className="text-xs text-muted-foreground mt-1 italic">"{actual.notes}"</p>}
            {actual.adjustment_note && (
              <p className="text-xs text-amber-600 mt-1">BO2 note: {actual.adjustment_note}</p>
            )}
          </div>

          {/* FTE numbers */}
          <div className="flex items-center gap-4 flex-shrink-0 text-right">
            <div>
              <p className="text-[10px] text-muted-foreground">Forecast</p>
              <p className="text-sm font-medium">{(actual.forecast_fte || 0).toFixed(2)}</p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Actual</p>
              <p className={`text-sm font-bold ${isLocked ? 'text-accent' : 'text-primary'}`}>
                {finalFte != null ? finalFte.toFixed(2) : '—'}
              </p>
            </div>
            {actual.adjusted_fte != null && actual.status === 'approved' && (
              <div>
                <p className="text-[10px] text-amber-600">Adjusted</p>
                <p className="text-sm font-bold text-amber-600">{actual.adjusted_fte.toFixed(2)}</p>
              </div>
            )}
          </div>
        </div>

        {/* Employee edit form */}
        {canEdit && editing && (
          <div className="mt-3 pt-3 border-t space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Actual FTE (0–1)</Label>
                <Input type="number" step="0.01" min="0" max="1" value={actualFte}
                  onChange={e => setActualFte(e.target.value)} className="h-8 text-sm" />
              </div>
              <div>
                <Label className="text-xs">Notes (optional)</Label>
                <Input value={notes} onChange={e => setNotes(e.target.value)} className="h-8 text-sm" placeholder="Any comments..." />
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
              <Button size="sm" variant="outline" onClick={handleSave} disabled={update.isPending}>Save Draft</Button>
              <Button size="sm" onClick={handleSubmit} disabled={update.isPending} className="gap-1">
                <Send className="w-3 h-3" /> Submit
              </Button>
            </div>
          </div>
        )}

        {/* BO2 adjustment form */}
        {canApprove && showAdjForm && (
          <div className="mt-3 pt-3 border-t space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Adjusted FTE (0–1)</Label>
                <Input type="number" step="0.01" min="0" max="1" value={adjFte}
                  onChange={e => setAdjFte(e.target.value)} className="h-8 text-sm" />
              </div>
              <div>
                <Label className="text-xs">Note</Label>
                <Input value={adjNote} onChange={e => setAdjNote(e.target.value)} className="h-8 text-sm" placeholder="Reason for adjustment..." />
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" onClick={() => setShowAdjForm(false)}>Cancel</Button>
              <Button size="sm" variant="destructive" onClick={handleReject} disabled={update.isPending}>Reject</Button>
              <Button size="sm" onClick={handleAdjust} disabled={update.isPending}>Adjust & Approve</Button>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex gap-2 mt-3 justify-end">
          {canEdit && !editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)} className="gap-1">
              <Edit2 className="w-3 h-3" /> Edit
            </Button>
          )}
          {canEdit && !editing && (
            <Button size="sm" onClick={handleSubmit} disabled={update.isPending} className="gap-1">
              <Send className="w-3 h-3" /> Submit
            </Button>
          )}
          {canApprove && !showAdjForm && (
            <>
              <Button size="sm" variant="outline" onClick={() => setShowAdjForm(true)} className="gap-1">
                <AlertCircle className="w-3 h-3" /> Adjust / Reject
              </Button>
              <Button size="sm" onClick={handleApprove} disabled={update.isPending} className="gap-1">
                <CheckCircle2 className="w-3 h-3" /> Approve
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}