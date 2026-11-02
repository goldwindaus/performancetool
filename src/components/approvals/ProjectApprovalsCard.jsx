import React, { useState, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardHeader, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CheckCircle2, Edit2 } from 'lucide-react';
import { toast } from 'sonner';

const MONTH_LABELS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

function statusColor(status) {
  if (status === 'approved' || status === 'adjusted') return 'text-green-600 font-bold';
  if (status === 'submitted') return 'text-orange-500 font-bold';
  return 'text-muted-foreground';
}

export default function ProjectApprovalsCard({ projectCode, projectName, actuals, currentUserEmail, canDecide = true }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  // draftValues: { [actualId]: { fte, note } }
  const [draftValues, setDraftValues] = useState({});

  // Group actuals by employee, build month map
  const employees = useMemo(() => {
    const byEmp = {};
    actuals.forEach(a => {
      if (!byEmp[a.employee_id]) {
        byEmp[a.employee_id] = { id: a.employee_id, name: a.employee_name, oa: a.employee_oa, months: {} };
      }
      byEmp[a.employee_id].months[a.month] = a;
    });
    return Object.values(byEmp);
  }, [actuals]);

  // §11.2: only the rows the viewer approves as Department Head; the administrator and Budget Owner see only.
  const submittedActuals = useMemo(() =>
    actuals.filter(a => canDecide && a.status === 'submitted' && !!currentUserEmail && a.approver_email === currentUserEmail && a.employee_email !== currentUserEmail),
    [actuals, currentUserEmail, canDecide]
  );
  // The month under review is the latest one with something to decide.
  const prevMonth = submittedActuals.reduce((m, a) => Math.max(m, a.month), 0);

  const canApproveAny = submittedActuals.length > 0;

  const startEditing = () => {
    const init = {};
    submittedActuals.forEach(a => {
      init[a.id] = { fte: a.actual_fte ?? a.forecast_fte ?? 0, note: '' };
    });
    setDraftValues(init);
    setEditing(true);
  };

  const cancelEditing = () => { setEditing(false); setDraftValues({}); };

  const approveMutation = useMutation({
    mutationFn: async (entries) => {
      await Promise.all(entries.map(({ id, adjFte, adjNote, origFte }) => {
        const isChanged = adjFte !== null && Math.abs(adjFte - origFte) > 0.001;
        if (isChanged) {
          return apiClient.entities.FTEActual.update(id, { adjusted_fte: adjFte, adjustment_note: adjNote || null, status: 'approved' });
        }
        return apiClient.entities.FTEActual.update(id, { status: 'approved' });
      }));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fte-actuals'] });
      setEditing(false);
      setDraftValues({});
      toast.success('All approved');
    },
    onError: (e) => toast.error(e.message),
  });

  const handleApproveAll = () => {
    const entries = submittedActuals.map(a => {
      const draft = draftValues[a.id];
      const adjFte = draft ? parseFloat(draft.fte) : null;
      return { id: a.id, adjFte, adjNote: draft?.note || null, origFte: a.actual_fte };
    });
    approveMutation.mutate(entries);
  };

  const handleApproveOne = (actual) => {
    approveMutation.mutate([{ id: actual.id, adjFte: null, adjNote: null, origFte: actual.actual_fte }]);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[10px] font-mono">{projectCode}</Badge>
            <span className="font-semibold text-sm">{projectName}</span>
            {submittedActuals.length > 0 && (
              <Badge variant="secondary" className="text-[10px]">{submittedActuals.length} pending</Badge>
            )}
          </div>
          {canApproveAny && !editing && (
            <Button size="sm" onClick={startEditing} className="gap-1 flex-shrink-0">
              <Edit2 className="w-3.5 h-3.5" /> Edit & Approve All
            </Button>
          )}
          {editing && (
            <div className="flex gap-2 flex-shrink-0">
              <Button size="sm" variant="outline" onClick={cancelEditing}>Cancel</Button>
              <Button size="sm" onClick={handleApproveAll} disabled={approveMutation.isPending} className="gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve All
              </Button>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="pt-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="text-left font-medium text-muted-foreground pb-2 pr-4 min-w-[160px]">Employee</th>
                {MONTH_LABELS.map((m, i) => (
                  <th key={m} className={`text-center font-medium pb-2 min-w-[42px] px-1 ${editing && i + 1 === prevMonth ? 'text-primary' : 'text-muted-foreground'}`}>{m}</th>
                ))}
                <th className="text-center font-medium text-muted-foreground pb-2 min-w-[50px] px-1">AVE</th>
                {!editing && <th className="text-center font-medium text-muted-foreground pb-2 min-w-[80px] px-1">Action</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map(emp => {
                const prevActual = emp.months[prevMonth];
                const isSubmitted = prevActual?.status === 'submitted' && submittedActuals.some(a => a.id === prevActual.id);
                const isApproved = prevActual?.status === 'approved' || prevActual?.status === 'adjusted';

                return (
                  <tr key={emp.id} className="border-t border-border/50">
                    <td className="py-2 pr-4">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary flex-shrink-0">
                          {emp.name?.charAt(0)}
                        </div>
                        <div>
                          <p className="font-medium">{emp.name}</p>
                          <p className="text-[10px] text-muted-foreground">{emp.oa}</p>
                        </div>
                      </div>
                    </td>
                    {MONTH_LABELS.map((_, i) => {
                      const month = i + 1;
                      const actual = emp.months[month];
                      const val = actual?.adjusted_fte ?? actual?.actual_fte ?? actual?.forecast_fte ?? 0;
                      const isEditableMonth = editing && month === prevMonth && actual?.status === 'submitted' && draftValues[actual?.id] !== undefined;

                      if (isEditableMonth) {
                        return (
                          <td key={month} className="text-center py-1 px-1">
                            <Input
                              type="number" step="0.01" min="0" max="2"
                              value={draftValues[actual.id].fte}
                              onChange={e => setDraftValues(prev => ({ ...prev, [actual.id]: { ...prev[actual.id], fte: e.target.value } }))}
                              className="h-7 w-16 text-xs text-center px-1"
                            />
                          </td>
                        );
                      }

                      return (
                        <td key={month} className="text-center py-2 px-1">
                          <span className={`text-xs ${statusColor(actual?.status)}`}>
                            {val > 0 ? val.toFixed(2) : '—'}
                          </span>
                        </td>
                      );
                    })}
                    {/* AVE */}
                    {(() => {
                      let sum = 0;
                      for (let m = 1; m <= 12; m++) {
                        const a = emp.months[m];
                        sum += a?.adjusted_fte ?? a?.actual_fte ?? a?.forecast_fte ?? 0;
                      }
                      return (
                        <td className="text-center py-2 px-1">
                          <span className="text-xs font-semibold text-primary">{(sum / 12) > 0 ? (sum / 12).toFixed(2) : '—'}</span>
                        </td>
                      );
                    })()}
                    {/* Single-approve action column (non-editing mode) */}
                    {!editing && (
                      <td className="text-center py-2 px-1">
                        {isSubmitted && (
                          <Button size="sm" variant="outline" onClick={() => handleApproveOne(prevActual)} disabled={approveMutation.isPending} className="h-6 text-[10px] px-2 gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </Button>
                        )}
                        {isApproved && <span className="text-green-600 text-[10px] font-semibold">Approved</span>}
                        {!isSubmitted && !isApproved && prevActual && <span className="text-[10px] text-muted-foreground capitalize">{prevActual.status}</span>}
                      </td>
                    )}
                  </tr>
                );
              })}

              {/* Total row */}
              <tr className="border-t-2 border-border bg-muted/30">
                <td className="py-1.5 pr-4 font-semibold text-muted-foreground text-[10px] uppercase tracking-wide">Total</td>
                {MONTH_LABELS.map((_, i) => {
                  const month = i + 1;
                  let total = 0;
                  employees.forEach(emp => {
                    const a = emp.months[month];
                    if (editing && month === prevMonth && a?.status === 'submitted' && draftValues[a?.id] !== undefined) {
                      total += parseFloat(draftValues[a.id].fte) || 0;
                    } else {
                      total += a?.adjusted_fte ?? a?.actual_fte ?? a?.forecast_fte ?? 0;
                    }
                  });
                  return (
                    <td key={month} className="text-center py-1.5 px-1">
                      <span className="text-xs font-semibold">{total > 0 ? total.toFixed(2) : '—'}</span>
                    </td>
                  );
                })}
                <td />
                {!editing && <td />}
              </tr>
            </tbody>
          </table>
        </div>

        <div className="flex gap-4 mt-3 pt-2 border-t border-border/50 text-[10px] text-muted-foreground flex-wrap items-center">
          <span className="text-foreground">■ Forecast/Draft</span>
          <span className="text-orange-500">■ Submitted</span>
          <span className="text-green-600">■ Approved</span>
        </div>
      </CardContent>
    </Card>
  );
}