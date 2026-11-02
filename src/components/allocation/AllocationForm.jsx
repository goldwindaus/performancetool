import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

const QUARTERS = ['q1', 'q2', 'q3', 'q4'];
const QUARTER_LABELS = {
  q1: 'Q1 (Jan–Mar)',
  q2: 'Q2 (Apr–Jun)',
  q3: 'Q3 (Jul–Sep)',
  q4: 'Q4 (Oct–Dec)',
};

export default function AllocationForm({ employees, projects, allocations, preSelectedEmployee, initial, onClose }) {
  const isEditing = !!initial;
  const [employeeId, setEmployeeId] = useState(initial?.employee_id || preSelectedEmployee?.id || '');
  const [empSearch, setEmpSearch] = useState('');
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const empRef = useRef(null);
  const [projectId, setProjectId] = useState(initial?.project_id || '');
  const [quarters, setQuarters] = useState({
    q1: initial?.q1_fte != null ? String(initial.q1_fte) : '',
    q2: initial?.q2_fte != null ? String(initial.q2_fte) : '',
    q3: initial?.q3_fte != null ? String(initial.q3_fte) : '',
    q4: initial?.q4_fte != null ? String(initial.q4_fte) : '',
  });
  const queryClient = useQueryClient();

  const selectedEmployee = employees.find(e => e.id === employeeId);
  const selectedProject = projects.find(p => p.id === projectId);
  const year = initial?.year || new Date().getFullYear();
  // Guide §10.1: the ceiling is the employee's contracted FTE, not a literal 1.0. The server enforces it too.
  const contractedFte = Number(selectedEmployee?.total_fte ?? preSelectedEmployee?.total_fte ?? 1);

  const filteredEmployees = useMemo(() => {
    if (!empSearch.trim()) return employees.filter(e => e.status === 'active');
    const q = empSearch.toLowerCase();
    return employees.filter(e => e.status === 'active' && (
      e.full_name?.toLowerCase().includes(q) || e.oa_number?.toLowerCase().includes(q)
    ));
  }, [employees, empSearch]);

  useEffect(() => {
    const handler = (e) => { if (empRef.current && !empRef.current.contains(e.target)) setEmpDropdownOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Per-quarter capacity already used by this employee on OTHER projects in the same year (exclude current record when editing)
  const quarterlyUsed = useMemo(() => {
    if (!employeeId) return { q1: 0, q2: 0, q3: 0, q4: 0 };
    const empAllocs = allocations.filter(a =>
      a.employee_id === employeeId &&
      a.year === year &&
      a.project_id !== projectId &&
      (!isEditing || a.id !== initial?.id)
    );
    return {
      q1: empAllocs.reduce((s, a) => s + (a.q1_fte || 0), 0),
      q2: empAllocs.reduce((s, a) => s + (a.q2_fte || 0), 0),
      q3: empAllocs.reduce((s, a) => s + (a.q3_fte || 0), 0),
      q4: empAllocs.reduce((s, a) => s + (a.q4_fte || 0), 0),
    };
  }, [employeeId, projectId, allocations, isEditing, initial, year]);

  const quarterlyRemaining = useMemo(() => ({
    q1: Math.max(contractedFte - quarterlyUsed.q1, 0),
    q2: Math.max(contractedFte - quarterlyUsed.q2, 0),
    q3: Math.max(contractedFte - quarterlyUsed.q3, 0),
    q4: Math.max(contractedFte - quarterlyUsed.q4, 0),
  }), [quarterlyUsed, contractedFte]);

  const yearlyAverage = useMemo(() => {
    const vals = QUARTERS.map(q => Number(quarters[q]) || 0);
    return vals.reduce((s, v) => s + v, 0) / 4;
  }, [quarters]);

  const setQuarter = (q, value) => setQuarters(prev => ({ ...prev, [q]: value }));

  const saveMutation = useMutation({
    mutationFn: (data) => isEditing
      ? apiClient.entities.FTEAllocation.update(initial.id, data)
      : apiClient.entities.FTEAllocation.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['allocations'] });
      toast.success(isEditing ? 'Allocation updated' : 'Allocation added');
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });

  const handleSubmit = (e) => {
    e.preventDefault();

    for (const q of QUARTERS) {
      const val = Number(quarters[q]) || 0;
      if (val < 0 || val > contractedFte + 0.001) {
        toast.error(`${QUARTER_LABELS[q]} FTE must be between 0 and the contracted ${contractedFte.toFixed(2)}`);
        return;
      }
      if (val > quarterlyRemaining[q] + 0.001) {
        toast.error(`${QUARTER_LABELS[q]}: only ${quarterlyRemaining[q].toFixed(2)} FTE remaining for this employee`);
        return;
      }
    }

    if (yearlyAverage === 0) {
      toast.error('Please enter at least one quarterly FTE value');
      return;
    }

    // Prevent duplicate employee+project allocation
    if (!isEditing) {
      const duplicate = allocations.find(a => a.employee_id === employeeId && a.project_id === projectId && a.year === year);
      if (duplicate) {
        toast.error(`${selectedEmployee?.full_name} already has an allocation for ${selectedProject?.code}. Edit the existing one instead.`);
        return;
      }
    }

    const q1 = Number(quarters.q1) || 0;
    const q2 = Number(quarters.q2) || 0;
    const q3 = Number(quarters.q3) || 0;
    const q4 = Number(quarters.q4) || 0;
    const totalFTE = selectedEmployee?.total_fte || 1;

    saveMutation.mutate({
      employee_id: employeeId,
      employee_name: selectedEmployee?.full_name,
      employee_oa: selectedEmployee?.oa_number,
      project_id: projectId,
      project_code: selectedProject?.code,
      project_name: selectedProject?.name,
      q1_fte: q1,
      q2_fte: q2,
      q3_fte: q3,
      q4_fte: q4,
      yearly_average_fte: yearlyAverage,
      fte_value: yearlyAverage,
      percentage: Math.round((yearlyAverage / totalFTE) * 100),
      year,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!preSelectedEmployee && !isEditing && (
        <div className="space-y-1.5" ref={empRef}>
          <Label>Employee *</Label>
          <div className="relative">
            <Input
              placeholder="Search by name or OA number..."
              value={selectedEmployee && !empDropdownOpen ? `${selectedEmployee.full_name} (${selectedEmployee.oa_number})` : empSearch}
              onChange={(e) => { setEmpSearch(e.target.value); setEmpDropdownOpen(true); setEmployeeId(''); }}
              onFocus={() => { setEmpDropdownOpen(true); setEmpSearch(''); }}
              autoComplete="off"
            />
            {empDropdownOpen && (
              <div className="absolute z-50 w-full mt-1 bg-background border rounded-md shadow-md max-h-52 overflow-y-auto">
                {filteredEmployees.length === 0 ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground">No employees found</div>
                ) : filteredEmployees.map(e => (
                  <div
                    key={e.id}
                    className="px-3 py-2 text-sm hover:bg-muted cursor-pointer"
                    onMouseDown={() => { setEmployeeId(e.id); setEmpSearch(''); setEmpDropdownOpen(false); setProjectId(''); setQuarters({ q1: '', q2: '', q3: '', q4: '' }); }}
                  >
                    <span className="font-medium">{e.full_name}</span>
                    <span className="text-muted-foreground ml-2 text-xs">{e.oa_number} · {e.position}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {selectedEmployee && <p className="text-xs text-muted-foreground">Selected: {selectedEmployee.full_name} ({selectedEmployee.oa_number})</p>}
        </div>
      )}
      {preSelectedEmployee && (
        <div className="p-3 bg-muted/50 rounded-lg text-sm">
          <span className="font-medium">{preSelectedEmployee.full_name}</span>
          <span className="text-muted-foreground ml-2">{preSelectedEmployee.oa_number}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label>Cost Centre *</Label>
        <Select value={projectId} onValueChange={setProjectId} disabled={!employeeId || isEditing}>
          <SelectTrigger><SelectValue placeholder="Select project" /></SelectTrigger>
          <SelectContent>
            {projects.filter(p => {
              if (p.status !== 'active') return false;
              if (!employeeId || isEditing) return true;
              // Exclude projects already allocated to this employee this year
              return !allocations.some(a => a.employee_id === employeeId && a.project_id === p.id && a.year === year);
            }).map(p => (
              <SelectItem key={p.id} value={p.id}>{p.code} — {p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {employeeId && (
        <div className="space-y-3 border rounded-lg p-4 bg-muted/20">
          <div>
            <p className="text-xs font-semibold">Quarterly FTE Allocation</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Enter FTE per quarter (0–{contractedFte.toFixed(2)}, the contracted FTE). Capacity shown is remaining across <em>all</em> cost centres for this employee in {year}.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {QUARTERS.map(q => {
              const val = Number(quarters[q]) || 0;
              const remaining = quarterlyRemaining[q];
              const isOver = val > remaining + 0.001;
              return (
                <div key={q} className="space-y-1">
                  <Label className="text-xs">
                    {QUARTER_LABELS[q]}
                    <span className="ml-1 text-muted-foreground font-normal text-[10px]">(max {remaining.toFixed(2)})</span>
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max={contractedFte}
                    value={quarters[q]}
                    onChange={(e) => setQuarter(q, e.target.value)}
                    className={isOver ? 'border-destructive focus-visible:ring-destructive' : ''}
                    placeholder="0.00"
                  />
                  {isOver && <p className="text-[10px] text-destructive font-medium">Exceeds remaining capacity</p>}
                </div>
              );
            })}
          </div>
          {yearlyAverage > 0 && (
            <div className="p-2.5 bg-primary/5 border border-primary/20 rounded-md text-xs flex items-center justify-between">
              <span className="text-muted-foreground">Yearly Average FTE (annualised)</span>
              <strong className="text-primary text-sm">{yearlyAverage.toFixed(3)} FTE ({Math.round(yearlyAverage * 100)}%)</strong>
            </div>
          )}
        </div>
      )}

      <Button type="submit" className="w-full" disabled={saveMutation.isPending || !employeeId || !projectId}>
        {saveMutation.isPending ? 'Saving...' : (isEditing ? 'Update Allocation' : 'Add Allocation')}
      </Button>
    </form>
  );
}