'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup, closeDb } = require('../helpers/setup');

let ctx;
let courseId;
let moduleId;
let outcome1Id;
let outcome2Id;
let assignmentAId;

before(async () => {
  ctx = await setup();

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
    .post(`/api/consulting/admin/organisations/${ctx.orgs.a.id}/training-assignments`)
    .send({ courseId, userIds: [ctx.users.learnerA.id], assignmentType: 'mandatory' });
  assert.equal(assignRes.status, 201);
  assignmentAId = assignRes.body.data.created[0].id;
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

test('learner retrieves course outcomes, records progress/completion, and prevents duplicates', async () => {
  const courseOutcomes = await ctx.as(ctx.users.learnerA)
    .get(`/api/consulting/client/training/courses/${courseId}/outcomes`);
  assert.equal(courseOutcomes.status, 200);
  assert.equal(courseOutcomes.body.data.length, 2);

  const beforeProg = await ctx.as(ctx.users.learnerA)
    .get(`/api/consulting/client/training/my-outcomes?courseId=${courseId}`);
  assert.equal(beforeProg.status, 200);
  assert.equal(beforeProg.body.data.summary.total, 2);
  assert.equal(beforeProg.body.data.summary.notStarted, 2);
  assert.equal(beforeProg.body.data.summary.achieved, 0);

  const inProg = await ctx.as(ctx.users.learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'in_progress', assignmentId: assignmentAId });
  assert.equal(inProg.status, 200);
  assert.equal(inProg.body.data.progress.status, 'in_progress');
  assert.equal(inProg.body.data.progress.achievedAt, null);

  const achieved = await ctx.as(ctx.users.learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'achieved', assignmentId: assignmentAId, notes: 'Completed unit review' });
  assert.equal(achieved.status, 200);
  assert.equal(achieved.body.data.progress.status, 'achieved');
  assert.ok(achieved.body.data.progress.achievedAt);

  const afterProg = await ctx.as(ctx.users.learnerA)
    .get(`/api/consulting/client/training/my-outcomes?assignmentId=${assignmentAId}`);
  assert.equal(afterProg.status, 200);
  assert.equal(afterProg.body.data.summary.achieved, 1);
  assert.equal(afterProg.body.data.summary.incomplete, 1);
});

test('validation rejects invalid IDs, invalid status values, and missing course/assignment', async () => {
  const badId = await ctx.as(ctx.users.learnerA)
    .get('/api/consulting/client/training/courses/not-a-uuid/outcomes');
  assert.equal(badId.status, 422);

  const badStatus = await ctx.as(ctx.users.learnerA)
    .post(`/api/consulting/client/training/courses/${courseId}/outcomes/${outcome1Id}/progress`)
    .send({ status: 'unknown_status' });
  assert.equal(badStatus.status, 422);

  const missingCourse = await ctx.as(ctx.users.learnerA)
    .get('/api/consulting/client/training/courses/00000000-0000-4000-8000-000000000099/outcomes');
  assert.equal(missingCourse.status, 404);

  const missingAssignment = await ctx.as(ctx.users.learnerA)
    .get('/api/consulting/client/training/my-outcomes?assignmentId=00000000-0000-4000-8000-000000000099');
  assert.equal(missingAssignment.status, 404);
});

test('role and organisation isolation blocks unauthorised and cross-tenant access', async () => {
  const unauth = await ctx.anon().get('/api/consulting/client/training/my-outcomes');
  assert.equal(unauth.status, 401);

  const learnerCreatesOutcome = await ctx.as(ctx.users.learnerA)
    .post(`/api/consulting/admin/courses/${courseId}/outcomes`)
    .send({ title: 'Forbidden' });
  assert.equal(learnerCreatesOutcome.status, 403);

  const managerCompliance = await ctx.as(ctx.users.managerA)
    .get(`/api/consulting/client/training/compliance/learners/${ctx.users.learnerA.id}/outcomes`);
  assert.equal(managerCompliance.status, 403);

  const crossOrgClient = await ctx.as(ctx.users.clientB)
    .get(`/api/consulting/client/training/compliance/learners/${ctx.users.learnerA.id}/outcomes`);
  assert.equal(crossOrgClient.status, 404);

  const clientAdminCompliance = await ctx.as(ctx.users.clientA)
    .get(`/api/consulting/client/training/compliance/learners/${ctx.users.learnerA.id}/outcomes`);
  assert.equal(clientAdminCompliance.status, 200);
  assert.equal(clientAdminCompliance.body.data.summary.achieved, 1);

  const cannotDeleteWithProgress = await ctx.as(ctx.users.admin)
    .delete(`/api/consulting/admin/courses/${courseId}/outcomes/${outcome1Id}`);
  assert.equal(cannotDeleteWithProgress.status, 409);
});
