import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { apiClient } from '@/api/apiClient';
import PageHeader from '@/components/shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Download, ScrollText } from 'lucide-react';

const ENTITY_TYPES = ['', 'Employee', 'Project', 'Department', 'FTEAllocation', 'FTEActual', 'SubmissionPeriod',
  'PerformancePlan', 'Objective', 'Feedback', 'EvaluationGrade', 'ReferenceValue', 'Schema', 'Migration'];
const show = v => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

// Guide §14, NFR-08: every state change, who made it and what it replaced, for the administrator. The log
// is append-only; this page only reads it.
export default function AuditLog() {
  const [filters, setFilters] = useState({ entity_type: '', actor: '', from: '', to: '', entity_id: '' });
  const [applied, setApplied] = useState(filters);
  const query = Object.fromEntries(Object.entries({ ...applied, limit: 500 }).filter(([, v]) => v !== ''));

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['audit', query],
    queryFn: () => apiClient.audit(query),
  });
  const set = (k, v) => setFilters(prev => ({ ...prev, [k]: v }));

  const exportRows = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map(r => ({
      'When (UTC)': r.at, Actor: r.actor_name || r.actor_oid, 'Actor email': r.actor_email || '',
      Entity: r.entity_type, 'Entity id': r.entity_id, Action: r.action,
      Changes: r.changes.map(c => `${c.field}: ${show(c.from)} -> ${show(c.to)}`).join('; '),
    })));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Audit log');
    XLSX.writeFile(book, `EPMT_Audit_Log_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div>
      <PageHeader title="Audit Log" description="Every change made in the application, who made it, and what it replaced">
        <Button variant="outline" className="gap-2" onClick={exportRows} disabled={!rows.length}>
          <Download className="w-4 h-4" /> Export
        </Button>
      </PageHeader>

      <form className="flex flex-wrap gap-2 mb-4 items-end" onSubmit={(e) => { e.preventDefault(); setApplied(filters); }}>
        <select value={filters.entity_type} onChange={(e) => set('entity_type', e.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
          {ENTITY_TYPES.map(t => <option key={t} value={t}>{t || 'All records'}</option>)}
        </select>
        <Input placeholder="Actor name or email" value={filters.actor} onChange={(e) => set('actor', e.target.value)} className="w-52" />
        <Input placeholder="Record id" value={filters.entity_id} onChange={(e) => set('entity_id', e.target.value)} className="w-72" />
        <Input type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} className="w-40" />
        <Input type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} className="w-40" />
        <Button type="submit">Search</Button>
      </form>

      <Card>
        <CardContent className="p-0">
          {isLoading ? <p className="text-sm text-muted-foreground py-8 text-center">Loading...</p>
            : error ? <p className="text-sm text-destructive py-8 text-center">{error.message}</p>
            : rows.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground text-sm">
                <ScrollText className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" /> No entries match.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-muted/40">
                  <tr className="text-muted-foreground">
                    <th className="text-left font-medium p-2 w-40">When</th>
                    <th className="text-left font-medium p-2 w-44">Actor</th>
                    <th className="text-left font-medium p-2 w-36">Record</th>
                    <th className="text-left font-medium p-2 w-24">Action</th>
                    <th className="text-left font-medium p-2">Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="p-2 whitespace-nowrap">{new Date(r.at).toLocaleString()}</td>
                      <td className="p-2">{r.actor_name || <span className="font-mono text-muted-foreground">{r.actor_oid}</span>}</td>
                      <td className="p-2"><Badge variant="outline" className="text-[10px]">{r.entity_type}</Badge>
                        <p className="font-mono text-[10px] text-muted-foreground mt-0.5 break-all">{r.entity_id}</p></td>
                      <td className="p-2 capitalize">{r.action}</td>
                      <td className="p-2">
                        {r.changes.slice(0, 8).map(c => (
                          <p key={c.field}><span className="font-mono text-muted-foreground">{c.field}</span>: <span className="line-through text-muted-foreground">{show(c.from)}</span> {show(c.to)}</p>
                        ))}
                        {r.changes.length > 8 && <p className="text-muted-foreground">and {r.changes.length - 8} more</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </CardContent>
      </Card>
      <p className="text-[10px] text-muted-foreground mt-2">Showing the latest {rows.length} matching entries (up to 500). The log cannot be edited or deleted.</p>
    </div>
  );
}
