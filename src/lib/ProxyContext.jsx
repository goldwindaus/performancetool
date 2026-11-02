import React, { createContext, useContext, useMemo, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';

// The signed-in person's own roles, as a view selector. It never impersonates anyone: every option
// carries the signed-in email, and the server enforces what each role may see and do (guide §9).
const ProxyContext = createContext(null);

export function roleOptions(user) {
  if (!user) return [];
  const self = { email: user.email, name: user.employee?.full_name || user.name };
  const options = [];
  if (user.isDepartmentHead) options.push({ ...self, role: 'department_head' });
  if (user.isBudgetOwner) options.push({ ...self, role: 'owner' });
  if (user.isLineManager) options.push({ ...self, role: 'line_manager' });
  if (user.employee || !user.isAdmin) options.push({ ...self, role: 'employee' });
  return options;
}

export function ProxyProvider({ children }) {
  const { user } = useAuth();
  const options = useMemo(() => roleOptions(user), [user]);
  const [selected, setSelected] = useState(undefined);

  const fallback = user?.isAdmin ? null : options[0] ?? null;
  const proxyUser = selected === undefined ? fallback : selected;

  const setProxyUser = (option) => {
    if (option === null && !user?.isAdmin) return;
    if (option && !options.some(o => o.role === option.role)) return;
    setSelected(option);
  };

  return (
    <ProxyContext.Provider value={{ proxyUser, setProxyUser, options, isAdmin: !!user?.isAdmin }}>
      {children}
    </ProxyContext.Provider>
  );
}

export function useProxy() {
  return useContext(ProxyContext);
}
