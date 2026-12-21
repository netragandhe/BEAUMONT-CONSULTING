# D3-MP7 Tenant Isolation Matrix

**Scope:** Verified on real Express `createApp()` using isolated in-memory SQLite (`better-sqlite3`) and temp `STORAGE_ROOT`.  
**MySQL 8.x status:** Live MySQL 8.x tenant-isolation execution remains **UNVERIFIED** (`2` tests skipped in `mysql8-documents.test.js` pending `MYSQL_TEST_URL`).

| Module | Client A → Org B Access | Consultant A (assigned A only) → Org B | Client Manager Non-Member Project | Internal / Hidden Data | Test Evidence |
|---|---|---|---|---|---|
| **Organisations** | `403` (`/admin/*`), own org only (`/client/organisation`) | `404` | Own org only | Internal org fields hidden | `tenant-isolation.test.js`, `mp7-full-matrix.test.js` |
| **Users / Memberships** | Filtered strictly to own org; invite conflict does not leak Org B | Scoped | Scoped | `token_version` / hashes never returned | `tenant-isolation.test.js` |
| **Staff** | `403` | `403` | `403` | Only `super_admin` mutates | `mp7-full-matrix.test.js`, `permissions.test.js` |
| **Projects** | `404` on Org B `id` and `/updates` | `404` | Member projects only (`404` on non-member) | Staff-only tasks hidden from clients | `mp7-full-matrix.test.js`, `tenant-isolation.test.js` |
| **Deliverables** | `404` on Org B `id` and `/feedback` | `404` | Member projects only; cannot approve | Staff cannot approve on client's behalf | `mp7-full-matrix.test.js`, `tenant-isolation.test.js` |
| **Folders** | `404` on read/rename; cross-org parent rejected | `404` | Restricted to member projects | Archive blocked if non-empty | `documents-cross-tenant.test.js`, `mp7-full-matrix.test.js` |
| **Documents & Versions** | `404` on get/download/versions/version-download | `404` | `404` on non-member project docs; cannot detach project | `visibility='internal'` hidden from clients; `storage_key` never exposed | `documents-cross-tenant.test.js`, `mp7-full-matrix.test.js` |
| **Document Reviews** | `404` on list & submit review | `404` | Member projects only | Staff cannot approve on client's behalf | `document-reviews.test.js`, `mp7-full-matrix.test.js` |
| **Actions** | `404` on get/patch Org B action | `404` | Member projects only | Client cannot `cancel` | `actions.test.js`, `mp7-full-matrix.test.js` |
| **Meetings** | `404` on get Org B meeting | `404` | Member projects only | Internal agenda docs hidden; client read-only | `meetings.test.js`, `mp7-full-matrix.test.js` |
| **Training** | `404` on Org B session & booking | Scoped | Read-only (`client_training_coordinator` books) | Certificates scoped to org | `training.test.js`, `mp7-full-matrix.test.js` |
| **Messages** | `404` on Org B thread, messages, reply | `404` | Member projects only | Internal doc links hidden | `messages.test.js`, `mp7-full-matrix.test.js` |
| **Notifications** | Strictly filtered by `req.principal.id` | User-scoped | User-scoped | Generic titles (no doc/body leakage) | `notifications.test.js` |
| **Reports** | `client-activity` → `403`; `organisationId` query → `422` | Scoped to assigned orgs | Standard reports only | Trainer restricted to 2 training reports | `reports.test.js`, `mp7-full-matrix.test.js` |
| **Settings** | `403` on `/admin/settings` | `403` | `403` | `/me/preferences` user-scoped | `settings-support.test.js`, `mp7-full-matrix.test.js` |
| **Support** | `404` on Org B ticket & reply | `404` | Own org only | Static help articles public-to-clients only | `settings-support.test.js`, `mp7-full-matrix.test.js` |
| **Audit Logs** | `403` | `403` | `403` | Secrets/hashes/tokens stripped before insert | `mp7-full-matrix.test.js`, `auditLogger.js` |
