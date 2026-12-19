# Implementation Plan: Field Coordinator Task Assignment and Acceptance Workflow

## Overview

This implementation plan breaks down the Field Coordinator Task Assignment and Acceptance Workflow feature into discrete, manageable tasks. The feature adds a complete task management system enabling administrators to assign work to Field Coordinators, who can then accept, reject, or track these tasks through a defined lifecycle.

**Total Estimated Effort:** 11-16 days

## Tasks

### Phase 1: Database Foundation

- [ ] 1. Create database migration file
  - Create `backend/migrations/004_task_assignment.sql` with complete schema
  - Add `task_priority` enum type with values (Low, Medium, High, Critical)
  - Add `task_status` enum type with values (Pending, Accepted, Rejected, In_Progress, Completed, Cancelled)
  - Create `tasks` table with all columns, foreign keys, and CHECK constraints
  - Create `task_history` table with proper referential integrity
  - Add indexes for query optimization: `idx_tasks_assigned_coordinator`, `idx_tasks_overdue`, `idx_tasks_school`, `idx_task_history_task_time`
  - Add `tasks_updated_at` trigger using existing `set_updated_at()` function
  - Make migration idempotent with DO blocks for enum checks
  - **Estimated Effort:** 3-4 hours
  - **Files to Create:** `backend/migrations/004_task_assignment.sql`
  - **Dependencies:** None
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 13.11, 13.12, 13.13, 13.14, 13.15_

- [ ] 2. Test migration on development database
  - Run migration script: `npm run migrate` in backend directory
  - Verify tables created: `tasks` and `task_history`
  - Verify enum types created: `task_priority` and `task_status`
  - Verify all indexes exist using `\d+ tasks` and `\d+ task_history`
  - Test CHECK constraints with invalid data (should reject)
  - Verify foreign key constraints with invalid references (should reject)
  - Test updated_at trigger by manually updating a task record
  - Document any issues found and fix in migration file
  - **Estimated Effort:** 1-2 hours
  - **Dependencies:** Task 1
  - _Requirements: 13.14, 13.15_

### Phase 2: Backend Core Implementation

- [ ] 3. Create tasks module structure and validation schemas
  - Create directory `backend/src/modules/tasks/`
  - Create `backend/src/modules/tasks/validation.ts`
  - Implement `createTaskSchema` with Zod validation (task_title 3-200 chars, task_description 10-2000 chars, UUID validation, enum validation)
  - Implement `reassignTaskSchema` with new_coordinator_id and reassignment_reason (min 10 chars)
  - Implement `cancelTaskSchema` with cancellation_reason (min 10 chars)
  - Implement `rejectTaskSchema` with rejection_reason (10-1000 chars)
  - Implement `completeTaskSchema` with optional completion_notes (max 2000 chars)
  - Export all schemas
  - **Estimated Effort:** 2-3 hours
  - **Files to Create:** `backend/src/modules/tasks/validation.ts`
  - **Dependencies:** Task 2
  - _Requirements: 1.2, 1.3, 3.3, 4.2, 7.2, 8.5, 14.1, 14.4, 14.5, 14.10, 14.11, 14.12, 14.16_

- [ ] 4. Implement state machine validator
  - Create `backend/src/modules/tasks/state-machine.ts`
  - Define `TaskStatus` type union
  - Define `TaskTransition` interface with from, to, requiresAdmin, requiresOwnership, requiresReason
  - Create `ALLOWED_TRANSITIONS` array with all valid transitions per state diagram
  - Implement `canTransition(currentStatus, newStatus)` function
  - Implement `validateTransition(currentStatus, newStatus, isAdmin, isOwner, hasReason)` function that throws ApiError on invalid transitions
  - Export types and functions
  - **Estimated Effort:** 2-3 hours
  - **Files to Create:** `backend/src/modules/tasks/state-machine.ts`
  - **Dependencies:** Task 2
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10_

- [ ] 5. Implement helper utility functions
  - Create `backend/src/modules/tasks/helpers.ts`
  - Implement `isCoordinatorAssignedToSchool(client, coordinatorUserId, schoolId)` - queries field_coordinator_schools table
  - Implement `createTaskHistoryEntry(client, {task_id, old_status, new_status, actor_user_id, action_type, reason_text})` - inserts into task_history
  - Implement `createAuditLogEntry(client, {entity_type, entity_id, action, performed_by, old_value, new_value})` - inserts into audit_logs with jsonb conversion
  - Export all functions
  - **Estimated Effort:** 2-3 hours
  - **Files to Create:** `backend/src/modules/tasks/helpers.ts`
  - **Dependencies:** Task 2
  - _Requirements: 1.17, 1.18, 3.13, 12.1, 12.2, 12.3, 12.6, 12.7, 19.1_

