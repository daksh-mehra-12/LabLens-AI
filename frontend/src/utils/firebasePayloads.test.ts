import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeAuthEmail,
  sanitizeFirestoreDocId,
  buildUserProfileCreatePayload,
  buildUserProfileUpdatePayload,
  buildBaselineAlertCreatePayload,
  buildBaselineAlertAckUpdatePayload,
  buildSavedComparisonCreatePayload,
  buildSavedComparisonUpdatePayload,
} from './firebasePayloads.ts';

const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('normalizeAuthEmail trims whitespace and lowercases email addresses', () => {
  assert.equal(normalizeAuthEmail('  TestPatient@Example.COM  '), 'testpatient@example.com');
  assert.equal(normalizeAuthEmail('patient@lablens.app'), 'patient@lablens.app');
});

test('sanitizeFirestoreDocId strictly obeys firestore.rules isValidId pattern', () => {
  const id = sanitizeFirestoreDocId('uid-123/report:abc!@# 456');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(id.length >= 1 && id.length <= 128);
});

test('UserProfile create payload matches firebase-blueprint.json exact required keys (no extra role)', () => {
  const required = [...blueprint.entities.UserProfile.required].sort();
  const payload = buildUserProfileCreatePayload(
    {
      uid: 'user_abc123',
      email: '  Daksh@Example.com ',
      displayName: 'Daksh Mehra',
      preferredLanguage: 'hinglish',
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(payload).sort(), required);
  assert.equal(payload.email, 'daksh@example.com');
  assert.equal(payload.preferredLanguage, 'hinglish');
  assert.equal('role' in payload, false);
});

test('UserProfile update payload only touches allowed mutable keys', () => {
  const allowedUpdateKeys = new Set(['displayName', 'preferredLanguage', 'updatedAt']);
  const payload = buildUserProfileUpdatePayload('Daksh Mehra', 'daksh@example.com', 'SERVER_TS');
  for (const key of Object.keys(payload)) {
    assert.ok(allowedUpdateKeys.has(key), `Unexpected update key: ${key}`);
  }
});

test('BaselineAlertAck create & update payloads match firebase-blueprint.json exact keys and enums', () => {
  const required = [...blueprint.entities.BaselineAlertAck.required].sort();
  const payload = buildBaselineAlertCreatePayload(
    {
      userId: 'user_abc123',
      markerCode: 'CBC_HEMOGLOBIN',
      markerName: 'Hemoglobin',
      reportId: 'rep-001',
      latestValue: 10.4,
      baselineValue: 13.8,
      unit: 'g/dL',
      direction: 'below_normal',
      status: 'acknowledged',
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(payload).sort(), required);
  assert.equal(payload.direction, 'below');
  assert.equal(payload.status, 'acknowledged');

  const updatePayload = buildBaselineAlertAckUpdatePayload('SERVER_TS');
  assert.deepEqual(Object.keys(updatePayload).sort(), ['status', 'updatedAt']);
  assert.equal(updatePayload.status, 'acknowledged');
});

test('SavedComparison create & update payloads match firebase-blueprint.json exact keys', () => {
  const required = [...blueprint.entities.SavedComparison.required].sort();
  const payload = buildSavedComparisonCreatePayload(
    {
      userId: 'user_abc123',
      reportIdA: 'rep-001',
      reportIdB: 'rep-002',
      label: '2026-01-10 -> 2026-03-15 (12 matched)',
      reportDateA: '2026-01-10',
      reportDateB: '2026-03-15',
      notes: 'Baseline vs follow-up',
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(payload).sort(), required);

  const updatePayload = buildSavedComparisonUpdatePayload('Updated label', 'Doctor review', 'SERVER_TS');
  assert.deepEqual(Object.keys(updatePayload).sort(), ['label', 'notes', 'updatedAt']);
});
