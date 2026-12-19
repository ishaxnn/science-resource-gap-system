# Requirements Document

## Introduction

The Field Coordinator Task Assignment and Acceptance Workflow is a new feature that adds a complete, database-backed task assignment system for Field Coordinators to the existing science-resource-gap-system. This feature enables administrators to create and assign tasks to Field Coordinators, who can then accept or reject these assignments. The system provides full audit tracking, status lifecycle management, and integration with the existing school visit and assessment workflows.

The system builds upon the existing RBAC infrastructure with JWT authentication, Supabase PostgreSQL database, and audit logging. It extends the current field coordinator capabilities by adding structured task management with clear ownership, accountability, and traceability.

## Glossary

- **Admin**: A user with the ADMIN role who can create, assign, reassign, and cancel tasks for Field Coordinators
- **Field_Coordinator**: A user with the FIELD_COORDINATOR role who receives task assignments and can accept or reject them
- **Task**: A database-backed work assignment with a defined lifecycle, assigned to a specific Field Coordinator
- **Task_System**: The backend service that manages task creation, assignment, status transitions, and persistence
- **Task_Assignment**: The association of a specific Task to a specific Field Coordinator by an Admin
- **Task_Status**: The current state of a Task in its lifecycle (Pending, Accepted, Rejected, In_Progress, Completed, Cancelled)
- **Rejection_Reason**: A mandatory text explanation provided by a Field Coordinator when declining a Task
- **Reassignment_Reason**: A mandatory text explanation provided by an Admin when reassigning or cancelling a Task
- **Task_Dashboard**: The Field Coordinator user interface displaying assigned Tasks with filtering capabilities
- **Admin_Dashboard**: The Admin user interface displaying all Tasks with filtering and management capabilities
- **Task_History**: An append-only audit trail recording all status transitions and actions for a Task
- **Visit_Task**: A Task that is associated with a school visit in the existing workflow
- **Task_Priority**: The urgency classification of a Task (Low, Medium, High, Critical)
- **Active_User**: A user with is_active set to true in the users table
- **Authorized_Task_Action**: An action performed by a user who has the correct role and ownership relationship to the Task
- **Task_Deadline**: The date and time by which a Task must be completed
- **Overdue_Task**: A Task where the current time exceeds the Task_Deadline and the Task_Status is not Completed or Cancelled
- **Task_Transition**: A change from one Task_Status to another Task_Status following defined state machine rules
- **Task_API**: The REST API endpoints that provide task management operations with authentication and authorization
- **Task_Migration**: The database schema changes that add task-related tables to the existing Supabase PostgreSQL database

## Requirements

### Requirement 1: Admin Task Creation and Assignment

**User Story:** As an Admin, I want to create tasks and assign them to active Field Coordinators, so that I can distribute work and track accountability.

#### Acceptance Criteria

1. WHEN an Admin submits a valid task creation request, THE Task_System SHALL create a Task record with a unique Task ID
2. THE Task_System SHALL require task_title with minimum length 3 and maximum length 200 characters
3. THE Task_System SHALL require task_description with minimum length 10 and maximum length 2000 characters
4. THE Task_System SHALL require assigned_coordinator_id that references a valid user_id
5. THE Task_System SHALL require task_priority from the set (Low, Medium, High, Critical)
6. THE Task_System SHALL require task_deadline as a future timestamp
7. THE Task_System SHALL accept optional school_id that references a valid school_id when provided
8. THE Task_System SHALL accept optional org_id that references a valid org_id when provided
9. THE Task_System SHALL accept optional visit_location as text when provided
10. THE Task_System SHALL accept optional scheduled_datetime as a timestamp when provided
11. THE Task_System SHALL set Task_Status to Pending on creation
12. THE Task_System SHALL record the Admin user_id as created_by
13. THE Task_System SHALL record the assignment_date as the current timestamp
14. THE Task_System SHALL create a Task_History entry recording the assignment action
15. IF the assigned_coordinator_id does not have role FIELD_COORDINATOR, THEN THE Task_System SHALL reject the request with error code INVALID_ROLE
16. IF the assigned_coordinator_id is not an Active_User, THEN THE Task_System SHALL reject the request with error code INACTIVE_USER
17. IF the provided school_id exists and the assigned Field_Coordinator is not assigned to that school in field_coordinator_schools, THEN THE Task_System SHALL reject the request with error code COORDINATOR_NOT_ASSIGNED_TO_SCHOOL
18. THE Task_System SHALL insert an audit_logs entry with entity_type Task, action CREATE, and the Task details as new_value

