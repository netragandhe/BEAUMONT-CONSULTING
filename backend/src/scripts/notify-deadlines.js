'use strict';

/**
 * Idempotent daily deadline notification job (Developer 1).
 *
 * Finds deliverables and actions in non-archived organisations due within the next 3 UTC days
 * (inclusive of today) and calls notify() with dedupeDate = today (YYYY-MM-DD).
 * Safe to run multiple times per day: UNIQUE (user_id, type, source_id, dedupe_date) +
 * INSERT IGNORE / pre-check guarantees zero duplicate rows or duplicate emails.
 *
 * Usage:
 *   node src/scripts/notify-deadlines.js
 */

require('../config/environment');
const { getDb, closeDb } = require('../config/database');
const { todaySql } = require('../core/utils');
const notificationService = require('../modules/consulting/notifications/notification.service');

const DONE_DELIVERABLE = ['approved', 'completed'];
const OPEN_ACTION = ['open', 'in_progress'];

function addDaysSql(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function runDeadlineNotifications(db = getDb(), { daysAhead = 3, today = todaySql() } = {}) {
  const windowEnd = addDaysSql(today, daysAhead);

  const deliverables = await db('ct_deliverables as d')
    .join('ct_organisations as o', 'o.id', 'd.organisation_id')
    .whereNot('o.status', 'archived')
    .whereNotIn('d.status', DONE_DELIVERABLE)
    .whereNotNull('d.due_date')
    .whereBetween('d.due_date', [today, windowEnd])
    .select('d.id', 'd.organisation_id', 'd.project_id', 'd.consultant_id');

  const actions = await db('ct_actions as a')
    .join('ct_organisations as o', 'o.id', 'a.organisation_id')
    .whereNot('o.status', 'archived')
    .whereIn('a.status', OPEN_ACTION)
    .whereNotNull('a.due_date')
    .whereBetween('a.due_date', [today, windowEnd])
    .select('a.id', 'a.organisation_id', 'a.responsible_user_id');

  let created = 0;
  let skippedDuplicates = 0;

  for (const d of deliverables) {
    const clientIds = await notificationService.clientRecipientsForOrg(db, d.organisation_id, {
      projectId: d.project_id,
      allowManagerOrgWide: false,
    });
    const staffIds = d.consultant_id
      ? [d.consultant_id]
      : await notificationService.staffRecipientsForOrg(db, d.organisation_id);
    const res = await notificationService.notify(db, {
      userIds: [...staffIds, ...clientIds],
      organisationId: d.organisation_id,
      type: 'deadline.deliverable_due',
      sourceId: d.id,
      title: 'A deliverable deadline is approaching',
      linkPath: `/deliverables/${d.id}`,
      dedupeDate: today,
    });
    created += res.created;
    skippedDuplicates += res.skippedDuplicates;
  }

  for (const a of actions) {
    const userIds = a.responsible_user_id
      ? [a.responsible_user_id]
      : await notificationService.staffRecipientsForOrg(db, a.organisation_id);
    const res = await notificationService.notify(db, {
      userIds,
      organisationId: a.organisation_id,
      type: 'deadline.action_due',
      sourceId: a.id,
      title: 'An action deadline is approaching',
      linkPath: `/actions/${a.id}`,
      dedupeDate: today,
    });
    created += res.created;
    skippedDuplicates += res.skippedDuplicates;
  }

  return {
    today,
    windowEnd,
    daysAhead,
    deliverablesChecked: deliverables.length,
    actionsChecked: actions.length,
    created,
    skippedDuplicates,
  };
}

async function main() {
  const result = await runDeadlineNotifications(getDb());
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error('notify-deadlines failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}

module.exports = { runDeadlineNotifications, addDaysSql };
