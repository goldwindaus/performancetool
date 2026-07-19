import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Search, ClipboardList, Plus, ArrowRight, CheckCircle2, AlertCircle, Clock, FileEdit } from 'lucide-react';

const statusConfig = {
  draft: { label: 'Draft', color: 'bg-muted text-muted-foreground', icon: FileEdit },
  submitted: { label: 'Submitted', color: 'bg-primary/15 text-primary', icon: Clock },
  under_review: { label: 'Under Review', color: 'bg-chart-3/15 text-chart-3', icon: Clock },
  approved: { label: 'Approved', color: 'bg-accent/15 text-accent', icon: CheckCircle2 },
  revision_requested: { label: 'Revision Needed', color: 'bg-destructive/15 text-destructive', icon: AlertCircle },
};

export default function PerformancePlans() {
  const [search, setSearch] = useState('');
  const { proxyUser } = useProxy();
  const isAdmin = !proxyUser;

  const { data: plans = [] } = useQuery({ queryKey: ['plans'], queryFn: () => apiClient.entities.PerformancePlan.list() });
  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: objectives = [] } = useQuery({ queryKey: ['objectives'], queryFn: () => apiClient.entities.Objective.list() });
  const { data: allocations = [] } = useQuery({ queryKey: ['allocations'], queryFn: () => apiClient.entities.FTEAllocation.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });

  // Determine visible employee IDs based on proxy role
  const visibleEmployeeIds = useMemo(() => {
    if (!proxyUser || proxyUser.role === 'owner') return null; // admin & budget owner see all plans
    if (proxyUser.role === 'employee') {
      const emp = employees.find(e => e.email === proxyUser.email);
      return emp ? new Set([emp.id]) : new Set();
    }
    if (proxyUser.role === 'line_manager') {
      const self = employees.find(e => e.email === proxyUser.email);
      const team = employees.filter(e => e.line_manager_email === proxyUser.email);
      const ids = new Set(team.map(e => e.id));
      if (self) ids.add(self.id);
      return ids;
    }
    return null;
  }, [proxyUser, employees]);

  // For budget owners: build the set of project IDs they own
  const budgetOwnerProjectIds = useMemo(() => {
    if (proxyUser?.role !== 'owner') return null;
    return new Set(
      projects
        .filter(p =>
          p.budget_owner_1_email === proxyUser.email ||
          p.budget_owner_2_email === proxyUser.email ||
          p.owner_email === proxyUser.email
        )
        .map(p => p.id)
    );
  }, [proxyUser, projects]);

  // Enrich plans with employee info and objectives (filtered for budget owner)
  const enrichedPlans = useMemo(() => plans.map(plan => {
    const employee = employees.find(e => e.id === plan.employee_id);
    // Budget owners only see objectives on their cost centres
    const planObjectives = budgetOwnerProjectIds
      ? objectives.filter(o => o.plan_id === plan.id && budgetOwnerProjectIds.has(o.project_id))
      : objectives.filter(o => o.plan_id === plan.id);
    const empAllocations = allocations.filter(a => a.employee_id === plan.employee_id);
    const totalWeighting = planObjectives.reduce((s, o) => s + (o.weighting || 0), 0);
    const allApproved = planObjectives.length > 0 && planObjectives.every(o => o.approval_status === 'approved');
    
    return { ...plan, employee, objectives: planObjectives, empAllocations, totalWeighting, allApproved };
  }), [plans, employees, objectives, allocations, budgetOwnerProjectIds]);

  // Budget owners see all plans (but with filtered objectives); others are scoped by employee
  const filtered = enrichedPlans.filter(p => {
    // For budget owners, only show plans that have at least one relevant objective
    if (budgetOwnerProjectIds && p.objectives.length === 0) return false;
    if (visibleEmployeeIds !== null && !visibleEmployeeIds.has(p.employee_id)) return false;
    const q = search.toLowerCase();
    return p.employee?.full_name?.toLowerCase().includes(q) || p.employee?.oa_number?.toLowerCase().includes(q);
  });

  // Employees without a plan (only show to admin)
  const employeesWithPlan = new Set(plans.map(p => p.employee_id));
  const employeesWithoutPlan = isAdmin
    ? employees.filter(e => e.status === 'active' && !employeesWithPlan.has(e.id))
    : [];

  return (
    <div>
      <PageHeader
        title="Performance Plans"
        description={
          proxyUser?.role === 'owner'
            ? `Viewing as ${proxyUser.name} — showing plans with objectives on their cost centres`
            : "Create and manage employee performance plans aligned with FTE allocations"
        }
      >
        {isAdmin && (
          <Link to="/performance-plans/create">
            <Button className="gap-2"><Plus className="w-4 h-4" /> Create Plan</Button>
          </Link>
        )}
      </PageHeader>

      <div className="mb-6 relative max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Search by employee..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
      </div>

      {employeesWithoutPlan.length > 0 && (
        <Card className="mb-6 border-chart-3/30 bg-chart-3/5">
          <CardContent className="py-3">
            <p className="text-sm text-chart-3 font-medium">
              {employeesWithoutPlan.length} employee{employeesWithoutPlan.length > 1 ? 's' : ''} without a performance plan:
              <span className="font-normal ml-1 text-muted-foreground">
                {employeesWithoutPlan.slice(0, 5).map(e => e.full_name).join(', ')}
                {employeesWithoutPlan.length > 5 && ` and ${employeesWithoutPlan.length - 5} more`}
              </span>
            </p>
          </CardContent>
        </Card>
      )}

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <ClipboardList className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
            <p>No performance plans yet</p>
            <Link to="/performance-plans/create">
              <Button variant="outline" className="mt-3">Create First Plan</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filtered.map(plan => {
            const sc = statusConfig[plan.status] || statusConfig.draft;
            const StatusIcon = sc.icon;

            return (
              <Link key={plan.id} to={`/performance-plans/${plan.id}`}>
                <Card className="hover:shadow-md transition-shadow cursor-pointer">
                  <CardContent className="p-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">
                          {plan.employee?.full_name?.charAt(0) || '?'}
                        </div>
                        <div>
                          <p className="font-semibold">{plan.employee?.full_name || 'Unknown'}</p>
                          <p className="text-xs text-muted-foreground">{plan.employee?.oa_number} · {plan.employee?.position} · {plan.year}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">{plan.objectives.length} objectives</p>
                          <p className={`text-xs font-medium ${plan.totalWeighting === 100 ? 'text-accent' : 'text-chart-3'}`}>
                            {plan.totalWeighting}% weighted
                          </p>
                        </div>
                        <Badge className={`${sc.color} gap-1`}>
                          <StatusIcon className="w-3 h-3" />
                          {sc.label}
                        </Badge>
                        {plan.alignment_valid === false && (
                          <Badge className="bg-destructive/15 text-destructive text-[10px]">Misaligned</Badge>
                        )}
                        <ArrowRight className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}