- [ ] 6. Implement Admin task creation endpoint
  - Create `backend/src/modules/tasks/routes.ts` with Router export
  - Apply `authenticate` middleware to all routes
  - Implement `POST /admin/tasks` with `allow('ADMIN')` middleware
  - Validate request body with `createTaskSchema`
  - Validate deadline is in future
  - Validate coordinator exists, has FIELD_COORDINATOR role, and is active
  - If school_id provided, validate school exists and coordinator is assigned using `isCoordinatorAssignedToSchool`
  - Use `inTransaction` to insert task, create history entry, and create audit log entry
  - Set task_status to 'Pending', record assignment_date as now(), set created_by to req.principal.userId
  - Return 201 with created task
  - Handle errors with appropriate ApiError codes
  - **Estimated Effort:** 3-4 hours
  - **Dependencies:** Tasks 3, 4, 5
  - _Requirements: 1.1-1.18, 14.1, 14.13_

- [ ] 7. Implement Admin task list endpoint
  - In `backend/src/modules/tasks/routes.ts`, implement `GET /admin/tasks` with `allow('ADMIN')`
  - Use `pagination` helper from shared/pagination
  - Build dynamic WHERE clause based on query parameters: status, coordinator_id, school_id, priority
  - Add overdue filter: `task_deadline < now() AND task_status NOT IN ('Completed', 'Cancelled')`
  - Query tasks with LEFT JOINs to users (coordinator), schools, organizations
  - Compute is_overdue as CASE expression in query
  - Run parallel queries for data and count
  - Return paginated response using `paged` helper
  - **Estimated Effort:** 3-4 hours
  - **Dependencies:** Task 6
  - _Requirements: 2.1-2.10, 14.2, 14.17_

- [ ] 8. Implement Admin task detail and history endpoints
  - Implement `GET /admin/tasks/:taskId` with `allow('ADMIN')`
  - Query task with JOINs to get coordinator details, creator details, school/org details
  - Use subquery or separate query to get task_history with actor names
  - Return 404 if task not found
  - Implement `GET /admin/tasks/:taskId/history` with `allow('ADMIN')`
  - Query task_history with JOIN to users for actor names
  - Order by action_timestamp ASC
  - Return history array
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 7
  - _Requirements: 14.3, 14.6, 12.5, 12.8_

- [ ] 9. Implement Admin task reassignment endpoint
  - Implement `PATCH /admin/tasks/:taskId/reassign` with `allow('ADMIN')`
  - Validate request body with `reassignTaskSchema`
  - Use `inTransaction` with FOR UPDATE lock on task
  - Validate task exists and status is Pending or Rejected
  - Validate new coordinator exists, has FIELD_COORDINATOR role, and is active
  - If task has school_id, validate new coordinator is assigned to that school
  - Update task: set assigned_coordinator_id, task_status='Pending', reassignment_reason, reassigned_by, clear rejection_reason, increment version
  - Create history entry with action_type='REASSIGN' and reason_text
  - Create audit log entry with old and new coordinator_id
  - Return updated task
  - **Estimated Effort:** 3-4 hours
  - **Dependencies:** Task 8
  - _Requirements: 3.1-3.13, 14.4_

- [ ] 10. Implement Admin task cancellation endpoint
  - Implement `PATCH /admin/tasks/:taskId/cancel` with `allow('ADMIN')`
  - Validate request body with `cancelTaskSchema`
  - Use `inTransaction` with FOR UPDATE lock on task
  - Validate task exists and status is Pending, Accepted, or In_Progress
  - Reject if status is Completed or Cancelled with ALREADY_FINAL_STATUS error
  - Update task: set task_status='Cancelled', cancellation_reason, cancelled_by
  - Create history entry with action_type='CANCEL'
  - Create audit log entry
  - Return updated task
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 9
  - _Requirements: 4.1-4.8, 14.5_

- [ ] 11. Implement Field Coordinator task list endpoint
  - Implement `GET /field-coordinator/tasks` with `allow('FIELD_COORDINATOR')`
  - Use `pagination` helper
  - Build WHERE clause with assigned_coordinator_id = req.principal.userId (ownership enforcement)
  - Add optional filters: status, priority
  - Query tasks with LEFT JOINs to schools and organizations
  - Compute is_overdue in query
  - Order by priority (Critical, High, Medium, Low) then assignment_date DESC
  - Return paginated response
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 10
  - _Requirements: 5.1-5.7, 14.7, 14.15_

- [ ] 12. Implement Field Coordinator task detail endpoint
  - Implement `GET /field-coordinator/tasks/:taskId` with `allow('FIELD_COORDINATOR')`
  - Query task with WHERE task_id = $1 AND assigned_coordinator_id = req.principal.userId (ownership enforcement)
  - Include JOINs to schools and organizations
  - Return 403 UNAUTHORIZED_TASK_ACCESS if not found (distinguishes from true 404)
  - Return task details
  - **Estimated Effort:** 1-2 hours
  - **Dependencies:** Task 11
  - _Requirements: 10.3, 10.4, 10.6, 10.7, 14.8_

- [ ] 13. Implement Field Coordinator task acceptance endpoint
  - Implement `PATCH /field-coordinator/tasks/:taskId/accept` with `allow('FIELD_COORDINATOR')`
  - Request body is empty object
  - Use `inTransaction` with FOR UPDATE lock
  - Verify ownership: assigned_coordinator_id = req.principal.userId
  - Validate status is Pending using state machine validator
  - Update task: set task_status='Accepted', response_timestamp=now(), increment version
  - Create history entry with action_type='ACCEPT'
  - Create audit log entry
  - Return updated task
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 12
  - _Requirements: 6.1-6.8, 14.9_

