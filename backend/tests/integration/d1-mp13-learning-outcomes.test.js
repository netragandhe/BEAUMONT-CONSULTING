'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const db = require('../../src/database/db');
const { newId, nowSql } = require('../../src/core/utils');
const { setup, closeDb } = require('../helpers/setup');

let ctx;
let learnerA;
let learnerB;
let courseId;
let moduleId;
let outcome1Id;
let outcome2Id;
let assignmentAId;
let cancelledAssignmentId;

before(async () => {
  ctx = await setup();

  const hash = await bcrypt.hash('TestPass123', 4);
  const t = nowSql();

  async function addLearner(key, orgId) {
    const row = {
      id: newId(),
      email: `${key.toLowerCase()}-mp13@test.example`,
      full_name: key,
      password_hash: hash,
      user_type: 'client',
      staff_role: null,
      status: 'active',
      created_at: t,
      updated_at: t,
    };
    await db.insert('ct_users', row);
    await db.insert('ct_memberships', {
      id: newId(),
      organisation_id: orgId,
      user_id: row.id,
      role: 'client_learner',
      created_at: t,
      updated_at: t,
    });
    return row;
  }

  learnerA = await addLearner('learnerA', ctx.orgs.A.id);
  learnerB = await addLearner('learnerB', ctx.orgs.B.id);

  const courseRes = await ctx.as(ctx.users.admin)
    .post('/api/consulting/admin/courses')
    .send({ title: 'D1-MP13 Outcomes Course', status: 'active' });
  assert.equal(courseRes.status, 201);
  courseId = courseRes.body.data.id;

  const modRes = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/courses/${courseId}/modules`)
    .send({ title: 'Unit 1: Core Principles', isPublished: true, isActive: true });
  assert.equal(modRes.status, 201);
  moduleId = modRes.body.data.id;

  const assignRes = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/organisations/${ctx.orgs.A.id}/training-assignments`)
    .send({ courseId, userIds: [learnerA.id], assignmentType: 'mandatory' });
  assert.equal(assignRes.status, 201);
  assignmentAId = assignRes.body.data.created[0].id;

  const cancelCreateRes = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/organisations/${ctx.orgs.B.id}/training-assignments`)
    .send({ courseId, userIds: [learnerB.id], assignmentType: 'optional' });
  assert.equal(cancelCreateRes.status, 201);
  cancelledAssignmentId = cancelCreateRes.body.data.created[0].id;
  const cancelRes = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/training-assignments/${cancelledAssignmentId}/cancel`)
    .send({ reason: 'No longer required for test' });
  assert.equal(cancelRes.status, 200);
});

after(async () => {
  await closeDb();
});

test('staff creates, lists, updates, and rejects duplicate outcome codes', async () => {
  const c1 = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/courses/${courseId}/outcomes`)
    .send({ code: 'LO-1', title: 'Identify safeguarding risks', moduleId, sortOrder: 1 });
  assert.equal(c1.status, 201);
  outcome1Id = c1.body.data.id;
  assert.equal(c1.body.data.moduleId, moduleId);

  const dup = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/courses/${courseId}/outcomes`)
    .send({ code: 'LO-1', title: 'Duplicate code' });
  assert.equal(dup.status, 409);

  const c2 = await ctx.as(ctx.users.admin)
    .post(`/api/consulting/admin/courses/${courseId}/outcomes`)
    .send({ code: 'LO-2', title: 'Escalate incidents properly', sortOrder: 2 });
  assert.equal(c2.status, 201);
  outcome2Id = c2.body.data.id;

  const list = await ctx.as(ctx.users.admin)
    .get(`/api/consulting/admin/courses/${courseId}/outcomes`);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 2);

  const upd = await ctx.as(ctx.users.admin)
    .patch(`/api/consulting/admin/courses/${courseId}/outcomes/${outcome2Id}`)
    .send({ title: 'Escalate safeguarding incidents properly' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.data.title, 'Escalate safeguarding incidents properly');
});

