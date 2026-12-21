'use strict';

const { getDb } = require('../../../config/database');

const SETTINGS = 'ct_settings';
const USER_PREFS = 'ct_user_preferences';

const listSettings = (db = getDb()) => db(SETTINGS).select('key', 'value_json', 'updated_by', 'updated_at');

async function upsertSetting(trx, key, valueJson, updatedBy, updatedAt) {
  const existing = await trx(SETTINGS).where({ key }).first('key');
  if (existing) {
    await trx(SETTINGS).where({ key }).update({ value_json: valueJson, updated_by: updatedBy, updated_at: updatedAt });
  } else {
    await trx(SETTINGS).insert({ key, value_json: valueJson, updated_by: updatedBy, updated_at: updatedAt });
  }
}

const findUserPreferences = (userId, db = getDb()) => db(USER_PREFS).where({ user_id: userId }).first('user_id', 'notification_email_json', 'updated_at');

async function upsertUserPreferences(trx, userId, notificationEmailJson, updatedAt) {
  const existing = await trx(USER_PREFS).where({ user_id: userId }).first('user_id');
  if (existing) {
    await trx(USER_PREFS).where({ user_id: userId }).update({ notification_email_json: notificationEmailJson, updated_at: updatedAt });
  } else {
    await trx(USER_PREFS).insert({ user_id: userId, notification_email_json: notificationEmailJson, updated_at: updatedAt });
  }
}

module.exports = {
  SETTINGS,
  USER_PREFS,
  listSettings,
  upsertSetting,
  findUserPreferences,
  upsertUserPreferences,
};
