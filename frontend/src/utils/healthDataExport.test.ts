import test from 'node:test';
import assert from 'node:assert/strict';
import type { HealthAlertRule, Report } from '../types/index.ts';
import {
  buildMyHealthCsvExport,
  buildMyHealthJsonExport,
  sanitizeCsvCell,
} from './healthDataExport.ts';

const SAMPLE_REPORTS: Report[] = [
  {
    id: 'rep-1',
    user_id: 'u-1',
    file_name: 'panel-nov.pdf',
    lab_name: 'Dr. Lal PathLabs',
    report_date: '2025-11-15',
    status: 'verified',
    panel_category: 'Metabolic',
    created_at: '2025-11-15T10:00:00Z',
    parameters: [
      {
        id: 'p-1',
        test_name: 'HbA1c',
        canonical_code: 'HBA1C',
        numeric_value: 6.3,
        raw_value: '6.3',
        unit: '%',
        range_low: 4.0,
        range_high: 5.6,
        classification_status: 'Above Range',
        section_panel: 'Diabetes',
        confidence_score: 0.99,
      },
      {
        id: 'p-2',
        test_name: 'Hemoglobin',
        canonical_code: 'HEMOGLOBIN',
        numeric_value: 13.1,
        raw_value: '13.1',
        unit: 'g/dL',
        range_low: 12.0,
        range_high: 16.0,
        classification_status: 'In Range',
        section_panel: 'CBC',
        confidence_score: 0.99,
      },
    ],
  },
  {
    id: 'rep-2',
    user_id: 'u-1',
    file_name: 'panel-mar.pdf',
    lab_name: 'Metropolis Labs',
    report_date: '2026-03-01',
    status: 'verified',
    panel_category: 'Metabolic',
    created_at: '2026-03-01T10:00:00Z',
    parameters: [
      {
        id: 'p-3',
        test_name: 'HbA1c',
        canonical_code: 'HBA1C',
        numeric_value: 5.8,
        raw_value: '5.8',
        unit: '%',
        range_low: 4.0,
        range_high: 5.6,
        classification_status: 'Above Range',
        section_panel: 'Diabetes',
        confidence_score: 0.99,
      },
    ],
  },
];

const SAMPLE_RULES: HealthAlertRule[] = [
  {
    id: 'rule-1',
    user_id: 'u-1',
    canonical_code: 'HBA1C',
    test_name: 'HbA1c',
    unit: '%',
    min_threshold: 4.0,
    max_threshold: 5.7,
    min_consecutive_reports: 2,
    is_active: true,
    notes: 'Watch glycemic trajectory',
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
  },
];

test('sanitizeCsvCell neutralizes spreadsheet formulas while preserving negative numbers', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeCsvCell(-4.5), '-4.5');
  assert.equal(sanitizeCsvCell('Dr. Smith, MD'), '"Dr. Smith, MD"');
});

test('buildMyHealthJsonExport includes timeline charts, predictive trends, alert rules, and chart snapshot', () => {
  const result = buildMyHealthJsonExport({
    reports: SAMPLE_REPORTS,
    alertRules: SAMPLE_RULES,
    patientName: 'Aarav Sharma',
    movingAverageWindow: 3,
    visualizedChart: {
      selected_canonical_code: 'HBA1C',
      selected_test_name: 'HbA1c',
      chart_mode: 'area',
      predictive_trend_enabled: true,
      moving_average_window: 3,
      overlay_codes: [],
      svg_markup: '<svg><path d="M0 0" /></svg>',
    },
  });

  assert.match(result.filename, /^lablens-my-health-\d{4}-\d{2}-\d{2}\.json$/);
  const parsed = JSON.parse(result.content);
  assert.equal(parsed.export_metadata.patient_name, 'Aarav Sharma');
  assert.equal(parsed.export_metadata.reports_count, 2);
  assert.equal(parsed.timeline_charts.length, 2);
  assert.equal(parsed.parameter_history.length, 3);
  assert.equal(parsed.custom_alert_rules.length, 1);

  const hba1c = parsed.timeline_charts.find((s: any) => s.canonical_code === 'HBA1C');
  assert.ok(hba1c);
  assert.equal(hba1c.predictive_trend.shiftDirection, 'falling');
  assert.equal(hba1c.points[1].moving_average, 6.05);
  assert.equal(parsed.visualized_timeline_chart.svg_markup, '<svg><path d="M0 0" /></svg>');
});

test('buildMyHealthCsvExport outputs UTF-8 BOM RFC 4180 CSV with moving average and forecast columns', () => {
  const result = buildMyHealthCsvExport({
    reports: SAMPLE_REPORTS,
    alertRules: SAMPLE_RULES,
    movingAverageWindow: 3,
  });

  assert.match(result.filename, /^lablens-my-health-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(result.content.startsWith('\uFEFF'), true);
  const lines = result.content.slice(1).trim().split('\r\n');
  assert.equal(lines.length, 4); // 1 header + 3 readings
  assert.ok(lines[0].includes('Moving Average (3-pt)'));
  assert.ok(lines[0].includes('Predictive Shift (30d)'));
  assert.ok(lines[0].includes('Projected Next Value'));
  assert.ok(lines.some((l) => l.includes('HbA1c') && l.includes('6.05')));
});
