import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

// Header names accepted for each field, compared lower-case with spaces and dashes as underscores.
const HEADERS = {
  oa_number: ['oa_number', 'oa', 'employee_oa', 'oa_no'],
  email: ['email', 'employee_email'],
  cost_centre_code: ['cost_centre_code', 'cost_centre', 'project_code', 'cc_code', 'code'],
  q1_fte: ['q1_fte', 'q1'],
  q2_fte: ['q2_fte', 'q2'],
  q3_fte: ['q3_fte', 'q3'],
  q4_fte: ['q4_fte', 'q4'],
};

function toRows(sheetRows) {
  return sheetRows.map(raw => {
    const norm = Object.fromEntries(Object.entries(raw).map(([k, v]) => [String(k).trim().toLowerCase().replace(/[\s-]+/g, '_'), v]));
    const row = {};
    for (const [field, names] of Object.entries(HEADERS)) {
      const hit = names.find(n => norm[n] !== undefined && norm[n] !== '');
      if (hit) row[field] = typeof norm[hit] === 'string' ? norm[hit].trim() : norm[hit];
    }
    return row;
  }).filter(r => Object.keys(r).length > 0);
}

// Guide §11.1, decision 26: Finance uploads the quarterly forecast collected at annual budgeting. The
// server checks the whole file against the contracted-FTE cap and the input blocks, and saves all or nothing.
export default function ForecastUploadDialog({ open, onClose }) {
  const [year, setYear] = useState(new Date().getFullYear() + 1);
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [errors, setErrors] = useState([]);
  const qc = useQueryClient();

  const upload = useMutation({
    mutationFn: () => apiClient.fte.uploadForecast(Number(year), rows),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['allocations'] });
      toast.success(`${r.year} forecast uploaded: ${r.created} new, ${r.updated} changed, ${r.unchanged} unchanged`);
      setRows([]); setFileName(''); setErrors([]);
      onClose();
    },
    onError: (e) => { setErrors(e.details || [e.message]); toast.error(e.message); },
  });

  const readFile = async (file) => {
    setErrors([]);
    setFileName(file?.name || '');
    if (!file) { setRows([]); return; }
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = book.Sheets[book.SheetNames[0]];
    setRows(toRows(XLSX.utils.sheet_to_json(sheet, { defval: '' })));
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Upload Annual Forecast</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            One row per employee and cost centre, with columns <span className="font-mono">oa_number</span> (or <span className="font-mono">email</span>),
            {' '}<span className="font-mono">cost_centre_code</span> and <span className="font-mono">q1_fte</span> to <span className="font-mono">q4_fte</span>.
            Rows already in the system for that year are updated; allocations not in the file are left as they are.
            If any row fails, nothing is saved.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Year</Label>
              <Input type="number" value={year} onChange={(e) => setYear(e.target.value)} />
            </div>
            <div className="space-y-1.5 col-span-2">
              <Label>File (.xlsx or .csv)</Label>
              <Input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => readFile(e.target.files?.[0])} />
            </div>
          </div>
          {fileName && <p className="text-xs">{fileName}: {rows.length} row(s) read</p>}
          {errors.length > 0 && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs space-y-1 max-h-48 overflow-y-auto">
              {errors.map((e, i) => <p key={i} className="text-destructive">{e}</p>)}
            </div>
          )}
          <Button className="w-full" disabled={!rows.length || upload.isPending} onClick={() => upload.mutate()}>
            {upload.isPending ? 'Uploading...' : `Upload ${rows.length} row(s) for ${year}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
