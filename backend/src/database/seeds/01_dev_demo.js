'use strict';

/**
 * DEVELOPMENT DEMO DATA for frontend work (Developer 2). Refuses to run in production or staging.
 * Creates two client organisations so tenant separation can be seen in the UI.
 * All demo accounts use the password in DEMO_PASSWORD below. Fictional names only.
 *
 * Idempotent: does nothing if the demo super admin already exists.
 */

const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');

const DEMO_PASSWORD = 'DemoPassword123';
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString().replace('T', ' ').replace('Z', '');
const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

exports.seed = async function seed(knex) {
  const env = process.env.NODE_ENV || 'development';
  if (env === 'production' || env === 'staging') throw new Error('Demo seed must not run in production or staging');
  if (await knex('ct_users').where({ email: 'superadmin@demo.beaumont.test' }).first('id')) return;

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const t = now();
  const user = (email, fullName, userType, staffRole = null) => ({
    id: id(), email, full_name: fullName, password_hash: hash, user_type: userType, staff_role: staffRole,
    status: 'active', created_at: t, updated_at: t,
  });

  const superAdmin = user('superadmin@demo.beaumont.test', 'Demo Super Admin', 'staff', 'super_admin');
  const consultant = user('consultant@demo.beaumont.test', 'Demo Consultant', 'staff', 'consultant');
  const clientA = user('admin@abc-care.demo.test', 'Alex ABC-Admin', 'client');
  const managerA = user('manager@abc-care.demo.test', 'Morgan ABC-Manager', 'client');
  const clientB = user('admin@xyz-health.demo.test', 'Jordan XYZ-Admin', 'client');
  await knex('ct_users').insert([superAdmin, consultant, clientA, managerA, clientB]);

  const org = (name, ref, status) => ({
    id: id(), name, account_reference: ref, status, contact_name: 'Demo Contact', contact_email: `contact@${ref.toLowerCase()}.demo.test`,
    start_date: day(-60), end_date: day(300), assigned_consultant_id: consultant.id, created_by: superAdmin.id, created_at: t, updated_at: t,
  });
  const abc = org('ABC Care Home (demo)', 'ABC-001', 'active');
  const xyz = org('XYZ Healthcare (demo)', 'XYZ-001', 'onboarding');
  await knex('ct_organisations').insert([abc, xyz]);

  await knex('ct_staff_assignments').insert([abc, xyz].map((o) => ({
    id: id(), organisation_id: o.id, user_id: consultant.id, created_by: superAdmin.id, created_at: t,
  })));
  await knex('ct_memberships').insert([
    { id: id(), organisation_id: abc.id, user_id: clientA.id, role: 'client_admin', created_at: t, updated_at: t },
    { id: id(), organisation_id: abc.id, user_id: managerA.id, role: 'client_manager', created_at: t, updated_at: t },
    { id: id(), organisation_id: xyz.id, user_id: clientB.id, role: 'client_admin', created_at: t, updated_at: t },
  ]);

  const project = (o, title, status, progress) => ({
    id: id(), organisation_id: o.id, title, status, progress_percent: progress, consultant_id: consultant.id,
    description: `${title} - demo project`, start_date: day(-30), expected_completion_date: day(45), created_by: superAdmin.id,
    created_at: t, updated_at: t,
  });
  const p1 = project(abc, 'CQC Compliance Improvement', 'in_progress', 40);
  const p2 = project(abc, 'Policy Review 2027', 'onboarding', 5);
  const p3 = project(xyz, 'Governance Review', 'not_started', 0);
  await knex('ct_projects').insert([p1, p2, p3]);
  await knex('ct_project_members').insert({ id: id(), organisation_id: abc.id, project_id: p1.id, user_id: managerA.id, created_at: t });

  await knex('ct_milestones').insert([
    { id: id(), organisation_id: abc.id, project_id: p1.id, title: 'Initial assessment', due_date: day(-10), completed_date: day(-12), sort_order: 1, created_at: t, updated_at: t },
    { id: id(), organisation_id: abc.id, project_id: p1.id, title: 'Draft action plan', due_date: day(14), sort_order: 2, created_at: t, updated_at: t },
  ]);

  const deliverable = (p, title, status, due) => ({
    id: id(), organisation_id: p.organisation_id, project_id: p.id, title, status, due_date: due, consultant_id: consultant.id,
    created_by: superAdmin.id, created_at: t, updated_at: t,
  });
  await knex('ct_deliverables').insert([
    deliverable(p1, 'CQC Audit Report', 'awaiting_client_feedback', day(7)),
    deliverable(p1, 'Updated Safeguarding Policy', 'in_progress', day(21)),
    deliverable(p1, 'Medication Management Procedure', 'draft', day(-3)),
    deliverable(p2, 'Policy Gap Analysis', 'not_started', day(30)),
    deliverable(p3, 'Governance Assessment', 'not_started', day(40)),
  ]);
};
