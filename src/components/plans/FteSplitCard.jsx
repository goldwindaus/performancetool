import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart2 } from 'lucide-react';

// Decision 29, guide §13: how the year was forecast across cost centres against what was approved month by
// month. It informs the review conversation; it decides no rating (PCR-C-06 is not approved).
export default function FteSplitCard({ employeeId, year }) {
  const { data, error } = useQuery({
    queryKey: ['fte-split', employeeId, year],
    queryFn: () => apiClient.fte.split(employeeId, year),
    enabled: !!employeeId && !!year,
  });
  if (error || !data || data.lines.length === 0) return null;

  return (
    <Card className="mt-4">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <BarChart2 className="w-4 h-4" /> FTE split {year}: forecast against approved actuals
          <span className="ml-auto text-xs font-normal text-muted-foreground">{data.months_counted} month{data.months_counted === 1 ? '' : 's'} approved</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-muted-foreground">
              <th className="text-left font-medium pb-1">Cost centre</th>
              <th className="text-right font-medium pb-1 w-24">Forecast</th>
              <th className="text-right font-medium pb-1 w-24">Actual</th>
              <th className="text-left font-medium pb-1 pl-3 w-1/3"></th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map(l => (
              <tr key={l.project_id} className="border-t border-border/50">
                <td className="py-1.5"><span className="font-mono">{l.project_code}</span> <span className="text-muted-foreground">{l.project_name}</span></td>
                <td className="py-1.5 text-right">{l.forecast_share}%</td>
                <td className="py-1.5 text-right font-semibold">{data.months_counted ? `${l.actual_share}%` : '—'}</td>
                <td className="py-1.5 pl-3">
                  <div className="relative h-2 rounded bg-muted">
                    <div className="absolute inset-y-0 left-0 rounded bg-primary/30" style={{ width: `${Math.min(l.forecast_share, 100)}%` }} />
                    {data.months_counted > 0 && <div className="absolute inset-y-0 left-0 rounded bg-primary h-1 top-0.5" style={{ width: `${Math.min(l.actual_share, 100)}%` }} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[10px] text-muted-foreground mt-2">You see the cost centres your access covers. Actual shares count approved months only.</p>
      </CardContent>
    </Card>
  );
}
