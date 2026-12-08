import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeAuthEmail,
  sanitizeFirestoreDocId,
  buildUserProfileCreatePayload,
  buildUserProfileUpdatePayload,
  buildVitalReadingCreatePayload,
  buildCloudReportCreatePayload,
  buildCloudReportUpdatePayload,
  buildHealthReminderCreatePayload,
  buildHealthReminderTogglePayload,
  buildBaselineAlertCreatePayload,
  buildBaselineAlertAckUpdatePayload,
  buildSavedComparisonCreatePayload,
  buildSavedComparisonUpdatePayload,
} from './firebasePayloads.ts';

const blueprintPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../firebase-blueprint.json'
);
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('normalizeAuthEmail trims whitespace and lowercases email addresses', () => {
  assert.equal(normalizeAuthEmail('  DakshMehra817@Gmail.COM  '), 'dakshmehra817@gmail.com');
  assert.equal(normalizeAuthEmail('patient@lablens.app'), 'patient@lablens.app');
});

test('sanitizeFirestoreDocId strictly obeys firestore.rules isValidId pattern', () => {
  const id = sanitizeFirestoreDocId('uid-123/report:abc!@# 456');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(id.length >= 1 && id.length <= 128);
});

test('UserProfile create & update payloads match firebase-blueprint.json', () => {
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
  assert.equal('role' in payload, false);

  const allowedUpdateKeys = new Set(['displayName', 'preferredLanguage', 'updatedAt']);
  const upd = buildUserProfileUpdatePayload('Daksh Mehra', 'daksh@example.com', 'SERVER_TS', 'hi');
  for (const key of Object.keys(upd)) {
    assert.ok(allowedUpdateKeys.has(key), `Unexpected update key: ${key}`);
  }
});

test('VitalReadingDoc create payload matches firebase-blueprint.json and bounds values', () => {
  const required = [...blueprint.entities.VitalReadingDoc.required].sort();
  const bp = buildVitalReadingCreatePayload(
    {
      userId: 'user_abc123',
      metric: 'blood_pressure',
      date: '2026-12-05',
      systolic: 122,
      diastolic: 78,
      note: 'Morning resting reading',
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(bp).sort(), required);
  assert.equal(bp.weightKg, 0);
  assert.equal(bp.systolic, 122);
  assert.equal(bp.diastolic, 78);

  const wt = buildVitalReadingCreatePayload(
    {
      userId: 'user_abc123',
      metric: 'weight',
      date: '2026-12-05',
      weightKg: 71.5,
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(wt).sort(), required);
  assert.equal(wt.weightKg, 71.5);
  assert.equal(wt.systolic, 0);
  assert.equal(wt.diastolic, 0);
});

test('CloudReportSummary create & update payloads match firebase-blueprint.json and bound parameters <= 100', () => {
  const required = [...blueprint.entities.CloudReportSummary.required].sort();
  const manyParams = Array.from({ length: 120 }, (_, i) => ({
    id: `p_${i}`,
    test_name: `Marker ${i}`,
    canonical_code: `CODE_${i}`,
    panel: 'CBC',
    raw_value: '12.5',
    numeric_value: 12.5,
    unit: 'g/dL',
    reference_low: 12.0,
    reference_high: 16.0,
    status_label: i === 0 ? 'Above Range' : 'In Range',
    is_verified: true,
  }));
  const payload = buildCloudReportCreatePayload(
    {
      userId: 'user_abc123',
      reportId: 'rep-001',
      fileName: 'Comprehensive_Lab_2026.pdf',
      labName: 'Apex Diagnostics',
      reportDate: '2026-12-05',
      summaryText: 'CBC + Lipid panel extracted',
      parameters: manyParams,
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(payload).sort(), required);
  assert.equal(payload.parameters.length, 100);
  assert.equal(payload.abnormalCount, 1);

  const upd = buildCloudReportUpdatePayload(
    {
      labName: 'Apex Diagnostics',
      reportDate: '2026-12-05',
      summaryText: 'Updated summary',
      parameters: manyParams.slice(0, 5),
    },
    'SERVER_TS'
  );
  const allowedUpdKeys = new Set([
    'labName',
    'reportDate',
    'totalParams',
    'abnormalCount',
    'summaryText',
    'parameters',
    'updatedAt',
  ]);
  for (const k of Object.keys(upd)) {
    assert.ok(allowedUpdKeys.has(k), `Unexpected cloudReport update key: ${k}`);
  }
});

test('HealthReminderDoc create & toggle payloads match firebase-blueprint.json', () => {
  const required = [...blueprint.entities.HealthReminderDoc.required].sort();
  const payload = buildHealthReminderCreatePayload(
    {
      userId: 'user_abc123',
      title: 'Repeat HbA1c Blood Test',
      reminderType: 'follow_up_test',
      dueDate: '2026-12-20',
      notes: '10h fasting overnight',
      isCompleted: false,
    },
    'SERVER_TS'
  );
  assert.deepEqual(Object.keys(payload).sort(), required);
  assert.equal(payload.isCompleted, false);

  const toggle = buildHealthReminderTogglePayload(true, 'SERVER_TS');
  assert.deepEqual(Object.keys(toggle).sort(), ['isCompleted', 'updatedAt']);
});

test('BaselineAlertAck create & update payloads match firebase-blueprint.json', () => {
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

  const updatePayload = buildBaselineAlertAckUpdatePayload('SERVER_TS');
  assert.deepEqual(Object.keys(updatePayload).sort(), ['status', 'updatedAt']);
});

test('SavedComparison create & update payloads match firebase-blueprint.json', () => {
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
