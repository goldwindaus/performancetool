import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Pencil, Trash2, CheckCircle2, Clock, AlertCircle, MessageSquare, ChevronDown, ChevronUp, Save, User, Briefcase, History } from 'lucide-react';
import { toast } from 'sonner';

const approvalConfig = {
  pending:                         { label: 'Pending',                    color: 'bg-muted text-muted-foreground',           icon: Clock },
  pending_line_manager_review:     { label: 'Awaiting Line Manager',     color: 'bg-blue-100 text-blue-700',               icon: Clock },
  pending_budget_owner_2_review:   { label: 'Awaiting Budget Owner',     color: 'bg-chart-3/15 text-chart-3',              icon: Clock },
  lm_adjustment_proposed:          { label: 'LM Adjustment Proposed',    color: 'bg-orange-100 text-orange-700',           icon: MessageSquare },
  bo2_adjustment_proposed:         { label: 'BO Adjustment Proposed',    color: 'bg-orange-100 text-orange-700',           icon: MessageSquare },
  pending_employee_acknowledgment: { label: 'Pending Acknowledgment',    color: 'bg-yellow-100 text-yellow-700',           icon: Clock },
  approved:                        { label: 'Approved',                  color: 'bg-accent/15 text-accent',                icon: CheckCircle2 },
  adjustment_proposed:             { label: 'Adjustment Proposed',       color: 'bg-chart-3/15 text-chart-3',              icon: MessageSquare },
  adjustment_accepted:             { label: 'Accepted Adjustment',       color: 'bg-accent/15 text-accent',                icon: CheckCircle2 },
  rejected:                        { label: 'Rejected',                  color: 'bg-destructive/15 text-destructive',      icon: AlertCircle },
  rejected_by_line_manager:        { label: 'Rejected by LM',            color: 'bg-destructive/15 text-destructive',      icon: AlertCircle },
  rejected_by_budget_owner_2:      { label: 'Rejected by Budget Owner',  color: 'bg-destructive/15 text-destructive',      icon: AlertCircle },
};

const SCORE_OPTIONS = ['Outstanding', 'Exceeds Expectations', 'Meeting Expectations', 'Needs Improvement', 'Unsatisfactory'];