test('learner retrieves course outcomes, records progress/completion, and handles assignmentId preserve/clear', async () => {
  const courseOutcomes = await ctx.as(learnerA)
    .get(`/api/consulting/client/training/courses/${courseId}/outcomes`);
  assert.equal(courseOutcomes.status, 200);
  assert.equal(courseOutcomes.body.data.length, 2);

  const beforeProg = await ctx.as(learnerA)
    .get(`/api/consulting/client/training/my-outcomes?courseId=${courseId}`);
  assert.equal(beforeProg.status, 200);
  assert.equal(beforeProg.body.data.summary.total, 2);
  assert.equal(beforeProg.body.data.summary.notStarted, 2);
  assert.equal(beforeProg.body.data.summary.achieved, 0);

  const inProg = await ctx.as(learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'in_progress', assignmentId: assignmentAId });
  assert.equal(inProg.status, 200);
  assert.equal(inProg.body.data.progress.status, 'in_progress');
  assert.equal(inProg.body.data.progress.assignmentId, assignmentAId);
  assert.equal(inProg.body.data.progress.achievedAt, null);

  // Omitted assignmentId preserves the existing association.
  const preserved = await ctx.as(learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'achieved', notes: 'Completed unit review' });
  assert.equal(preserved.status, 200);
  assert.equal(preserved.body.data.progress.status, 'achieved');
  assert.equal(preserved.body.data.progress.assignmentId, assignmentAId);
  assert.ok(preserved.body.data.progress.achievedAt);

  // Explicit assignmentId: null clears the existing association.
  const cleared = await ctx.as(learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'achieved', assignmentId: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.data.progress.assignmentId, null);

  // Re-associate for subsequent summary check.
  const relinked = await ctx.as(learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'achieved', assignmentId: assignmentAId });
  assert.equal(relinked.status, 200);

  const afterProg = await ctx.as(learnerA)
    .get(`/api/consulting/client/training/my-outcomes?assignmentId=${assignmentAId}`);
  assert.equal(afterProg.status, 200);
  assert.equal(afterProg.body.data.summary.achieved, 1);
  assert.equal(afterProg.body.data.summary.incomplete, 1);
});

test('cancelled assignment cannot be linked to learner outcome progress', async () => {
  const res = await ctx.as(learnerB)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'in_progress', assignmentId: cancelledAssignmentId });
  assert.equal(res.status, 409);
});

test('validation rejects invalid IDs, invalid status values, and missing course/assignment', async () => {
  const badId = await ctx.as(learnerA)
    .get('/api/consulting/client/training/courses/not-a-uuid/outcomes');
  assert.equal(badId.status, 422);

  const badStatus = await ctx.as(learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'unknown_status' });
  assert.equal(badStatus.status, 422);

  const missingCourse = await ctx.as(learnerA)
    .get('/api/consulting/client/training/courses/00000000-0000-4000-8000-000000000099/outcomes');
  assert.equal(missingCourse.status, 404);

  const missingAssignment = await ctx.as(learnerA)
    .get('/api/consulting/client/training/my-outcomes?assignmentId=00000000-0000-4000-8000-000000000099');
  assert.equal(missingAssignment.status, 404);
});

test('role and organisation isolation blocks unauthorised, cross-tenant, and out-of-scope consultant access', async () => {
  const unauth = await ctx.anon().get('/api/consulting/client/training/my-outcomes');
  assert.equal(unauth.status, 401);

  const learnerCreatesOutcome = await ctx.as(learnerA)
    .post(`/api/consulting/admin/courses/${courseId}/outcomes`)
    .send({ title: 'Forbidden' });
  assert.equal(learnerCreatesOutcome.status, 403);

  const managerCompliance = await ctx.as(ctx.users.managerA)
    .get(`/api/consulting/client/training/compliance/learners/${learnerA.id}/outcomes`);
  assert.equal(managerCompliance.status, 403);

  const crossOrgClient = await ctx.as(ctx.users.clientAdminB)
    .get(`/api/consulting/client/training/compliance/learners/${learnerA.id}/outcomes`);
  assert.equal(crossOrgClient.status, 404);

  // ConsultantA is assigned to Org A only: accessing Org B must return 404.
  const consultantOutOfScopeGet = await ctx.as(ctx.users.consultantA)
    .get(`/api/consulting/admin/organisations/${ctx.orgs.B.id}/learners/${learnerB.id}/outcomes`);
  assert.equal(consultantOutOfScopeGet.status, 404);

  const consultantOutOfScopePut = await ctx.as(ctx.users.consultantA)
    .put(`/api/consulting/admin/organisations/${ctx.orgs.B.id}/learners/${learnerB.id}/outcomes/${outcome1Id}`)
    .send({ status: 'achieved' });
  assert.ok([403, 404].includes(consultantOutOfScopePut.status));

  const clientAdminCompliance = await ctx.as(ctx.users.clientAdminA)
    .get(`/api/consulting/client/training/compliance/learners/${learnerA.id}/outcomes`);
  assert.equal(clientAdminCompliance.status, 200);
  assert.equal(clientAdminCompliance.body.data.summary.achieved, 1);

  const cannotDeleteWithProgress = await ctx.as(ctx.users.admin)
    .delete(`/api/consulting/admin/courses/${courseId}/outcomes/${outcome1Id}`);
  assert.equal(cannotDeleteWithProgress.status, 409);
});
