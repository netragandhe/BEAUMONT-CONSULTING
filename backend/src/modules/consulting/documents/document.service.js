'use strict';

const crypto = require('node:crypto');
const { getDb } = require('../../../config/database');
const storage = require('../../../config/storage');
const av = require('../../../config/antivirus');
const AppError = require('../../../core/errors/AppError');
const { assertOrgInScope } = require('../../../core/middleware/authorize');
const { audit } = require('../../../core/middleware/auditLogger');
const { newId, nowSql, toDto, compact } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const folderRepo = require('../folders/folder.repository');
const repo = require('./document.repository');

const DOC_COLUMNS = [
  'id', 'organisation_id', 'organisation_name', 'folder_id', 'folder_name',
  'project_id', 'project_title', 'deliverable_id', 'deliverable_title',
  'title', 'description', 'category', 'visibility',
  'current_version_id', 'current_version_number',
  'original_filename', 'extension', 'mime_type', 'size_bytes', 'sha256_checksum',
  'current_change_note', 'last_uploaded_by', 'last_uploaded_by_name', 'last_uploaded_at',
  'created_by', 'created_by_name', 'updated_by', 'created_at', 'updated_at',
];

const VERSION_COLUMNS = [
  'id', 'document_id', 'version_number', 'original_filename', 'extension',
  'mime_type', 'size_bytes', 'sha256_checksum', 'change_note',
  'uploaded_by', 'uploaded_by_name', 'created_at',
];

function isVersionConflictError(err) {
  if (!err) return false;
  if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062) return true;
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.code === 'SQLITE_CONSTRAINT') {
    return /UNIQUE constraint failed/i.test(String(err.message || ''));
  }
  return false;
}

function supportsRowLock(trx) {
  const dialect = trx?.client?.config?.client;
  return dialect === 'mysql' || dialect === 'mysql2';
}

async function safeAudit(req, payload) {
  try {
    await audit(req, payload);
  } catch (auditErr) {
    console.error('[documents] audit_log_failed', {
      action: payload?.action,
      errorCode: auditErr?.code || auditErr?.name || 'AUDIT_ERROR',
    });
  }
}

async function cleanupStoredFile(storageKey, organisationId, context, req = null) {
  const result = await storage.removeFile(storageKey, organisationId);
  if (result && result.removed === false && result.reason !== 'not_found') {
    console.error('[documents] orphaned_file_cleanup_failed', {
      context,
      organisationId,
      errorCode: result.errorCode || result.reason || 'UNKNOWN',
    });
    if (req) {
      await safeAudit(req, {
        action: 'document.storage_failed',
        organisationId,
        entityType: 'document',
        entityId: null,
        metadata: { operation: context, errorCode: result.errorCode || result.reason || 'CLEANUP_FAILED' },
      });
    }
  }
  return result;
}

/**
 * Stage -> scan -> promote upload helper (D3-MP5).
 * Ensures unscanned files are NEVER marked CLEAN, infected files are quarantined before
 * entering permanent storage, and scanner errors/timeouts fail closed with temp cleanup.
 */
