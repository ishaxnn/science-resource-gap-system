const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateGap } = require('../../dist/domain/gap-engine');
const { calculatePriority } = require('../../dist/domain/priority-engine');
const { canTransition, validateTransition } = require('../../dist/modules/tasks/state-machine');
const { createTaskSchema, rejectTaskSchema, completeTaskSchema } = require('../../dist/modules/tasks/validation');
const { ApiError } = require('../../dist/shared/errors');

const config = {
  config_id: 'test-config', severity_weight: 0.3, importance_weight: 0.25,
  students_weight: 0.2, alternative_weight: 0.15, condition_weight: 0.1,
  critical_threshold: 80, high_threshold: 60, medium_threshold: 40,
};

test('gap calculation handles exact, excess, and zero quantities', () => {
  assert.deepEqual(calculateGap(10, 4), { gapQty: 6, gapRatio: 0.6 });
  assert.deepEqual(calculateGap(10, 10), { gapQty: 0, gapRatio: 0 });
  assert.deepEqual(calculateGap(0, 0), { gapQty: 0, gapRatio: 0 });
  assert.deepEqual(calculateGap(5, 8), { gapQty: 0, gapRatio: 0 });
});

test('gap calculation rejects fractional and negative quantities', () => {
  for (const pair of [[-1, 0], [1, -1], [1.5, 1], [1, 0.5]]) {
    assert.throws(() => calculateGap(...pair), /non-negative integers/);
  }
});

test('priority calculation rounds scores and classifies threshold boundaries', () => {
  const result = calculatePriority({ gapRatio: 0.8, importance: 80, studentsAffected: 90, maxStudentsAffected: 100, alternative: 'NONE', condition: 'POOR', config });
  assert.deepEqual(result, { severity: 80, importance: 80, students: 90, alternative: 100, condition: 100, finalScore: 87, priorityClass: 'CRITICAL' });
  const boundary = calculatePriority({ gapRatio: 0.5, importance: 50, studentsAffected: 0, maxStudentsAffected: 0, alternative: 'FULL', condition: 'GOOD', config });
  assert.equal(boundary.students, 0);
  assert.equal(boundary.priorityClass, 'LOW');
});

test('priority calculation rejects unsupported categorical inputs', () => {
  assert.throws(() => calculatePriority({ gapRatio: 0.5, importance: 50, studentsAffected: 1, maxStudentsAffected: 1, alternative: 'UNKNOWN', condition: 'GOOD', config }), /Unsupported priority input/);
});

test('task state machine accepts allowed transitions and rejects illegal ones', () => {
  assert.equal(canTransition('Pending', 'Accepted'), true);
  assert.equal(canTransition('Rejected', 'Pending'), true);
  assert.equal(canTransition('Completed', 'Pending'), false);
  assert.throws(() => validateTransition('Completed', 'Pending', true, true, true), (error) => error instanceof ApiError && error.status === 409 && error.code === 'INVALID_STATUS_TRANSITION');
});

test('task state machine enforces assignment, admin, and reason requirements', () => {
  assert.throws(() => validateTransition('Pending', 'Accepted', false, false, false), (error) => error instanceof ApiError && error.status === 403 && error.code === 'UNAUTHORIZED_TASK_ACCESS');
  assert.throws(() => validateTransition('Pending', 'Cancelled', false, false, true), (error) => error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN');
  assert.throws(() => validateTransition('Pending', 'Rejected', false, true, false), (error) => error instanceof ApiError && error.status === 400 && error.code === 'VALIDATION_ERROR');
  assert.doesNotThrow(() => validateTransition('Pending', 'Accepted', false, true, false));
});

test('task schemas accept a valid create payload and reject invalid boundaries', () => {
  const payload = {
    task_title: 'Visit the school', task_description: 'Verify the equipment reported by staff.',
    assigned_coordinator_id: 'a0b1c2d3-e4f5-4678-9012-345678901234', task_priority: 'High',
    task_deadline: '2027-01-15T12:30:00.000Z',
  };
  assert.equal(createTaskSchema.safeParse(payload).success, true);
  assert.equal(createTaskSchema.safeParse({ ...payload, task_title: 'Hi' }).success, false);
  assert.equal(createTaskSchema.safeParse({ ...payload, task_priority: 'Urgent' }).success, false);
  assert.equal(createTaskSchema.safeParse({ ...payload, task_deadline: 'tomorrow' }).success, false);
});

test('task reason and completion schemas enforce length limits', () => {
  assert.equal(rejectTaskSchema.safeParse({ rejection_reason: 'Needs rescheduling.' }).success, true);
  assert.equal(rejectTaskSchema.safeParse({ rejection_reason: 'short' }).success, false);
  assert.equal(rejectTaskSchema.safeParse({ rejection_reason: 'x'.repeat(1001) }).success, false);
  assert.equal(completeTaskSchema.safeParse({ completion_notes: 'Completed visit.' }).success, true);
  assert.equal(completeTaskSchema.safeParse({ completion_notes: 'x'.repeat(2001) }).success, false);
});
