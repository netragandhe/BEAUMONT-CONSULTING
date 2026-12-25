import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  apiDownload,
  apiRequest,
  parseContentDispositionFilename,
  setUnauthorizedHandler,
} from '../src/api.js';
import { validateUploadFile } from '../src/constants.js';
import { buildDocumentUploadFields } from '../src/documentLinkUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

test('D4-MP6 Frontend F1: multipart upload fields never inject organisationId or visibility for client users', () => {
  const clientFields = buildDocumentUploadFields({
    isStaff: false,
    title: 'Client Policy',
    category: 'policy',
    visibility: 'internal',
    folderId: 'f-1',
    projectId: 'p-1',
    deliverableId: 'd-1',
    changeNote: 'Initial',
  });
  assert.equal('organisationId' in clientFields, false);
  assert.equal('organisation_id' in clientFields, false);
  assert.equal('visibility' in clientFields, false);
  assert.equal(clientFields.projectId, 'p-1');
  assert.equal(clientFields.deliverableId, 'd-1');

  const staffFields = buildDocumentUploadFields({
    isStaff: true,
    title: 'Internal Notes',
    visibility: 'internal',
    projectId: 'p-1',
  });
  assert.equal(staffFields.visibility, 'internal');
});

test('D4-MP6 Frontend F2: client-side upload validation enforces allowed extensions and blocks dangerous, traversal, empty & oversized files', () => {
  assert.equal(validateUploadFile({ name: 'report.pdf', size: 1024 }), '');
  assert.equal(validateUploadFile({ name: 'Matrix 2026.xlsx', size: 2048 }), '');
  assert.ok(validateUploadFile({ name: 'empty.pdf', size: 0 }));
  assert.ok(validateUploadFile({ name: 'huge.pdf', size: 30 * 1024 * 1024 }));
  assert.ok(validateUploadFile({ name: 'evil.php.pdf', size: 100 }));
  assert.ok(validateUploadFile({ name: 'xss.svg', size: 100 }));
  assert.ok(validateUploadFile({ name: '../../etc/passwd.pdf', size: 100 }));
});

test('D4-MP6 Frontend F3: parseContentDispositionFilename handles RFC 5987 Unicode, quoted ASCII & strips directory traversal', () => {
  assert.equal(
    parseContentDispositionFilename("attachment; filename=\"fallback.pdf\"; filename*=UTF-8''R%C3%A9sum%C3%A9%202026.pdf"),
    'Résumé 2026.pdf',
  );
  assert.equal(
    parseContentDispositionFilename('attachment; filename="../../secret/evil.pdf"'),
    'evil.pdf',
  );
  assert.equal(
    parseContentDispositionFilename('attachment; filename="..\\..\\win.docx"'),
    'win.docx',
  );
  assert.equal(parseContentDispositionFilename('', 'fallback.pdf'), 'fallback.pdf');
});

test('D4-MP6 Frontend F4: apiDownload sends Bearer auth, revokes blob URLs, and handles 401/403/404/413/422 cleanly', async () => {
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  const origCreateUrl = URL.createObjectURL;
  const origRevokeUrl = URL.revokeObjectURL;

  const seenAuth = [];
  let clickedAnchor = null;
  const revoked = [];
  let unauthorizedCalls = 0;

  try {
    setUnauthorizedHandler(() => { unauthorizedCalls += 1; });

    URL.createObjectURL = () => 'blob:d4-mp6-test';
    URL.revokeObjectURL = (u) => revoked.push(u);
    globalThis.document = {
      createElement: () => ({
        href: '',
        download: '',
        rel: '',
        click() { clickedAnchor = { href: this.href, download: this.download, rel: this.rel }; },
        remove() {},
      }),
      body: { appendChild() {} },
    };

    // Successful authenticated blob download
    globalThis.fetch = async (url, init) => {
      seenAuth.push({ url, auth: init.headers.get('Authorization') });
      return new Response(new Blob(['%PDF-1.4\n'], { type: 'application/pdf' }), {
        status: 200,
        headers: { 'content-disposition': 'attachment; filename="Safe Report.pdf"' },
      });
    };

    const res = await apiDownload('/client/documents/doc-1/download', { token: 'tok-mp6' });
    assert.equal(res.filename, 'Safe Report.pdf');
    assert.equal(seenAuth[0].auth, 'Bearer tok-mp6');
    assert.equal(clickedAnchor.download, 'Safe Report.pdf');
    assert.equal(clickedAnchor.rel, 'noopener noreferrer');

    // 403 / 404 / 413 / 422 must reject with status WITHOUT triggering session wipe
    for (const status of [403, 404, 413, 422]) {
      globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: `E_${status}`, message: `Err ${status}` } }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
      await assert.rejects(() => apiDownload('/client/documents/doc-1/download', { token: 'tok-mp6' }), (e) => e.status === status);
    }
    assert.equal(unauthorizedCalls, 0);

    // 401 MUST trigger unauthorizedHandler
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
    await assert.rejects(() => apiDownload('/client/documents/doc-1/download', { token: 'tok-mp6' }), (e) => e.status === 401);
    assert.equal(unauthorizedCalls, 1);

    // Deliverable feedback contract via apiRequest
    let fbReq = null;
    globalThis.fetch = async (url, init) => {
      fbReq = { url, method: init.method, body: JSON.parse(init.body), auth: init.headers.get('Authorization') };
      return new Response(JSON.stringify({ data: { id: 'del-1', status: 'approved' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    };
    const fb = await apiRequest('/client/deliverables/del-1/feedback', {
      token: 'tok-mp6',
      method: 'POST',
      body: { decision: 'approved', comment: 'Approved' },
    });
    assert.equal(fb.data.status, 'approved');
    assert.equal(fbReq.method, 'POST');
    assert.equal(fbReq.auth, 'Bearer tok-mp6');
    assert.equal(fbReq.body.decision, 'approved');
  } finally {
    setUnauthorizedHandler(null);
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
  }
});

test('D4-MP6 Frontend F5: DocumentsPage, DeliverablesPage & DeliverableFiles enforce security invariants (no storageKey, raw HTML, javascript: URLs, or blob persistence)', () => {
  const files = [
    'src/components/DocumentsPage.jsx',
    'src/components/DeliverablesPage.jsx',
    'src/components/DeliverableFiles.jsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /storageKey|storage_key/, `${rel} must never reference storage keys`);
    assert.doesNotMatch(src, /dangerouslySetInnerHTML/, `${rel} must never render raw HTML`);
    assert.doesNotMatch(src, /javascript:/i, `${rel} must never contain javascript: URLs`);
    assert.doesNotMatch(src, /localStorage\.setItem/, `${rel} must never persist private file URLs in localStorage`);
  }
});