### Requirement 2: Admin Task List and Filtering

**User Story:** As an Admin, I want to view all tasks with filtering by status, so that I can monitor pending responses, overdue tasks, and completed work.

#### Acceptance Criteria

1. WHEN an Admin requests the task list, THE Task_API SHALL return all Task records with pagination
2. WHERE the request includes status filter, THE Task_System SHALL return only Tasks matching the specified Task_Status values
3. WHERE the request includes coordinator_id filter, THE Task_System SHALL return only Tasks assigned to the specified Field_Coordinator
4. WHERE the request includes school_id filter, THE Task_System SHALL return only Tasks associated with the specified school
5. WHERE the request includes priority filter, THE Task_System SHALL return only Tasks matching the specified Task_Priority values
6. WHERE the request includes overdue filter set to true, THE Task_System SHALL return only Overdue_Task records
7. THE Task_System SHALL calculate Overdue_Task status based on Task_Deadline and current timestamp, not as a stored status field
8. THE Task_API SHALL return task details including task_id, task_title, task_description, assigned_coordinator full_name and email, Task_Status, Task_Priority, Task_Deadline, assignment_date, school_name if applicable, and org_name if applicable
9. THE Task_API SHALL order results by assignment_date descending by default
10. THE Task_API SHALL apply pagination using the existing pagination helper with page and pageSize parameters

### Requirement 3: Admin Task Reassignment

**User Story:** As an Admin, I want to reassign a rejected or unaccepted task to another Field Coordinator with a documented reason, so that critical work is not blocked by individual unavailability.

#### Acceptance Criteria

1. WHEN an Admin submits a valid reassignment request for a Task with status Pending or Rejected, THE Task_System SHALL update the assigned_coordinator_id to the new Field_Coordinator
2. THE Task_System SHALL require new_coordinator_id that references a valid user_id with role FIELD_COORDINATOR
3. THE Task_System SHALL require reassignment_reason with minimum length 10 characters
4. IF the new_coordinator_id is not an Active_User, THEN THE Task_System SHALL reject the request with error code INACTIVE_USER
5. IF the Task_Status is Accepted, In_Progress, Completed, or Cancelled, THEN THE Task_System SHALL reject the request with error code INVALID_STATUS_FOR_REASSIGNMENT
6. THE Task_System SHALL change Task_Status to Pending after reassignment
7. THE Task_System SHALL clear any previous rejection_reason field
8. THE Task_System SHALL record the reassignment_reason in the Task record
9. THE Task_System SHALL record the Admin user_id as reassigned_by
10. THE Task_System SHALL record the reassignment timestamp
11. THE Task_System SHALL create a Task_History entry recording the reassignment action with old and new coordinator details
12. THE Task_System SHALL insert an audit_logs entry with entity_type Task, action REASSIGN, old_value containing previous coordinator_id, and new_value containing new coordinator_id and reassignment_reason
13. WHEN reassigning a Task associated with a school, IF the new Field_Coordinator is not assigned to that school in field_coordinator_schools, THEN THE Task_System SHALL reject the request with error code COORDINATOR_NOT_ASSIGNED_TO_SCHOOL

### Requirement 4: Admin Task Cancellation

**User Story:** As an Admin, I want to cancel an active task with a documented reason, so that Field Coordinators do not spend time on work that is no longer required.

#### Acceptance Criteria

1. WHEN an Admin submits a valid cancellation request for a Task with status Pending, Accepted, or In_Progress, THE Task_System SHALL change Task_Status to Cancelled
2. THE Task_System SHALL require cancellation_reason with minimum length 10 characters
3. IF the Task_Status is Completed or Cancelled, THEN THE Task_System SHALL reject the request with error code ALREADY_FINAL_STATUS
4. THE Task_System SHALL record the cancellation_reason in the Task record
5. THE Task_System SHALL record the Admin user_id as cancelled_by
6. THE Task_System SHALL record the cancellation timestamp
7. THE Task_System SHALL create a Task_History entry recording the cancellation action
8. THE Task_System SHALL insert an audit_logs entry with entity_type Task, action CANCEL, and cancellation_reason in new_value

