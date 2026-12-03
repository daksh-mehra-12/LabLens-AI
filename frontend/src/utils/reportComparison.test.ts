import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSplitReportComparison } from './reportComparison.ts';
import type { Report } from '../types/index.ts';

function makeReport(id: string, date: string, params: NonNullable<Report['parameters']>): Report {
  return {
    id,
    owner_id: 'u1',
    file_name: `${id}.pdf`,
    status: 'verified',
    report_date: date,
    created_at: `${date}T10:00:00Z`,
    parameters: params,
  };
}

describe('buildSplitReportComparison', () => {
  it('computes deltas, percentages, and clinical shift classifications accurately', () => {
    const rA = makeReport('rep-a', '2025-10-01', [
      {
        id: 'p1',
        report_id: 'rep-a',
        test_name: 'HbA1c',
        canonical_code: 'DIABETES_HBA1C',
        numeric_value: 5.5,
        unit: '%',
        range_low: 4.0,
        range_high: 5.6,
        verification_status: 'user_verified',
        classification_status: 'In Range',
      },
      {
        id: 'p2',
        report_id: 'rep-a',
        test_name: 'LDL Cholesterol',
        canonical_code: 'LIPID_LDL',
        numeric_value: 145,
        unit: 'mg/dL',
        range_low: 0,
        range_high: 100,
        verification_status: 'user_verified',
        classification_status: 'Above Range',
      },
      {
        id: 'p3',
        report_id: 'rep-a',
        test_name: 'Hemoglobin',
        canonical_code: 'CBC_HEMOGLOBIN',
        numeric_value: 14.2,
        unit: 'g/dL',
        range_low: 13.0,
        range_high: 17.0,
        verification_status: 'user_verified',
        classification_status: 'In Range',
      },
    ]);

    const rB = makeReport('rep-b', '2026-01-15', [
      {
        id: 'p4',
        report_id: 'rep-b',
        test_name: 'HbA1c',
        canonical_code: 'DIABETES_HBA1C',
        numeric_value: 6.4,
        unit: '%',
        range_low: 4.0,
        range_high: 5.6,
        verification_status: 'user_verified',
        classification_status: 'Above Range',
      },
      {
        id: 'p5',
        report_id: 'rep-b',
        test_name: 'LDL Cholesterol',
        canonical_code: 'LIPID_LDL',
        numeric_value: 95,
        unit: 'mg/dL',
        range_low: 0,
        range_high: 100,
        verification_status: 'user_verified',
        classification_status: 'In Range',
      },
      {
        id: 'p6',
        report_id: 'rep-b',
        test_name: 'Vitamin D',
        canonical_code: 'VITAMIN_D',
        numeric_value: 22,
        unit: 'ng/mL',
        range_low: 30,
        range_high: 100,
        verification_status: 'user_verified',
        classification_status: 'Below Range',
      },
    ]);

    const { items, summary } = buildSplitReportComparison(rA, rB);
    assert.equal(summary.totalMatched, 2);
    assert.equal(summary.onlyInA, 1);
    assert.equal(summary.onlyInB, 1);
    assert.equal(summary.worsened, 1);
    assert.equal(summary.improved, 1);

    const hba1c = items.find((i) => i.canonicalCode === 'DIABETES_HBA1C');
    assert.ok(hba1c);
    assert.equal(hba1c.delta, 0.9);
    assert.equal(hba1c.direction, 'increasing');
    assert.equal(hba1c.clinicalShift, 'worsened');

    const ldl = items.find((i) => i.canonicalCode === 'LIPID_LDL');
    assert.ok(ldl);
    assert.equal(ldl.delta, -50);
    assert.equal(ldl.clinicalShift, 'improved');
  });

  it('flags unit mismatch and suppresses unsafe delta math', () => {
    const rA = makeReport('a', '2025-08-01', [
      {
        id: 'p1',
        report_id: 'a',
        test_name: 'Glucose',
        canonical_code: 'METABOLIC_FASTING_GLUCOSE',
        numeric_value: 92,
        unit: 'mg/dL',
        range_low: 70,
        range_high: 100,
        verification_status: 'user_verified',
        classification_status: 'In Range',
      },
    ]);
    const rB = makeReport('b', '2026-01-01', [
      {
        id: 'p2',
        report_id: 'b',
        test_name: 'Glucose',
        canonical_code: 'METABOLIC_FASTING_GLUCOSE',
        numeric_value: 5.6,
        unit: 'mmol/L',
        range_low: 3.9,
        range_high: 5.5,
        verification_status: 'user_verified',
        classification_status: 'Above Range',
      },
    ]);

    const { items } = buildSplitReportComparison(rA, rB);
    assert.equal(items[0].comparability, 'Unit Mismatch');
    assert.equal(items[0].delta, null);
  });
});
