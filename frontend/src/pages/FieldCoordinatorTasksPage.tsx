import { useState } from 'react';
import { api } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import type { Task, TaskStatus, TaskPriority } from '../types';
import {
  GovAlert,
  GovBadge,
  GovButton,
  GovCard,
  GovField,
  GovPageHeader,
  GovPagination,
  GovTable,
  inputCls,
  CardHeader,
  CardBody,
} from '../components/GovUI';

function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <GovBadge value={status} />;
}

function TaskPriorityBadge({ priority }: { priority: TaskPriority }) {
  return <GovBadge value={priority} type="priority" />;
}

export function FieldCoordinatorTasksPage() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [actionDialog, setActionDialog] = useState<{
    taskId: string;
    action: 'accept' | 'reject' | 'start' | 'complete';
    title: string;
  } | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [completionNotes, setCompletionNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const tasks = useAsync(
    () =>
      api.tasks.coordinatorList({
        page,
        page_size: 10,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
      }),
    [page, statusFilter, priorityFilter]
  );

  async function handleAction() {
    if (!actionDialog) return;
    setLoading(true);
    setError('');
    setMsg('');

    try {
      switch (actionDialog.action) {
        case 'accept':
          await api.tasks.coordinatorAccept(actionDialog.taskId);
          setMsg('Task accepted successfully.');
          break;
        case 'reject':
          if (!rejectionReason || rejectionReason.length < 10) {
            setError('Rejection reason must be at least 10 characters.');
            setLoading(false);
            return;
          }
          await api.tasks.coordinatorReject(actionDialog.taskId, { rejection_reason: rejectionReason });
          setMsg('Task rejected successfully.');
          break;
        case 'start':
          await api.tasks.coordinatorStart(actionDialog.taskId);
          setMsg('Task started successfully.');
          break;
        case 'complete':
          await api.tasks.coordinatorComplete(actionDialog.taskId, { completion_notes: completionNotes || undefined });
          setMsg('Task completed successfully.');
          break;
      }
      setActionDialog(null);
      setRejectionReason('');
      setCompletionNotes('');
      tasks.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setLoading(false);
    }
  }

  const statusCounts = tasks.data?.data?.reduce((acc, task) => {
    acc[task.task_status] = (acc[task.task_status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>) || {};

  return (
    <>
      <GovPageHeader
        title="My Assigned Tasks"
        description="View and manage tasks assigned to you by administrators"
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
        {(['Pending', 'Accepted', 'In_Progress', 'Completed', 'Rejected', 'Cancelled'] as TaskStatus[]).map((status) => (
          <div key={status} className="bg-white p-4 rounded border border-gray-200">
            <div className="text-2xl font-bold">{statusCounts[status] || 0}</div>
            <div className="text-sm text-gray-600">{status.replace('_', ' ')}</div>
          </div>
        ))}
      </div>

      {msg && <GovAlert tone="success" className="mb-4">{msg}</GovAlert>}
      {error && <GovAlert tone="error" className="mb-4">{error}</GovAlert>}

      {/* Filters */}
      <GovCard className="mb-5" as="div">
        <CardBody>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <GovField label="Filter by Status" htmlFor="status-filter">
              <select
                id="status-filter"
                className={inputCls}
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              >
                <option value="">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Accepted">Accepted</option>
                <option value="In_Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </GovField>
            <GovField label="Filter by Priority" htmlFor="priority-filter">
              <select
                id="priority-filter"
                className={inputCls}
                value={priorityFilter}
                onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
              >
                <option value="">All Priorities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </GovField>
          </div>
        </CardBody>
      </GovCard>

      {/* Tasks Table */}
      {tasks.loading && <div>Loading tasks...</div>}
      {tasks.error && <GovAlert tone="error" className="mb-4">{tasks.error}</GovAlert>}
      {tasks.data && (
        <>
          <GovTable>
            <thead>
              <tr>
                <th>Title</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Deadline</th>
                <th>School</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data.data.map((task: Task) => (
                <tr key={task.task_id} className={task.is_overdue ? 'bg-red-50' : ''}>
                  <td>
                    <div className="font-medium">{task.task_title}</div>
                    <div className="text-sm text-gray-600">{task.task_description.substring(0, 80)}...</div>
                  </td>
                  <td>
                    <TaskPriorityBadge priority={task.task_priority} />
                  </td>
                  <td>
                    <TaskStatusBadge status={task.task_status} />
                    {task.is_overdue && <div className="text-xs text-red-600 mt-1">OVERDUE</div>}
                  </td>
                  <td>{new Date(task.task_deadline).toLocaleDateString()}</td>
                  <td>{task.school_name || '—'}</td>
                  <td>
                    {task.task_status === 'Pending' && (
                      <div className="flex gap-2">
                        <GovButton
                          variant="primary"
                          size="sm"
                          onClick={() => setActionDialog({ taskId: task.task_id, action: 'accept', title: task.task_title })}
                        >
                          Accept
                        </GovButton>
                        <GovButton
                          variant="secondary"
                          size="sm"
                          onClick={() => setActionDialog({ taskId: task.task_id, action: 'reject', title: task.task_title })}
                        >
                          Reject
                        </GovButton>
                      </div>
                    )}
                    {task.task_status === 'Accepted' && (
                      <GovButton
                        variant="primary"
                        size="sm"
                        onClick={() => setActionDialog({ taskId: task.task_id, action: 'start', title: task.task_title })}
                      >
                        Start
                      </GovButton>
                    )}
                    {task.task_status === 'In_Progress' && (
                      <GovButton
                        variant="primary"
                        size="sm"
                        onClick={() => setActionDialog({ taskId: task.task_id, action: 'complete', title: task.task_title })}
                      >
                        Complete
                      </GovButton>
                    )}
                    {['Completed', 'Cancelled', 'Rejected'].includes(task.task_status) && '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </GovTable>

          <GovPagination
            page={page}
            pageSize={10}
            total={tasks.data.total_count}
            onChange={setPage}
          />
        </>
      )}

      {/* Action Dialog */}
      {actionDialog && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <GovCard className="w-full max-w-md" as="div">
            <CardHeader
              title={`${actionDialog.action.charAt(0).toUpperCase() + actionDialog.action.slice(1)} Task`}
              subtitle={actionDialog.title}
            />
            <CardBody>
              {actionDialog.action === 'accept' && (
                <p>Are you sure you want to accept this task? You will be responsible for completing it.</p>
              )}
              {actionDialog.action === 'reject' && (
                <GovField label="Rejection Reason (minimum 10 characters)" htmlFor="rejection-reason" required>
                  <textarea
                    id="rejection-reason"
                    className={inputCls}
                    rows={4}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Explain why you cannot complete this task..."
                    required
                  />
                </GovField>
              )}
              {actionDialog.action === 'start' && (
                <p>Are you sure you want to start working on this task?</p>
              )}
              {actionDialog.action === 'complete' && (
                <GovField label="Completion Notes (optional)" htmlFor="completion-notes">
                  <textarea
                    id="completion-notes"
                    className={inputCls}
                    rows={4}
                    value={completionNotes}
                    onChange={(e) => setCompletionNotes(e.target.value)}
                    placeholder="Add any notes about the completion..."
                  />
                </GovField>
              )}
              <div className="flex justify-end gap-3 mt-4">
                <GovButton variant="secondary" onClick={() => { setActionDialog(null); setRejectionReason(''); setCompletionNotes(''); }} disabled={loading}>
                  Cancel
                </GovButton>
                <GovButton variant="primary" onClick={handleAction} disabled={loading}>
                  {loading ? 'Processing...' : 'Confirm'}
                </GovButton>
              </div>
            </CardBody>
          </GovCard>
        </div>
      )}
    </>
  );
}