### Requirement 5: Field Coordinator Task List

**User Story:** As a Field Coordinator, I want to view only my assigned tasks with filtering by status, so that I can focus on pending actions and track my work history.

#### Acceptance Criteria

1. WHEN a Field_Coordinator requests their task list, THE Task_API SHALL return only Tasks where assigned_coordinator_id equals the authenticated user_id
2. WHERE the request includes status filter, THE Task_System SHALL return only the Field_Coordinator's Tasks matching the specified Task_Status values
3. WHERE the request includes priority filter, THE Task_System SHALL return only the Field_Coordinator's Tasks matching the specified Task_Priority values
4. THE Task_System SHALL return task details including task_id, task_title, task_description, Task_Status, Task_Priority, Task_Deadline, assignment_date, school details if applicable, org details if applicable, visit_location, scheduled_datetime, and supporting_instructions
5. THE Task_API SHALL order results by Task_Priority descending and assignment_date descending
6. THE Task_API SHALL apply pagination using the existing pagination helper with page and pageSize parameters
7. IF a user with role SCHOOL, NGO, or other non-FIELD_COORDINATOR role attempts to access the Field Coordinator task list endpoint, THEN THE Task_API SHALL reject the request with error code FORBIDDEN

### Requirement 6: Field Coordinator Task Acceptance

**User Story:** As a Field Coordinator, I want to accept a task assigned to me, so that I commit to completing the work and the Admin knows I have taken ownership.

#### Acceptance Criteria

1. WHEN a Field_Coordinator submits an accept request for a Task with status Pending, THE Task_System SHALL change Task_Status to Accepted
2. IF the authenticated user_id does not equal the assigned_coordinator_id, THEN THE Task_API SHALL reject the request with error code UNAUTHORIZED_TASK_ACCESS
3. IF the Task_Status is not Pending, THEN THE Task_System SHALL reject the request with error code INVALID_STATUS_TRANSITION
4. THE Task_System SHALL record the response_timestamp as the current timestamp
5. THE Task_System SHALL create a Task_History entry recording the acceptance action
6. THE Task_System SHALL insert an audit_logs entry with entity_type Task, action ACCEPT, and the Field_Coordinator user_id
7. WHEN a Field_Coordinator accepts a Visit_Task, THE Task_System SHALL NOT automatically change the associated visit status
8. THE Task_System SHALL increment a version number for optimistic concurrency control

### Requirement 7: Field Coordinator Task Rejection

**User Story:** As a Field Coordinator, I want to reject a task assigned to me with a documented reason, so that the Admin understands why I cannot complete the work and can reassign it.

#### Acceptance Criteria

1. WHEN a Field_Coordinator submits a reject request for a Task with status Pending, THE Task_System SHALL change Task_Status to Rejected
2. THE Task_System SHALL require rejection_reason with minimum length 10 and maximum length 1000 characters
3. IF the authenticated user_id does not equal the assigned_coordinator_id, THEN THE Task_API SHALL reject the request with error code UNAUTHORIZED_TASK_ACCESS
4. IF the Task_Status is not Pending, THEN THE Task_System SHALL reject the request with error code INVALID_STATUS_TRANSITION
5. THE Task_System SHALL record the rejection_reason in the Task record
6. THE Task_System SHALL record the response_timestamp as the current timestamp
7. THE Task_System SHALL create a Task_History entry recording the rejection action with the rejection_reason
8. THE Task_System SHALL insert an audit_logs entry with entity_type Task, action REJECT, and the rejection_reason in new_value

### Requirement 8: Field Coordinator Task Progress Update

**User Story:** As a Field Coordinator, I want to move an accepted task to in progress and then to completed, so that I can track my workflow and signal completion to the Admin.

#### Acceptance Criteria

1. WHEN a Field_Coordinator submits a start request for a Task with status Accepted, THE Task_System SHALL change Task_Status to In_Progress
2. WHEN a Field_Coordinator submits a complete request for a Task with status In_Progress, THE Task_System SHALL change Task_Status to Completed
3. IF the authenticated user_id does not equal the assigned_coordinator_id, THEN THE Task_API SHALL reject the request with error code UNAUTHORIZED_TASK_ACCESS
4. IF the current Task_Status does not allow the requested Task_Transition, THEN THE Task_System SHALL reject the request with error code INVALID_STATUS_TRANSITION
5. THE Task_System SHALL accept optional completion_notes with maximum length 2000 characters when completing a Task
6. THE Task_System SHALL record the completed_at timestamp when Task_Status changes to Completed
7. THE Task_System SHALL create a Task_History entry for each status transition
8. THE Task_System SHALL insert an audit_logs entry for each status transition with entity_type Task and appropriate action

