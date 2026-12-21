'use strict';

const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const { audit } = require('../../../core/middleware/auditLogger');
const { newId, nowSql, toDto, compact } = require('../../../core/utils');
const repo = require('./organisation.repository');
const staffService = require('../staff/staff.service');

const COLUMNS = [
  'id', 'name', 'registered_name', 'account_reference', 'address_line1', 'address_line2', 'town', 'postcode',
  'contact_name', 'contact_email', 'contact_phone', 'logo_document_id', 'contract_info', 'services_purchased',
  'start_date', 'end_date', 'assigned_consultant_id', 'status', 'created_at', 'updated_at',
];

// What a client user sees about their own organisation (no internal fields).
const CLIENT_COLUMNS = [
  'id', 'name', 'registered_name', 'account_reference', 'address_line1', 'address_line2', 'town', 'postcode',
  'contact_name', 'contact_email', 'contact_phone', 'logo_document_id', 'services_purchased', 'start_date', 'end_date', 'status',
];

const toApi = (row) => toDto(row, COLUMNS);

function toRow(body) {
  return compact({
    name: body.name,
    registered_name: body.registeredName,
    account_reference: body.accountReference,
    address_line1: body.addressLine1,
    address_line2: body.addressLine2,
    town: body.town,
    postcode: body.postcode,
    contact_name: body.contactName,
    contact_email: body.contactEmail,
    contact_phone: body.contactPhone,
    contract_info: body.contractInfo,
    services_purchased: body.servicesPurchased,
    start_date: body.startDate,
    end_date: body.endDate,
    assigned_consultant_id: body.assignedConsultantId,
    status: body.status,
  });
}

async function list(scope, query) {
  const { rows, meta } = await repo.list(scope, query);
  return { data: rows.map(toApi), meta };
}

async function get(scope, id) {
  const org = await repo.findInScope(scope, id);
  if (!org) throw AppError.notFound();
  return toApi(org);
}

async function getForClient(scope, id) {
  const org = await repo.findInScope(scope, id);
  if (!org) throw AppError.notFound();
  return toDto(org, CLIENT_COLUMNS);
}

async function create(req, body) {
  if (await repo.accountReferenceTaken(body.accountReference)) {
    throw AppError.conflict('Account reference is already in use');
  }
  const id = newId();
  const now = nowSql();
  await getDb().transaction(async (trx) => {
    if (body.assignedConsultantId) await staffService.assertAssignableStaff(trx, body.assignedConsultantId);
    await repo.insert(trx, {
      ...toRow(body),
      id,
      status: body.status || 'onboarding',
      created_by: req.principal.id,
      created_at: now,
      updated_at: now,
    });
    // The assigned consultant automatically gets access to this organisation.
    if (body.assignedConsultantId) await staffService.ensureAssignment(trx, id, body.assignedConsultantId, req.principal.id);
    await audit(req, { action: 'organisation.created', organisationId: id, entityType: 'organisation', entityId: id }, trx);
  });
  return get({ all: true }, id);
}

async function update(req, id, body) {
  const existing = await repo.findInScope(req.scope, id);
  if (!existing) throw AppError.notFound();
  if (body.accountReference && (await repo.accountReferenceTaken(body.accountReference, id))) {
    throw AppError.conflict('Account reference is already in use');
  }
  const merged = {
    start: 'startDate' in body ? body.startDate : existing.start_date,
    end: 'endDate' in body ? body.endDate : existing.end_date,
  };
  if (merged.start && merged.end && merged.start > merged.end) {
    throw AppError.validation([{ field: 'body.endDate', message: 'endDate must be on or after startDate' }]);
  }

  const patch = toRow(body);
  await getDb().transaction(async (trx) => {
    if (body.assignedConsultantId) {
      await staffService.assertAssignableStaff(trx, body.assignedConsultantId);
      await staffService.ensureAssignment(trx, id, body.assignedConsultantId, req.principal.id);
    }
    await repo.update(trx, id, { ...patch, updated_at: nowSql() });
    await audit(req, {
      action: patch.status && patch.status !== existing.status ? 'organisation.status_changed' : 'organisation.updated',
      organisationId: id,
      entityType: 'organisation',
      entityId: id,
      metadata: { fields: Object.keys(patch), from: existing.status, to: patch.status },
    }, trx);
  });
  return get(req.scope, id);
}

/** Soft delete. Archived organisations' users can no longer sign in. Nothing is removed. */
async function archive(req, id) {
  return update(req, id, { status: 'archived' });
}

module.exports = { list, get, getForClient, create, update, archive, COLUMNS };
