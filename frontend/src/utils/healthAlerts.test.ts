import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAlertRule,
  detectMultiReportNormalRangeDeviations,
} from './healthAlerts.ts';
import type { HealthAlertRule, Report } from '../types/index.ts';

function makeReport(
  id: string,
  date: string,
  params: Array<{
    test_name: string;
    canonical_code: string;
    value: number;
    unit: string;
    range_low?: number;
    range_high?: number;
    status: string;
  }>
): Report {
  return {
    id,
    file_name: `${id}.pdf`,
    file_type: 'pdf',
    privacy_mode: 'private_history',
    status: 'verified',
    report_date: date,
    lab_name: 'Apex Diagnostics',
    created_at: `${date}T08:00:00Z`,
    parameters: params.map((p, idx) => ({
      id: `${id}-p-${idx}`,
      report_id: id,
      test_name: p.test_name,
      canonical_code: p.canonical_code,
      numeric_value: p.value,
      unit: p.unit,
      range_low: p.range_low,
      range_high: p.range_high,
      classification_status: p.status as any,
      verification_status: 'user_verified',
      extraction_confidence: 0.99,
      is_verified: true,
    })),
  };
}

function makeRule(overrides: Partial<HealthAlertRule> = {}): HealthAlertRule {
  return {
    id: 'rule-1',
    user_id: 'u1',
    canonical_code: 'LDL_CHOLESTEROL',
    test_name: 'LDL Cholesterol',
    unit: 'mg/dL',
    min_threshold: null,
    max_threshold: 100,
    min_consecutive_reports: 2,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('evaluateAlertRule triggers critical alert when marker exceeds custom max across 2+ consecutive reports', () => {
  const reports = [
    makeReport('r1', '2026-01-10', [
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 132, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'Above Range' },
    ]),
    makeReport('r2', '2026-03-15', [
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 141, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'Above Range' },
    ]),
  ];

  const evalRes = evaluateAlertRule(makeRule(), reports);
  assert.equal(evalRes.isTriggered, true);
  assert.equal(evalRes.severity, 'critical');
  assert.equal(evalRes.deviatingCount, 2);
  assert.equal(evalRes.consecutiveLatestDeviations, 2);
  assert.equal(evalRes.latestValue, 141);
  assert.equal(evalRes.latestDirection, 'above');
});

test('evaluateAlertRule returns warning (not triggered) when only 1 of 2 required reports deviates', () => {
  const reports = [
    makeReport('r1', '2026-01-10', [
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 92, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'In Range' },
    ]),
    makeReport('r2', '2026-03-15', [
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 118, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'Above Range' },
    ]),
  ];

  const evalRes = evaluateAlertRule(makeRule({ min_consecutive_reports: 2 }), reports);
  assert.equal(evalRes.isTriggered, false);
  assert.equal(evalRes.severity, 'warning');
  assert.equal(evalRes.deviatingCount, 1);
  assert.equal(evalRes.consecutiveLatestDeviations, 1);
});

test('evaluateAlertRule detects below-threshold deviations and respects paused rules', () => {
  const reports = [
    makeReport('r1', '2026-01-10', [
      { test_name: 'Vitamin D', canonical_code: 'VITAMIN_D', value: 18, unit: 'ng/mL', range_low: 30, range_high: 100, status: 'Below Range' },
    ]),
    makeReport('r2', '2026-04-10', [
      { test_name: 'Vitamin D', canonical_code: 'VITAMIN_D', value: 21, unit: 'ng/mL', range_low: 30, range_high: 100, status: 'Below Range' },
    ]),
  ];

  const activeEval = evaluateAlertRule(
    makeRule({
      canonical_code: 'VITAMIN_D',
      test_name: 'Vitamin D',
      unit: 'ng/mL',
      min_threshold: 30,
      max_threshold: null,
      min_consecutive_reports: 2,
      is_active: true,
    }),
    reports
  );
  assert.equal(activeEval.isTriggered, true);
  assert.equal(activeEval.latestDirection, 'below');
  assert.equal(activeEval.deviations[1].delta_from_threshold, 9);

  const pausedEval = evaluateAlertRule(
    makeRule({
      canonical_code: 'VITAMIN_D',
      test_name: 'Vitamin D',
      min_threshold: 30,
      max_threshold: null,
      is_active: false,
    }),
    reports
  );
  assert.equal(pausedEval.isTriggered, false);
});

test('detectMultiReportNormalRangeDeviations finds persistent printed-range deviations not already covered by active rules', () => {
  const reports = [
    makeReport('r1', '2026-01-10', [
      { test_name: 'HbA1c', canonical_code: 'HBA1C', value: 6.4, unit: '%', range_low: 4.0, range_high: 5.6, status: 'Above Range' },
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 130, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'Above Range' },
    ]),
    makeReport('r2', '2026-04-10', [
      { test_name: 'HbA1c', canonical_code: 'HBA1C', value: 6.6, unit: '%', range_low: 4.0, range_high: 5.6, status: 'Above Range' },
      { test_name: 'LDL Cholesterol', canonical_code: 'LDL_CHOLESTEROL', value: 138, unit: 'mg/dL', range_low: 0, range_high: 100, status: 'Above Range' },
    ]),
  ];

  // LDL already has an active rule, HbA1c does not
  const detected = detectMultiReportNormalRangeDeviations(reports, [makeRule()], 2);
  assert.equal(detected.length, 1);
  assert.equal(detected[0].canonical_code, 'HBA1C');
  assert.equal(detected[0].deviatingCount, 2);
  assert.equal(detected[0].consecutiveLatestDeviations, 2);
});