function FeedbackHistory({ entries, accentColor, expanded, onToggle, canDelete, onDelete }) {
  if (!entries || entries.length === 0) {
    return <p className="text-xs text-muted-foreground italic">No feedback yet</p>;
  }
  const sorted = [...entries].sort((a, b) => new Date(b.date) - new Date(a.date));
  const toShow = expanded ? sorted : [sorted[0]];
  return (
    <div className="space-y-2">
      {toShow.map((entry, i) => (
        <div key={i} className={`rounded-lg border p-3 ${accentColor} relative group`}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[10px] text-muted-foreground mb-1">{new Date(entry.date).toLocaleString()}</p>
            {canDelete && (
              <button
                onClick={() => onDelete(entry.date)}
                className="text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                title="Delete this entry"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          <p className="text-sm text-foreground">{entry.text}</p>
        </div>
      ))}
      {entries.length > 1 && (
        <button onClick={onToggle} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
          <History className="w-3 h-3" />
          {expanded ? 'Show less' : `Show ${entries.length - 1} older entr${entries.length - 1 === 1 ? 'y' : 'ies'}`}
        </button>
      )}
    </div>
  );
}

export default function ObjectiveCard({ objective, onEdit, onDelete, editable, viewerEmail, isAdmin, isLM, isBO2 }) {
  const qc = useQueryClient();
  const ac = approvalConfig[objective.approval_status] || approvalConfig.pending;
  const ApprovalIcon = ac.icon;

  const [expanded, setExpanded] = useState(false);
  const [lmFeedback, setLmFeedback] = useState('');
  const [bo2Feedback, setBo2Feedback] = useState('');
  const [lmEditing, setLmEditing] = useState(false);
  const [bo2Editing, setBo2Editing] = useState(false);
  const [lmScore, setLmScore] = useState(objective.lm_performance_score || '');
  const [bo2Score, setBo2Score] = useState(objective.bo2_performance_score || '');
  const [lmScoreSubmitted, setLmScoreSubmitted] = useState(!!objective.lm_performance_score);
  const [bo2ScoreSubmitted, setBo2ScoreSubmitted] = useState(!!objective.bo2_performance_score);
  const [lmHistoryExpanded, setLmHistoryExpanded] = useState(false);
  const [bo2HistoryExpanded, setBo2HistoryExpanded] = useState(false);

  const buildHistory = (historyField, legacyText, legacyDate) => {
    if (historyField && historyField.length > 0) return historyField;
    if (legacyText) return [{ text: legacyText, date: legacyDate || new Date().toISOString() }];
    return [];
  };

  const lmHistory = buildHistory(objective.lm_feedback_history, objective.lm_feedback, objective.lm_feedback_updated);
  const bo2History = buildHistory(objective.bo2_feedback_history, objective.bo2_feedback, objective.bo2_feedback_updated);

  const updateMutation = useMutation({
    mutationFn: (data) => apiClient.entities.Objective.update(objective.id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['objectives'] }),
  });

  const saveLmFeedback = () => {
    if (!lmFeedback.trim()) return;
    const newEntry = { text: lmFeedback.trim(), date: new Date().toISOString() };
    const newHistory = [newEntry, ...lmHistory];
    updateMutation.mutate({ lm_feedback: lmFeedback.trim(), lm_feedback_updated: newEntry.date, lm_feedback_history: newHistory });
    setLmEditing(false);
    setLmFeedback('');
    toast.success('Line Manager feedback saved');
  };

  const saveBo2Feedback = () => {
    if (!bo2Feedback.trim()) return;
    const newEntry = { text: bo2Feedback.trim(), date: new Date().toISOString() };
    const newHistory = [newEntry, ...bo2History];
    updateMutation.mutate({ bo2_feedback: bo2Feedback.trim(), bo2_feedback_updated: newEntry.date, bo2_feedback_history: newHistory });
    setBo2Editing(false);
    setBo2Feedback('');
    toast.success('Budget Owner feedback saved');
  };

  const submitLmScore = () => {
    if (!lmScore) return;
    updateMutation.mutate({ lm_performance_score: lmScore });
    setLmScoreSubmitted(true);
    toast.success('Line Manager performance score submitted');
  };

  const submitBo2Score = () => {
    if (!bo2Score) return;
    updateMutation.mutate({ bo2_performance_score: bo2Score });
    setBo2ScoreSubmitted(true);
    toast.success('Budget Owner performance score submitted');
  };

  const canLMFeedback = isAdmin || isLM;
  const canBO2Feedback = isAdmin || isBO2;

  return (
    <Card>
      {/* Header — always visible */}
      <CardHeader className="pb-2 cursor-pointer hover:bg-muted/30 transition-colors" onClick={() => setExpanded(v => !v)}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <Badge variant="outline" className="text-[10px] font-mono">{objective.project_code}</Badge>
              <Badge className={`${ac.color} text-[10px] gap-1`}>
                <ApprovalIcon className="w-3 h-3" /> {ac.label}
              </Badge>
              {lmHistory.length > 0 && (
                <Badge className="text-[10px] bg-blue-100 text-blue-700 border-0">LM ✓{lmHistory.length > 1 ? ` (${lmHistory.length})` : ''}</Badge>
              )}
              {bo2History.length > 0 && (
                <Badge className="text-[10px] bg-purple-100 text-purple-700 border-0">BO ✓{bo2History.length > 1 ? ` (${bo2History.length})` : ''}</Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-sm">{objective.title}</h3>
              <Badge variant="secondary" className="text-[10px] flex-shrink-0">{objective.weighting}%</Badge>
            </div>
            {objective.project_name && <p className="text-xs text-muted-foreground mt-0.5">{objective.project_name}</p>}
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0" onClick={e => e.stopPropagation()}>
            {lmScoreSubmitted && (
              <Badge className="text-[10px] bg-blue-100 text-blue-700 border-0">LM: {lmScore}</Badge>
            )}
            {bo2ScoreSubmitted && (
              <Badge className="text-[10px] bg-purple-100 text-purple-700 border-0">BO: {bo2Score}</Badge>
            )}
            <div className="flex items-center gap-1">
            {editable && (
              <>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEdit}>
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={onDelete}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </>
            )}
            {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
            </div>
          </div>
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="space-y-3 pt-0">
          {objective.description && <p className="text-sm text-muted-foreground">{objective.description}</p>}

          <div className="p-3 bg-muted/40 rounded-lg">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">KPI Target</p>
            <p className="text-sm">{objective.kpi_target}</p>
          </div>

          {(objective.eval_meeting_expectations || objective.eval_exceeds_expectations || objective.eval_outstanding) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-100">
                <p className="text-[10px] font-semibold text-blue-700 uppercase tracking-wider mb-1">Meeting Expectations</p>
                <p className="text-xs text-blue-900">{objective.eval_meeting_expectations || '—'}</p>
              </div>
              <div className="p-3 rounded-lg bg-green-50 border border-green-100">
                <p className="text-[10px] font-semibold text-green-700 uppercase tracking-wider mb-1">Exceeds Expectations</p>
                <p className="text-xs text-green-900">{objective.eval_exceeds_expectations || '—'}</p>
              </div>
              <div className="p-3 rounded-lg bg-purple-50 border border-purple-100">
                <p className="text-[10px] font-semibold text-purple-700 uppercase tracking-wider mb-1">Outstanding</p>
                <p className="text-xs text-purple-900">{objective.eval_outstanding || '—'}</p>
              </div>
            </div>
          )}

          {/* Adjustment from approver */}
          {objective.approval_status === 'adjustment_proposed' && (
            <div className="p-3 border border-chart-3/30 rounded-lg bg-chart-3/5">
              <p className="text-xs font-medium text-chart-3 mb-1">Proposed Adjustment from {objective.approver_name}:</p>
              {objective.adjustment_note && <p className="text-sm mb-2">{objective.adjustment_note}</p>}
              {objective.adjusted_title && <p className="text-xs"><strong>Title:</strong> {objective.adjusted_title}</p>}
              {objective.adjusted_kpi_target && <p className="text-xs"><strong>KPI:</strong> {objective.adjusted_kpi_target}</p>}
              {objective.adjusted_weighting != null && <p className="text-xs"><strong>Weighting:</strong> {objective.adjusted_weighting}%</p>}
            </div>
          )}

          {/* Feedback section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t">
            {/* Line Manager Feedback */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <User className="w-3.5 h-3.5 text-blue-600" />
                <Label className="text-xs font-semibold text-blue-700">Line Manager Feedback</Label>
                {lmHistory.length > 0 && (
                  <span className="text-[10px] text-muted-foreground ml-auto">{lmHistory.length} entr{lmHistory.length === 1 ? 'y' : 'ies'}</span>
                )}
              </div>
              <FeedbackHistory
                entries={lmHistory}
                accentColor="bg-blue-50/50"
                expanded={lmHistoryExpanded}
                onToggle={() => setLmHistoryExpanded(v => !v)}
                canDelete={canLMFeedback}
                onDelete={(date) => {
                  const newHistory = lmHistory.filter(e => e.date !== date);
                  const latest = newHistory[0];
                  updateMutation.mutate({ lm_feedback_history: newHistory, lm_feedback: latest?.text || '', lm_feedback_updated: latest?.date || null });
                  toast.success('Feedback entry deleted');
                }}
              />
              {canLMFeedback && (
                lmEditing ? (
                  <div className="space-y-2">
                    <Textarea value={lmFeedback} onChange={e => setLmFeedback(e.target.value)} placeholder="Enter performance feedback..." rows={4} className="text-sm" />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={saveLmFeedback} disabled={updateMutation.isPending || !lmFeedback.trim()} className="gap-1">
                        <Save className="w-3 h-3" /> Save
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { setLmEditing(false); setLmFeedback(''); }}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setLmEditing(true)} className="gap-1">
                    <MessageSquare className="w-3 h-3" /> Add Feedback Entry
                  </Button>
                )
              )}
              {canLMFeedback && (
                <div className="pt-2 border-t mt-2">
                  <Label className="text-xs font-semibold text-blue-700 mb-1.5 block">End of Year Performance Score</Label>
                  {lmScoreSubmitted ? (
                    <div className="flex items-center gap-2 group">
                      <p className="text-sm font-bold text-blue-800">{lmScore}</p>
                      <button onClick={() => setLmScoreSubmitted(false)} className="text-muted-foreground hover:text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity" title="Edit score">
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Select value={lmScore} onValueChange={setLmScore}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select grade..." /></SelectTrigger>
                        <SelectContent>
                          {SCORE_OPTIONS.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Button size="sm" className="mt-2 w-full" onClick={submitLmScore} disabled={!lmScore || updateMutation.isPending}>
                        Submit Performance Rating
                      </Button>
                    </>
                  )}
                </div>
              )}
              {!canLMFeedback && lmScore && (
                <div className="pt-2 border-t mt-2">
                  <Label className="text-xs font-semibold text-blue-700 mb-1 block">End of Year Performance Score</Label>
                  <p className="text-sm font-bold text-blue-800">{lmScore}</p>
                </div>
              )}
            </div>

            {/* Budget Owner Feedback */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Briefcase className="w-3.5 h-3.5 text-purple-600" />
                <Label className="text-xs font-semibold text-purple-700">Budget Owner Feedback</Label>
                {bo2History.length > 0 && (
                  <span className="text-[10px] text-muted-foreground ml-auto">{bo2History.length} entr{bo2History.length === 1 ? 'y' : 'ies'}</span>
                )}
              </div>
              <FeedbackHistory
                entries={bo2History}
                accentColor="bg-purple-50/50"
                expanded={bo2HistoryExpanded}
                onToggle={() => setBo2HistoryExpanded(v => !v)}
                canDelete={canBO2Feedback}
                onDelete={(date) => {
                  const newHistory = bo2History.filter(e => e.date !== date);
                  const latest = newHistory[0];
                  updateMutation.mutate({ bo2_feedback_history: newHistory, bo2_feedback: latest?.text || '', bo2_feedback_updated: latest?.date || null });
                  toast.success('Feedback entry deleted');
                }}
              />
              {canBO2Feedback && (
                bo2Editing ? (
                  <div className="space-y-2">
                    <Textarea value={bo2Feedback} onChange={e => setBo2Feedback(e.target.value)} placeholder="Enter performance feedback..." rows={4} className="text-sm" />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={saveBo2Feedback} disabled={updateMutation.isPending || !bo2Feedback.trim()} className="gap-1">
                        <Save className="w-3 h-3" /> Save
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { setBo2Editing(false); setBo2Feedback(''); }}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setBo2Editing(true)} className="gap-1">
                    <MessageSquare className="w-3 h-3" /> Add Feedback Entry
                  </Button>
                )
              )}
              {canBO2Feedback && (
                <div className="pt-2 border-t mt-2">
                  <Label className="text-xs font-semibold text-purple-700 mb-1.5 block">End of Year Performance Score</Label>
                  {bo2ScoreSubmitted ? (
                    <div className="flex items-center gap-2 group">
                      <p className="text-sm font-bold text-purple-800">{bo2Score}</p>
                      <button onClick={() => setBo2ScoreSubmitted(false)} className="text-muted-foreground hover:text-purple-700 opacity-0 group-hover:opacity-100 transition-opacity" title="Edit score">
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Select value={bo2Score} onValueChange={setBo2Score}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select grade..." /></SelectTrigger>
                        <SelectContent>
                          {SCORE_OPTIONS.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <Button size="sm" className="mt-2 w-full" onClick={submitBo2Score} disabled={!bo2Score || updateMutation.isPending}>
                        Submit Performance Rating
                      </Button>
                    </>
                  )}
                </div>
              )}
              {!canBO2Feedback && bo2Score && (
                <div className="pt-2 border-t mt-2">
                  <Label className="text-xs font-semibold text-purple-700 mb-1 block">End of Year Performance Score</Label>
                  <p className="text-sm font-bold text-purple-800">{bo2Score}</p>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}