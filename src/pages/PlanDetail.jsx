import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { Link, useNavigate } from 'react-router-dom';
import PageHeader from '@/components/shared/PageHeader';
import ObjectiveCard from '@/components/plans/ObjectiveCard';
import ObjectiveForm from '@/components/plans/ObjectiveForm';
import AlignmentChecker from '@/components/plans/AlignmentChecker';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeft, Plus, Send, CheckCircle2, Search } from 'lucide-react';
import { useProxy } from '@/lib/ProxyContext';
import { toast } from 'sonner';

export default function PlanDetail() {
  const urlParams = new URLSearchParams(window.location.search);
  const planId = window.location.pathname.split('/performance-plans/')[1];
  const [showObjForm, setShowObjForm] = useState(false);
  const { proxyUser } = useProxy();
  const [editingObj, setEditingObj] = useState(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data: plan } = useQuery({
    queryKey: ['plan', planId],
    queryFn: async () => {
      const plans = await apiClient.entities.PerformancePlan.filter({ id: planId });
      return plans[0];
    },
    enabled: !!planId && planId !== 'create',
  });

  const { data: objectives = [] } = useQuery({
    queryKey: ['objectives', planId],
    queryFn: () => apiClient.entities.Objective.filter({ plan_id: planId }),
    enabled: !!planId && planId !== 'create',
  });

  const { data: employees = [] } = useQuery({ queryKey: ['employees'], queryFn: () => apiClient.entities.Employee.list() });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => apiClient.entities.Project.list() });
  const { data: allocations = [] } = useQuery({ queryKey: ['allocations'], queryFn: () => apiClient.entities.FTEAllocation.list() });

  const employee = employees.find(e => e.id === plan?.employee_id);
  const viewerEmail = proxyUser?.email;
  const isAdmin = !proxyUser;
  const isEmployeeLM = employee?.line_manager_email === viewerEmail;
  const isLMFor = (obj) => isAdmin || obj.line_manager_email === viewerEmail;
  const isBO2For = (obj) => isAdmin ||
    projects.some(p => p.id === obj.project_id && (p.budget_owner_2_email === viewerEmail || p.budget_owner_1_email === viewerEmail));
  const empAllocations = allocations.filter(a => a.employee_id === plan?.employee_id);
  const totalWeighting = objectives.reduce((s, o) => s + (o.weighting || 0), 0);

  // Recompute FTE % dynamically from quarterly values (same logic as FTEAllocation page)
  const getYearlyAvg = (a) => {
    if (a.q1_fte != null || a.q2_fte != null || a.q3_fte != null || a.q4_fte != null) {
      return ((a.q1_fte || 0) + (a.q2_fte || 0) + (a.q3_fte || 0) + (a.q4_fte || 0)) / 4;
    }
    return a.yearly_average_fte || a.fte_value || 0;
  };

  const totalEmpFte = employee?.total_fte || 1;

  // Check alignment
  const alignmentData = useMemo(() => {
    if (!empAllocations.length) return [];
    return empAllocations.map(alloc => {
      const objectivesForProject = objectives.filter(o => o.project_id === alloc.project_id);
      const totalObjWeight = objectivesForProject.reduce((s, o) => s + (o.weighting || 0), 0);
      const expectedWeight = Math.round((getYearlyAvg(alloc) / totalEmpFte) * 100);
      return {
        allocation: alloc,
        expectedWeight,
        actualWeight: totalObjWeight,
        aligned: Math.abs(totalObjWeight - expectedWeight) <= 5,
      };
    });
  }, [empAllocations, objectives, totalEmpFte]);

  const isAligned = alignmentData.every(d => d.aligned) && totalWeighting === 100;

  const submitMutation = useMutation({
    mutationFn: () => apiClient.entities.PerformancePlan.update(planId, {
      status: 'submitted',
      total_weighting: totalWeighting,
      alignment_valid: isAligned,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plan', planId] });
      queryClient.invalidateQueries({ queryKey: ['plans'] });
      queryClient.invalidateQueries({ queryKey: ['objectives'] });
      toast.success('Plan submitted for approval');
    },
  });

  const deleteObjMutation = useMutation({
    mutationFn: (id) => apiClient.entities.Objective.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['objectives', planId] });
      toast.success('Objective removed');
    },
  });

  if (planId === 'create') {
    return <CreatePlan employees={employees} projects={projects} allocations={allocations} />;
  }

  if (!plan) return <div className="flex items-center justify-center h-64 text-muted-foreground">Loading plan...</div>;

  return (
    <div>
      <Link to="/performance-plans" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="w-4 h-4" /> Back to Plans
      </Link>

      <PageHeader
        title={`${employee?.full_name || 'Employee'}'s Performance Plan`}
        description={`${employee?.position || ''} · ${employee?.oa_number || ''} · ${plan.year}`}
      >
        {plan.status === 'draft' && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowObjForm(true)} className="gap-2">
              <Plus className="w-4 h-4" /> Add Objective
            </Button>
            <Button
              onClick={() => submitMutation.mutate()}
              disabled={totalWeighting !== 100 || !isAligned || submitMutation.isPending}
              className="gap-2"
            >
              <Send className="w-4 h-4" /> Submit for Approval
            </Button>
          </div>
        )}
        {plan.status === 'revision_requested' && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowObjForm(true)} className="gap-2">
              <Plus className="w-4 h-4" /> Add Objective
            </Button>
            <Button onClick={() => submitMutation.mutate()} disabled={totalWeighting !== 100 || submitMutation.isPending} className="gap-2">
              <Send className="w-4 h-4" /> Re-submit
            </Button>
          </div>
        )}
      </PageHeader>

      {/* Alignment Checker */}
      <AlignmentChecker
        alignmentData={alignmentData}
        totalWeighting={totalWeighting}
        isAligned={isAligned}
      />

      {/* Objectives — BO viewers only see objectives in their cost centres */}
      <div className="mt-6 space-y-4">
        {(() => {
          const visibleObjectives = (isAdmin || isEmployeeLM)
            ? objectives
            : objectives.filter(obj => isBO2For(obj));
          return (
            <>
              <h2 className="text-lg font-semibold">Objectives ({visibleObjectives.length}{visibleObjectives.length < objectives.length ? ` of ${objectives.length}` : ''})</h2>
              {visibleObjectives.length === 0 ? (
                <Card>
                  <CardContent className="py-8 text-center text-muted-foreground">
                    {objectives.length === 0 ? 'No objectives yet. Add your first objective to get started.' : 'No objectives in your cost centres.'}
                  </CardContent>
                </Card>
              ) : (
                visibleObjectives.map(obj => (
                  <ObjectiveCard
                    key={obj.id}
                    objective={obj}
                    onEdit={() => { setEditingObj(obj); setShowObjForm(true); }}
                    onDelete={() => deleteObjMutation.mutate(obj.id)}
                    editable={plan.status === 'draft' || plan.status === 'revision_requested'}
                    viewerEmail={viewerEmail}
                    isAdmin={isAdmin}
                    isLM={isLMFor(obj)}
                    isBO2={isBO2For(obj)}
                  />
                ))
              )}
            </>
          );
        })()}
      </div>

      {/* Objective Form Dialog */}
      <Dialog open={showObjForm} onOpenChange={(open) => { setShowObjForm(open); if (!open) setEditingObj(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editingObj ? 'Edit Objective' : 'Add Objective'}</DialogTitle></DialogHeader>
          <ObjectiveForm
            planId={planId}
            employeeId={plan.employee_id}
            employeeName={employee?.full_name}
            employee={employee}
            employees={employees}
            projects={projects}
            allocations={empAllocations}
            existingObjectives={objectives}
            initial={editingObj}
            year={plan.year}
            onClose={() => { setShowObjForm(false); setEditingObj(null); }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Sub-component for creating a new plan
function CreatePlan({ employees, projects, allocations }) {
  const [employeeId, setEmployeeId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();

  const { data: existingPlans = [] } = useQuery({
    queryKey: ['plans'],
    queryFn: () => apiClient.entities.PerformancePlan.list(),
  });

  const employeesWithPlan = new Set(existingPlans.filter(p => p.year === year).map(p => p.employee_id));
  const availableEmployees = employees.filter(e => e.status === 'active' && !employeesWithPlan.has(e.id));
  const selectedEmp = employees.find(e => e.id === employeeId);

  const createMutation = useMutation({
    mutationFn: (data) => apiClient.entities.PerformancePlan.create(data),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['plans'] });
      toast.success('Plan created');
      navigate(`/performance-plans/${result.id}`);
    },
  });

  return (
    <div>
      <Link to="/performance-plans" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="w-4 h-4" /> Back to Plans
      </Link>

      <PageHeader title="Create Performance Plan" description={`Year: ${year}`} />

      <Card className="max-w-lg">
        <CardContent className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Select Employee</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search by name or OA number..."
                className="w-full h-10 pl-9 pr-3 rounded-md border border-input bg-background text-sm"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            {searchQuery && (
              <div className="border rounded-md bg-background max-h-48 overflow-y-auto">
                {availableEmployees
                  .filter(e => 
                    e.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                    e.oa_number.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                  .map(e => (
                    <button
                      key={e.id}
                      onClick={() => {
                        setEmployeeId(e.id);
                        setSearchQuery('');
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-muted transition-colors text-sm"
                    >
                      <div className="font-medium">{e.full_name}</div>
                      <div className="text-xs text-muted-foreground">{e.oa_number} • {e.position}</div>
                    </button>
                  ))}
                {availableEmployees.filter(e => 
                  e.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  e.oa_number.toLowerCase().includes(searchQuery.toLowerCase())
                ).length === 0 && (
                  <div className="px-3 py-2 text-sm text-muted-foreground">No employees found</div>
                )}
              </div>
            )}
          </div>

          {selectedEmp && (
            <div className="p-3 bg-muted/50 rounded-lg text-sm space-y-1">
              <p><strong>{selectedEmp.full_name}</strong> · {selectedEmp.position}</p>
              <p className="text-muted-foreground">Department: {selectedEmp.department}</p>
              <p className="text-muted-foreground">
                FTE Allocations: {allocations.filter(a => a.employee_id === employeeId).length} projects
              </p>
            </div>
          )}

          <Button
            className="w-full"
            disabled={!employeeId || createMutation.isPending}
            onClick={() => createMutation.mutate({
              employee_id: employeeId,
              employee_name: selectedEmp?.full_name,
              employee_oa: selectedEmp?.oa_number,
              year,
              status: 'draft',
              total_weighting: 0,
              alignment_valid: false,
            })}
          >
            {createMutation.isPending ? 'Creating...' : 'Create Plan'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}