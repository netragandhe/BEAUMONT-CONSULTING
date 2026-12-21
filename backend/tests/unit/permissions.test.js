'use strict';

process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS, permissionsFor, applyOrgScope } = require('../../src/core/middleware/authorize');
const C = require('../../src/core/constants/consulting');

test('every role in the constants has a permission set, and none extra', () => {
  assert.deepEqual(Object.keys(STAFF_PERMISSIONS).sort(), [...C.STAFF_ROLES].sort());
  assert.deepEqual(Object.keys(CLIENT_PERMISSIONS).sort(), [...C.CLIENT_ROLES].sort());
});

test('client roles hold only client.* permissions; staff roles hold none', () => {
  for (const perms of Object.values(CLIENT_PERMISSIONS)) assert.ok(perms.every((p) => p.startsWith('client.')));
  for (const perms of Object.values(STAFF_PERMISSIONS)) assert.ok(perms.every((p) => !p.startsWith('client.')));
});

test('unknown or malformed principals get no permissions', () => {
  assert.deepEqual(permissionsFor(null), []);
  assert.deepEqual(permissionsFor({ userType: 'staff', staffRole: 'owner' }), []);
  assert.deepEqual(permissionsFor({ userType: 'client', clientRole: 'super_admin' }), []);
  assert.deepEqual(permissionsFor({ userType: 'other' }), []);
});

test('empty scope matches nothing rather than everything', () => {
  const calls = [];
  const fakeQuery = { whereRaw: (sql) => { calls.push(sql); return fakeQuery; }, whereIn: () => { throw new Error('should not be called'); } };
  applyOrgScope(fakeQuery, { all: false, organisationIds: [] });
  assert.deepEqual(calls, ['1 = 0']);
});
