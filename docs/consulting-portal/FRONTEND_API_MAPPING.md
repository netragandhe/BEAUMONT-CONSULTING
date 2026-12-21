# Frontend API Endpoint Mapping (D3-MP6)

All endpoints are prefixed with `API_BASE` (`VITE_API_BASE_URL` or `/api/consulting`).

| Module | Frontend Component | Endpoints Integrated |
|---|---|---|
| **Auth & MFA** | `App.jsx`, `SecurityMfaSection.jsx`, `AcceptInvitePage.jsx` | `POST /auth/login`, `POST /auth/mfa/verify`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/accept-invite`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/mfa/setup`, `POST /auth/mfa/confirm`, `POST /auth/mfa/disable`, `POST /auth/mfa/recovery-codes/regenerate` |
| **Dashboard** | `App.jsx` (`Dashboard`) | `GET /admin/dashboard`, `GET /client/dashboard` |
| **Organisations & Memberships** | `App.jsx`, `OrganisationUsersSection.jsx`, `StaffAssignmentsSection.jsx` | `GET/POST /admin/organisations`, `GET/PATCH /admin/organisations/:id`, `POST /admin/organisations/:id/archive`, `GET /client/organisation`, `/admin/organisations/:orgId/users/*`, `/admin/organisations/:orgId/staff-assignments/*` |
| **Staff** | `StaffManagement.jsx` | `GET/POST /admin/staff`, `PATCH /admin/staff/:id` |
| **Projects** | `ProjectsPage.jsx` | `GET /:area/projects`, `POST /admin/organisations/:orgId/projects`, `GET /:area/projects/:id`, `GET /:area/projects/:id/updates`, `POST /admin/projects/:id/updates`, `POST /admin/projects/:id/milestones`, `GET/POST /admin/projects/:id/tasks`, `PATCH/DELETE /admin/tasks/:id` |
| **Deliverables** | `DeliverablesPage.jsx` | `GET /:area/deliverables`, `POST /admin/projects/:id/deliverables`, `GET /:area/deliverables/:id`, `PATCH /admin/deliverables/:id`, `POST /client/deliverables/:id/feedback` |
| **Documents & Folders** | `DocumentsPage.jsx` | `GET /:area/documents`, `POST /admin/organisations/:orgId/documents`, `POST /client/documents`, `GET/PATCH /:area/documents/:id`, `DELETE /admin/documents/:id`, `POST /:area/documents/:id/versions`, `GET /:area/documents/:id/download`, `GET /:area/documents/:id/versions/:versionId/download`, `GET /admin/organisations/:orgId/folders/tree`, `POST /admin/organisations/:orgId/folders`, `GET/POST /client/folders`, `GET /client/folders/tree`, `PATCH /:area/folders/:id`, `DELETE /admin/folders/:id` |
| **Document Reviews** | `DocumentsPage.jsx` | `GET /:area/documents/:id/reviews`, `POST /admin/documents/:id/versions/:versionId/request-review`, `POST /client/documents/:id/versions/:versionId/reviews` |
| **Actions** | `ActionsPage.jsx` | `GET /:area/actions`, `POST /admin/organisations/:orgId/actions`, `PATCH /:area/actions/:id`, `POST /admin/actions/:id/cancel` |
| **Meetings** | `MeetingsPage.jsx` | `GET /:area/meetings`, `POST /admin/organisations/:orgId/meetings`, `GET /:area/meetings/:id`, `POST /admin/meetings/:id/cancel` |
| **Training** | `TrainingPage.jsx` | `GET/POST /admin/courses`, `GET /client/training/courses`, `GET /admin/training-sessions`, `POST /admin/organisations/:orgId/training-sessions`, `GET /admin/training-sessions/:id`, `POST /admin/training-sessions/:id/materials/upload`, `POST /admin/training-sessions/:id/bookings`, `PUT /admin/training-bookings/:id/attendance`, `POST /admin/training-bookings/:id/certificate`, `GET /client/training/sessions`, `GET /client/training/sessions/:id`, `POST /client/training/sessions/:id/bookings`, `GET /client/training/certificates` |
| **Messages** | `MessagesPage.jsx` | `GET /:area/messages/threads`, `POST /admin/organisations/:orgId/messages/threads`, `POST /client/messages/threads`, `GET /:area/messages/threads/:id`, `GET/POST /:area/messages/threads/:id/messages`, `POST /:area/messages/threads/:id/read` |
| **Notifications** | `NotificationsPanel.jsx` | `GET /:area/notifications`, `GET /:area/notifications/unread-count`, `POST /:area/notifications/read-all`, `POST /:area/notifications/:id/read` |
| **Reports** | `ReportsPage.jsx` | `GET /:area/reports/:type?format=json\|csv\|xlsx\|pdf` |
| **Settings & Preferences** | `SettingsSupportPage.jsx` | `GET/PATCH /admin/settings`, `GET/PATCH /me/preferences` |
| **Support & Help** | `SettingsSupportPage.jsx` | `GET /client/help/articles`, `GET /:area/support/requests`, `POST /client/support/requests`, `GET /:area/support/requests/:id`, `POST /:area/support/requests/:id/replies`, `PATCH /admin/support/requests/:id` |
| **Audit Logs** | `SettingsSupportPage.jsx` | `GET /admin/audit-logs` |