### Requirement 9: Task Status Transition Validation

**User Story:** As the system architect, I want all task status transitions to follow a defined state machine, so that data integrity is maintained and invalid states are prevented.

#### Acceptance Criteria

1. THE Task_System SHALL allow Task_Transition from Pending to Accepted only by the assigned Field_Coordinator
2. THE Task_System SHALL allow Task_Transition from Pending to Rejected only by the assigned Field_Coordinator with mandatory rejection_reason
3. THE Task_System SHALL allow Task_Transition from Pending to Cancelled only by an Admin with mandatory cancellation_reason
4. THE Task_System SHALL allow Task_Transition from Accepted to In_Progress only by the assigned Field_Coordinator
5. THE Task_System SHALL allow Task_Transition from Accepted to Cancelled only by an Admin with mandatory cancellation_reason
6. THE Task_System SHALL allow Task_Transition from In_Progress to Completed only by the assigned Field_Coordinator
7. THE Task_System SHALL allow Task_Transition from In_Progress to Cancelled only by an Admin with mandatory cancellation_reason
8. THE Task_System SHALL allow Task_Transition from Rejected to Pending only through Admin reassignment with mandatory reassignment_reason
9. THE Task_System SHALL reject any Task_Transition not explicitly defined in acceptance criteria 1 through 8 with error code INVALID_STATUS_TRANSITION
10. THE Task_System SHALL reject transitions where Completed or Cancelled Tasks change to any other status

### Requirement 10: Task Ownership and Authorization

**User Story:** As a security architect, I want task operations to enforce strict ownership and role-based access control, so that users cannot manipulate tasks they do not own or lack permission to manage.

#### Acceptance Criteria

1. THE Task_API SHALL require JWT authentication for all task endpoints
2. THE Task_API SHALL allow Admin role to access all task management endpoints including create, reassign, cancel, and view all tasks
3. THE Task_API SHALL allow Field_Coordinator role to access only their own tasks based on assigned_coordinator_id matching authenticated user_id
4. IF a Field_Coordinator attempts to accept, reject, start, or complete a Task where assigned_coordinator_id does not match their user_id, THEN THE Task_API SHALL reject the request with error code UNAUTHORIZED_TASK_ACCESS
5. IF a user with role SCHOOL or NGO attempts to access any task endpoint, THEN THE Task_API SHALL reject the request with error code FORBIDDEN
6. THE Task_API SHALL validate the assigned_coordinator_id on the server side for every Field_Coordinator operation, never trusting client-provided coordinator_id values
7. THE Task_API SHALL use the authenticated principal.userId from the JWT token to determine task ownership
8. THE Task_System SHALL prevent Field Coordinators from modifying assigned_coordinator_id, created_by, assignment_date, or other administrative fields

### Requirement 11: Task and Visit Integration

**User Story:** As an Admin, I want visit-related tasks to maintain bidirectional references with visit records, so that I can track which visits have assigned coordinators and prevent duplicate assignments.

#### Acceptance Criteria

1. WHERE a Task is associated with a school visit, THE Task_System SHALL store the visit_id reference in the Task record
2. WHEN creating a Visit_Task, THE Task_System SHALL validate that the visit_id exists before creating the Task
3. IF an active Task already exists for a visit_id and an Admin attempts to create another Task for the same visit, THEN THE Task_System SHALL reject the request with error code DUPLICATE_VISIT_ASSIGNMENT
4. WHEN a Field_Coordinator rejects a Visit_Task, THE Task_System SHALL NOT automatically delete or modify the associated visit record
5. THE Task_System SHALL allow Admin to view which visits have associated Tasks and which Field Coordinators are assigned
6. THE Task_System SHALL maintain separation between Task_Status and visit approval status in the existing workflow

### Requirement 12: Task History and Audit Trail

**User Story:** As an Admin, I want a complete, append-only history of all task actions, so that I can audit accountability and understand the full lifecycle of each task.

