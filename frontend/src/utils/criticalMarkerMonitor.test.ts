import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateReportForCriticalMarkers,
  detectUnacknowledgedCriticalAlerts,
  matchCriticalMarkerRule,
} from './criticalMarkerMonitor';
import type { Report } from '../types';

function makeReport(overrides: Partial<Report> = {}): Report {
  return {
    id: 'rep-101',
    owner_id: 'user-1',
    status: 'verified',
    file_name: 'Comprehensive_Panel_2026.pdf',
    lab_name: 'Apex Pathology Lab',
    report_date: '2026-12-06',
    privacy_mode: 'private_history',
    created_at: '2026-12-06T10:00:00Z',
    parameters: [],
    ...overrides,
  };
}

test('matchCriticalMarkerRule identifies key critical clinical biomarkers', () => {
  assert.equal(matchCriticalMarkerRule({ test_name: 'HbA1c' })?.category, 'Glycemic');
  assert.equal(matchCriticalMarkerRule({ test_name: 'Serum Creatinine' })?.category, 'Renal');
  assert.equal(matchCriticalMarkerRule({ test_name: 'Hemoglobin' })?.category, 'Hematology');
  assert.equal(matchCriticalMarkerRule({ test_name: 'Fasting Blood Glucose' })?.category, 'Glycemic');
  assert.equal(matchCriticalMarkerRule({ test_name: 'Unrelated Cosmetic Metric' }), null);
});

test('evaluateReportForCriticalMarkers returns null when all markers are in range', () => {
  const report = makeReport({
    parameters: [
      {
        id: 'p1',
        report_id: 'rep-101',
        test_name: 'Hemoglobin',
        raw_value: '14.2',
        numeric_value: 14.2,
        unit: 'g/dL',
        range_low: 12.0,
        range_high: 16.0,
        classification_status: 'In Range',
        verification_status: 'user_verified',
      },
    ],
  });
  assert.equal(evaluateReportForCriticalMarkers(report), null);
});

test('evaluateReportForCriticalMarkers flags critical out-of-range biomarkers and sorts severe first', () => {
  const report = makeReport({
    parameters: [
      {
        id: 'p1',
        report_id: 'rep-101',
        test_name: 'TSH',
        raw_value: '5.4',
        numeric_value: 5.4,
        unit: 'uIU/mL',
        range_low: 0.4,
        range_high: 4.5,
        classification_status: 'Above Range',
        verification_status: 'user_verified',
      },
      {
        id: 'p2',
        report_id: 'rep-101',
        test_name: 'HbA1c',
        raw_value: '8.9',
        numeric_value: 8.9,
        unit: '%',
        range_low: 4.0,
        range_high: 5.6,
        classification_status: 'Above Range',
        verification_status: 'user_verified',
      },
      {
        id: 'p3',
        report_id: 'rep-101',
        test_name: 'Hemoglobin',
        raw_value: '8.4',
        numeric_value: 8.4,
        unit: 'g/dL',
        range_low: 12.0,
        range_high: 16.0,
        classification_status: 'Below Range',
        verification_status: 'user_verified',
      },
    ],
  });

  const alert = evaluateReportForCriticalMarkers(report);
  assert.ok(alert);
  assert.equal(alert.severity, 'critical');
  assert.equal(alert.findings.length, 3);
  assert.equal(alert.findings[0].severity, 'critical');
  assert.equal(alert.findings[2].testName, 'TSH');
  assert.equal(alert.findings[2].severity, 'high_priority');
});

test('detectUnacknowledgedCriticalAlerts filters previously acknowledged alerts persistently', () => {
  const report = makeReport({
    id: 'rep-202',
    parameters: [
      {
        id: 'p-glu',
        report_id: 'rep-202',
        test_name: 'Fasting Blood Glucose',
        raw_value: '215',
        numeric_value: 215,
        unit: 'mg/dL',
        range_low: 70,
        range_high: 99,
        classification_status: 'Above Range',
        verification_status: 'user_verified',
      },
    ],
  });

  const firstPass = detectUnacknowledgedCriticalAlerts([report], new Set());
  assert.equal(firstPass.length, 1);

  const acknowledged = new Set([firstPass[0].alertKey]);
  const secondPass = detectUnacknowledgedCriticalAlerts([report], acknowledged);
  assert.equal(secondPass.length, 0);
});
