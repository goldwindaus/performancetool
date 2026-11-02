import React, { useState, useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardHeader, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Edit2, Send, Plus, X } from 'lucide-react';

import { toast } from 'sonner';
import { useReferenceData } from '@/hooks/useReferenceData';

const MONTH_LABELS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

const currentYear = new Date().getFullYear();

function getForecastForMonth(allocation, month) {
  if (month <= 3) return allocation.q1_fte || 0;
  if (month <= 6) return allocation.q2_fte || 0;
  if (month <= 9) return allocation.q3_fte || 0;
  return allocation.q4_fte || 0;
}

function getMonthColor(actual, isEditing, month, editMonth) {
  if (isEditing && month === editMonth) return 'text-foreground';
  if (!actual || actual.status === 'draft') return 'text-foreground';
  if (actual.status === 'approved' || actual.status === 'adjusted') return 'text-green-600 font-bold';
  return 'text-orange-500 font-bold';
}

// `period` is the month open for entry ({ year, month, closes_on }), or null when none is open. The
// variable names below keep "prevMonth" from when the editable month was always the previous one.
export default function EmployeeActualsCard({ employee, allocations, actualsMap, year, projMap, empMap, readOnly, period, isAdmin }) {
  const prevMonth = period?.month ?? 0;
  const prevMonthYear = period?.year ?? 0;
  const qc = useQueryClient();
  const ref = useReferenceData();
  const [editing, setEditing] = useState(false);
  const [draftValues, setDraftValues] = useState({});
  const [extraRows, setExtraRows] = useState([]); // [{tempId, project_id, project_code, project_name, fte}]
  const [projectSearch, setProjectSearch] = useState('');
  const [showPicker, setShowPicker] = useState(false);

  const editableYear = year || currentYear;
  const canEdit = !!period && editableYear === prevMonthYear;
  const maxFte = Number(employee.total_fte || 1);

  // Derive ad-hoc projects from actualsMap that have no corresponding allocation
  const adHocProjects = useMemo(() => {
    const allocatedProjectIds = new Set(allocations.map(a => a.project_id));
    const seen = new Set();
    const result = [];
    Object.keys(actualsMap).forEach(key => {
      const actual = actualsMap[key];
      if (!allocatedProjectIds.has(actual.project_id) && !seen.has(actual.project_id)) {
        seen.add(actual.project_id);
        result.push({ project_id: actual.project_id, project_code: actual.project_code, project_name: actual.project_name });
      }
    });
    return result;
  }, [actualsMap, allocations]);

  // Check if actuals for prevMonth have already been submitted/approved
  const isAlreadySubmitted = useMemo(() => {
    const allRows = [...allocations, ...adHocProjects];
    return allRows.length > 0 && allRows.every(row => {
      const key = `${row.project_id}_${prevMonth}`;
      const actual = actualsMap[key];
      return actual && (actual.status === 'submitted' || actual.status === 'approved' || actual.status === 'adjusted');
    });
  }, [allocations, adHocProjects, actualsMap]);

  const buildInitValues = () => {
    const init = {};
    allocations.forEach(alloc => {
      const actual = actualsMap[`${alloc.project_id}_${prevMonth}`];
      init[alloc.id] = actual?.adjusted_fte ?? (actual?.actual_fte != null
        ? actual.actual_fte
        : getForecastForMonth(alloc, prevMonth));
    });
    // Also seed ad-hoc project values
    adHocProjects.forEach(row => {
      const actual = actualsMap[`${row.project_id}_${prevMonth}`];
      if (actual) init[`adhoc_${row.project_id}`] = actual.adjusted_fte ?? actual.actual_fte ?? 0;
    });
    return init;
  };

  const startEditing = () => {
    setDraftValues(buildInitValues());
    setExtraRows([]);
    setShowPicker(false);
    setProjectSearch('');
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setExtraRows([]);
    setShowPicker(false);
  };

  const addExtraRow = (proj) => {
    setExtraRows(prev => [...prev, { tempId: proj.id, project_id: proj.id, project_code: proj.code, project_name: proj.name, fte: 0 }]);
    setShowPicker(false);
    setProjectSearch('');
  };

  const removeExtraRow = (tempId) => {
    setExtraRows(prev => prev.filter(r => r.tempId !== tempId));
  };

  // Projects not already allocated to this employee
  const availableProjects = useMemo(() => {
    const allocatedIds = new Set(allocations.map(a => a.project_id));
    const adHocIds = new Set(adHocProjects.map(r => r.project_id));
    const extraIds = new Set(extraRows.map(r => r.project_id));
    const q = projectSearch.toLowerCase();
    return Object.values(projMap)
      .filter(p => p.status === 'active' && !allocatedIds.has(p.id) && !adHocIds.has(p.id) && !extraIds.has(p.id))
      .filter(p => !q || p.code?.toLowerCase().includes(q) || p.name?.toLowerCase().includes(q))
      .slice(0, 20);
  }, [projMap, allocations, extraRows, projectSearch]);

  const saveMutation = useMutation({
    mutationFn: async ({ submitMode, values, extra }) => {
      const allocTotal = allocations.reduce((sum, alloc) => sum + (parseFloat(values[alloc.id]) || 0), 0);
      const adHocTotal = adHocProjects.reduce((sum, row) => sum + (parseFloat(values[`adhoc_${row.project_id}`]) || 0), 0);
      const extraTotal = extra.reduce((sum, r) => sum + (parseFloat(r.fte) || 0), 0);
      const total = allocTotal + adHocTotal + extraTotal;
      // Decision 32: the month must total contracted FTE to be submitted; a draft may be partial but not above it.
      if (total > maxFte + 0.001) throw new Error(`Total FTE (${total.toFixed(2)}) exceeds the contracted ${maxFte.toFixed(2)}. Please adjust.`);
      if (submitMode && Math.abs(total - maxFte) > 0.001) throw new Error(`Total FTE (${total.toFixed(2)}) must equal the contracted ${maxFte.toFixed(2)} to submit.`);

      // Submitting sends the whole month at once, so the server checks the total (POST /api/fte/actuals/submit-month).
      if (submitMode) {
        const rows = [
          ...allocations.map(alloc => ({ project_id: alloc.project_id, actual_fte: parseFloat(values[alloc.id]) })),
          ...adHocProjects.map(row => ({ project_id: row.project_id, actual_fte: parseFloat(values[`adhoc_${row.project_id}`]) }))
            .filter(r => !isNaN(r.actual_fte)),
          ...extra.map(r => ({ project_id: r.project_id, actual_fte: parseFloat(r.fte) })),
        ];
        await apiClient.fte.submitMonth(employee.id, prevMonthYear, prevMonth, rows);
        return;
      }

      const emp = empMap?.[employee.id] || employee;

      const ops = allocations.map(async alloc => {
        const val = parseFloat(values[alloc.id]);
        if (isNaN(val) || val < 0 || val > maxFte) throw new Error(`FTE must be 0–${maxFte.toFixed(2)} for ${alloc.project_name}`);
        const actual = actualsMap[`${alloc.project_id}_${prevMonth}`];
        const forecast = getForecastForMonth(alloc, prevMonth);
        const proj = projMap?.[alloc.project_id] || {};
        if (actual) {
          const isManagerApproved = actual.status === 'approved' || actual.status === 'adjusted';
          if (isManagerApproved) return isAdmin ? apiClient.entities.FTEActual.update(actual.id, { actual_fte: val }) : null;
          return apiClient.entities.FTEActual.update(actual.id, { actual_fte: val, adjusted_fte: null, adjustment_note: null, status: submitMode ? 'submitted' : 'draft' });
        } else {
          return apiClient.entities.FTEActual.create({
            employee_id: alloc.employee_id,
            employee_name: alloc.employee_name || emp.full_name,
            employee_oa: alloc.employee_oa || emp.oa_number,
            employee_email: emp.email,
            project_id: alloc.project_id,
            project_code: alloc.project_code || proj.code,
            project_name: alloc.project_name || proj.name,
            month: prevMonth, year: prevMonthYear, forecast_fte: forecast, actual_fte: val,
            status: submitMode ? 'submitted' : 'draft',
            budget_owner_2_email: proj.budget_owner_2_email || proj.budget_owner_1_email,
            budget_owner_2_name: proj.budget_owner_2_name || proj.budget_owner_1_name,
            line_manager_email: emp.line_manager_email,
          });
        }
      });

      // Handle saved ad-hoc rows (update existing actuals for prevMonth)
      const adHocOps = adHocProjects.map(async row => {
        const draftKey = `adhoc_${row.project_id}`;
        const val = parseFloat(values[draftKey]);
        const actual = actualsMap[`${row.project_id}_${prevMonth}`];
        if (!actual || isNaN(val)) return;
        const isManagerApproved = actual.status === 'approved' || actual.status === 'adjusted';
        if (isManagerApproved) return isAdmin ? apiClient.entities.FTEActual.update(actual.id, { actual_fte: val }) : null;
        return apiClient.entities.FTEActual.update(actual.id, { actual_fte: val, adjusted_fte: null, adjustment_note: null, status: submitMode ? 'submitted' : 'draft' });
      });

      // Handle extra (ad-hoc) rows
      const extraOps = extra.map(async row => {
        const val = parseFloat(row.fte);
        if (isNaN(val) || val < 0 || val > maxFte) throw new Error(`FTE must be 0–${maxFte.toFixed(2)} for ${row.project_name}`);
        const proj = projMap?.[row.project_id] || {};
        return apiClient.entities.FTEActual.create({
          employee_id: employee.id,
          employee_name: employee.full_name,
          employee_oa: employee.oa_number,
          employee_email: employee.email,
          project_id: row.project_id,
          project_code: row.project_code,
          project_name: row.project_name,
          month: prevMonth, year: prevMonthYear, forecast_fte: 0, actual_fte: val,
          status: submitMode ? 'submitted' : 'draft',
          budget_owner_2_email: proj.budget_owner_2_email || proj.budget_owner_1_email,
          budget_owner_2_name: proj.budget_owner_2_name || proj.budget_owner_1_name,
          line_manager_email: emp.line_manager_email,
        });
      });

      await Promise.all([...ops, ...adHocOps, ...extraOps]);
    },
    onSuccess: (_, { submitMode }) => {
      qc.invalidateQueries({ queryKey: ['fte-actuals-year'] });
      setEditing(false);
      setExtraRows([]);
      toast.success(submitMode ? 'Submitted for approval' : 'Saved as draft');
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });

  if (allocations.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary flex-shrink-0">
              {employee.full_name?.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="font-semibold text-sm">{employee.full_name}</p>
                {employee.department && <Badge variant="outline" className="text-[10px]">{ref.label('department', employee.department)}</Badge>}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-xs text-muted-foreground">{employee.oa_number} · {employee.position}</p>
                {employee.function && <Badge variant="secondary" className="text-[10px]">{ref.label('fte_function', employee.function)}</Badge>}
              </div>
            </div>
          </div>
          {canEdit && !editing && !readOnly && (
            <div className="flex gap-2 flex-shrink-0 ml-auto">
              <Button
                size="sm"
                variant="default"
                onClick={startEditing}
                disabled={isAlreadySubmitted}
                className="gap-1"
                title={isAlreadySubmitted ? 'Already submitted for approval' : undefined}
              >
                <Edit2 className="w-3.5 h-3.5" /> {isAlreadySubmitted ? `Submitted ${MONTH_LABELS[prevMonth - 1]}` : `Edit and Submit ${MONTH_LABELS[prevMonth - 1]}`}
              </Button>
            </div>
          )}
          {canEdit && editing && (
            <div className="flex gap-2 flex-shrink-0">
              <Button size="sm" variant="outline" onClick={cancelEditing}>Cancel</Button>
              <Button size="sm" variant="outline" onClick={() => saveMutation.mutate({ submitMode: false, values: draftValues, extra: extraRows })} disabled={saveMutation.isPending}>Save Draft</Button>
              <Button size="sm" onClick={() => saveMutation.mutate({ submitMode: true, values: draftValues, extra: extraRows })} disabled={saveMutation.isPending} className="gap-1">
                <Send className="w-3.5 h-3.5" /> Submit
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
                <th className="text-left font-medium text-muted-foreground pb-2 pr-4 min-w-[180px]">Cost Centre</th>
                {MONTH_LABELS.map((m, i) => (
                  <th key={m} className={`text-center font-medium pb-2 min-w-[40px] px-1 ${editing && i + 1 === prevMonth ? 'text-primary' : 'text-muted-foreground'}`}>
                    {m}
                  </th>
                ))}
                <th className="text-center font-medium text-muted-foreground pb-2 min-w-[50px] px-1">AVE</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map(alloc => (
                <tr key={alloc.id} className="border-t border-border/50">
                  <td className="py-2 pr-4">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] font-mono flex-shrink-0">{alloc.project_code}</Badge>
                      <span className="truncate max-w-[120px]" title={alloc.project_name}>{alloc.project_name}</span>
                    </div>
                  </td>
                  {MONTH_LABELS.map((_, i) => {
                    const month = i + 1;
                    const forecast = getForecastForMonth(alloc, month);
                    const actual = actualsMap[`${alloc.project_id}_${month}`];
                    const isEditableMonth = editing && month === prevMonth;

                    if (isEditableMonth) {
                      return (
                        <td key={month} className="text-center py-1 px-1">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            max="1"
                            value={draftValues[alloc.id] ?? ''}
                            onChange={e => setDraftValues(prev => ({ ...prev, [alloc.id]: e.target.value }))}
                            className="h-7 w-16 text-xs text-center px-1"
                          />
                        </td>
                      );
                    }

                    const displayValue = actual?.adjusted_fte ?? (actual?.actual_fte != null ? actual.actual_fte : forecast);
                    const colorClass = getMonthColor(actual, editing, month, prevMonth);
                    return (
                      <td key={month} className="text-center py-2 px-1">
                        <span className={`${colorClass} text-xs`}>
                          {displayValue > 0 ? displayValue.toFixed(2) : '—'}
                        </span>
                      </td>
                    );
                  })}
                  {(() => {
                    let sum = 0;
                    for (let m = 1; m <= 12; m++) {
                      const actual = actualsMap[`${alloc.project_id}_${m}`];
                      const forecast = getForecastForMonth(alloc, m);
                      sum += actual?.adjusted_fte ?? (actual?.actual_fte != null ? actual.actual_fte : forecast);
                    }
                    const avg = sum / 12;
                    return (
                      <td className="text-center py-2 px-1">
                        <span className="text-xs font-semibold text-primary">
                          {avg > 0 ? avg.toFixed(2) : '—'}
                        </span>
                      </td>
                    );
                  })()}
                </tr>
              ))}

              {/* Saved ad-hoc rows (projects not in allocations but have actuals) */}
              {adHocProjects.map(row => (
                <tr key={row.project_id} className="border-t border-border/50">
                  <td className="py-2 pr-4">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] font-mono flex-shrink-0 border-primary/40 text-primary">{row.project_code}</Badge>
                      <span className="truncate max-w-[120px]" title={row.project_name}>{row.project_name}</span>
                    </div>
                  </td>
                  {MONTH_LABELS.map((_, i) => {
                    const month = i + 1;
                    const actual = actualsMap[`${row.project_id}_${month}`];
                    const isEditableMonth = editing && month === prevMonth;
                    if (isEditableMonth) {
                      const draftKey = `adhoc_${row.project_id}`;
                      return (
                        <td key={month} className="text-center py-1 px-1">
                          <Input
                            type="number" step="0.01" min="0" max="1"
                            value={draftValues[draftKey] ?? (actual?.adjusted_fte ?? actual?.actual_fte ?? 0)}
                            onChange={e => setDraftValues(prev => ({ ...prev, [draftKey]: e.target.value }))}
                            className="h-7 w-16 text-xs text-center px-1"
                          />
                        </td>
                      );
                    }
                    const displayValue = actual?.adjusted_fte ?? actual?.actual_fte ?? 0;
                    const colorClass = getMonthColor(actual, editing, month, prevMonth);
                    return (
                      <td key={month} className="text-center py-2 px-1">
                        <span className={`${colorClass} text-xs`}>{displayValue > 0 ? displayValue.toFixed(2) : '—'}</span>
                      </td>
                    );
                  })}
                  {(() => {
                    let sum = 0;
                    for (let m = 1; m <= 12; m++) {
                      const actual = actualsMap[`${row.project_id}_${m}`];
                      const draftKey = `adhoc_${row.project_id}`;
                      const val = (editing && m === prevMonth)
                        ? (parseFloat(draftValues[draftKey]) || 0)
                        : (actual?.adjusted_fte ?? actual?.actual_fte ?? 0);
                      sum += val;
                    }
                    const avg = sum / 12;
                    return (
                      <td className="text-center py-2 px-1">
                        <span className="text-xs font-semibold text-primary">{avg > 0 ? avg.toFixed(2) : '—'}</span>
                      </td>
                    );
                  })()}
                </tr>
              ))}

              {/* New ad-hoc rows being added during this editing session */}
              {editing && extraRows.map(row => (
                <tr key={row.tempId} className="border-t border-border/50 bg-primary/5">
                  <td className="py-2 pr-4">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] font-mono flex-shrink-0 border-primary/40 text-primary">{row.project_code}</Badge>
                      <span className="truncate max-w-[100px] text-primary" title={row.project_name}>{row.project_name}</span>
                      <button onClick={() => removeExtraRow(row.tempId)} className="text-muted-foreground hover:text-destructive ml-auto"><X className="w-3 h-3" /></button>
                    </div>
                  </td>
                  {MONTH_LABELS.map((_, i) => {
                    const month = i + 1;
                    if (month === prevMonth) {
                      return (
                        <td key={month} className="text-center py-1 px-1">
                          <Input
                            type="number" step="0.01" min="0" max="1"
                            value={row.fte}
                            onChange={e => setExtraRows(prev => prev.map(r => r.tempId === row.tempId ? { ...r, fte: e.target.value } : r))}
                            className="h-7 w-16 text-xs text-center px-1"
                          />
                        </td>
                      );
                    }
                    return <td key={month} className="text-center py-2 px-1"><span className="text-xs text-muted-foreground">—</span></td>;
                  })}
                  {(() => {
                    const fte = parseFloat(row.fte) || 0;
                    const avg = fte / 12;
                    return (
                      <td className="text-center py-2 px-1">
                        <span className="text-xs font-semibold text-primary">{avg > 0 ? avg.toFixed(2) : '—'}</span>
                      </td>
                    );
                  })()}
                </tr>
              ))}

              {/* Add Cost Centre button row (editing mode only) */}
              {editing && (
                <tr className="border-t border-dashed border-border/50">
                  <td colSpan={14} className="py-2">
                    {!showPicker ? (
                      <button
                        onClick={() => setShowPicker(true)}
                        className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-medium"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Cost Centre
                      </button>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <input
                            autoFocus
                            placeholder="Search cost centre..."
                            value={projectSearch}
                            onChange={e => setProjectSearch(e.target.value)}
                            className="h-7 text-xs border border-input rounded px-2 w-48 bg-background"
                          />
                          <button onClick={() => { setShowPicker(false); setProjectSearch(''); }} className="text-muted-foreground hover:text-foreground"><X className="w-3.5 h-3.5" /></button>
                        </div>
                        {availableProjects.length > 0 ? (
                          <div className="flex flex-col border border-border rounded bg-background shadow-sm max-h-40 overflow-y-auto w-72">
                            {availableProjects.map(proj => (
                              <button
                                key={proj.id}
                                onClick={() => addExtraRow(proj)}
                                className="text-left text-xs px-3 py-1.5 hover:bg-muted flex items-center gap-2"
                              >
                                <span className="font-mono text-[10px] text-muted-foreground w-16 flex-shrink-0">{proj.code}</span>
                                <span className="truncate">{proj.name}</span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground px-1">No projects found</p>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )}

              {/* Monthly tally row */}
              {(() => {
                const maxFte = employee.total_fte || 1;
                return (
                  <>
                    <tr className="border-t-2 border-border bg-muted/30">
                      <td className="py-1.5 pr-4 font-semibold text-muted-foreground text-[10px] uppercase tracking-wide">Total Allocated</td>
                      {MONTH_LABELS.map((_, i) => {
                        const month = i + 1;
                        let total = 0;
                        let hasSubmitted = false;
                        let allApproved = true;
                        let hasAny = false;

                        allocations.forEach(alloc => {
                          // During editing for prevMonth, use live draftValues
                          const forecast = getForecastForMonth(alloc, month);
                          const actual = actualsMap[`${alloc.project_id}_${month}`];
                          let val;
                          if (editing && month === prevMonth) {
                            val = parseFloat(draftValues[alloc.id]) || 0;
                          } else {
                            val = actual?.adjusted_fte ?? (actual?.actual_fte != null ? actual.actual_fte : forecast);
                          }
                          total += val;
                          if (actual?.actual_fte != null) {
                            hasAny = true;
                            if (actual.status === 'submitted') hasSubmitted = true;
                            if (actual.status !== 'approved' && actual.status !== 'adjusted') allApproved = false;
                          } else {
                            allApproved = false;
                          }
                        });
                        // Include saved ad-hoc rows
                        adHocProjects.forEach(row => {
                          const actual = actualsMap[`${row.project_id}_${month}`];
                          if (!actual) return;
                          const val = (editing && month === prevMonth)
                            ? (parseFloat(draftValues[`adhoc_${row.project_id}`]) || 0)
                            : (actual?.adjusted_fte ?? actual?.actual_fte ?? 0);
                          total += val;
                        });
                        // Include new extra rows for prevMonth during editing
                        if (editing && month === prevMonth) {
                          extraRows.forEach(r => { total += parseFloat(r.fte) || 0; });
                        }

                        let colorClass = 'text-foreground';
                        if (hasAny) {
                          if (allApproved) colorClass = 'text-green-600 font-bold';
                          else if (hasSubmitted) colorClass = 'text-orange-500 font-bold';
                        }

                        return (
                          <td key={month} className="text-center py-1.5 px-1">
                            <span className={`text-xs font-semibold ${colorClass}`}>
                              {total > 0 ? total.toFixed(2) : '—'}
                            </span>
                          </td>
                        );
                      })}
                      <td />
                    </tr>

                    {/* Unallocated row — only if any month has < maxFte */}
                    {!readOnly && MONTH_LABELS.some((_, i) => {
                      let total = 0;
                      const month = i + 1;
                      allocations.forEach(alloc => {
                         const forecast = getForecastForMonth(alloc, month);
                         const actual = actualsMap[`${alloc.project_id}_${month}`];
                         if (editing && month === prevMonth) {
                           total += parseFloat(draftValues[alloc.id]) || 0;
                         } else {
                           total += actual?.adjusted_fte ?? (actual?.actual_fte != null ? actual.actual_fte : forecast);
                         }
                       });
                       adHocProjects.forEach(row => {
                         const actual = actualsMap[`${row.project_id}_${month}`];
                         if (!actual) return;
                         total += (editing && month === prevMonth) ? (parseFloat(draftValues[`adhoc_${row.project_id}`]) || 0) : (actual?.adjusted_fte ?? actual?.actual_fte ?? 0);
                       });
                       if (editing && month === prevMonth) {
                         extraRows.forEach(r => { total += parseFloat(r.fte) || 0; });
                       }
                       return maxFte - total > 0.001;
                    }) && (
                       <tr className="border-t border-border/50">
                         <td className="py-1.5 pr-4 font-semibold text-red-500 text-[10px] uppercase tracking-wide">Unallocated</td>
                        {MONTH_LABELS.map((_, i) => {
                          const month = i + 1;
                          let total = 0;
                          allocations.forEach(alloc => {
                            const forecast = getForecastForMonth(alloc, month);
                            const actual = actualsMap[`${alloc.project_id}_${month}`];
                            if (editing && month === prevMonth) {
                              total += parseFloat(draftValues[alloc.id]) || 0;
                            } else {
                              total += actual?.adjusted_fte ?? (actual?.actual_fte != null ? actual.actual_fte : forecast);
                            }
                          });
                          adHocProjects.forEach(row => {
                            const actual = actualsMap[`${row.project_id}_${month}`];
                            if (!actual) return;
                            total += (editing && month === prevMonth) ? (parseFloat(draftValues[`adhoc_${row.project_id}`]) || 0) : (actual?.adjusted_fte ?? actual?.actual_fte ?? 0);
                          });
                          if (editing && month === prevMonth) {
                            extraRows.forEach(r => { total += parseFloat(r.fte) || 0; });
                          }
                          const unallocated = maxFte - total;
                          return (
                            <td key={month} className="text-center py-1.5 px-1">
                              {unallocated > 0.001 ? (
                                <span className="text-xs font-semibold text-red-500">
                                  {unallocated.toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td />
                      </tr>
                    )}
                  </>
                );
              })()}
            </tbody>
          </table>
        </div>
        <div className="flex gap-4 mt-3 pt-2 border-t border-border/50 text-[10px] text-muted-foreground flex-wrap items-center">
          <span className="text-foreground">■ Forecast</span>
          <span className="text-orange-500">■ Actual entered</span>
          <span className="text-green-600">■ Approved</span>
        </div>
      </CardContent>

    </Card>
  );
}