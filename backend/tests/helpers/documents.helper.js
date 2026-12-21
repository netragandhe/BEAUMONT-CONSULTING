'use strict';

/**
 * Developer 3 test harness for documents & folders.
 *
 * Does NOT modify Developer 1's authorize.js, modules/consulting/index.js, or tests/helpers/setup.js.
 * Instead, it reuses setup() and mounts Developer 3's exported routers alongside Developer 1's
 * consulting router in the exact layout requested in docs/consulting-portal/API_CONTRACTS.md,
 * registering the proposed document permissions strictly inside the test process.
 */

process.env.NODE_ENV = 'test';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const request = require('supertest');

const { setup, closeDb, PASSWORD } = require('./setup');
const { authenticate } = require('../../src/core/middleware/authenticate');
const {
  STAFF_PERMISSIONS,
  CLIENT_PERMISSIONS,
  requireUserType,
  attachScope,
} = require('../../src/core/middleware/authorize');
const { errorHandler, notFoundHandler } = require('../../src/core/errors/errorHandler');
const consultingRouter = require('../../src/modules/consulting');
const folders = require('../../src/modules/consulting/folders/folder.routes');
const documents = require('../../src/modules/consulting/documents/document.routes');

const PROPOSED_STAFF_PERMS = {
  super_admin: ['document.read', 'document.write'],
  admin: ['document.read', 'document.write'],
  consultant: ['document.read', 'document.write'],
  trainer: ['document.read'],
};

const PROPOSED_CLIENT_PERMS = {
  client_admin: ['client.documents.read', 'client.documents.upload'],
  client_director: ['client.documents.read', 'client.documents.upload'],
  client_manager: ['client.documents.read', 'client.documents.upload'],
  client_training_coordinator: ['client.documents.read'],
};

function installProposedPermissions() {
  for (const [role, perms] of Object.entries(PROPOSED_STAFF_PERMS)) {
    for (const p of perms) {
      if (!STAFF_PERMISSIONS[role].includes(p)) STAFF_PERMISSIONS[role].push(p);
    }
  }
  for (const [role, perms] of Object.entries(PROPOSED_CLIENT_PERMS)) {
    for (const p of perms) {
      if (!CLIENT_PERMISSIONS[role].includes(p)) CLIENT_PERMISSIONS[role].push(p);
    }
  }
}

function createDocumentTestApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '200kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Mount Developer 3's routers in front of Developer 1's fallback /api/consulting router
  // so document/folder paths mirror the final integrated mount order.
  const docAdmin = express.Router();
  docAdmin.use(authenticate, requireUserType('staff'), attachScope);
  docAdmin.use(folders.adminRouter);
  docAdmin.use(documents.adminRouter);

  const docClient = express.Router();
  docClient.use(authenticate, requireUserType('client'), attachScope);
  docClient.use(folders.clientRouter);
  docClient.use(documents.clientRouter);

  app.use('/api/consulting/admin', docAdmin);
  app.use('/api/consulting/client', docClient);
  app.use('/api/consulting', consultingRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

async function setupDocuments() {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'beaumont-doc-test-'));
  const prevStorageRoot = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = storageDir;

  installProposedPermissions();
  const base = await setup();
  const app = createDocumentTestApp();

  function as(key) {
    const reqFor = async (method, routePath) => request(app)[method](`/api/consulting${routePath}`)
      .set('Authorization', `Bearer ${await base.token(key)}`);
    return {
      get: async (p) => await reqFor('get', p),
      post: async (p, body) => {
        const t = await base.token(key);
        const r = request(app).post(`/api/consulting${p}`).set('Authorization', `Bearer ${t}`);
        return body === undefined ? r : r.send(body);
      },
      patch: async (p, body) => {
        const t = await base.token(key);
        const r = request(app).patch(`/api/consulting${p}`).set('Authorization', `Bearer ${t}`);
        return body === undefined ? r : r.send(body);
      },
      put: async (p, body) => {
        const t = await base.token(key);
        const r = request(app).put(`/api/consulting${p}`).set('Authorization', `Bearer ${t}`);
        return body === undefined ? r : r.send(body);
      },
      delete: async (p) => {
        const t = await base.token(key);
        return request(app).delete(`/api/consulting${p}`).set('Authorization', `Bearer ${t}`);
      },
      upload: async (p, { buffer, filename, contentType, fields = {}, fieldName = 'file' }) => {
        const t = await base.token(key);
        const r = request(app).post(`/api/consulting${p}`).set('Authorization', `Bearer ${t}`);
        for (const [k, v] of Object.entries(fields)) {
          if (v !== undefined && v !== null) r.field(k, String(v));
        }
        if (buffer !== undefined) {
          r.attach(fieldName, buffer, { filename, contentType });
        }
        return r;
      },
      download: async (p) => {
        const t = await base.token(key);
        return request(app)
          .get(`/api/consulting${p}`)
          .set('Authorization', `Bearer ${t}`)
          .buffer(true)
          .parse((res, cb) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          });
      },
    };
  }

  async function teardown() {
    await closeDb();
    if (prevStorageRoot === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevStorageRoot;
    fs.rmSync(storageDir, { recursive: true, force: true });
  }

  return {
    ...base,
    app,
    storageDir,
    as,
    request: () => request(app),
    teardown,
  };
}

// Minimal valid synthetic file payloads (never production documents).
const fixtures = {
  pdf: (label = 'sample') => Buffer.from(`%PDF-1.4\n1 0 obj\n(${label})\nendobj\n%%EOF\n`, 'utf8'),
  officeZip: (label = 'office') => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(label, 'utf8')]),
  ole2: (label = 'legacy') => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from(label, 'utf8')]),
  png: () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
  jpeg: () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  gif: () => Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary'),
  webp: () => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]),
  rtf: () => Buffer.from('{\\rtf1\\ansi Beaumont sample}', 'utf8'),
  csv: () => Buffer.from('name,status\nProject A,active\n', 'utf8'),
  txt: (text = 'Consulting notes\n') => Buffer.from(text, 'utf8'),
  md: () => Buffer.from('# Policy Outline\n\nSection 1.\n', 'utf8'),
  exe: () => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(32, 0x90)]),
  php: () => Buffer.from('<?php system($_GET["c"]); ?>', 'utf8'),
  svg: () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8'),
  html: () => Buffer.from('<!doctype html><html><script>alert(1)</script></html>', 'utf8'),
};

module.exports = {
  setupDocuments,
  PROPOSED_STAFF_PERMS,
  PROPOSED_CLIENT_PERMS,
  PASSWORD,
  fixtures,
};
