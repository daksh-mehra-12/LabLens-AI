import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLongitudinalBaselineAlerts } from './baselineAlerts.ts';
import type { Report } from '../types/index.ts';

function makeReport(id: string, date: string, params: NonNullable<Report['parameters']>): Report {
  return {
    id,
    owner_id: 'u1',
    file_name: `${id}.pdf`,
    status: 'verified',
    report_date: date,
    created_at: `${date}T09:00:00Z`,
    parameters: params,
  };
}

describe('evaluateLongitudinalBaselineAlerts', () => {
  it('detects a newly out-of-range reading relative to longitudinal in-range baseline', () => {
    const reports: Report[] = [
      makeReport('r1', '2025-04-01', [
        {
          id: '1',
          report_id: 'r1',
          test_name: 'HbA1c',
          canonical_code: 'DIABETES_HBA1C',
          numeric_value: 5.2,
          unit: '%',
          range_low: 4.0,
          range_high: 5.6,
          verification_status: 'user_verified',
          classification_status: 'In Range',
        },
      ]),
      makeReport('r2', '2025-09-01', [
        {
          id: '2',
          report_id: 'r2',
          test_name: 'HbA1c',
          canonical_code: 'DIABETES_HBA1C',
          numeric_value: 5.4,
          unit: '%',
          range_low: 4.0,
          range_high: 5.6,
          verification_status: 'user_verified',
          classification_status: 'In Range',
        },
      ]),
      makeReport('r3', '2026-02-01', [
        {
          id: '3',
          report_id: 'r3',
          test_name: 'HbA1c',
          canonical_code: 'DIABETES_HBA1C',
          numeric_value: 6.3,
          unit: '%',
          range_low: 4.0,
          range_high: 5.6,
          verification_status: 'user_verified',
          classification_status: 'Above Range',
        },
      ]),
    ];

    const alerts = evaluateLongitudinalBaselineAlerts(reports);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].severity, 'new_deviation');
    assert.equal(alerts[0].direction, 'above_normal');
    assert.equal(alerts[0].baselineMedian, 5.3);
    assert.equal(alerts[0].baselineDelta, 1.0);
    assert.equal(alerts[0].wasPreviouslyInRange, true);
  });

  it('classifies ongoing out-of-range marker as persistent_deviation and uses fallback medical range when bounds omitted', () => {
    const reports: Report[] = [
      makeReport('r1', '2025-06-01', [
        {
          id: '1',
          report_id: 'r1',
          test_name: 'Vitamin D 25-OH',
          canonical_code: 'VITAMIN_D',
          numeric_value: 19,
          unit: 'ng/mL',
          verification_status: 'user_verified',
          classification_status: 'Below Range',
        },
      ]),
      makeReport('r2', '2026-01-01', [
        {
          id: '2',
          report_id: 'r2',
          test_name: 'Vitamin D 25-OH',
          canonical_code: 'VITAMIN_D',
          numeric_value: 16,
          unit: 'ng/mL',
          verification_status: 'user_verified',
          classification_status: 'Below Range',
        },
      ]),
    ];

    const alerts = evaluateLongitudinalBaselineAlerts(reports);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].severity, 'persistent_deviation');
    assert.equal(alerts[0].direction, 'below_normal');
    assert.equal(alerts[0].normalRange.source, 'medical_reference');
    assert.equal(alerts[0].baselineMedian, 19);
  });

  it('returns empty array when newest report parameters are all within normal range', () => {
    const reports: Report[] = [
      makeReport('r1', '2026-01-01', [
        {
          id: '1',
          report_id: 'r1',
          test_name: 'Hemoglobin',
          canonical_code: 'CBC_HEMOGLOBIN',
          numeric_value: 14.5,
          unit: 'g/dL',
          range_low: 13.0,
          range_high: 17.0,
          verification_status: 'user_verified',
          classification_status: 'In Range',
        },
      ]),
    ];

    assert.equal(evaluateLongitudinalBaselineAlerts(reports).length, 0);
  });
});
