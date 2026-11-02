import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';

// The maintained lists (guide §10.5, §10.9), read from the server instead of hard-coded in each form.
// options() offers active values only, plus the record's current value so an edit never loses it.
export function useReferenceData() {
  const { data: values = [] } = useQuery({ queryKey: ['reference-values'], queryFn: () => apiClient.referenceValues.list() });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => apiClient.entities.Department.list() });

  return useMemo(() => {
    const byCategory = {};
    values.forEach(v => { (byCategory[v.category] ||= []).push(v); });
    const deptList = departments
      .map(d => ({ code: d.code, label: d.name, is_active: d.is_active }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const listFor = category => (category === 'department' ? deptList : byCategory[category] || []);

    return {
      values,
      departments,
      label(category, code) {
        if (!code) return '';
        return listFor(category).find(v => v.code === code)?.label || code;
      },
      options(category, current) {
        return listFor(category).filter(v => v.is_active || v.code === current);
      },
    };
  }, [values, departments]);
}

// The three criteria-tier labels (guide §12.4), keyed by tier code: ME, EE, OS.
export function useTierLabels() {
  const ref = useReferenceData();
  return useMemo(() => ({
    ME: ref.label('criteria_tier', 'ME'),
    EE: ref.label('criteria_tier', 'EE'),
    OS: ref.label('criteria_tier', 'OS'),
  }), [ref]);
}
