import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import ProxySelector from './ProxySelector';
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  PieChart,
  ClipboardList,
  CheckSquare,
  Wind,
  ChevronLeft,
  ChevronRight,
  CalendarCheck,
  Building2,
  ListChecks,
  Briefcase,
  ScrollText,
  LogOut,
  Menu }
from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';

const navSections = [
  {
    label: null,
    items: [
      { label: 'Dashboard', icon: LayoutDashboard, path: '/' },
    ]
  },
  {
    label: 'FTE Allocation',
    items: [
      { label: 'Annual FTE Forecast', icon: PieChart, path: '/fte-allocation' },
      { label: 'Monthly FTE Actuals', icon: CalendarCheck, path: '/fte-actuals' },
      { label: 'FTE Approvals', icon: CheckSquare, path: '/fte-approvals' },
    ]
  },
  {
    label: 'Performance & Objectives',
    items: [
      { label: 'Performance Plans', icon: ClipboardList, path: '/performance-plans' },
      { label: 'Performance Approvals', icon: CheckSquare, path: '/approvals' },
      { label: 'Budget Owner Portal', icon: Briefcase, path: '/budget-owner' },
    ]
  },
  {
    label: 'System',
    items: [
      { label: 'Cost Centres', icon: FolderKanban, path: '/projects' },
      { label: 'Employees', icon: Users, path: '/employees' },
      { label: 'Departments', icon: Building2, path: '/departments' },
      { label: 'Reference Data', icon: ListChecks, path: '/reference-data' },
      { label: 'Audit Log', icon: ScrollText, path: '/audit-log', adminOnly: true },
    ]
  },
];


export default function Sidebar({ collapsed, setCollapsed }) {
  const location = useLocation();
  const { user, logout } = useAuth();

  return (
    <>
      {/* Mobile overlay */}
      {!collapsed &&
      <div
        className="fixed inset-0 bg-black/40 z-40 lg:hidden"
        onClick={() => setCollapsed(true)} />

      }

      <aside
        className={cn(
          "fixed top-0 left-0 h-full z-50 bg-sidebar text-sidebar-foreground transition-all duration-300 flex flex-col",
          collapsed ? "w-0 lg:w-16 overflow-hidden" : "w-64"
        )}>
        
        {/* Header */}
        <div className="flex items-center gap-3 px-4 h-16 border-b border-sidebar-border flex-shrink-0">
          <div className="w-8 h-8 rounded-lg bg-sidebar-primary flex items-center justify-center flex-shrink-0">
            <Wind className="w-4 h-4 text-sidebar-primary-foreground" />
          </div>
          {!collapsed &&
          <div className="overflow-hidden">
              <h1 className="text-sm font-bold text-sidebar-primary-foreground tracking-tight whitespace-nowrap">Goldwind Australia</h1>
              <p className="text-[10px] text-sidebar-foreground/60 whitespace-nowrap">Performance & FTE Allocation</p>
            </div>
          }
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 px-2 overflow-y-auto">
          {navSections.map((section, si) => (
            <div key={si} className={si > 0 ? 'mt-4' : ''}>
              {section.label && !collapsed && (
                <p className="text-[10px] font-semibold uppercase tracking-widest text-sidebar-foreground/40 px-3 mb-1">
                  {section.label}
                </p>
              )}
              {section.label && collapsed && si > 0 && (
                <div className="border-t border-sidebar-border mx-2 mb-2" />
              )}
              <div className="space-y-0.5">
                {section.items.filter(item => !item.adminOnly || user?.isAdmin).map((item) => {
                  const isActive = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => { if (window.innerWidth < 1024) setCollapsed(true); }}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
                        isActive
                          ? 'bg-sidebar-primary text-sidebar-primary-foreground shadow-md'
                          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                      )}
                    >
                      <item.icon className="w-4 h-4 flex-shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Proxy Selector */}
        <ProxySelector collapsed={collapsed} />

        {/* Signed-in user */}
        <div className="px-3 py-2 border-t border-sidebar-border flex items-center gap-2">
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-sidebar-foreground truncate">{user?.name}</p>
              <p className="text-[10px] text-sidebar-foreground/50 truncate">{user?.email}</p>
            </div>
          )}
          <button
            onClick={logout}
            title="Sign out"
            className="p-2 rounded-lg text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors">
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {/* Collapse toggle (desktop only) */}
        <div className="hidden lg:flex p-3 border-t border-sidebar-border">
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="w-full flex items-center justify-center py-2 rounded-lg text-sidebar-foreground/50 hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors">
            
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Mobile menu button */}
      <Button
        variant="ghost"
        size="icon"
        className="fixed top-3 left-3 z-30 lg:hidden"
        onClick={() => setCollapsed(false)}>
        
        <Menu className="w-5 h-5" />
      </Button>
    </>);

}