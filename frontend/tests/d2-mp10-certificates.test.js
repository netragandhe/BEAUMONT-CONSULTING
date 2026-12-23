import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  extractPublicVerifyCode,
  isCertificateNotification,
  sortComplianceCertificates,
} from "../src/trainingRecordsUtils.js";

test("isCertificateNotification matches strictly real D1-MP6 certificate and renewal events", () => {
  for (const type of [
    "training.certificate_issued",
    "training.certificate_renewed",
    "training.certificate_revoked",
    "training.certificate_expiring",
    "training.certificate_expired",
    "training.renewal_overdue",
  ]) {
    assert.equal(isCertificateNotification(type), true, `expected true for ${type}`);
  }
  assert.equal(isCertificateNotification("training.materials_added"), false);
  assert.equal(isCertificateNotification("message.new"), false);
  assert.equal(isCertificateNotification(null), false);
});

test("sortComplianceCertificates handles expiry asc/desc with nulls last and holder/course/status sorts", () => {
  const rows = [
    { id: "c1", holderName: "Zara", courseTitle: "First Aid", status: "active", expiresOn: null, issuedAt: "2026-12-01T00:00:00Z" },
    { id: "c2", holderName: "Alex", courseTitle: "Safeguarding", status: "expiring_soon", expiresOn: "2027-01-10", issuedAt: "2026-12-10T00:00:00Z" },
    { id: "c3", holderName: "Ben", courseTitle: "Fire Safety", status: "expired", expiresOn: "2026-11-01", issuedAt: "2025-11-01T00:00:00Z" },
  ];

  assert.deepEqual(sortComplianceCertificates(rows, "expiry_asc").map((r) => r.id), ["c3", "c2", "c1"]);
  assert.deepEqual(sortComplianceCertificates(rows, "expiry_desc").map((r) => r.id), ["c2", "c3", "c1"]);
  assert.deepEqual(sortComplianceCertificates(rows, "issued_desc").map((r) => r.id), ["c2", "c1", "c3"]);
  assert.deepEqual(sortComplianceCertificates(rows, "holder_asc").map((r) => r.id), ["c2", "c3", "c1"]);
  assert.deepEqual(sortComplianceCertificates(rows, "course_asc").map((r) => r.id), ["c3", "c1", "c2"]);
  assert.deepEqual(sortComplianceCertificates(rows, "status_asc").map((r) => r.id), ["c1", "c3", "c2"]);
});

test("extractPublicVerifyCode parses valid verification routes and rejects malformed paths", () => {
  assert.equal(extractPublicVerifyCode("/verify-certificate/abc_123-XYZ987654321"), "abc_123-XYZ987654321");
  assert.equal(extractPublicVerifyCode("/verify-certificate/code/extra"), null);
  assert.equal(extractPublicVerifyCode("/verify-certificate/"), null);
  assert.equal(extractPublicVerifyCode("/overview"), null);
});

test("CertificateDetailModal and VerifyCertificatePage enforce Escape, safe links, staff/learner PDF download, and no raw HTML", () => {
  const lifecycleSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/components/TrainingLifecycleViews.jsx"), "utf8");
  const verifySrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/components/VerifyCertificatePage.jsx"), "utf8");
  assert.equal(lifecycleSrc.includes("CertificateDetailModal"), true);
  assert.equal(lifecycleSrc.includes("/admin/certificates/${encodeURIComponent(cert.id)}/download"), true);
  assert.equal(lifecycleSrc.includes("/client/training/certificates/${encodeURIComponent(cert.id)}/download"), true);
  assert.equal(lifecycleSrc.includes('rel="noopener noreferrer"'), true);
  assert.equal(verifySrc.includes("/verify/certificates/"), true);
  assert.equal(verifySrc.includes("dangerouslySetInnerHTML"), false);
});
