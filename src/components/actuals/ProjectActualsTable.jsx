import React, { useMemo } from 'react';
import { Card, CardHeader, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Trash2 } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { toast } from 'sonner';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export default function ProjectActualsTable({ project, actuals, empMap, selectedMonth, selectedYear }) {
  const qc = useQueryClient();

  const deleteMutation = useMutation({
    mutationFn: (actualId) => apiClient.entities.FTEActual.delete(actualId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fte-actuals-month'] });
      toast.success('Actual deleted');
    },
    onError: () => {
      toast.error('Failed to delete');
    },
  });

  // Group actuals by employee and build a month→actual map for each employee
  const employeeActuals = useMemo(() => {
    const grouped = {};
    actuals.forEach(a => {
      if (!grouped[a.employee_id]) {
        grouped[a.employee_id] = {
          id: a.employee_id,
          name: a.employee_name,
          position: empMap?.[a.employee_id]?.position || '—',
          oa: a.employee_oa || empMap?.[a.employee_id]?.oa_number || '—',
          months: {},
        };
      }
      grouped[a.employee_id].months[a.month] = a;
    });
    return Object.values(grouped);
  }, [actuals, empMap]);

  // Calculate total FTE for the selected month
  const totalMonthFte = useMemo(() => {
    return employeeActuals.reduce((sum, emp) => {
      const actual = emp.months[selectedMonth];
      const fte = actual?.adjusted_fte ?? actual?.actual_fte ?? 0;
      return sum + fte;
    }, 0);
  }, [employeeActuals, selectedMonth]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-base">{project.project_code}</h3>
            <p className="text-sm text-muted-foreground">{project.project_name}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Total FTE ({MONTHS[selectedMonth - 1]})</p>
            <p className="text-lg font-bold text-accent">{totalMonthFte.toFixed(2)}</p>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left font-medium text-muted-foreground pb-2 pr-4 min-w-[160px]">Employee</th>
                <th className="text-left font-medium text-muted-foreground pb-2 pr-4 min-w-[140px]">Position</th>
                <th className="text-left font-medium text-muted-foreground pb-2 pr-4 min-w-[80px]">OA</th>
                {MONTHS.map(m => (
                  <th
                    key={m}
                    className={`text-center font-medium pb-2 min-w-[50px] px-1 ${
                      m === MONTHS[selectedMonth - 1] ? 'text-primary font-bold' : 'text-muted-foreground'
                    }`}
                  >
                    {m}
                  </th>
                ))}
                <th className="text-center font-medium text-muted-foreground pb-2 min-w-[50px] px-1">AVE</th>
                <th className="text-center font-medium text-muted-foreground pb-2 min-w-[40px] px-1">—</th>
              </tr>
            </thead>
            <tbody>
              {employeeActuals.map((emp, idx) => (
                <tr key={emp.id} className={idx < employeeActuals.length - 1 ? 'border-b border-border/50' : ''}>
                  <td className="py-2 pr-4 font-medium text-foreground">{emp.name}</td>
                  <td className="py-2 pr-4 text-muted-foreground">{emp.position}</td>
                  <td className="py-2 pr-4">
                    <Badge variant="outline" className="text-[10px] font-mono">{emp.oa}</Badge>
                  </td>
                  {MONTHS.map((m, monthIdx) => {
                    const actual = emp.months[monthIdx + 1];
                    // Use adjusted_fte if set (adjusted/approved by BO), else actual_fte, else forecast
                    const fteValue = actual?.adjusted_fte ?? actual?.actual_fte ?? (actual?.forecast_fte || 0);
                    const status = actual?.status;
                    const isSelectedMonth = monthIdx + 1 === selectedMonth;

                    // Determine color based on status
                    let colorClass = 'text-foreground'; // Forecast (no actual submitted)
                    if (actual?.actual_fte != null) {
                      if (status === 'approved' || status === 'adjusted') colorClass = 'text-accent font-bold';
                      else if (status === 'submitted') colorClass = 'text-orange-500 font-bold';
                    }

                    return (
                      <td
                        key={m}
                        className={`text-center py-2 px-1 ${
                          isSelectedMonth ? 'bg-primary/5' : ''
                        } ${colorClass}`}
                      >
                        {fteValue > 0 ? fteValue.toFixed(2) : '—'}
                      </td>
                    );
                  })}
                  {(() => {
                    let sum = 0;
                    for (let m = 1; m <= 12; m++) {
                      const actual = emp.months[m];
                      const forecast = actual?.forecast_fte || 0;
                      sum += actual?.adjusted_fte ?? actual?.actual_fte ?? forecast;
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
                  <td className="text-center py-2 px-1">
                    {employeeActuals.length > 0 && (
                      <button
                        onClick={() => {
                          const actual = emp.months[selectedMonth];
                          if (actual) {
                            deleteMutation.mutate(actual.id);
                          }
                        }}
                        disabled={!emp.months[selectedMonth]}
                        className="opacity-0 hover:opacity-100 transition-opacity text-destructive disabled:opacity-20 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-4 mt-4 pt-4 border-t border-border text-xs">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 bg-foreground rounded-sm"></div>
            <span className="text-muted-foreground">Forecast</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 bg-orange-500 rounded-sm"></div>
            <span className="text-muted-foreground">Actual entered</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 bg-accent rounded-sm"></div>
            <span className="text-muted-foreground">Approved</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}