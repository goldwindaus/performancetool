import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import PageHeader from '@/components/shared/PageHeader';
import ApprovalCard from '@/components/approvals/ApprovalCard';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Search, CheckSquare, Eye } from 'lucide-react';

export default function Approvals() {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('action_required');
  const { proxyUser } = useProxy();

  const { data: objectives = [] } = useQuery({ queryKey: ['objectives'], queryFn: () => apiClient.entities.Objective.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });
  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });

  const projectMap = {};
  projects.forEach(p => { projectMap[p.id] = p; });

  // Determine effective viewer
  const ownerEmail = proxyUser?.role === 'owner' ? proxyUser.email : null;
  const employeeEmail = proxyUser?.role === 'employee' ? proxyUser.email : null;
  const lineManagerEmail = proxyUser?.role === 'line_manager' ? proxyUser.email : null;

  // Build set of project IDs owned by the proxied budget owner (either owner 1, owner 2, or legacy owner_email)
  const ownedProjectIds = ownerEmail
    ? new Set(projects.filter(p =>
        p.budget_owner_1_email === ownerEmail ||
        p.budget_owner_2_email === ownerEmail ||
        p.owner_email === ownerEmail
      ).map(p => p.id))
    : null;

  // Build set of employee IDs in the line manager's team (including self)
  const teamEmployeeIds = lineManagerEmail
    ? (() => {
        const self = employees.find(e => e.email === lineManagerEmail);
        const team = employees.filter(e => e.line_manager_email === lineManagerEmail);
        const ids = new Set(team.map(e => e.id));
        if (self) ids.add(self.id);
        return ids;
      })()
    : null;

  const scopedObjectives = objectives.filter(o => {
    if (ownerEmail) return ownedProjectIds.has(o.project_id) || o.budget_owner_2_email === ownerEmail;
    if (employeeEmail) return o.employee_id === employees.find(e => e.email === employeeEmail)?.id || o.created_by === employeeEmail;
    if (lineManagerEmail) return teamEmployeeIds.has(o.employee_id) || o.line_manager_email === lineManagerEmail;
    return true;
  });

  const ACTION_STATUSES = ['pending_line_manager_review', 'pending_budget_owner_2_review', 'lm_adjustment_proposed', 'bo2_adjustment_proposed', 'pending_employee_acknowledgment', 'pending', 'adjustment_proposed'];
  const filteredByTab = scopedObjectives.filter(o => {
    if (tab === 'action_required') return ACTION_STATUSES.includes(o.approval_status);
    if (tab === 'approved') return ['approved', 'adjustment_accepted'].includes(o.approval_status);
    if (tab === 'rejected') return ['rejected', 'rejected_by_line_manager', 'rejected_by_budget_owner_2'].includes(o.approval_status);
    return true;
  });

  const filtered = filteredByTab.filter(o =>
    o.employee_name?.toLowerCase().includes(search.toLowerCase()) ||
    o.title?.toLowerCase().includes(search.toLowerCase()) ||
    o.project_code?.toLowerCase().includes(search.toLowerCase())
  );

  const actionCount = scopedObjectives.filter(o => ACTION_STATUSES.includes(o.approval_status)).length;

  const viewerRole = !proxyUser ? 'admin' : proxyUser.role === 'owner' ? 'budget_owner' : proxyUser.role;
  const viewerEmail = proxyUser?.email;
  const viewerEmployeeId = viewerEmail ? employees.find(e => e.email === viewerEmail)?.id : null;

  const description = proxyUser
    ? proxyUser.role === 'owner'
      ? `Viewing approval queue as ${proxyUser.name} — showing only their cost centres`
      : proxyUser.role === 'line_manager'
        ? `Viewing approval queue as ${proxyUser.name} — showing own and team objectives`
        : `Viewing objectives submitted by ${proxyUser.name}`
    : 'Review and manage employee objectives across the approval workflow';

  return (
    <div>
      <div className="flex items-start justify-between mb-1">
        <PageHeader
          title="Approval Queue"
          description={description}
        />
        {proxyUser && (
          <Badge className={`mt-1 flex-shrink-0 gap-1.5 ${proxyUser.role === 'owner' ? 'bg-primary/10 text-primary border-primary/20' : proxyUser.role === 'line_manager' ? 'bg-accent/10 text-accent border-accent/20' : 'bg-muted text-muted-foreground'} border`}>
            <Eye className="w-3 h-3" />
            {proxyUser.role === 'owner' ? 'Budget Owner View' : proxyUser.role === 'line_manager' ? 'Line Manager View' : 'Employee View'}
          </Badge>
        )}
      </div>



      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search objectives..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            {/* An administrator can act on none of these (decision 22), so the tab says what they are. */}
            <TabsTrigger value="action_required">{viewerRole === 'admin' ? 'In Approval' : 'Action Required'} {actionCount > 0 && `(${actionCount})`}</TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
            <TabsTrigger value="rejected">Rejected</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <CheckSquare className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
            <p>No objectives in this category</p>
            {proxyUser && <p className="text-xs mt-1">Scope: {proxyUser.name}</p>}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map(obj => (
            <ApprovalCard
              key={obj.id}
              objective={obj}
              project={projectMap[obj.project_id]}
              viewerRole={viewerRole}
              viewerEmail={viewerEmail}
              viewerEmployeeId={viewerEmployeeId}
            />
          ))}
        </div>
      )}
    </div>
  );
}