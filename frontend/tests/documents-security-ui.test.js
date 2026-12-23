import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SRC_DIR = path.resolve(import.meta.dirname, "../src");

function collectFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("frontend source enforces security invariants (no raw HTML, no private paths, no storageKey exposure, no MFA/password persistence)", () => {
  const files = collectFiles(SRC_DIR);
  assert.ok(files.length >= 10, "expected frontend source files");

  for (const file of files) {
    const rel = path.relative(SRC_DIR, file);
    const content = fs.readFileSync(file, "utf8");
    assert.equal(content.includes("dangerouslySetInnerHTML"), false, `dangerouslySetInnerHTML found in ${rel}`);
    assert.equal(/\binnerHTML\s*=/.test(content), false, `innerHTML assignment found in ${rel}`);
    assert.equal(content.includes("/private-storage"), false, `private storage path referenced in ${rel}`);
    assert.equal(content.includes(".storageKey") || content.includes(".storage_key"), false, `storageKey referenced in ${rel}`);
    assert.equal(/avScanStatus\s*[:=]\s*['"]CLEAN['"]/.test(content), false, `frontend must never forge CLEAN scan status in ${rel}`);
    assert.equal(/localStorage\.setItem\([^)]*(password|mfaToken)/i.test(content), false, `sensitive value stored in localStorage in ${rel}`);
    assert.equal(/sessionStorage\.setItem\([^)]*(password|mfaToken)/i.test(content), false, `sensitive value stored in sessionStorage in ${rel}`);
    assert.equal(/AKIA[0-9A-Z]{16}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/.test(content), false, `secret pattern found in ${rel}`);
    assert.equal(/console\.(log|debug|info|warn|error)\(/.test(content), false, `console.* found in ${rel}`);
    assert.equal(/javascript:/i.test(content), false, `javascript: URI found in ${rel}`);
  }
});

test("D2-MP7 regression invariants: modal backdrop class, Escape close, and explicit training load errors", () => {
  const managerViews = fs.readFileSync(path.join(SRC_DIR, "components/ManagerTrainingViews.jsx"), "utf8");
  assert.equal(managerViews.includes("modal-backdrop"), false, "CourseEditModal must use styled .confirm-backdrop");
  assert.equal(managerViews.includes("confirm-backdrop"), true, "CourseEditModal must render .confirm-backdrop");
  assert.equal(managerViews.includes('event.key === "Escape"'), true, "CourseEditModal must handle Escape key");

  const trainingPage = fs.readFileSync(path.join(SRC_DIR, "components/TrainingPage.jsx"), "utf8");
  assert.equal(trainingPage.includes("Some training data failed to load"), true, "TrainingPage must surface load failures");
});
