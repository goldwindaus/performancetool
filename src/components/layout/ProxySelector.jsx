import React from 'react';
import { useProxy } from '@/lib/ProxyContext';
import { Eye, ShieldCheck } from 'lucide-react';

const ROLE_LABELS = { department_head: 'Department Head', owner: 'Budget Owner', line_manager: 'Line Manager', employee: 'Employee' };

export default function ProxySelector({ collapsed }) {
  const { proxyUser, setProxyUser, options, isAdmin } = useProxy();
  const choices = [...(isAdmin ? [null] : []), ...options];

  if (choices.length <= 1) return null;

  if (collapsed) {
    return (
      <div className="flex justify-center py-2">
        <div className="w-8 h-8 rounded-full flex items-center justify-center bg-sidebar-accent" title={proxyUser ? ROLE_LABELS[proxyUser.role] : 'Admin View'}>
          {proxyUser ? <Eye className="w-4 h-4 text-sidebar-foreground/70" /> : <ShieldCheck className="w-4 h-4 text-sidebar-foreground/70" />}
        </div>
      </div>
    );
  }

  return (
    <div className="px-2 py-2 border-t border-sidebar-border">
      <p className="text-[10px] uppercase tracking-wider text-sidebar-foreground/40 px-1 mb-1.5">Working as</p>
      <div className="space-y-0.5">
        {choices.map(option => {
          const active = option === null ? proxyUser === null : proxyUser?.role === option.role;
          return (
            <button
              key={option ? option.role : 'admin'}
              type="button"
              onClick={() => setProxyUser(option)}
              className={`w-full flex items-center gap-2 px-2 h-7 rounded-md text-xs text-left transition-colors ${
                active ? 'bg-sidebar-accent text-sidebar-foreground font-semibold' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60'
              }`}
            >
              {option ? <Eye className="w-3 h-3 flex-shrink-0" /> : <ShieldCheck className="w-3 h-3 flex-shrink-0" />}
              <span className="truncate">{option ? ROLE_LABELS[option.role] : 'Admin View'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
