import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterLast30Days,
  extractVitalsFromReports,
  summarizeVitalTrend,
  validateVitalInput,
  VitalReading,
} from './healthVitals';

test('filterLast30Days includes readings within inclusive 30-day window and excludes older ones', () => {
  const readings: VitalReading[] = [
    { id: '1', date: '2026-10-30', weightKg: 76.2, source: 'manual' }, // 33 days before Dec 2 -> excluded
    { id: '2', date: '2026-11-03', weightKg: 75.5, source: 'manual' }, // 29 days before Dec 2 -> included
    { id: '3', date: '2026-12-02', weightKg: 73.8, source: 'manual' }, // reference day -> included
    { id: '4', date: '2026-11-18', weightKg: 74.6, source: 'manual' }, // mid-window -> sorted second
  ];

  const points = filterLast30Days(readings, 'weight', '2026-12-02');
  assert.equal(points.length, 3);
  assert.deepEqual(
    points.map((p) => p.date),
    ['2026-11-03', '2026-11-18', '2026-12-02']
  );
});

test('summarizeVitalTrend computes 30-day deltas and blood pressure clinical categories accurately', () => {
  const bpReadings: VitalReading[] = [
    { id: 'bp1', date: '2026-11-10', systolic: 136, diastolic: 86, source: 'manual' },
    { id: 'bp2', date: '2026-12-01', systolic: 118, diastolic: 76, source: 'manual' },
  ];
  const bpPoints = filterLast30Days(bpReadings, 'blood_pressure', '2026-12-02');
  const bpSummary = summarizeVitalTrend(bpPoints, 'blood_pressure');

  assert.equal(bpSummary.latestDisplay, '118/76 mmHg');
  assert.equal(bpSummary.deltaDisplay, '-18 mmHg sys (30d)');
  assert.equal(bpSummary.deltaDirection, 'down');
  assert.equal(bpSummary.statusTone, 'emerald');
});

test('validateVitalInput rejects invalid BP where diastolic >= systolic and out-of-bounds weights', () => {
  const badBp = validateVitalInput('blood_pressure', {
    date: '2026-12-01',
    systolic: '80',
    diastolic: '90',
  });
  assert.equal(badBp.valid, false);

  const badWeight = validateVitalInput('weight', {
    date: '2026-12-01',
    weightKg: '5',
  });
  assert.equal(badWeight.valid, false);

  const okWeight = validateVitalInput('weight', {
    date: '2026-12-01',
    weightKg: '72.45',
  });
  assert.equal(okWeight.valid, true);
  if (okWeight.valid) {
    assert.equal(okWeight.reading.weightKg, 72.5);
  }
});

test('extractVitalsFromReports extracts genuine BP and Weight values from lab report parameters', () => {
  const mockReports: any[] = [
    {
      id: 'rep-1',
      file_name: 'Annual_Checkup.pdf',
      report_date: '2026-11-25',
      parameters: [
        { test_name: 'Blood Pressure', raw_value: '124/80', unit: 'mmHg' },
        { test_name: 'Body Weight', raw_value: '74.2', numeric_value: 74.2, unit: 'kg' },
      ],
    },
  ];
  const extracted = extractVitalsFromReports(mockReports);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].systolic, 124);
  assert.equal(extracted[0].diastolic, 80);
  assert.equal(extracted[0].weightKg, 74.2);
});