#### Acceptance Criteria

1. THE Task_System SHALL create a task_history record for every Task_Transition
2. THE Task_System SHALL record the old_status, new_status, actor_user_id, and action_timestamp in each task_history entry
3. WHERE applicable, THE Task_System SHALL record rejection_reason, reassignment_reason, or cancellation_reason in the task_history entry
4. THE Task_System SHALL never delete or update task_history records
5. THE Task_API SHALL provide an endpoint for Admin to retrieve the complete task_history for a specific task_id ordered by action_timestamp ascending
6. THE Task_System SHALL insert an audit_logs entry for every significant task action using entity_type Task
7. THE Task_System SHALL include old_value and new_value in audit_logs entries for reassignment, role changes, and status transitions
8. THE Task_API SHALL provide an endpoint for Admin to retrieve audit_logs filtered by entity_type Task with pagination

### Requirement 13: Database Schema and Migration

**User Story:** As a database administrator, I want the task system to be implemented with proper schema design, constraints, and an additive migration, so that data integrity is enforced and existing data remains intact.

#### Acceptance Criteria

1. THE Task_Migration SHALL create a task_priority enum with values (Low, Medium, High, Critical)
2. THE Task_Migration SHALL create a task_status enum with values (Pending, Accepted, Rejected, In_Progress, Completed, Cancelled)
3. THE Task_Migration SHALL create a tasks table with columns: task_id uuid primary key, task_title varchar(200), task_description text, assigned_coordinator_id uuid references users(user_id), created_by uuid references users(user_id), task_priority task_priority, task_status task_status, task_deadline timestamptz, assignment_date timestamptz, response_timestamp timestamptz, completed_at timestamptz, school_id uuid references schools(school_id) nullable, org_id uuid references organizations(org_id) nullable, visit_id uuid nullable, visit_location text nullable, scheduled_datetime timestamptz nullable, supporting_instructions text nullable, rejection_reason text nullable, reassignment_reason text nullable, cancellation_reason text nullable, reassigned_by uuid references users(user_id) nullable, cancelled_by uuid references users(user_id) nullable, version integer default 1, created_at timestamptz, updated_at timestamptz
4. THE Task_Migration SHALL add NOT NULL constraints on task_id, task_title, task_description, assigned_coordinator_id, created_by, task_priority, task_status, task_deadline, assignment_date, version, created_at, updated_at
5. THE Task_Migration SHALL add CHECK constraint requiring rejection_reason when task_status is Rejected
6. THE Task_Migration SHALL add CHECK constraint requiring cancellation_reason when task_status is Cancelled
7. THE Task_Migration SHALL add CHECK constraint that task_deadline is greater than assignment_date
8. THE Task_Migration SHALL create a task_history table with columns: history_id uuid primary key, task_id uuid references tasks(task_id) on delete restrict, old_status task_status nullable, new_status task_status, actor_user_id uuid references users(user_id), action_type varchar(50), reason_text text nullable, action_timestamp timestamptz, created_at timestamptz
9. THE Task_Migration SHALL add NOT NULL constraints on history_id, task_id, new_status, action_type, action_timestamp, created_at
10. THE Task_Migration SHALL create index on tasks(assigned_coordinator_id, task_status, assignment_date desc)
11. THE Task_Migration SHALL create index on tasks(task_status, task_deadline) for overdue queries
12. THE Task_Migration SHALL create index on task_history(task_id, action_timestamp asc)
13. THE Task_Migration SHALL create updated_at trigger for tasks table using existing set_updated_at function
14. THE Task_Migration SHALL NOT drop, truncate, or recreate any existing tables
15. THE Task_Migration SHALL use sequential numbering following the existing migration convention (004_task_assignment.sql)

### Requirement 14: Task API Endpoints

**User Story:** As a frontend developer, I want RESTful API endpoints with consistent request/response formats, so that I can integrate task management into the user interface.

#### Acceptance Criteria

