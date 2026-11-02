import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  Users,
  PieChart,
  ClipboardList,
  CheckSquare,
  AlertTriangle,
  ArrowRight
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import StatCard from '@/components/shared/StatCard';
import PageHeader from '@/components/shared/PageHeader';

const currentYear = new Date().getFullYear();

export default function Dashboard() {
  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiClient.entities.Project.list(),
  });

  const { data: employees = [] } = useQuery({
    queryKey: ['employees'],
    queryFn: () => apiClient.entities.Employee.list(),
  });

  const { data: allocations = [] } = useQuery({
    queryKey: ['allocations'],
    queryFn: () => apiClient.entities.FTEAllocation.list(),
  });

  const { data: plans = [] } = useQuery({
    queryKey: ['plans'],
    queryFn: () => apiClient.entities.PerformancePlan.list(),
  });

  const { data: objectives = [] } = useQuery({
    queryKey: ['objectives'],
    queryFn: () => apiClient.entities.Objective.list(),
  });

  const activeProjects = projects.filter(p => p.status === 'active');
  const activeEmployees = employees.filter(e => e.status === 'active');
  // Objectives still moving through approval (§12.5): anything not yet agreed or rejected.
  const pendingApprovals = objectives.filter(o => ['pending_line_manager_review', 'pending_budget_owner_2_review',
    'lm_adjustment_proposed', 'bo2_adjustment_proposed', 'pending_employee_acknowledgment'].includes(o.approval_status));
  const plansSubmitted = plans.filter(p => p.status === 'submitted' || p.status === 'approved');

  // FR-28 (guide §11.3): an employee whose forecast for this year falls short of contracted FTE in any
  // quarter is flagged. It does not block anything (PCR-FIN-01 #3 not approved).
  const quarterTotals = {};
  allocations.filter(a => a.year === currentYear).forEach(a => {
    const t = quarterTotals[a.employee_id] ||= [0, 0, 0, 0];
    ['q1_fte', 'q2_fte', 'q3_fte', 'q4_fte'].forEach((q, i) => { t[i] += a[q] || 0; });
  });

  const underAllocated = activeEmployees.filter(e => {
    const t = quarterTotals[e.id] || [0, 0, 0, 0];
    return t.some(v => v < (e.total_fte || 1) - 0.01);
  });

  const plansWithIssues = plans.filter(p => !p.alignment_valid && p.status !== 'draft');

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`FTE Allocation & Performance Management — ${currentYear}`}
      />

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard
          title="Active Projects"
          value={activeProjects.length}
          subtitle={`${projects.length} total`}
          icon={FolderKanban}
        />
        <StatCard
          title="Employees"
          value={activeEmployees.length}
          subtitle={`${activeEmployees.reduce((s, e) => s + (e.total_fte || 1), 0).toFixed(1)} total FTE`}
          icon={Users}
        />
        <StatCard
          title="Pending Approvals"
          value={pendingApprovals.length}
          subtitle="Objectives awaiting review"
          icon={CheckSquare}
        />
        <StatCard
          title="Plans Submitted"
          value={plansSubmitted.length}
          subtitle={`of ${activeEmployees.length} employees`}
          icon={ClipboardList}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Alerts */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-chart-3" />
              Attention Required
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {underAllocated.length === 0 && plansWithIssues.length === 0 && pendingApprovals.length === 0 && (
              <p className="text-sm text-muted-foreground py-4 text-center">No issues — everything looks good!</p>
            )}
            {underAllocated.length > 0 && (
              <Link to="/fte-allocation" className="flex items-center justify-between p-3 rounded-lg bg-chart-3/10 hover:bg-chart-3/15 transition-colors group">
                <div>
                  <p className="text-sm font-medium">{underAllocated.length} employee{underAllocated.length > 1 ? 's' : ''} under-allocated</p>
                  <p className="text-xs text-muted-foreground">FTE allocation incomplete</p>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform" />
              </Link>
            )}
            {plansWithIssues.length > 0 && (
              <Link to="/performance-plans" className="flex items-center justify-between p-3 rounded-lg bg-destructive/10 hover:bg-destructive/15 transition-colors group">
                <div>
                  <p className="text-sm font-medium">{plansWithIssues.length} plan{plansWithIssues.length > 1 ? 's' : ''} with alignment issues</p>
                  <p className="text-xs text-muted-foreground">Weightings don't match FTE allocation</p>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform" />
              </Link>
            )}
            {pendingApprovals.length > 0 && (
              <Link to="/approvals" className="flex items-center justify-between p-3 rounded-lg bg-primary/10 hover:bg-primary/15 transition-colors group">
                <div>
                  <p className="text-sm font-medium">{pendingApprovals.length} objective{pendingApprovals.length > 1 ? 's' : ''} pending approval</p>
                  <p className="text-xs text-muted-foreground">Review needed from project owners</p>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-1 transition-transform" />
              </Link>
            )}
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Link to="/projects">
              <Button variant="outline" className="w-full justify-start gap-3 h-11">
                <FolderKanban className="w-4 h-4 text-primary" />
                Manage Projects & Cost Codes
              </Button>
            </Link>
            <Link to="/employees">
              <Button variant="outline" className="w-full justify-start gap-3 h-11">
                <Users className="w-4 h-4 text-primary" />
                View Employee Directory
              </Button>
            </Link>
            <Link to="/fte-allocation">
              <Button variant="outline" className="w-full justify-start gap-3 h-11">
                <PieChart className="w-4 h-4 text-primary" />
                Manage FTE Allocations
              </Button>
            </Link>
            <Link to="/performance-plans">
              <Button variant="outline" className="w-full justify-start gap-3 h-11">
                <ClipboardList className="w-4 h-4 text-primary" />
                Performance Plans
              </Button>
            </Link>
            <Link to="/approvals">
              <Button variant="outline" className="w-full justify-start gap-3 h-11">
                <CheckSquare className="w-4 h-4 text-primary" />
                Approval Queue
              </Button>
            </Link>
          </CardContent>
        </Card>

        {/* Project FTE Overview */}
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">Project FTE Overview</CardTitle>
              <Link to="/fte-allocation">
                <Button variant="ghost" size="sm" className="text-xs">View All <ArrowRight className="w-3 h-3 ml-1" /></Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {activeProjects.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No active projects yet. Add projects to get started.</p>
            ) : (
              <div className="space-y-4">
                {activeProjects.slice(0, 6).map(project => {
                  const projectAllocations = allocations.filter(a => a.project_id === project.id);
                  const totalFTE = projectAllocations.reduce((s, a) => s + (a.yearly_average_fte ?? a.fte_value ?? 0), 0);
                  const budget = project.total_fte_budget || 0;
                  const pct = budget > 0 ? Math.min((totalFTE / budget) * 100, 100) : 0;

                  return (
                    <div key={project.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[10px] font-mono">{project.code}</Badge>
                          <span className="font-medium truncate max-w-[200px]">{project.name}</span>
                        </div>
                        <span className="text-muted-foreground text-xs">
                          {totalFTE.toFixed(1)} / {budget > 0 ? budget.toFixed(1) : '—'} FTE
                          <span className="ml-1 text-muted-foreground/60">({projectAllocations.length} people)</span>
                        </span>
                      </div>
                      {budget > 0 && <Progress value={pct} className="h-1.5" />}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}