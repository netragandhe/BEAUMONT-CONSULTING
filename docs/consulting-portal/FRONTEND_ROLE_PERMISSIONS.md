# Frontend Role-Based Permissions Matrix (D3-MP6)

Source of truth: [authorize.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/core/middleware/authorize.js). Frontend checks in [routes.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/frontend/src/routes.js) are **presentation-only** — the backend enforces authorization on every API request.

| Route / Nav Item | `super_admin` | `admin` | `consultant` | `trainer` | `client_admin` | `client_director` | `client_manager` | `client_training_coordinator` |
|---|---|---|---|---|---|---|---|---|
| `/overview` | ✓ | ✓ | ✓ | ✓ (no project/deliverable/action/meeting figures) | ✓ | ✓ | ✓ | ✓ (documents + training only) |
| `/organisations` | ✓ | ✓ | ✓ (read) | ✓ (read) | 403 | 403 | 403 | 403 |
| `/organisation` | 403 | 403 | 403 | 403 | ✓ | ✓ | ✓ | ✓ |
| `/staff` | ✓ (manage) | ✓ (read) | 403 | 403 | 403 | 403 | 403 | 403 |
| `/roles-permissions` | ✓ (view + edit) | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| `/projects` | ✓ | ✓ | ✓ | 403 | ✓ | ✓ | ✓ (member) | 403 |
| `/deliverables` | ✓ | ✓ | ✓ | 403 | ✓ | ✓ | ✓ (no approve) | 403 |
| `/documents` | ✓ | ✓ | ✓ | ✓ (read) | ✓ | ✓ | ✓ | ✓ (read) |
| `/actions` | ✓ | ✓ | ✓ | 403 | ✓ | ✓ | ✓ | 403 |
| `/meetings` | ✓ | ✓ | ✓ | 403 | ✓ (read) | ✓ (read) | ✓ (read) | 403 |
| `/training` | ✓ | ✓ | ✓ (read) | ✓ (manage) | ✓ (book) | ✓ (book) | ✓ (read) | ✓ (book) |
| `/messages` | ✓ | ✓ | ✓ | 403 | ✓ | ✓ | ✓ | 403 |
| `/notifications` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `/reports` | All 7 | 6 (no Client activity) | All 7 | Training (2) | Standard+Training (6) | Standard+Training (6) | Standard (4) | Training (2) |
| `/support` | ✓ | ✓ | ✓ | 403 | ✓ | ✓ | ✓ | ✓ |
| `/settings` | ✓ (global+prefs) | ✓ (global+prefs) | Prefs | Prefs | Prefs | Prefs | Prefs | Prefs |
| `/audit-logs` | ✓ | ✓ | 403 | 403 | 403 | 403 | 403 | 403 |
| `/security` (MFA) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Verified directly against `backend/src/core/middleware/authorize.js` in `frontend/tests/routes-and-permissions.test.js`.