1. THE Task_API SHALL provide POST /admin/tasks endpoint for Admin to create new Tasks with Zod validation
2. THE Task_API SHALL provide GET /admin/tasks endpoint for Admin to list all Tasks with pagination and optional filtering by status, coordinator_id, school_id, priority, overdue
3. THE Task_API SHALL provide GET /admin/tasks/:taskId endpoint for Admin to retrieve detailed Task information including full history
4. THE Task_API SHALL provide PATCH /admin/tasks/:taskId/reassign endpoint for Admin to reassign Tasks with new_coordinator_id and reassignment_reason
5. THE Task_API SHALL provide PATCH /admin/tasks/:taskId/cancel endpoint for Admin to cancel Tasks with cancellation_reason
6. THE Task_API SHALL provide GET /admin/tasks/:taskId/history endpoint for Admin to retrieve complete task_history
7. THE Task_API SHALL provide GET /field-coordinator/tasks endpoint for Field_Coordinator to list their own Tasks with pagination and optional filtering by status and priority
8. THE Task_API SHALL provide GET /field-coordinator/tasks/:taskId endpoint for Field_Coordinator to retrieve their own Task details
9. THE Task_API SHALL provide PATCH /field-coordinator/tasks/:taskId/accept endpoint for Field_Coordinator to accept Pending Tasks
10. THE Task_API SHALL provide PATCH /field-coordinator/tasks/:taskId/reject endpoint for Field_Coordinator to reject Pending Tasks with rejection_reason
11. THE Task_API SHALL provide PATCH /field-coordinator/tasks/:taskId/start endpoint for Field_Coordinator to move Accepted Tasks to In_Progress
12. THE Task_API SHALL provide PATCH /field-coordinator/tasks/:taskId/complete endpoint for Field_Coordinator to move In_Progress Tasks to Completed with optional completion_notes
13. THE Task_API SHALL use authenticate middleware on all task endpoints
14. THE Task_API SHALL use allow('ADMIN') middleware on all admin task endpoints
15. THE Task_API SHALL use allow('FIELD_COORDINATOR') middleware on all field coordinator task endpoints
16. THE Task_API SHALL validate all request bodies using Zod schemas
17. THE Task_API SHALL return appropriate HTTP status codes: 201 for creation, 200 for success, 400 for validation errors, 401 for authentication failures, 403 for authorization failures, 404 for not found, 409 for conflicts
18. THE Task_API SHALL return error responses using the existing ApiError class and error handler
19. THE Task_API SHALL use inTransaction helper for operations that modify multiple records
20. THE Task_API SHALL organize routes in src/modules/tasks/routes.ts following existing project conventions

### Requirement 15: Task Dashboard Display

**User Story:** As a Field Coordinator, I want a dashboard showing my assigned tasks with clear status indicators and filtering, so that I can quickly identify actions I need to take.

#### Acceptance Criteria

1. THE Task_Dashboard SHALL display a summary count of Tasks by status (Pending, Accepted, In_Progress, Completed, Rejected)
2. THE Task_Dashboard SHALL provide filter controls for status, priority, and date range
3. THE Task_Dashboard SHALL display task list with columns for task_title, Task_Priority, Task_Status, Task_Deadline, school_name if applicable, and action buttons
4. THE Task_Dashboard SHALL highlight Overdue_Task entries with visual indicators
5. THE Task_Dashboard SHALL provide Accept and Reject action buttons for Tasks with status Pending
6. THE Task_Dashboard SHALL provide Start action button for Tasks with status Accepted
7. THE Task_Dashboard SHALL provide Complete action button for Tasks with status In_Progress
8. THE Task_Dashboard SHALL display rejection_reason for Tasks with status Rejected
9. THE Task_Dashboard SHALL display cancellation_reason for Tasks with status Cancelled
10. THE Task_Dashboard SHALL show loading state while fetching data
11. THE Task_Dashboard SHALL show empty state when no Tasks match the current filters
12. THE Task_Dashboard SHALL show error state with message when API requests fail
13. THE Task_Dashboard SHALL navigate to detailed task view when user clicks on a task row
14. THE Task_Dashboard SHALL refresh task list after successful action completion

### Requirement 16: Admin Task Management Dashboard

**User Story:** As an Admin, I want a dashboard showing all tasks with management capabilities, so that I can monitor field coordinator workload and respond to rejections.

#### Acceptance Criteria