- [ ] 14. Implement Field Coordinator task rejection endpoint
  - Implement `PATCH /field-coordinator/tasks/:taskId/reject` with `allow('FIELD_COORDINATOR')`
  - Validate request body with `rejectTaskSchema`
  - Use `inTransaction` with FOR UPDATE lock
  - Verify ownership: assigned_coordinator_id = req.principal.userId
  - Validate status is Pending
  - Update task: set task_status='Rejected', rejection_reason, response_timestamp=now(), increment version
  - Create history entry with action_type='REJECT' and reason_text
  - Create audit log entry
  - Return updated task
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 13
  - _Requirements: 7.1-7.8, 14.10_

- [ ] 15. Implement Field Coordinator task start endpoint
  - Implement `PATCH /field-coordinator/tasks/:taskId/start` with `allow('FIELD_COORDINATOR')`
  - Request body is empty object
  - Use `inTransaction` with FOR UPDATE lock
  - Verify ownership
  - Validate status is Accepted
  - Update task: set task_status='In_Progress', increment version
  - Create history entry with action_type='START'
  - Create audit log entry
  - Return updated task
  - **Estimated Effort:** 2 hours
  - **Dependencies:** Task 14
  - _Requirements: 8.1, 8.3, 8.4, 8.7, 8.8, 14.11_

- [ ] 16. Implement Field Coordinator task completion endpoint
  - Implement `PATCH /field-coordinator/tasks/:taskId/complete` with `allow('FIELD_COORDINATOR')`
  - Validate request body with `completeTaskSchema` (optional completion_notes)
  - Use `inTransaction` with FOR UPDATE lock
  - Verify ownership
  - Validate status is In_Progress
  - Update task: set task_status='Completed', completed_at=now(), store completion_notes, increment version
  - Create history entry with action_type='COMPLETE'
  - Create audit log entry
  - Return updated task
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 15
  - _Requirements: 8.2, 8.5, 8.6, 8.7, 8.8, 14.12_

- [ ] 17. Register task routes in main app
  - Import `{ taskRouter }` in `backend/src/app.ts`
  - Add `app.use('/api/v1', taskRouter);` after existing router registrations
  - Ensure task routes are registered before the 404 handler
  - Test that all endpoints are accessible at correct paths
  - **Estimated Effort:** 30 minutes
  - **Dependencies:** Task 16
  - _Requirements: 14.20_

- [ ] 18. Write unit tests for validation schemas
  - Create `backend/src/modules/tasks/__tests__/validation.test.ts`
  - Test `createTaskSchema` accepts valid input
  - Test `createTaskSchema` rejects invalid task_title (too short, too long)
  - Test `createTaskSchema` rejects invalid task_description (too short, too long)
  - Test `createTaskSchema` rejects invalid UUIDs
  - Test `createTaskSchema` rejects invalid enum values
  - Test `reassignTaskSchema` rejects short reassignment_reason
  - Test `rejectTaskSchema` enforces 10-1000 char range
  - Test `completeTaskSchema` rejects completion_notes over 2000 chars
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 3
  - _Requirements: 20.1, 20.2, 20.3_

- [ ] 19. Write unit tests for state machine
  - Create `backend/src/modules/tasks/__tests__/state-machine.test.ts`
  - Test all valid transitions return true from `canTransition`
  - Test forbidden transitions return false
  - Test `validateTransition` allows Pending→Accepted for owner
  - Test `validateTransition` rejects Pending→Accepted for non-owner
  - Test `validateTransition` requires reason for Pending→Rejected
  - Test `validateTransition` requires admin for cancellation
  - Test transitions FROM Completed are always rejected
  - Test transitions FROM Cancelled are always rejected
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 4
  - _Requirements: 20.10_

- [ ] 20. Write integration tests for admin endpoints
  - Create `backend/src/modules/tasks/__tests__/admin-routes.test.ts`
  - Setup: Create test admin user, test coordinator users, test school with coordinator assignment
  - Test admin can create valid task for active coordinator
  - Test admin cannot assign task to user with SCHOOL role (INVALID_ROLE error)
  - Test admin cannot assign task to inactive user (INACTIVE_USER error)
  - Test admin cannot assign school task to coordinator not assigned to that school
  - Test admin can list all tasks with pagination
  - Test admin can filter tasks by status, priority, coordinator_id, school_id
  - Test overdue filter returns only overdue tasks
  - Test admin can reassign rejected task with reason
  - Test reassignment updates assigned_coordinator_id and creates history entry
  - Test admin cannot reassign completed task
  - Test admin can cancel active task with reason
  - Test admin cannot cancel completed task
  - Test task history records all transitions
  - Cleanup: Delete test data
  - **Estimated Effort:** 4-5 hours
  - **Dependencies:** Tasks 6-10, 17
  - _Requirements: 20.1, 20.2, 20.3, 20.11, 20.12, 20.13, 20.14, 20.15, 20.16, 20.17_

