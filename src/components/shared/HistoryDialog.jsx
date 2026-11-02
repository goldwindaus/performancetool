import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

const show = v => (v === null || v === undefined || v === '' ? '—' : String(v));

// Master data history (guide §10.6): every change to the record and what it replaced, from the audit log.
export default function HistoryDialog({ entity, record, title, onClose }) {
  const { data: entries = [], isLoading, error } = useQuery({
    queryKey: ['history', entity, record?.id],
    queryFn: () => apiClient.entities[entity].history(record.id),
    enabled: !!record,
  });

  return (
    <Dialog open={!!record} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>History — {title}</DialogTitle></DialogHeader>
        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading...</p>
        ) : error ? (
          <p className="text-sm text-destructive py-6 text-center">{error.message}</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No recorded changes. Records migrated before the audit log existed have no earlier history.</p>
        ) : (
          <div className="space-y-3">
            {entries.map(e => (
              <div key={e.id} className="border rounded-lg p-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px] capitalize">{e.action}</Badge>
                    <span className="text-xs text-muted-foreground">{e.actor_name || 'Administrator (no employee record)'}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(e.at).toLocaleString()}</span>
                </div>
                {e.changes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No field changed.</p>
                ) : (
                  <table className="w-full text-xs">
                    <tbody>
                      {e.changes.map(c => (
                        <tr key={c.field} className="border-t first:border-t-0">
                          <td className="py-1 pr-3 font-mono text-muted-foreground align-top w-1/4">{c.field}</td>
                          <td className="py-1 pr-3 align-top line-through text-muted-foreground w-3/8">{show(c.from)}</td>
                          <td className="py-1 align-top w-3/8">{show(c.to)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
