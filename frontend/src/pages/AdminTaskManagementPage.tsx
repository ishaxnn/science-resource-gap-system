import { FormEvent, useState } from 'react';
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

export function AdminTaskManagementPage() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Create form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [assignedCoordinatorId, setAssignedCoordinatorId] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('Medium');
  const [taskDeadline, setTaskDeadline] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [supportingInstructions, setSupportingInstructions] = useState('');

  const tasks = useAsync(
    () =>
      api.tasks.adminList({
        page,
        page_size: 10,
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
      }),
    [page, statusFilter, priorityFilter]
  );

  const coordinators = useAsync(() => api.admin.users({ page: 1, page_size: 100 }), []);
  const schools = useAsync(() => api.schools.list({ page: 1, page_size: 100 }), []);

  async function handleCreateTask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMsg('');

    try {
      await api.tasks.adminCreate({
        task_title: taskTitle,
        task_description: taskDescription,
        assigned_coordinator_id: assignedCoordinatorId,
        task_priority: taskPriority,
        task_deadline: new Date(taskDeadline).toISOString(),
        school_id: schoolId || undefined,
        supporting_instructions: supportingInstructions || undefined,
      });

      setMsg('Task created successfully.');
      setShowCreateForm(false);
      // Reset form
      setTaskTitle('');
      setTaskDescription('');
      setAssignedCoordinatorId('');
      setTaskPriority('Medium');
      setTaskDeadline('');
      setSchoolId('');
      setSupportingInstructions('');
      tasks.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task.');
    } finally {
      setLoading(false);
    }
  }

  const statusCounts = tasks.data?.data?.reduce((acc, task) => {
    acc[task.task_status] = (acc[task.task_status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>) || {};

  const fieldCoordinators = coordinators.data?.data?.filter(u => u.role === 'FIELD_COORDINATOR') || [];

  return (
    <>
      <GovPageHeader
        title="Task Management"
        description="Create, assign, and monitor field coordinator tasks"
        actions={
          <GovButton
            variant={showCreateForm ? 'secondary' : 'primary'}
            onClick={() => setShowCreateForm(!showCreateForm)}
          >
            {showCreateForm ? 'Close form' : '+ Create Task'}
          </GovButton>
        }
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

      {/* Create Task Form */}
      {showCreateForm && (
        <GovCard className="mb-5" as="div">
          <CardHeader title="Create New Task" subtitle="Assign a task to a Field Coordinator" />
          <CardBody>
            <form onSubmit={handleCreateTask} className="space-y-4">
              <GovField label="Task Title" htmlFor="task-title" required>
                <input
                  id="task-title"
                  required
                  minLength={3}
                  maxLength={200}
                  className={inputCls}
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g., Verify Chemistry Lab Assessment"
                />
              </GovField>

              <GovField label="Task Description" htmlFor="task-description" required>
                <textarea
                  id="task-description"
                  required
                  minLength={10}
                  maxLength={2000}
                  className={inputCls}
                  rows={4}
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  placeholder="Detailed description of what needs to be done..."
                />
              </GovField>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <GovField label="Assign to Field Coordinator" htmlFor="coordinator" required>
                  <select
                    id="coordinator"
                    required
                    className={inputCls}
                    value={assignedCoordinatorId}
                    onChange={(e) => setAssignedCoordinatorId(e.target.value)}
                  >
                    <option value="">Select Coordinator</option>
                    {fieldCoordinators.map((coord) => (
                      <option key={coord.user_id} value={coord.user_id}>
                        {coord.full_name} ({coord.email})
                      </option>
                    ))}
                  </select>
                </GovField>

                <GovField label="Priority" htmlFor="priority" required>
                  <select
                    id="priority"
                    required
                    className={inputCls}
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </GovField>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <GovField label="Deadline" htmlFor="deadline" required>
                  <input
                    id="deadline"
                    type="datetime-local"
                    required
                    className={inputCls}
                    value={taskDeadline}
                    onChange={(e) => setTaskDeadline(e.target.value)}
                  />
                </GovField>

                <GovField label="Associated School (optional)" htmlFor="school">
                  <select
                    id="school"
                    className={inputCls}
                    value={schoolId}
                    onChange={(e) => setSchoolId(e.target.value)}
                  >
                    <option value="">No associated school</option>
                    {schools.data?.data.map((school) => (
                      <option key={school.school_id} value={school.school_id}>
                        {school.school_name} - {school.district}
                      </option>
                    ))}
                  </select>
                </GovField>
              </div>

              <GovField label="Supporting Instructions (optional)" htmlFor="instructions">
                <textarea
                  id="instructions"
                  className={inputCls}
                  rows={3}
                  value={supportingInstructions}
                  onChange={(e) => setSupportingInstructions(e.target.value)}
                  placeholder="Additional instructions or context..."
                />
              </GovField>

              <div className="flex justify-end gap-3 pt-3 border-t border-gray-200">
                <GovButton
                  variant="secondary"
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  disabled={loading}
                >
                  Cancel
                </GovButton>
                <GovButton variant="primary" type="submit" disabled={loading}>
                  {loading ? 'Creating...' : 'Create Task'}
                </GovButton>
              </div>
            </form>
          </CardBody>
        </GovCard>
      )}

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
                <th>Assigned To</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Deadline</th>
                <th>School</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data.data.map((task: Task) => (
                <tr key={task.task_id} className={task.is_overdue ? 'bg-red-50' : ''}>
                  <td>
                    <div className="font-medium">{task.task_title}</div>
                    <div className="text-sm text-gray-600">{task.task_description.substring(0, 60)}...</div>
                    {task.task_status === 'Rejected' && task.rejection_reason && (
                      <div className="text-sm text-red-600 mt-1">
                        Reason: {task.rejection_reason}
                      </div>
                    )}
                  </td>
                  <td>
                    <div>{task.coordinator_full_name}</div>
                    <div className="text-sm text-gray-600">{task.coordinator_email}</div>
                  </td>
                  <td>
                    <TaskPriorityBadge priority={task.task_priority} />
                  </td>
                  <td>
                    <TaskStatusBadge status={task.task_status} />
                    {task.is_overdue && <div className="text-xs text-red-600 mt-1">OVERDUE</div>}
                  </td>
                  <td>
                    {new Date(task.task_deadline).toLocaleDateString()}
                    <div className="text-sm text-gray-600">{new Date(task.task_deadline).toLocaleTimeString()}</div>
                  </td>
                  <td>{task.school_name || '—'}</td>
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
    </>
  );
}