- [ ] 21. Write integration tests for field coordinator endpoints
  - Create `backend/src/modules/tasks/__tests__/coordinator-routes.test.ts`
  - Setup: Create test coordinator user, create tasks assigned to them
  - Test coordinator can view only their own tasks
  - Test coordinator cannot view another coordinator's task (403 UNAUTHORIZED_TASK_ACCESS)
  - Test coordinator can accept pending task assigned to them
  - Test coordinator can reject pending task with mandatory rejection_reason
  - Test rejection_reason under 10 chars is rejected
  - Test coordinator cannot accept task not assigned to them by manipulating task_id
  - Test unauthenticated requests are rejected with 401
  - Test SCHOOL role cannot access field coordinator endpoints (403 FORBIDDEN)
  - Test invalid status transitions are rejected (INVALID_STATUS_TRANSITION)
  - Test complete lifecycle: create → accept → start → complete
  - Test rejected tasks display rejection_reason in response
  - Verify audit_logs entries created for all actions
  - Cleanup: Delete test data
  - **Estimated Effort:** 4-5 hours
  - **Dependencies:** Tasks 11-16, 17
  - _Requirements: 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.10, 20.18, 20.19_

### Phase 3: Frontend Core Implementation

- [ ] 22. Define TypeScript types for task entities
  - Open `frontend/src/types.ts` or create `frontend/src/types/task.ts`
  - Define `TaskPriority` type: 'Low' | 'Medium' | 'High' | 'Critical'
  - Define `TaskStatus` type: 'Pending' | 'Accepted' | 'Rejected' | 'In_Progress' | 'Completed' | 'Cancelled'
  - Define `TaskActionType` type for history
  - Define `Task` interface with all fields matching backend response
  - Define `TaskResponse` interface extending Task with joined fields (coordinator_full_name, school_name, is_overdue)
  - Define `TaskHistory` interface
  - Define `TaskDetailResponse` interface with history array
  - Define `PaginatedTaskResponse` interface
  - Define `TaskSummary` interface for dashboard statistics
  - Define request types: `CreateTaskRequest`, `ReassignTaskRequest`, `CancelTaskRequest`, `RejectTaskRequest`, `CompleteTaskRequest`
  - Export all types
  - **Estimated Effort:** 1-2 hours
  - **Files to Create/Modify:** `frontend/src/types.ts` or `frontend/src/types/task.ts`
  - **Dependencies:** Task 17
  - _Requirements: All requirements (type safety)_

- [ ] 23. Add API client methods for task endpoints
  - Open `frontend/src/api/client.ts`
  - Add admin task methods to API object:
    - `api.admin.tasks.create(data: CreateTaskRequest)`
    - `api.admin.tasks.list(params: TaskListQueryParams)`
    - `api.admin.tasks.detail(taskId: string)`
    - `api.admin.tasks.reassign(taskId: string, data: ReassignTaskRequest)`
    - `api.admin.tasks.cancel(taskId: string, data: CancelTaskRequest)`
    - `api.admin.tasks.history(taskId: string)`
    - `api.admin.tasks.summary()`
  - Add field coordinator task methods:
    - `api.coordinator.tasks.list(params: TaskListQueryParams)`
    - `api.coordinator.tasks.detail(taskId: string)`
    - `api.coordinator.tasks.accept(taskId: string)`
    - `api.coordinator.tasks.reject(taskId: string, data: RejectTaskRequest)`
    - `api.coordinator.tasks.start(taskId: string)`
    - `api.coordinator.tasks.complete(taskId: string, data: CompleteTaskRequest)`
  - Use existing `request` helper with proper HTTP methods
  - Handle query parameter serialization
  - **Estimated Effort:** 2-3 hours
  - **Files to Modify:** `frontend/src/api/client.ts`
  - **Dependencies:** Task 22
  - _Requirements: 14.1-14.20_

- [ ] 24. Create TaskStatusBadge component
  - Create `frontend/src/components/tasks/TaskStatusBadge.tsx`
  - Accept props: `{ status: TaskStatus; className?: string }`
  - Render badge with color coding:
    - Pending: yellow/amber
    - Accepted: blue
    - In_Progress: indigo
    - Completed: green
    - Rejected: red
    - Cancelled: gray
  - Use consistent styling with existing badge components
  - Include status icon if applicable
  - Export component
  - **Estimated Effort:** 1 hour
  - **Files to Create:** `frontend/src/components/tasks/TaskStatusBadge.tsx`
  - **Dependencies:** Task 22
  - _Requirements: 15.3, 16.3_

- [ ] 25. Create TaskPriorityBadge component
  - Create `frontend/src/components/tasks/TaskPriorityBadge.tsx`
  - Accept props: `{ priority: TaskPriority; className?: string }`
  - Render badge with color coding:
    - Critical: red with urgent icon
    - High: orange
    - Medium: yellow
    - Low: gray
  - Use consistent styling with existing components
  - Export component
  - **Estimated Effort:** 1 hour
  - **Files to Create:** `frontend/src/components/tasks/TaskPriorityBadge.tsx`
  - **Dependencies:** Task 22
  - _Requirements: 15.3, 16.3_