async function stageScanAndPromote(req, organisationId, validatedFile, entityId = null) {
  const sha256Checksum = crypto.createHash('sha256').update(validatedFile.buffer).digest('hex');
  const sizeBytes = validatedFile.buffer.length;
  const storageKey = storage.generateStorageKey(organisationId, validatedFile.extension);
  const staged = await storage.stageTempFile(organisationId, validatedFile.buffer);

  let avScanStatus = av.SCAN_STATUSES.PENDING;
  let avEngine = null;

  if (av.isScannerEnabled()) {
    let verdict;
    try {
      const scanner = av.getMalwareScanner();
      verdict = await scanner.scanBuffer(validatedFile.buffer, {
        extension: validatedFile.extension,
        mimeType: validatedFile.mimeType,
        organisationId,
      });
    } catch (err) {
      verdict = {
        status: av.SCAN_STATUSES.ERROR,
        engine: null,
        signature: null,
        errorCode: err?.code || err?.name || 'SCANNER_EXCEPTION',
      };
    }

    if (verdict?.status === av.SCAN_STATUSES.INFECTED) {
      const q = await storage.quarantineTempFile(staged, organisationId, 'malware_detected');
      await safeAudit(req, {
        action: 'document.malware_detected',
        organisationId,
        entityType: 'document',
        entityId,
        metadata: {
          engine: verdict.engine || null,
          signature: verdict.signature || null,
          originalFilename: validatedFile.originalFilename,
          extension: validatedFile.extension,
          sizeBytes,
          avScanStatus: av.SCAN_STATUSES.INFECTED,
        },
      });
      await safeAudit(req, {
        action: 'document.quarantined',
        organisationId,
        entityType: 'document',
        entityId,
        metadata: {
          quarantineRef: q?.quarantineRef || null,
          reasonCode: q?.reasonCode || 'malware_detected',
          avScanStatus: av.SCAN_STATUSES.QUARANTINED,
        },
      });
      throw AppError.validation([{ field: 'file', message: 'File rejected by security scan' }]);
    }

    if (verdict?.status !== av.SCAN_STATUSES.CLEAN) {
      await storage.discardTempFile(staged);
      await safeAudit(req, {
        action: 'document.scanner_unavailable',
        organisationId,
        entityType: 'document',
        entityId,
        metadata: {
          engine: verdict?.engine || null,
          errorCode: verdict?.errorCode || 'SCAN_FAILED',
          avScanStatus: av.SCAN_STATUSES.ERROR,
        },
      });
      await safeAudit(req, {
        action: 'document.rejected',
        organisationId,
        entityType: 'document',
        entityId,
        metadata: {
          reason: 'scanner_unavailable',
          avScanStatus: av.SCAN_STATUSES.ERROR,
        },
      });
      throw new AppError(503, 'SCANNER_UNAVAILABLE', 'Security scanner temporarily unavailable. Please try again later.');
    }

    avScanStatus = av.SCAN_STATUSES.CLEAN;
    avEngine = verdict.engine || null;
  }

  try {
    const promoted = await storage.promoteTempFile(staged, storageKey, organisationId, {
      contentType: validatedFile.mimeType,
    });
    return {
      storageDriver: promoted.storageDriver,
      storageKey: promoted.storageKey || storageKey,
      sizeBytes,
      sha256Checksum,
      avScanStatus,
      avEngine,
    };
  } catch (err) {
    await storage.discardTempFile(staged);
    await safeAudit(req, {
      action: 'document.storage_failed',
      organisationId,
      entityType: 'document',
      entityId,
      metadata: {
        operation: 'promote',
        errorCode: err?.code || err?.name || 'STORAGE_WRITE_FAILED',
      },
    });
    throw err;
  }
}

async function assertCleanScanForDownload(db, req, organisationId, documentId, versionId) {
  const rows = await db('ct_audit_log')
    .where({ organisation_id: organisationId, entity_type: 'document', entity_id: documentId })
    .whereIn('action', [
      'document.uploaded',
      'document.version_uploaded',
      'document.scan_completed',
      'document.quarantined',
      'document.malware_detected',
    ])
    .orderBy('created_at', 'desc')
    .select('action', 'metadata');

  let hasClean = false;
  let latestStatus = av.SCAN_STATUSES.PENDING;

  for (const row of rows) {
    let meta = null;
    try {
      meta = row.metadata ? JSON.parse(row.metadata) : null;
    } catch (_) {
      meta = null;
    }
    if (!meta || meta.versionId !== versionId) continue;

    if (
      row.action === 'document.quarantined'
      || row.action === 'document.malware_detected'
      || meta.avScanStatus === av.SCAN_STATUSES.INFECTED
      || meta.avScanStatus === av.SCAN_STATUSES.QUARANTINED
    ) {
      await safeAudit(req, {
        action: 'document.rejected',
        organisationId,
        entityType: 'document',
        entityId: documentId,
        metadata: { reason: 'quarantined_or_infected', versionId, avScanStatus: meta.avScanStatus || av.SCAN_STATUSES.QUARANTINED },
      });
      throw new AppError(403, 'SCAN_REQUIRED', 'Document cannot be downloaded until it passes a security scan');
    }

    if (meta.avScanStatus === av.SCAN_STATUSES.CLEAN) {
      hasClean = true;
      latestStatus = av.SCAN_STATUSES.CLEAN;
    } else if (meta.avScanStatus && latestStatus === av.SCAN_STATUSES.PENDING) {
      latestStatus = meta.avScanStatus;
    }
  }

  if (!hasClean) {
    await safeAudit(req, {
      action: 'document.rejected',
      organisationId,
      entityType: 'document',
      entityId: documentId,
      metadata: { reason: 'clean_scan_required', versionId, avScanStatus: latestStatus },
    });
    throw new AppError(403, 'SCAN_REQUIRED', 'Document cannot be downloaded until it passes a security scan');
  }
}

