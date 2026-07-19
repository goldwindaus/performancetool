import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, AlertCircle } from 'lucide-react';

export default function AlignmentChecker({ alignmentData, totalWeighting, isAligned }) {
  return (
    <Card className={isAligned ? 'border-accent/30 bg-accent/5' : 'border-chart-3/30 bg-chart-3/5'}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          {isAligned ? (
            <><CheckCircle2 className="w-4 h-4 text-accent" /> FTE-Objective Alignment Validated</>
          ) : (
            <><AlertCircle className="w-4 h-4 text-chart-3" /> FTE-Objective Alignment Check</>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {alignmentData.map((d, i) => (
            <div key={i} className="flex items-center justify-between py-1.5 px-3 rounded bg-background/60 text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[10px] font-mono">{d.allocation.project_code}</Badge>
                <span className="text-muted-foreground">{d.allocation.project_name}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">FTE: {d.expectedWeight}%</span>
                <span className="text-xs">→</span>
                <span className={`text-xs font-medium ${d.aligned ? 'text-accent' : 'text-destructive'}`}>
                  Obj: {d.actualWeight}%
                </span>
                {d.aligned ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-accent" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-chart-3" />
                )}
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between pt-2 border-t text-sm">
            <span className="font-medium">Total Weighting</span>
            <span className={`font-bold ${totalWeighting === 100 ? 'text-accent' : 'text-destructive'}`}>
              {totalWeighting}% / 100%
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}