- [ ] 26. Create TaskListTable component
  - Create `frontend/src/components/tasks/TaskListTable.tsx`
  - Accept props: `{ tasks: TaskResponse[]; showCoordinator?: boolean; onTaskClick: (task) => void; onAction?: (task, action) => void }`
  - Render responsive table with columns: Title, Priority (badge), Status (badge), Coordinator (conditional), School, Deadline (with overdue indicator), Assignment Date, Actions
  - Highlight overdue tasks with visual indicator (red text or icon)
  - Show action buttons based on status and user role:
    - Pending tasks: Accept/Reject buttons (coordinator), Reassign/Cancel (admin)
    - Accepted tasks: Start button (coordinator), Cancel (admin)
    - In_Progress tasks: Complete button (coordinator), Cancel (admin)
  - Handle loading state with skeleton rows
  - Handle empty state with message
  - Make rows clickable to view detail
  - Use existing table styling patterns
  - Export component
  - **Estimated Effort:** 3-4 hours
  - **Files to Create:** `frontend/src/components/tasks/TaskListTable.tsx`
  - **Dependencies:** Tasks 24, 25
  - _Requirements: 15.3, 15.13, 16.3, 16.13_

- [ ] 27. Create TaskActionDialog component
  - Create `frontend/src/components/tasks/TaskActionDialog.tsx`
  - Accept props: `{ task: Task; action: 'accept' | 'reject' | 'reassign' | 'cancel' | 'complete'; open: boolean; onClose: () => void; onSubmit: (data) => Promise<void> }`
  - Render modal dialog with title based on action
  - For 'reject' action: text area for rejection_reason (required, 10-1000 chars, show character count)
  - For 'reassign' action: coordinator dropdown (filtered by school if applicable) + reassignment_reason text area
  - For 'cancel' action: text area for cancellation_reason (required, min 10 chars)
  - For 'complete' action: optional text area for completion_notes (max 2000 chars)
  - For 'accept' and 'start': confirmation message only
  - Validate input client-side with real-time feedback
  - Show loading state during submission
  - Show error messages if submission fails
  - Disable submit button until valid
  - Handle Escape key to close
  - Use existing modal/dialog patterns
  - Export component
  - **Estimated Effort:** 4-5 hours
  - **Files to Create:** `frontend/src/components/tasks/TaskActionDialog.tsx`
  - **Dependencies:** Task 23
  - _Requirements: 15.5, 15.6, 15.7, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10_

- [ ] 28. Create TaskFilters component
  - Create `frontend/src/components/tasks/TaskFilters.tsx`
  - Accept props: `{ filters: TaskFilters; onFiltersChange: (filters) => void; showCoordinatorFilter?: boolean; showSchoolFilter?: boolean }`
  - Render filter controls:
    - Status multi-select dropdown
    - Priority multi-select dropdown
    - Coordinator dropdown (admin only)
    - School dropdown (admin only)
    - Overdue toggle checkbox
  - Update parent state on filter changes
  - Include "Clear Filters" button
  - Use existing form component patterns
  - Export component
  - **Estimated Effort:** 2-3 hours
  - **Files to Create:** `frontend/src/components/tasks/TaskFilters.tsx`
  - **Dependencies:** Task 22
  - _Requirements: 15.2, 16.2_

### Phase 4: Frontend Pages Implementation

- [ ] 29. Implement AdminTaskManagementPage
  - Create `frontend/src/pages/AdminTaskManagementPage.tsx`
  - Use `useAuth` to verify admin role
  - Implement state management: filters, selectedTask, actionDialog state
  - Fetch task summary statistics on mount using `api.admin.tasks.summary()`
  - Display summary cards showing counts by status (Pending, Accepted, In_Progress, Completed, Rejected, Cancelled)
  - Render TaskFilters component with all admin filter options
  - Fetch task list using `api.admin.tasks.list()` with current filters and pagination
  - Render TaskListTable with showCoordinator=true
  - Handle task row click to navigate to detail page
  - Handle action button clicks to open TaskActionDialog
  - Implement reassignment handler:
    - Open dialog with coordinator dropdown and reason input
    - Call `api.admin.tasks.reassign()`
    - Show success toast and refresh list
    - Handle errors with error toast
  - Implement cancellation handler with similar pattern
  - Show loading state while fetching
  - Show error state if fetch fails
  - Handle pagination controls
  - Export component
  - **Estimated Effort:** 5-6 hours
  - **Files to Create:** `frontend/src/pages/AdminTaskManagementPage.tsx`
  - **Dependencies:** Tasks 23, 26, 27, 28
  - _Requirements: 16.1-16.12_