function toDocDto(row) {
  const dto = toDto(row, DOC_COLUMNS);
  if (dto && dto.sizeBytes != null) dto.sizeBytes = Number(dto.sizeBytes);
  return dto;
}

function toVersionDto(row) {
  const dto = toDto(row, VERSION_COLUMNS);
  if (dto && dto.sizeBytes != null) dto.sizeBytes = Number(dto.sizeBytes);
  return dto;
}

/**
 * Resolve and cross-check optional folderId, projectId, and deliverableId.
 * Guarantees every linked entity belongs to `organisationId` and is visible in `req.scope`.
 * Out-of-scope or cross-tenant references always throw 404.
 */
async function resolveLinks(db, scope, organisationId, { folderId, projectId, deliverableId }) {
  let resolvedFolderId = folderId;
  let resolvedProjectId = projectId;
  let resolvedDeliverableId = deliverableId;

  if (resolvedDeliverableId) {
    const deliverable = await db('ct_deliverables')
      .where({ id: resolvedDeliverableId, organisation_id: organisationId })
      .first('id', 'project_id', 'organisation_id');
    if (!deliverable) throw AppError.notFound();
    // Ensure client_manager can see the deliverable's project.
    const delProject = await projectRepo.findVisible(scope, deliverable.project_id, db);
    if (!delProject || delProject.organisation_id !== organisationId) throw AppError.notFound();
    if (resolvedProjectId && resolvedProjectId !== deliverable.project_id) {
      throw AppError.validation([{ field: 'body.deliverableId', message: 'Deliverable does not belong to the specified project' }]);
    }
    resolvedProjectId = deliverable.project_id;
  }

  if (resolvedFolderId) {
    const folder = await folderRepo.findVisible(scope, resolvedFolderId, db);
    if (!folder || folder.organisation_id !== organisationId) throw AppError.notFound();
    if (folder.project_id) {
      if (resolvedProjectId && resolvedProjectId !== folder.project_id) {
        throw AppError.validation([{ field: 'body.folderId', message: 'Folder belongs to a different project' }]);
      }
      resolvedProjectId = folder.project_id;
    }
  }

  if (resolvedProjectId) {
    const project = await projectRepo.findVisible(scope, resolvedProjectId, db);
    if (!project || project.organisation_id !== organisationId) throw AppError.notFound();
  }

  return {
    folderId: resolvedFolderId,
    projectId: resolvedProjectId,
    deliverableId: resolvedDeliverableId,
  };
}

async function list(scope, query) {
  const { rows, meta } = await repo.list(scope, query);
  return { data: rows.map(toDocDto), meta };
}

async function get(scope, documentId) {
  const row = await repo.findVisible(scope, documentId);
  if (!row) throw AppError.notFound();
  const versions = await repo.listVersions(documentId, row.organisation_id);
  return { ...toDocDto(row), versions: versions.map(toVersionDto) };
}

async function listVersions(scope, documentId) {
  const row = await repo.findVisible(scope, documentId);
  if (!row) throw AppError.notFound();
  const versions = await repo.listVersions(documentId, row.organisation_id);
  return versions.map(toVersionDto);
}