1. THE Admin_Dashboard SHALL display a summary count of all Tasks by status
2. THE Admin_Dashboard SHALL provide filter controls for status, assigned coordinator, school, priority, and overdue flag
3. THE Admin_Dashboard SHALL display task list with columns for task_title, assigned coordinator full_name, Task_Priority, Task_Status, Task_Deadline, school_name if applicable, response_timestamp, and action buttons
4. THE Admin_Dashboard SHALL provide Reassign action button for Tasks with status Pending or Rejected
5. THE Admin_Dashboard SHALL provide Cancel action button for Tasks with status Pending, Accepted, or In_Progress
6. THE Admin_Dashboard SHALL display rejection_reason prominently for Tasks with status Rejected
7. THE Admin_Dashboard SHALL show confirmation dialog before reassigning or cancelling Tasks
8. THE Admin_Dashboard SHALL require reassignment_reason input when reassigning a Task
9. THE Admin_Dashboard SHALL require cancellation_reason input when cancelling a Task
10. THE Admin_Dashboard SHALL show validation errors inline for required fields
11. THE Admin_Dashboard SHALL navigate to detailed task view with complete task_history when user clicks on a task row
12. THE Admin_Dashboard SHALL refresh task list after successful action completion

### Requirement 17: Task Detail View

**User Story:** As a user with appropriate permissions, I want to view complete task details including history, so that I understand the full context and audit trail.

#### Acceptance Criteria

1. THE Task Detail View SHALL display all Task fields including task_id, task_title, task_description, Task_Priority, Task_Status, Task_Deadline, assignment_date, response_timestamp, completed_at, school details, org details, visit_location, scheduled_datetime, supporting_instructions
2. THE Task Detail View SHALL display assigned coordinator full_name, email, and phone for Admin users
3. THE Task Detail View SHALL display created_by Admin full_name and email for Admin users
4. WHERE applicable, THE Task Detail View SHALL display rejection_reason, reassignment_reason, or cancellation_reason
5. THE Task Detail View SHALL display complete task_history in chronological order with action_type, old_status, new_status, actor full_name, action_timestamp, and reason_text where applicable
6. THE Task Detail View SHALL provide action buttons appropriate to the current Task_Status and user role
7. THE Task Detail View SHALL show loading state while fetching data
8. THE Task Detail View SHALL show error state with message when API requests fail

### Requirement 18: Task Notification Requirements

**User Story:** As a Field Coordinator, I want to be notified when tasks are assigned to me, so that I can respond promptly without constantly checking the dashboard.

#### Acceptance Criteria

1. WHEN a Task is assigned to a Field_Coordinator, THE Task_System SHALL create an in-app notification visible in the Field_Coordinator's notification center if the notification infrastructure exists
2. WHEN a Task is reassigned to a different Field_Coordinator, THE Task_System SHALL create an in-app notification for the new assignee
3. WHEN an Admin cancels a Task with status Accepted or In_Progress, THE Task_System SHALL create an in-app notification for the assigned Field_Coordinator
4. THE Task_System SHALL mark notifications as read when the Field_Coordinator views the associated Task details
5. WHERE email notifications are configured with valid SMTP credentials, THE Task_System SHALL send email notifications for task assignments, reassignments, and cancellations
6. THE Task_System SHALL NOT send email notifications if SMTP credentials are not configured or are placeholder values
7. THE Task_System SHALL use environment variables for all email configuration, never hardcoded credentials

### Requirement 19: Coordinator Assignment Validation

**User Story:** As an Admin, I want the system to validate that Field Coordinators are assigned to schools before I assign them school-related tasks, so that I do not create invalid assignments.

#### Acceptance Criteria

1. WHEN creating or reassigning a Task with a school_id, THE Task_System SHALL verify that the assigned_coordinator_id exists in field_coordinator_schools for that school_id
2. IF the verification in criterion 1 fails, THEN THE Task_System SHALL reject the request with error code COORDINATOR_NOT_ASSIGNED_TO_SCHOOL and include the school_name in the error message
3. WHERE a Task has no school_id, THE Task_System SHALL allow assignment to any Active_User with role FIELD_COORDINATOR
4. THE Task_API SHALL provide a helper endpoint for Admin to retrieve eligible Field Coordinators for a given school_id
5. THE Admin Task Creation UI SHALL pre-filter the Field Coordinator selection dropdown based on the selected school_id using the helper endpoint

### Requirement 20: Automated Testing Coverage

**User Story:** As a developer, I want comprehensive automated tests for the task system, so that I can confidently deploy changes and prevent regressions.

#### Acceptance Criteria