- [ ] 30. Implement FieldCoordinatorTaskPage
  - Create `frontend/src/pages/FieldCoordinatorTaskPage.tsx`
  - Use `useAuth` to verify field coordinator role and get user ID
  - Implement state management: filters, selectedTask, actionDialog state
  - Fetch and display task summary (counts by status for coordinator's tasks)
  - Render TaskFilters component (status and priority only)
  - Fetch task list using `api.coordinator.tasks.list()` with filters
  - Render TaskListTable with showCoordinator=false
  - Handle task row click to navigate to detail page
  - Implement action handlers:
    - Accept: Call `api.coordinator.tasks.accept()`, refresh list
    - Reject: Open dialog for reason, call `api.coordinator.tasks.reject()`, refresh list
    - Start: Call `api.coordinator.tasks.start()`, refresh list
    - Complete: Open dialog for optional notes, call `api.coordinator.tasks.complete()`, refresh list
  - Show overdue tasks prominently at top
  - Handle errors with appropriate messages
  - Show empty state when no tasks assigned
  - Export component
  - **Estimated Effort:** 5-6 hours
  - **Files to Create:** `frontend/src/pages/FieldCoordinatorTaskPage.tsx`
  - **Dependencies:** Tasks 23, 26, 27, 28
  - _Requirements: 15.1-15.14_

- [ ] 31. Implement TaskDetailPage
  - Create `frontend/src/pages/TaskDetailPage.tsx`
  - Use `useParams` to get taskId from route
  - Use `useAuth` to determine role (admin vs coordinator)
  - Fetch task detail using role-appropriate API method
  - Display all task fields in organized sections:
    - Header: Title, Status badge, Priority badge
    - Metadata: Deadline (with overdue indicator), Assignment date, Response date, Completion date
    - Assignment: Coordinator details (name, email), School details, Organization details
    - Description: Full task description, supporting instructions
    - Location & Schedule: Visit location, scheduled datetime
    - Reasons: Rejection reason (if rejected), Reassignment reason (if reassigned), Cancellation reason (if cancelled)
  - Display complete task history timeline:
    - Show all history entries ordered chronologically
    - Display action type, actor name, timestamps, status changes, reason text
    - Use visual timeline component
  - Show action buttons appropriate to current status and user role
  - Handle action button clicks (reuse TaskActionDialog)
  - Show loading skeleton while fetching
  - Show error state if fetch fails or unauthorized
  - Handle 404 and 403 errors distinctly
  - Export component
  - **Estimated Effort:** 4-5 hours
  - **Files to Create:** `frontend/src/pages/TaskDetailPage.tsx`
  - **Dependencies:** Tasks 23, 24, 25, 27
  - _Requirements: 17.1-17.8_

- [ ] 32. Add task routes to React Router configuration
  - Open `frontend/src/App.tsx`
  - Import AdminTaskManagementPage, FieldCoordinatorTaskPage, TaskDetailPage
  - Add route for Admin task management: `<Route path="/admin/tasks" element={<AdminOnly><AdminTaskManagementPage /></AdminOnly>} />`
  - Add route for Field Coordinator tasks: `<Route path="/coordinator/tasks" element={<RoleOnly roles={['FIELD_COORDINATOR']}><FieldCoordinatorTaskPage /></RoleOnly>} />`
  - Add route for task detail: `<Route path="/tasks/:taskId" element={<RoleOnly roles={['ADMIN','FIELD_COORDINATOR']}><TaskDetailPage /></RoleOnly>} />`
  - Test navigation to all routes
  - **Estimated Effort:** 30 minutes
  - **Files to Modify:** `frontend/src/App.tsx`
  - **Dependencies:** Tasks 29, 30, 31
  - _Requirements: Navigation and routing_

- [ ] 33. Add task navigation menu items
  - Open navigation component (likely in `frontend/src/components/AppShell.tsx` or similar)
  - Add "Tasks" menu item for Admin role linking to `/admin/tasks`
  - Add "My Tasks" menu item for Field Coordinator role linking to `/coordinator/tasks`
  - Include task count badge showing pending tasks if available
  - Use appropriate icon (checklist or clipboard icon)
  - Test menu visibility based on role
  - **Estimated Effort:** 1 hour
  - **Files to Modify:** `frontend/src/components/AppShell.tsx` or navigation component
  - **Dependencies:** Task 32
  - _Requirements: Navigation visibility_

- [ ] 34. Add task summary to existing dashboards
  - Open `frontend/src/pages/DashboardPage.tsx`
  - For Admin users: Add task summary card showing counts by status with quick link to task management page
  - For Field Coordinator users: Add "My Tasks" summary card showing pending, accepted, in-progress counts with quick links
  - Fetch summary data using appropriate API methods
  - Show loading state while fetching
  - Handle errors gracefully
  - Style consistently with existing dashboard cards
  - **Estimated Effort:** 2-3 hours
  - **Files to Modify:** `frontend/src/pages/DashboardPage.tsx`
  - **Dependencies:** Task 23
  - _Requirements: Dashboard integration_

### Phase 5: Integration, Testing & Documentation

- [ ] 35. End-to-end testing of complete task lifecycle
  - Start backend and frontend servers
  - Login as Admin user
  - Create new task assigned to active Field Coordinator
  - Verify task appears in admin task list with Pending status
  - Verify task appears in coordinator's task list
  - Login as Field Coordinator
  - View task in "My Tasks" page
  - Accept the task
  - Verify status changes to Accepted
  - Start the task
  - Verify status changes to In_Progress
  - Complete the task with notes
  - Verify status changes to Completed and completed_at is set
  - Verify complete history shows all transitions
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Tasks 17, 32
  - _Requirements: 20.18_

- [ ] 36. Test rejection and reassignment workflow
  - Login as Admin, create task for Coordinator A
  - Login as Coordinator A, reject task with valid reason
  - Verify rejection reason is displayed
  - Login as Admin, verify task shows as Rejected
  - Reassign task to Coordinator B with reassignment reason
  - Verify task status changes to Pending
  - Verify rejection_reason is cleared
  - Login as Coordinator B, verify task is visible
  - Accept and complete the task
  - Verify task history shows rejection, reassignment, and completion
  - **Estimated Effort:** 2 hours
  - **Dependencies:** Task 35
  - _Requirements: 7.1-7.8, 3.1-3.13_

- [ ] 37. Test cancellation workflow
  - Create task and have coordinator accept it
  - Login as Admin, cancel the accepted task with reason
  - Verify task status changes to Cancelled
  - Verify cancellation_reason is displayed
  - Login as Coordinator, verify task shows as Cancelled
  - Attempt to start or complete cancelled task (should be prevented)
  - Verify task history records cancellation
  - **Estimated Effort:** 1-2 hours
  - **Dependencies:** Task 35
  - _Requirements: 4.1-4.8_

- [ ] 38. Test authorization and ownership rules
  - Create task assigned to Coordinator A
  - Login as Coordinator B (different coordinator)
  - Attempt to view Coordinator A's task (should get 403)
  - Attempt to accept Coordinator A's task via API (should get 403)
  - Login as SCHOOL role user
  - Attempt to access any task endpoint (should get 403 FORBIDDEN)
  - Attempt unauthenticated request (should get 401)
  - Verify error messages are appropriate
  - **Estimated Effort:** 2 hours
  - **Dependencies:** Task 35
  - _Requirements: 10.1-10.8, 20.7, 20.8, 20.9_

- [ ] 39. Test school assignment validation
  - Create Field Coordinator not assigned to School X
  - Attempt to assign task for School X to that coordinator (should fail with COORDINATOR_NOT_ASSIGNED_TO_SCHOOL)
  - Verify error message includes school name
  - Attempt to reassign school task to coordinator not assigned to that school (should fail)
  - Create task without school_id, assign to any coordinator (should succeed)
  - **Estimated Effort:** 1-2 hours
  - **Dependencies:** Task 35
  - _Requirements: 1.17, 3.13, 19.1, 19.2, 19.3, 20.15_

- [ ] 40. Test validation and error handling
  - Test creating task with invalid data (title too short, description too short, invalid UUID, invalid deadline)
  - Test rejecting without reason (should fail)
  - Test rejecting with reason under 10 chars (should fail)
  - Test reassigning without reason (should fail)
  - Test cancelling without reason (should fail)
  - Test invalid status transitions (e.g., Completed → Accepted)
  - Verify all error codes are correct
  - Verify all error messages are user-friendly
  - Test form validation on frontend shows errors before submission
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Task 35
  - _Requirements: 20.10, all validation requirements_

- [ ] 41. Performance testing and query optimization
  - Seed database with 1000+ tasks across multiple coordinators
  - Test task list pagination performance (should load in <500ms)
  - Test filtering performance
  - Test overdue query performance
  - Verify all indexes are being used (check EXPLAIN ANALYZE)
  - Test concurrent task operations (multiple admins creating tasks, coordinators accepting)
  - Monitor for N+1 query issues
  - Optimize queries if needed
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Tasks 20, 21
  - _Requirements: Performance NFRs_

- [ ] 42. Accessibility compliance testing
  - Test keyboard navigation through task management pages
  - Verify all interactive elements are keyboard accessible
  - Test with screen reader (NVDA or JAWS)
  - Verify proper ARIA labels on buttons and form fields
  - Test focus management in dialogs
  - Verify color contrast meets WCAG AA standards
  - Test with browser zoom at 200%
  - Verify form error messages are announced by screen readers
  - Fix any accessibility issues found
  - **Estimated Effort:** 2-3 hours
  - **Dependencies:** Tasks 29, 30, 31
  - _Requirements: Accessibility NFRs_

- [ ] 43. Update API documentation
  - Document all task endpoints in API docs or README
  - Include request/response examples for each endpoint
  - Document all error codes and their meanings
  - Document query parameters and filters
  - Include authentication requirements
  - Add example cURL commands
  - **Estimated Effort:** 2-3 hours
  - **Files to Modify:** `backend/README.md` or API documentation
  - **Dependencies:** Task 17
  - _Requirements: Documentation_

- [ ] 44. Update user documentation
  - Create user guide for Admin task management
  - Create user guide for Field Coordinator task workflows
  - Document how to create tasks
  - Document how to reassign and cancel tasks
  - Document how to accept, reject, and complete tasks
  - Include screenshots of key pages
  - Document common workflows and use cases
  - **Estimated Effort:** 2-3 hours
  - **Files to Create:** Documentation files
  - **Dependencies:** Task 34
  - _Requirements: User documentation_

### Optional Enhancements

- [ ]* 45. Implement email notifications for task assignments
  - Add email service configuration to backend environment variables
  - Create email templates for task assignment, reassignment, cancellation
  - Implement email sending in task creation handler (async, non-blocking)
  - Send email when task is assigned to coordinator
  - Send email when task is reassigned to new coordinator
  - Send email when admin cancels an accepted/in-progress task
  - Check for valid SMTP credentials before attempting to send
  - Log email sending failures without blocking main flow
  - **Estimated Effort:** 4-5 hours
  - **Dependencies:** Task 17
  - _Requirements: 18.5, 18.6, 18.7_

- [ ]* 46. Implement in-app notification integration
  - Check if notification infrastructure exists in the system
  - Create notification records when tasks are assigned
  - Create notification records when tasks are reassigned
  - Create notification records when tasks are cancelled
  - Add notification badge to navigation showing unread count
  - Mark notifications as read when user views task detail
  - Add notification center/panel to view all notifications
  - **Estimated Effort:** 5-6 hours
  - **Dependencies:** Task 33
  - _Requirements: 18.1, 18.2, 18.3, 18.4_

- [ ]* 47. Create task analytics dashboard for admins
  - Create new page: `AdminTaskAnalyticsPage.tsx`
  - Show metrics: average time to acceptance, average completion time, rejection rate
  - Show charts: tasks by status over time, tasks by priority distribution, tasks by coordinator workload
  - Show top performing coordinators (acceptance rate, completion rate)
  - Show overdue task trends
  - Add filters: date range, coordinator, school, priority
  - Export data to CSV
  - **Estimated Effort:** 6-8 hours
  - **Dependencies:** Task 29
  - _Requirements: Analytics and reporting_

- [ ]* 48. Implement bulk task operations
  - Add bulk create tasks feature (CSV import or batch form)
  - Add bulk reassignment (select multiple tasks, reassign to new coordinator)
  - Add bulk cancellation with shared reason
  - Add select all/none checkboxes to task list
  - Add bulk action dropdown in admin interface
  - Validate all selected tasks allow the requested action
  - Use transactions for atomicity
  - Show progress indicator for bulk operations
  - **Estimated Effort:** 5-6 hours
  - **Dependencies:** Task 29
  - _Requirements: Bulk operations_

- [ ]* 49. Add task templates for common workflows
  - Create task_templates table with reusable task configurations
  - Add template management page for admins
  - Allow creating tasks from templates (pre-fill title, description, priority)
  - Add template dropdown in task creation form
  - Support variable substitution in templates (e.g., {school_name}, {date})
  - **Estimated Effort:** 4-5 hours
  - **Dependencies:** Task 29
  - _Requirements: Template system_

- [ ]* 50. Implement task comments/notes feature
  - Add task_comments table (task_id, user_id, comment_text, created_at)
  - Add comment section to TaskDetailPage
  - Allow admins and assigned coordinators to add comments
  - Show comment history chronologically
  - Send notifications when comments are added
  - Support @mentions in comments
  - **Estimated Effort:** 5-6 hours
  - **Dependencies:** Task 31
  - _Requirements: Collaboration features_

## Notes

### Task Execution Guidelines

- **Required Tasks** (1-44): Must be completed for MVP functionality
- **Optional Tasks** (45-50): Can be implemented in future iterations based on user feedback and priority

### Dependencies

- Database tasks (1-2) must be completed before any backend implementation
- Backend core tasks (3-21) must be completed before frontend implementation
- Frontend core components (22-28) are prerequisites for page implementation (29-31)
- Integration testing (35-42) requires all implementation tasks to be complete

### Testing Strategy

- Unit tests verify individual components in isolation
- Integration tests verify API endpoints with database
- End-to-end tests verify complete user workflows
- All tests should use a separate test database to prevent data corruption

### Code Quality Standards

- All TypeScript code must pass strict type checking
- All functions should have clear JSDoc comments
- Follow existing project conventions for file organization and naming
- All API errors should use standardized error codes
- All user-facing messages should be clear and actionable

### Performance Targets

- Task list queries should complete in <500ms for datasets up to 10,000 tasks
- Page load times should be <2 seconds on standard broadband
- All operations should be optimized for concurrent users

### Security Reminders

- Never trust client-provided user IDs (always use req.principal.userId)
- Always verify ownership in SQL WHERE clauses, not application logic
- Use parameterized queries for all database operations
- Validate all input with Zod schemas before processing
- Enforce HTTPS in production environments

### Accessibility Requirements

- All interactive elements must be keyboard accessible
- All forms must have proper labels and error messages
- Color must not be the only means of conveying information
- All images and icons must have appropriate alt text
- Focus indicators must be visible

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3", "4", "5"] },
    { "id": 3, "tasks": ["6", "18", "19"] },
    { "id": 4, "tasks": ["7"] },
    { "id": 5, "tasks": ["8", "9"] },
    { "id": 6, "tasks": ["10", "11"] },
    { "id": 7, "tasks": ["12", "13"] },
    { "id": 8, "tasks": ["14", "15"] },
    { "id": 9, "tasks": ["16"] },
    { "id": 10, "tasks": ["17", "20", "21", "22"] },
    { "id": 11, "tasks": ["23"] },
    { "id": 12, "tasks": ["24", "25"] },
    { "id": 13, "tasks": ["26", "28"] },
    { "id": 14, "tasks": ["27"] },
    { "id": 15, "tasks": ["29", "30"] },
    { "id": 16, "tasks": ["31"] },
    { "id": 17, "tasks": ["32"] },
    { "id": 18, "tasks": ["33", "34"] },
    { "id": 19, "tasks": ["35"] },
    { "id": 20, "tasks": ["36", "37", "38", "39", "40", "41", "42"] },
    { "id": 21, "tasks": ["43", "44"] }
  ]
}
```
