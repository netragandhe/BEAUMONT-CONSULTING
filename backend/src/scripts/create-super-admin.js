'use strict';

/**
 * Create the first Consulting-module super admin.
 *
 *   CT_ADMIN_EMAIL=you@example.org CT_ADMIN_NAME="Full Name" CT_ADMIN_PASSWORD='...' npm run create-super-admin
 *
 * The password is read from the environment (not argv) so it does not appear in shell history or process lists.
 * Refuses to run if a super admin already exists. Inserts one row into ct_users; touches nothing else.
 */

const { getDb, closeDb } = require('../config/database');
const { hashPassword } = require('../modules/consulting/auth/auth.service');
const { newId, nowSql } = require('../core/utils');

async function main() {
  const email = (process.env.CT_ADMIN_EMAIL || '').trim().toLowerCase();
  const fullName = (process.env.CT_ADMIN_NAME || '').trim();
  const password = process.env.CT_ADMIN_PASSWORD || '';
  if (!email || !fullName || password.length < 12) {
    throw new Error('Set CT_ADMIN_EMAIL, CT_ADMIN_NAME and CT_ADMIN_PASSWORD (at least 12 characters)');
  }
  const db = getDb();
  if (await db('ct_users').where({ user_type: 'staff', staff_role: 'super_admin' }).first('id')) {
    throw new Error('A super admin already exists; create further staff through the API');
  }
  if (await db('ct_users').where({ email }).first('id')) throw new Error('A user with this email already exists');
  const now = nowSql();
  await db('ct_users').insert({
    id: newId(),
    email,
    full_name: fullName,
    password_hash: await hashPassword(password),
    user_type: 'staff',
    staff_role: 'super_admin',
    status: 'active',
    created_at: now,
    updated_at: now,
  });
  console.log(`Super admin created for ${email}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(closeDb);
