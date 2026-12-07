import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Static & structural security regression test suite for firestore.rules
 * verifying the Eight Pillars and all 12 Dirty Dozen invariants from security_spec.md.
 */
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules exists and enforces rules_version 2 with global default-deny catch-all first', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.match(rules, /rules_version\s*=\s*'2';/);
  const docMatchIdx = rules.indexOf('match /databases/{database}/documents');
  const catchAllIdx = rules.indexOf('match /{document=**}');
  const usersIdx = rules.indexOf('match /users/{userId}');
  assert.ok(docMatchIdx >= 0, 'Must declare match /databases/{database}/documents');
  assert.ok(catchAllIdx > docMatchIdx, 'Must declare catch-all deny inside documents match');
  assert.ok(catchAllIdx < usersIdx, 'Global default-deny catch-all MUST precede collection rules');
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Dirty Dozen #1-#5: PII isolation, email_verified gate, and no blanket reads', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.doesNotMatch(rules, /allow read:\s*if isSignedIn\(\);/);
  assert.doesNotMatch(rules, /allow list:\s*if isSignedIn\(\);/);
  assert.match(rules, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if false;/);
  assert.match(rules, /data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
});

test('Dirty Dozen #6-#12: ID validation, array guarding, server timestamps, terminal state lock, and complete blueprint coverage', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /existing\(\)\.status != 'acknowledged'/);
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /data\.parameters is list && data\.parameters\.size\(\) <= 100/);
  assert.match(rules, /allow list: if isSignedIn\(\) && resource\.data\.userId == request\.auth\.uid;/);

  // Ensure every collection in firebase-blueprint.json (all 6) has a match block in firestore.rules
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));
  const collections = Object.keys(blueprint.firestore || {});
  assert.equal(collections.length, 6, 'Expected all 6 Firestore collections in blueprint');
  for (const colPath of collections) {
    assert.ok(
      rules.includes(`match ${colPath}`),
      `Missing Firestore match block for blueprint path ${colPath}`
    );
  }
});
