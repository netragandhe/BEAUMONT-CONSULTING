# Document Retention & Safe Purge Policy (D3-MP5)

**Owner:** Developer 3  
**Module:** [retention.service.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/modules/consulting/documents/retention.service.js)

## 1. Policy Overview

- Documents are **never hard-deleted** during normal API operations; `DELETE` endpoints soft-archive rows via `ct_documents.archived_at`.
- Default retention period: `DOCUMENT_RETENTION_DAYS=2555` (~7 years, aligned with regulated care-consulting records).
- Purge targets strictly soft-archived documents where `archived_at IS NOT NULL AND archived_at < cutoff`.

## 2. Safety Guarantees

1. **Dry-run by default:** Calling `runRetentionPurge()` without `apply: true` strictly returns eligible counts, cutoff timestamp, and the required confirmation phrase (`PURGE <N> DOCUMENTS`). Zero files or rows are touched.
2. **Explicit confirmation phrase:** When `apply: true` and `eligibleCount > 0`, `confirmPhrase` must equal exactly `PURGE <N> DOCUMENTS`; any mismatch throws immediately without deleting anything.
3. **Storage-before-metadata safety:** Each version object is removed via `storage.removeFile(storage_key, organisation_id)`. If any file fails to delete (other than `not_found`), DB metadata is kept intact and `document.storage_failed` is audited.
4. **Referential safety check:** Before removing DB rows, `retention.service.js` checks linked records in:
   - `ct_document_reviews` (`document_version_id`)
   - `ct_action_documents` (`document_id`)
   - `ct_meetings` (`agenda_document_id`)
   - `ct_session_materials` (`document_id`)
   - `ct_certificates` (`document_id`)
   - `ct_message_threads` (`document_id`)
   If any link exists, physical files are purged while metadata rows remain intact (`status: 'files_purged_metadata_retained'`) to preserve FK integrity (`ON DELETE RESTRICT`) and historical auditability.
5. **Audit trail:** Every completed purge records `document.retention_purged` (never containing secrets or filesystem paths); every storage failure records `document.storage_failed`.

## 3. Environment Variable

| Variable | Default | Notes |
|---|---|---|
| `DOCUMENT_RETENTION_DAYS` | `2555` | Days after `archived_at` before a document becomes purge-eligible |

## 4. Operational Procedure (Before Running Against Production)

1. Confirm data-owner / compliance sign-off on retention duration per client contract.
2. Verify recent database and storage backups are restorable.
3. Execute `runRetentionPurge({ apply: false })` and inspect `eligibleCount` and `documents`.
4. Confirm no legal hold applies to the eligible organisations/documents.
5. Run with `{ apply: true, confirmPhrase: 'PURGE <N> DOCUMENTS' }` in a controlled maintenance window.
6. Verify `failedCount === 0` and review `document.retention_purged` / `document.storage_failed` entries in `ct_audit_log`.

> **Safety confirmation:** No destructive retention purge has been run against `beaumont_dev` or any shared/live database during D3-MP5. All purge behavior was verified exclusively on isolated in-memory SQLite + temp directories.