async function upload(req, organisationId, rawFile, body) {
  assertOrgInScope(req.scope, organisationId);
  const db = getDb();

  const org = await db('ct_organisations').where({ id: organisationId }).first('id', 'status');
  if (!org) throw AppError.notFound();

  const validatedFile = storage.validateUpload(rawFile);
  const links = await resolveLinks(db, req.scope, organisationId, {
    folderId: body.folderId ?? null,
    projectId: body.projectId ?? null,
    deliverableId: body.deliverableId ?? null,
  });

  // Clients may only upload shared documents; staff default to shared unless explicitly set internal.
  const visibility = req.principal.userType === 'client' ? 'shared' : (body.visibility || 'shared');
  const title = body.title || validatedFile.originalFilename;

  const stored = await stageScanAndPromote(req, organisationId, validatedFile, null);
  const documentId = newId();
  const versionId = newId();
  const now = nowSql();

  try {
    await db.transaction(async (trx) => {
      await repo.insertDocument(trx, {
        id: documentId,
        organisation_id: organisationId,
        folder_id: links.folderId,
        project_id: links.projectId,
        deliverable_id: links.deliverableId,
        title,
        description: body.description ?? null,
        category: body.category ?? null,
        visibility,
        current_version_id: null,
        current_version_number: 0,
        created_by: req.principal.id,
        updated_by: req.principal.id,
        archived_at: null,
        created_at: now,
        updated_at: now,
      });

      await repo.insertVersion(trx, {
        id: versionId,
        organisation_id: organisationId,
        document_id: documentId,
        version_number: 1,
        original_filename: validatedFile.originalFilename,
        extension: validatedFile.extension,
        mime_type: validatedFile.mimeType,
        size_bytes: stored.sizeBytes,
        sha256_checksum: stored.sha256Checksum,
        storage_driver: stored.storageDriver,
        storage_key: stored.storageKey,
        change_note: body.changeNote ?? 'Initial upload',
        uploaded_by: req.principal.id,
        created_at: now,
      });

      await repo.updateDocument(trx, documentId, {
        current_version_id: versionId,
        current_version_number: 1,
      });

      await audit(req, {
        action: 'document.uploaded',
        organisationId,
        entityType: 'document',
        entityId: documentId,
        metadata: {
          versionId,
          versionNumber: 1,
          originalFilename: validatedFile.originalFilename,
          extension: validatedFile.extension,
          mimeType: validatedFile.mimeType,
          sizeBytes: stored.sizeBytes,
          visibility,
          folderId: links.folderId,
          projectId: links.projectId,
          deliverableId: links.deliverableId,
          avScanStatus: stored.avScanStatus,
          avEngine: stored.avEngine,
        },
      }, trx);
    });
  } catch (err) {
    // Avoid orphaned private files if the DB transaction fails.
    await cleanupStoredFile(stored.storageKey, organisationId, 'upload', req);
    throw err;
  }

  return get(req.scope, documentId);
}

async function uploadVersion(req, documentId, rawFile, body) {
  const db = getDb();
  const existing = await repo.findVisible(req.scope, documentId, db);
  if (!existing) throw AppError.notFound();

  const validatedFile = storage.validateUpload(rawFile);
  const stored = await stageScanAndPromote(req, existing.organisation_id, validatedFile, documentId);
  const versionId = newId();
  const now = nowSql();

  try {
    await db.transaction(async (trx) => {
      const currentQuery = trx('ct_documents')
        .where({ id: documentId, organisation_id: existing.organisation_id })
        .whereNull('archived_at');
      if (supportsRowLock(trx)) currentQuery.forUpdate();
      const current = await currentQuery.first('current_version_number');
      if (!current) throw AppError.notFound();

      const nextVersion = Number(current.current_version_number) + 1;
      await repo.insertVersion(trx, {
        id: versionId,
        organisation_id: existing.organisation_id,
        document_id: documentId,
        version_number: nextVersion,
        original_filename: validatedFile.originalFilename,
        extension: validatedFile.extension,
        mime_type: validatedFile.mimeType,
        size_bytes: stored.sizeBytes,
        sha256_checksum: stored.sha256Checksum,
        storage_driver: stored.storageDriver,
        storage_key: stored.storageKey,
        change_note: body.changeNote ?? null,
        uploaded_by: req.principal.id,
        created_at: now,
      });

      // Optimistic concurrency guard so two simultaneous uploads never overwrite each other.
      const updated = await trx('ct_documents')
        .where({ id: documentId, current_version_number: current.current_version_number })
        .update({
          current_version_id: versionId,
          current_version_number: nextVersion,
          updated_by: req.principal.id,
          updated_at: now,
        });
      if (!updated) throw AppError.conflict('Document was updated concurrently; please retry');

      await audit(req, {
        action: 'document.version_uploaded',
        organisationId: existing.organisation_id,
        entityType: 'document',
        entityId: documentId,
        metadata: {
          versionId,
          versionNumber: nextVersion,
          originalFilename: validatedFile.originalFilename,
          mimeType: validatedFile.mimeType,
          sizeBytes: stored.sizeBytes,
          avScanStatus: stored.avScanStatus,
          avEngine: stored.avEngine,
        },
      }, trx);
    });
  } catch (err) {
    await cleanupStoredFile(stored.storageKey, existing.organisation_id, 'upload_version', req);
    if (isVersionConflictError(err)) {
      throw AppError.conflict('Document was updated concurrently; please retry');
    }
    throw err;
  }

  return get(req.scope, documentId);
}

