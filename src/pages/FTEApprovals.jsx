import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { getEmployeesInReportingChain } from '@/utils/employeeHierarchy';
import PageHeader from '@/components/shared/PageHeader';
import ActualCard from '@/components/actuals/ActualCard';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Search, Clock, CheckCircle2, FileEdit, User, FolderOpen } from 'lucide-react';
import ProjectApprovalsCard from '@/components/approvals/ProjectApprovalsCard';

export default function FTEApprovals() {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('pending');
  const [viewMode, setViewMode] = useState('employee');
  const { proxyUser } = useProxy();

  const { data: actuals = [] } = useQuery({ queryKey: ['fte-actuals'], queryFn: () => apiClient.entities.FTEActual.list() });
  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });

  const viewerEmail = proxyUser?.email;
  const isAdmin = !proxyUser;
  // §11.2: decisions are offered in the Department Head view only; every other view of this page is read-only.
  const canDecide = proxyUser?.role === 'department_head';

  // Filter actuals based on role
  const scopedActuals = useMemo(() => {
    if (isAdmin) return actuals;

    // §11.2: a Department Head sees and decides the actuals they approve.
    if (proxyUser.role === 'department_head') {
      return actuals.filter(a => a.approver_email === viewerEmail);
    }

    // The Budget Owner sees what is charged to their cost centres, read-only.
    if (proxyUser.role === 'owner') {
      const myProjectIds = new Set(
        projects.filter(p => p.budget_owner_2_email === viewerEmail || p.budget_owner_1_email === viewerEmail).map(p => p.id)
      );
      return actuals.filter(a => myProjectIds.has(a.project_id));
    }

    if (proxyUser.role === 'line_manager') {
      const chainIds = getEmployeesInReportingChain(viewerEmail, employees);
      return actuals.filter(a => chainIds.has(a.employee_id));
    }

    if (proxyUser.role === 'employee') {
      const emp = employees.find(e => e.email === viewerEmail);
      return actuals.filter(a => a.employee_id === emp?.id);
    }

    return [];
  }, [actuals, proxyUser, viewerEmail, isAdmin, employees, projects]);

  const filteredByTab = useMemo(() => {
    if (tab === 'pending') return scopedActuals.filter(a => a.status === 'submitted');
    if (tab === 'approved') return scopedActuals.filter(a => a.status === 'approved');
    if (tab === 'draft') return scopedActuals.filter(a => a.status === 'draft');
    return scopedActuals;
  }, [scopedActuals, tab]);

  const filtered = useMemo(() => {
    if (!search.trim()) return filteredByTab;
    const q = search.toLowerCase();
    return filteredByTab.filter(a =>
      a.employee_name?.toLowerCase().includes(q) ||
      a.project_code?.toLowerCase().includes(q) ||
      a.project_name?.toLowerCase().includes(q)
    );
  }, [filteredByTab, search]);

  const counts = useMemo(() => ({
    pending: scopedActuals.filter(a => a.status === 'submitted').length,
    approved: scopedActuals.filter(a => a.status === 'approved').length,
    draft: scopedActuals.filter(a => a.status === 'draft').length,
  }), [scopedActuals]);

  return (
    <div>
      <PageHeader
        title="FTE Approvals"
        description={proxyUser?.role === 'department_head'
          ? 'Approve or reject the monthly FTE actuals of your department'
          : 'Monthly FTE actuals and their approval status. Each is approved by the employee\'s Department Head'}
      />

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        {[
          { label: 'Draft', count: counts.draft, icon: FileEdit, color: 'text-muted-foreground' },
          { label: 'Pending Approval', count: counts.pending, icon: Clock, color: 'text-amber-500' },
          { label: 'Approved', count: counts.approved, icon: CheckCircle2, color: 'text-accent' },
        ].map(({ label, count, icon: Icon, color }) => (
          <Card key={label}>
            <CardContent className="p-4 flex items-center gap-3">
              <Icon className={`w-5 h-5 ${color}`} />
              <div>
                <p className="text-2xl font-bold">{count}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search employee or project..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="pending" className="gap-1">
              Pending {counts.pending > 0 && <Badge variant="secondary" className="text-[10px] px-1">{counts.pending}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="draft">Draft</TabsTrigger>
          </TabsList>
        </Tabs>
        <Tabs value={viewMode} onValueChange={setViewMode}>
          <TabsList>
            <TabsTrigger value="employee" className="gap-2"><User className="w-3.5 h-3.5" /> By Employee</TabsTrigger>
            <TabsTrigger value="project" className="gap-2"><FolderOpen className="w-3.5 h-3.5" /> By Project</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <FileEdit className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
            <p>No actuals in this category</p>
          </CardContent>
        </Card>
      ) : viewMode === 'employee' ? (
        (() => {
          const byEmp = {};
          filtered.forEach(a => {
            if (!byEmp[a.employee_id]) byEmp[a.employee_id] = { name: a.employee_name, actuals: [] };
            byEmp[a.employee_id].actuals.push(a);
          });
          return (
            <div className="space-y-4">
              {Object.entries(byEmp).map(([empId, { name, actuals: empActuals }]) => (
                <div key={empId}>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 px-1">{name}</p>
                  <div className="space-y-2">
                    {empActuals.map(actual => (
                      <ActualCard key={actual.id} actual={actual} currentUserEmail={viewerEmail} isAdmin={isAdmin} canDecide={canDecide} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          );
        })()
      ) : (
        (() => {
          // Projects that match the current tab/search filter
          const filteredProjIds = new Set(filtered.map(a => a.project_id));
          // Group ALL scoped actuals by project so cards show full year data
          const allByProj = {};
          scopedActuals.forEach(a => {
            if (!allByProj[a.project_id]) allByProj[a.project_id] = { code: a.project_code, name: a.project_name, actuals: [] };
            allByProj[a.project_id].actuals.push(a);
          });
          return (
            <div className="space-y-4">
              {Object.entries(allByProj)
                .filter(([projId]) => filteredProjIds.has(projId))
                .map(([projId, { code, name, actuals: projActuals }]) => (
                  <ProjectApprovalsCard
                    key={projId}
                    projectCode={code}
                    projectName={name}
                    actuals={projActuals}
                    currentUserEmail={viewerEmail}
                    isAdmin={isAdmin}
                    canDecide={canDecide}
                  />
                ))}
            </div>
          );
        })()
      )}
    </div>
  );
}