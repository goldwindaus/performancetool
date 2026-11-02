import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useAuth } from '@/lib/AuthContext';
import { useTierLabels } from '@/hooks/useReferenceData';
import PageHeader from '@/components/shared/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { FolderKanban } from 'lucide-react';

const STATUS_LABELS = {
  pending_line_manager_review: 'With line manager',
  lm_adjustment_proposed: 'Line manager proposed a change',
  pending_budget_owner_2_review: 'Awaiting your review',
  bo2_adjustment_proposed: 'You proposed a change',
  pending_employee_acknowledgment: 'Approved, awaiting acknowledgment',
  approved: 'Agreed',
  rejected_by_line_manager: 'Rejected by line manager',
  rejected_by_budget_owner_2: 'Rejected by budget owner',
};
const yearlyAverage = a => ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4;

// Guide §13.3, FR-11: what a Budget Owner sees for their own cost centres, and nothing broader. The server's
// read scope decides what arrives; this page only arranges it by cost centre.
export default function BudgetOwnerPortal() {
  const { user } = useAuth();
  const tiers = useTierLabels();
  const [year, setYear] = useState(new Date().getFullYear());
  const me = user?.email;

  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });
  const { data: allocations = [] } = useQuery({ queryKey: ['allocations'], queryFn: () => apiClient.entities.FTEAllocation.list() });
  const { data: objectives = [] } = useQuery({ queryKey: ['objectives'], queryFn: () => apiClient.entities.Objective.list() });

  const mine = useMemo(() => projects
    .filter(p => p.budget_owner_1_email === me || p.budget_owner_2_email === me)
    .sort((a, b) => a.code.localeCompare(b.code)), [projects, me]);

  return (
    <div>
      <PageHeader title="Budget Owner Portal" description="Who is allocated to your cost centres, the objectives set against them, and how they are going">
        <Input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28" />
      </PageHeader>

      {mine.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">
          <FolderKanban className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
          You are not a Budget Owner of any cost centre.
        </CardContent></Card>
      ) : (
        <div className="space-y-6">
          {mine.map(cc => {
            const ccAllocs = allocations.filter(a => a.project_id === cc.id && a.year === year);
            const ccObjectives = objectives.filter(o => o.project_id === cc.id && o.year === year);
            return (
              <Card key={cc.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[10px]">{cc.code}</Badge> {cc.name}
                    <span className="ml-auto text-xs font-normal text-muted-foreground">
                      {ccAllocs.length} allocated · {ccAllocs.reduce((s, a) => s + yearlyAverage(a), 0).toFixed(2)} FTE forecast
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Forecast FTE</p>
                    {ccAllocs.length === 0 ? <p className="text-xs text-muted-foreground">No one is forecast to this cost centre in {year}.</p> : (
                      <table className="w-full text-xs">
                        <thead><tr className="text-muted-foreground"><th className="text-left font-medium">Employee</th>{['Q1', 'Q2', 'Q3', 'Q4'].map(q => <th key={q} className="text-right font-medium w-14">{q}</th>)}<th className="text-right font-medium w-16">Year</th></tr></thead>
                        <tbody>
                          {ccAllocs.map(a => (
                            <tr key={a.id} className="border-t border-border/50">
                              <td className="py-1">{a.employee_name}</td>
                              {['q1_fte', 'q2_fte', 'q3_fte', 'q4_fte'].map(q => <td key={q} className="text-right">{(a[q] || 0).toFixed(2)}</td>)}
                              <td className="text-right font-semibold">{yearlyAverage(a).toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Objectives on this cost centre</p>
                    {ccObjectives.length === 0 ? <p className="text-xs text-muted-foreground">No objectives yet.</p> : (
                      <div className="space-y-2">
                        {ccObjectives.map(o => (
                          <div key={o.id} className="rounded-lg border p-3 text-xs space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm">{o.title}</span>
                              <Badge variant="secondary" className="text-[10px]">{o.weighting}%</Badge>
                              <span className="text-muted-foreground">{o.employee_name}</span>
                              <Badge variant="outline" className="text-[10px] ml-auto">{STATUS_LABELS[o.approval_status] || o.approval_status}</Badge>
                            </div>
                            {o.kpi_target && <p><span className="text-muted-foreground">KPI:</span> {o.kpi_target}</p>}
                            <div className="grid md:grid-cols-3 gap-2">
                              <p><span className="text-muted-foreground">{tiers.ME}:</span> {o.eval_meeting_expectations || '—'}</p>
                              <p><span className="text-muted-foreground">{tiers.EE}:</span> {o.eval_exceeds_expectations || '—'}</p>
                              <p><span className="text-muted-foreground">{tiers.OS}:</span> {o.eval_outstanding || '—'}</p>
                            </div>
                            {(o.lm_feedback_history.length > 0 || o.bo2_feedback_history.length > 0) && (
                              <div className="border-t pt-1.5 space-y-0.5">
                                {[...o.lm_feedback_history.map(f => ({ ...f, who: 'LM' })), ...o.bo2_feedback_history.map(f => ({ ...f, who: 'BO' }))]
                                  .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
                                  .map(f => <p key={f.id}><span className="text-muted-foreground">{f.date.slice(0, 10)} · {f.who} · {f.author_name}:</span> {f.text}</p>)}
                              </div>
                            )}
                            {(o.lm_performance_score || o.bo2_performance_score) && (
                              <p className="border-t pt-1.5">
                                <span className="text-muted-foreground">Grades:</span> LM {o.lm_performance_score || '—'} · BO {o.bo2_performance_score || '—'}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
