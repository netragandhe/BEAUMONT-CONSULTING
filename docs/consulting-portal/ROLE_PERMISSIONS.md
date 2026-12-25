# Consulting Portal — Roles and permissions

Source of truth in code: `backend/src/core/middleware/authorize.js`. Change it and this file together.

Every request goes through two independent checks:

1. **Permission.** Can this *role* do this kind of thing at all? `requirePermission()` checks it; failure is a 403.
2. **Scope.** *Which organisations'* records can this *user* touch? Repositories filter every query by `req.scope`. A record outside the scope is a 404, so another organisation's records can't even be confirmed to exist.

The frontend hides controls by `permissions` from `/auth/me`. That's only for usability: the server enforces everything.

## Scope

| Who | Organisations in scope |
|---|---|
| super_admin, admin | All |
| consultant, trainer | Only those in `ct_staff_assignments` (the lead consultant is added automatically) |
| Any client user | Only their own organisation, taken from `ct_memberships` (one organisation per client user) |
| client_manager | Own organisation **and** only projects where they're in `ct_project_members`. Deliverables follow their project. |
| client_learner | Own organisation **and** only their own training bookings, attendance, certificates, and dashboard training counts. Opens only courses assigned to them or already completed. No consulting projects, deliverables, documents, actions, meetings, messages, or org-wide training reports. |

A client account stops working immediately if the user is deactivated, if their organisation is archived, or if their session is revoked (logout, role or status change).

## Staff permissions (`/api/consulting/admin`)

| Permission | super_admin | admin | consultant | trainer |
|---|:-:|:-:|:-:|:-:|
| dashboard.admin | ✓ | ✓ | ✓ (scoped) | ✓ (scoped) |
| org.read | ✓ | ✓ | ✓ (assigned) | ✓ (assigned) |
| org.create / org.update / org.archive | ✓ | ✓ | | |
| org.users.manage (invite/edit client users) | ✓ | ✓ | | |
| org.staff.assign | ✓ | ✓ | | |
| staff.read | ✓ | ✓ | | |
| staff.manage (create/edit staff accounts) | ✓ | | | |
| project.read / project.write | ✓ | ✓ | ✓ (assigned) | |
| deliverable.read / deliverable.write | ✓ | ✓ | ✓ (assigned) | |
| report.activity.read (Client activity report) | ✓ | | ✓ (assigned) | |
| training.assign / training.compliance.read | ✓ | ✓ | compliance only (assigned) | ✓ (assigned) |
| audit.read | ✓ | ✓ | | |

The table lists the core permissions. Training, messages, notifications, reports, settings and support permissions are in `authorize.js` (trainers: course and session read, session manage, attendance, certificates, training reports, documents read).

**Dashboard sections follow permissions.** On `/admin/dashboard`, `/admin/organisations/:orgId/workspace-summary` and `/client/dashboard`, a section whose read permission the role lacks (for example projects, deliverables, actions and meetings for a trainer or client training coordinator) is returned as `null` and is never queried.

**Roles & permissions screen.** `GET/PUT /admin/roles-permissions` and `POST /admin/roles-permissions/reset` need `staff.manage` (super_admin only). Edits are saved in `ct_settings` (`rbac.role_permissions`) and override the defaults in this file for that database; super_admin's core permissions cannot be removed. Overrides are loaded at server start and held in memory, so with more than one server instance the others pick up an edit only after a restart. Each save also records which permissions existed at the time, so a permission added in a later release reaches the roles that hold it by default, while anything an administrator removed stays removed. Overrides saved before this was recorded are repaired the same way at server start.

## Client permissions (`/api/consulting/client`)

| Permission | client_admin | client_director | client_manager | client_training_coordinator | client_learner |
|---|:-:|:-:|:-:|:-:|:-:|
| client.dashboard | ✓ | ✓ | ✓ | ✓ | ✓ |
| client.org.read | ✓ | ✓ | ✓ | ✓ | ✓ |
| client.users.read | ✓ | ✓ | | | |
| client.users.manage | ✓ | | | | |
| client.projects.read | ✓ | ✓ | ✓ (member projects) | | |
| client.deliverables.read | ✓ | ✓ | ✓ (member projects) | | |
| client.deliverables.feedback (comment, request amendments) | ✓ | ✓ | ✓ | | |
| client.deliverables.approve | ✓ | ✓ | | | |
| client.training.read | ✓ | ✓ | ✓ | ✓ | ✓ (own booked sessions) |
| client.training.book | ✓ | ✓ | | ✓ | |
| client.training.assign | ✓ | ✓ | | ✓ | |
| client.training.compliance.read | ✓ | ✓ | ✓ | ✓ | |
| client.training.self.read / self.complete / certificates.self.read | ✓ | ✓ | ✓ | ✓ | ✓ (own records only) |
| client.notifications.read / preferences.manage / support.read / support.write | ✓ | ✓ | ✓ | ✓ | ✓ |

## Rules that stop privilege escalation

- Client endpoints accept only client roles. A staff role can't be granted through them (422).
- Only super_admin creates or changes staff accounts.
- No user can change their own role or status.
- A client organisation must always keep at least one active client_admin (client-side rule; Beaumont staff can override).
- Staff can't set a deliverable to `approved`. Only a client decision does that, and it's recorded in append-only feedback.
- Client requests can't name an organisation: unknown fields such as `organisationId` are rejected, and the organisation comes from the session.

## Decisions to confirm with Beaumont

1. Can client managers approve deliverables? **Assumed no.**
2. Should consultants invite client users? **Assumed no** (admins only).
3. Should client directors manage users? **Assumed no** (read only).
4. Can a client user belong to more than one organisation? **Assumed no.**