async function update(req, documentId, body) {
  const db = getDb();
  const existing = await repo.findVisible(req.scope, documentId, db);
  if (!existing) throw AppError.notFound();

  // Prevent client_manager from detaching a member-project document into org-wide scope.
  if (req.scope.restrictToProjectMembership && existing.project_id && body.projectId === null) {
    throw AppError.forbidden('Your role cannot detach a document from its project');
  }

  const nextFolderId = body.folderId !== undefined ? body.folderId : existing.folder_id;
  const nextProjectId = body.projectId !== undefined ? body.projectId : existing.project_id;
  const nextDeliverableId = body.deliverableId !== undefined ? body.deliverableId : existing.deliverable_id;

  const links = await resolveLinks(db, req.scope, existing.organisation_id, {
    folderId: nextFolderId,
    projectId: nextProjectId,
    deliverableId: nextDeliverableId,
  });

  const moved = body.folderId !== undefined && body.folderId !== existing.folder_id;
  const renamed = body.title !== undefined && body.title !== existing.title;
  const patch = compact({
    title: body.title,
    description: body.description,
    category: body.category,
    folder_id: body.folderId !== undefined ? links.folderId : undefined,
    project_id: body.projectId !== undefined ? links.projectId : (body.folderId !== undefined || body.deliverableId !== undefined ? links.projectId : undefined),
    deliverable_id: body.deliverableId !== undefined ? links.deliverableId : undefined,
    visibility: req.principal.userType === 'staff' ? body.visibility : undefined,
    updated_by: req.principal.id,
    updated_at: nowSql(),
  });

  await db.transaction(async (trx) => {
    await repo.updateDocument(trx, documentId, patch);
    const action = moved ? 'document.moved' : renamed ? 'document.renamed' : 'document.updated';
    await audit(req, {
      action,
      organisationId: existing.organisation_id,
      entityType: 'document',
      entityId: documentId,
      metadata: {
        fields: Object.keys(patch).filter((k) => k !== 'updated_at' && k !== 'updated_by'),
        fromFolderId: existing.folder_id,
        toFolderId: links.folderId,
      },
    }, trx);
  });

  return get(req.scope, documentId);
}

async function archive(req, documentId) {
  const db = getDb();
  const existing = await repo.findVisible(req.scope, documentId, db);
  if (!existing) throw AppError.notFound();

  const now = nowSql();
  await db.transaction(async (trx) => {
    // Soft-delete preserves version rows and private files for audit/retention compliance.
    await repo.updateDocument(trx, documentId, {
      archived_at: now,
      updated_by: req.principal.id,
      updated_at: now,
    });
    await audit(req, {
      action: 'document.archived',
      organisationId: existing.organisation_id,
      entityType: 'document',
      entityId: documentId,
      metadata: { title: existing.title },
    }, trx);
  });
}

async function prepareDownload(req, documentId, versionId = null) {
  const db = getDb();
  const existing = await repo.findVisible(req.scope, documentId, db);
  if (!existing) throw AppError.notFound();

  const targetVersionId = versionId || existing.current_version_id;
  if (!targetVersionId) throw AppError.notFound();

  const version = await repo.findVersionForDownload(db, documentId, existing.organisation_id, targetVersionId);
  if (!version) throw AppError.notFound();

  if (av.isCleanScanRequiredForDownload()) {
    await assertCleanScanForDownload(db, req, existing.organisation_id, documentId, version.id);
  }

  const stream = await storage.openReadStream(version.storage_key, existing.organisation_id);

  await audit(req, {
    action: 'document.downloaded',
    organisationId: existing.organisation_id,
    entityType: 'document',
    entityId: documentId,
    metadata: {
      versionId: version.id,
      versionNumber: version.version_number,
      originalFilename: version.original_filename,
      sizeBytes: Number(version.size_bytes),
    },
  });

  return {
    stream,
    filename: version.original_filename,
    mimeType: version.mime_type,
    sizeBytes: Number(version.size_bytes),
    sha256Checksum: version.sha256_checksum,
    versionNumber: version.version_number,
  };
}

module.exports = {
  list,
  get,
  listVersions,
  upload,
  uploadVersion,
  update,
  archive,
  prepareDownload,
};
