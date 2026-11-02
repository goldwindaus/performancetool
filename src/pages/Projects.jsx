import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/api/apiClient';
import { useProxy } from '@/lib/ProxyContext';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/shared/PageHeader';
import ProjectForm from '@/components/projects/ProjectForm';
import HistoryDialog from '@/components/shared/HistoryDialog';
import { useReferenceData } from '@/hooks/useReferenceData';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle
} from '@/components/ui/dialog';
import { Plus, Search, Pencil, Trash2, FolderKanban, History } from 'lucide-react';
import { toast } from 'sonner';

const statusColors = {
  active: 'bg-accent/15 text-accent border-accent/30',
  planned: 'bg-primary/15 text-primary border-primary/30',
  completed: 'bg-muted text-muted-foreground border-border',
  on_hold: 'bg-chart-3/15 text-chart-3 border-chart-3/30',
};

export default function Projects() {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [historyFor, setHistoryFor] = useState(null);
  const ref = useReferenceData();
  const queryClient = useQueryClient();
  const { proxyUser } = useProxy();
  const { user } = useAuth();
  // Decision 32: an administrator, or Finance holding the cost centre register permission, maintains the register.
  const isAdmin = !proxyUser || !!user?.canMaintainCostCentres;

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiClient.entities.Project.list(),
  });

  const createMutation = useMutation({
    mutationFn: (data) => apiClient.entities.Project.create(data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['projects'] }); setShowForm(false); toast.success('Cost Centre created'); },
    onError: (err) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => apiClient.entities.Project.update(id, data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['projects'] }); queryClient.invalidateQueries({ queryKey: ['history'] }); setEditing(null); toast.success('Cost Centre updated'); },
    onError: (err) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => apiClient.entities.Project.delete(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['projects'] }); toast.success('Cost Centre deleted'); },
    onError: (err) => toast.error(err.status === 409 ? 'This cost centre has records against it. Set its status to Completed to retire it instead.' : err.message),
  });

  const stages = [...new Set(projects.map(p => p.project_stage).filter(Boolean))].sort();

  const filtered = projects.filter(p =>
    (!stageFilter || p.project_stage === stageFilter) &&
    (p.name?.toLowerCase().includes(search.toLowerCase()) ||
    p.code?.toLowerCase().includes(search.toLowerCase()) ||
    p.legend?.toLowerCase().includes(search.toLowerCase()) ||
    p.project_stage?.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div>
      <PageHeader title="Cost Centres" description="Manage your cost centres and project budget owners">
        {isAdmin && (
          <Button onClick={() => setShowForm(true)} className="gap-2">
            <Plus className="w-4 h-4" /> Add Cost Centre
          </Button>
        )}
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-3 items-center">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search cost centres..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="">All Stages</option>
          {stages.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Cost Centre Name</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Budget Owner 1</TableHead>
                  <TableHead>Budget Owner 2</TableHead>
                  <TableHead>Project Type 1</TableHead>
                  <TableHead>Project Type 2</TableHead>
                  <TableHead>Cap.</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-28"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={10} className="text-center py-8 text-muted-foreground">Loading...</TableCell></TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                    <FolderKanban className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
                    No cost centres found
                  </TableCell></TableRow>
                ) : (
                  filtered.map(project => (
                    <TableRow key={project.id} className="hover:bg-muted/40">
                      <TableCell className="font-mono text-xs font-medium">{project.code}</TableCell>
                      <TableCell className="font-medium">{project.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{project.project_stage || '—'}</TableCell>
                      <TableCell className="text-sm">{project.budget_owner_1_name || project.owner_name || '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{project.budget_owner_2_name || '—'}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs whitespace-nowrap">
                          {ref.label('project_type_1', project.project_type_1) || '—'}
                        </Badge>
                      </TableCell>
                       <TableCell>
                        {project.project_type_2 && project.project_type_2 !== 'none'
                          ? <Badge variant="outline" className="text-xs whitespace-nowrap">{ref.label('project_type_2', project.project_type_2)}</Badge>
                          : <span className="text-muted-foreground text-sm">—</span>
                        }
                      </TableCell>
                      <TableCell>
                        <Badge className={`text-[10px] border ${project.capitalisation === 1 ? 'bg-accent/15 text-accent border-accent/30' : 'bg-muted text-muted-foreground border-border'}`}>
                          {project.capitalisation === 1 ? 'Yes' : 'No'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge className={`text-[10px] border ${statusColors[project.status] || ''}`}>
                          {project.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {isAdmin && (
                          <div className="flex gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8" title="Edit" onClick={() => setEditing(project)}>
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8" title="History" onClick={() => setHistoryFor(project)}>
                              <History className="w-3.5 h-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => deleteMutation.mutate(project.id)}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Add Cost Centre</DialogTitle></DialogHeader>
          <ProjectForm onSubmit={(data) => createMutation.mutate(data)} isLoading={createMutation.isPending} />
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit Cost Centre</DialogTitle></DialogHeader>
          {editing && (
            <ProjectForm
              initial={editing}
              onSubmit={(data) => updateMutation.mutate({ id: editing.id, data })}
              isLoading={updateMutation.isPending}
            />
          )}
        </DialogContent>
      </Dialog>

      <HistoryDialog entity="Project" record={historyFor} title={historyFor ? `${historyFor.code} — ${historyFor.name}` : ''} onClose={() => setHistoryFor(null)} />
    </div>
  );
}