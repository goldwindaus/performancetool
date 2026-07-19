import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { Eye, EyeOff, ShieldCheck, ChevronDown, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';

export default function ProxySelector({ collapsed }) {
  const { proxyUser, setProxyUser } = useProxy();

  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });

  const employeeEmails = useMemo(() => new Set(employees.map(e => e.email).filter(Boolean)), [employees]);

  const owners = useMemo(() => {
    const seen = new Map();
    projects.forEach(p => {
      if (p.budget_owner_1_email && !seen.has(p.budget_owner_1_email)) {
        seen.set(p.budget_owner_1_email, p.budget_owner_1_name || p.budget_owner_1_email);
      }
      if (p.budget_owner_2_email && !seen.has(p.budget_owner_2_email)) {
        seen.set(p.budget_owner_2_email, p.budget_owner_2_name || p.budget_owner_2_email);
      }
      if (!p.budget_owner_1_email && !p.budget_owner_2_email && p.owner_email && !seen.has(p.owner_email)) {
        seen.set(p.owner_email, p.owner_name || p.owner_email);
      }
    });
    return Array.from(seen.entries())
      .filter(([email]) => employeeEmails.has(email))
      .map(([email, name]) => ({ email, name, role: 'owner' }));
  }, [projects, employeeEmails]);

  const employeeOptions = useMemo(() =>
    employees.map(e => ({ email: e.email, name: e.full_name, role: 'employee' })),
    [employees]
  );

  const lineManagers = useMemo(() => {
    const seen = new Set();
    const managerEmails = new Set(employees.map(e => e.line_manager_email).filter(Boolean));
    return employees
      .filter(e => managerEmails.has(e.email) && !seen.has(e.email) && seen.add(e.email))
      .map(e => ({ email: e.email, name: e.full_name, role: 'line_manager' }));
  }, [employees]);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const allOptions = useMemo(() => [
    ...owners.map(o => ({ ...o, group: 'Budget Owners' })),
    ...lineManagers.map(lm => ({ ...lm, group: 'Line Managers' })),
    ...employeeOptions.map(e => ({ ...e, group: 'Employees' })),
  ], [owners, lineManagers, employeeOptions]);

  const filtered = useMemo(() => {
    if (!search.trim()) return allOptions;
    const q = search.toLowerCase();
    return allOptions.filter(o => o.name?.toLowerCase().includes(q) || o.email?.toLowerCase().includes(q));
  }, [allOptions, search]);

  const handleSelect = (option) => {
    setProxyUser(option);
    setOpen(false);
    setSearch('');
  };

  const handleAdminSelect = () => {
    setProxyUser(null);
    setOpen(false);
    setSearch('');
  };

  if (collapsed) {
    return (
      <div className="flex justify-center py-2">
        <div className={`w-8 h-8 rounded-full flex items-center justify-center ${proxyUser ? 'bg-chart-3/20' : 'bg-sidebar-accent'}`}>
          <Eye className={`w-4 h-4 ${proxyUser ? 'text-chart-3' : 'text-sidebar-foreground/50'}`} />
        </div>
      </div>
    );
  }

  const roleColor = { owner: 'text-primary', line_manager: 'text-chart-2', employee: 'text-muted-foreground' };

  return (
    <div className="px-2 py-2 border-t border-sidebar-border relative" ref={ref}>
      <p className="text-[10px] uppercase tracking-wider text-sidebar-foreground/40 px-1 mb-1.5">View As</p>
      {proxyUser && (
        <Badge className="mb-2 w-full justify-center text-[10px] bg-chart-3/20 text-chart-3 border-chart-3/30 border">
          <Eye className="w-3 h-3 mr-1" />
          Viewing as {proxyUser.name.split(' ')[0]}
        </Badge>
      )}

      {/* Trigger button */}
      <button
        type="button"
        onClick={() => { setOpen(o => !o); setSearch(''); }}
        className="w-full flex items-center justify-between bg-sidebar-accent border border-sidebar-border text-sidebar-foreground text-xs h-8 rounded-md px-2 hover:bg-sidebar-accent/80 transition-colors"
      >
        <span className="flex items-center gap-1.5 truncate">
          {proxyUser ? <Eye className="w-3 h-3 flex-shrink-0" /> : <ShieldCheck className="w-3 h-3 flex-shrink-0" />}
          <span className="truncate">{proxyUser ? proxyUser.name : 'Admin View'}</span>
        </span>
        <ChevronDown className={`w-3 h-3 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {/* Dropdown — opens upward */}
      {open && (
        <div className="absolute left-2 right-2 bottom-full mb-1 z-50 bg-popover border border-border rounded-md shadow-lg overflow-hidden flex flex-col">
          {/* Results list */}
          <div className="max-h-64 overflow-y-auto">
            {!search.trim() && (
              <button
                type="button"
                onClick={handleAdminSelect}
                className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-muted text-left transition-colors text-foreground ${
                  !proxyUser ? 'bg-muted/60 font-semibold' : ''
                }`}
              >
                <ShieldCheck className="w-3 h-3 text-accent" />
                <span>Admin View</span>
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-xs text-muted-foreground">No results found</p>
            ) : (
              ['Budget Owners', 'Line Managers', 'Employees'].map(group => {
                const items = filtered.filter(o => o.group === group);
                if (!items.length) return null;
                return (
                  <div key={group}>
                    <p className="px-3 py-1 text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/30 font-medium">{group}</p>
                    {items.map(option => (
                      <button
                        key={option.email}
                        type="button"
                        onClick={() => handleSelect(option)}
                        className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-muted text-left transition-colors text-foreground ${
                          proxyUser?.email === option.email && proxyUser?.role === option.role ? 'bg-muted/60 font-semibold' : ''
                        }`}
                      >
                        <Eye className={`w-3 h-3 flex-shrink-0 ${roleColor[option.role]}`} />
                        <span className="truncate">{option.name}</span>
                      </button>
                    ))}
                  </div>
                );
              })
            )}
          </div>
          {/* Search — pinned at bottom */}
          <div className="p-2 border-t border-border">
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Search..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-7 text-xs pl-6 text-foreground placeholder:text-muted-foreground"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}