1. THE task test suite SHALL include a test verifying Admin can create a valid Task for an active Field_Coordinator
2. THE task test suite SHALL include a test verifying Admin cannot assign a Task to a user with role SCHOOL
3. THE task test suite SHALL include a test verifying Admin cannot assign a Task to an inactive user
4. THE task test suite SHALL include a test verifying Field_Coordinator can view only their own Tasks
5. THE task test suite SHALL include a test verifying Field_Coordinator can accept a Pending Task assigned to them
6. THE task test suite SHALL include a test verifying Field_Coordinator can reject a Pending Task with mandatory rejection_reason
7. THE task test suite SHALL include a test verifying Field_Coordinator cannot accept another coordinator's Task by manipulating task_id
8. THE task test suite SHALL include a test verifying unauthenticated requests to task endpoints are rejected with 401
9. THE task test suite SHALL include a test verifying SCHOOL role cannot access task endpoints
10. THE task test suite SHALL include a test verifying invalid status transitions are rejected with INVALID_STATUS_TRANSITION error
11. THE task test suite SHALL include a test verifying Admin can reassign a Rejected Task with mandatory reassignment_reason
12. THE task test suite SHALL include a test verifying reassignment updates assigned_coordinator_id and creates task_history entry
13. THE task test suite SHALL include a test verifying Admin cannot reassign a Completed Task
14. THE task test suite SHALL include a test verifying rejected Tasks display rejection_reason in Admin dashboard response
15. THE task test suite SHALL include a test verifying Task with school_id can only be assigned to Field_Coordinator in field_coordinator_schools
16. THE task test suite SHALL include a test verifying task_history records all status transitions
17. THE task test suite SHALL include a test verifying audit_logs entries are created for task actions
18. THE task test suite SHALL include integration test verifying complete Task lifecycle from creation through acceptance to completion
19. THE task test suite SHALL use test database isolation to prevent interference between tests
20. THE task test suite SHALL verify database constraints prevent invalid data states

## Non-Functional Requirements

### Performance Requirements

1. THE Task_API SHALL respond to task list requests with pagination in under 500ms for datasets up to 10,000 Tasks
2. THE Task_System SHALL support concurrent task operations using database transactions to prevent race conditions
3. THE Task_System SHALL use database indexes on high-cardinality filter columns for efficient queries

### Security Requirements

1. THE Task_API SHALL use HTTPS for all communication in production environments
2. THE Task_System SHALL validate and sanitize all user input to prevent SQL injection
3. THE Task_System SHALL use parameterized queries for all database operations
4. THE Task_API SHALL enforce authentication on every endpoint using JWT token verification
5. THE Task_API SHALL enforce authorization checks before every data access or modification
6. THE Task_System SHALL log security-relevant events including authentication failures and authorization denials
7. THE Task_System SHALL use bcrypt for password hashing where password operations are required
8. THE Task_System SHALL not expose sensitive user information in API responses to unauthorized users

### Reliability Requirements

1. THE Task_System SHALL use database transactions to ensure atomic operations for multi-step processes
2. THE Task_System SHALL handle database connection failures gracefully with appropriate error messages
3. THE Task_Migration SHALL be idempotent to allow safe re-execution if deployment is interrupted
4. THE Task_System SHALL maintain data consistency through foreign key constraints and check constraints

### Maintainability Requirements

1. THE Task_System SHALL follow the existing project code organization conventions
2. THE Task_API SHALL use TypeScript with strict type checking enabled
3. THE Task_System SHALL use Zod schemas for request validation with clear error messages
4. THE Task code SHALL include JSDoc comments for complex business logic
5. THE Task_Migration SHALL include comments explaining the purpose of each table and constraint

### Compatibility Requirements

1. THE Task_System SHALL use PostgreSQL features compatible with Supabase hosted PostgreSQL version 15 or higher
2. THE Task_System SHALL use Node.js features compatible with version 18 or higher
3. THE Task_API SHALL follow REST conventions for maximum client compatibility

### Data Integrity Requirements

1. THE Task_System SHALL enforce referential integrity through foreign key constraints
2. THE Task_System SHALL use check constraints to validate data ranges and relationships
3. THE Task_System SHALL use enum types for status and priority fields to prevent invalid values
4. THE Task_System SHALL use NOT NULL constraints for required fields
5. THE Task_System SHALL use unique constraints to prevent duplicate assignments where applicable
