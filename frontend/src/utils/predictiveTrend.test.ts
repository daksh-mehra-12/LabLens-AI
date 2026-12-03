import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMovingAverageSeries,
  computePredictiveTrend,
  parseIsoDateMs,
} from './predictiveTrend.ts';

test('computeMovingAverageSeries calculates trailing 3-point SMA with progressive prefix', () => {
  const sma = computeMovingAverageSeries(
    [
      { report_date: '2025-01-01', value: 100 },
      { report_date: '2025-04-01', value: 110 },
      { report_date: '2025-07-01', value: 120 },
      { report_date: '2025-10-01', value: 130 },
    ],
    3
  );
  assert.deepEqual(sma, [100, 105, 110, 120]);
});

test('computePredictiveTrend identifies rising long-term shift and flags projected upper bound breach', () => {
  const res = computePredictiveTrend(
    [
      { report_date: '2025-01-01', value: 5.5, unit: '%', range_low: 4.0, range_high: 5.6 },
      { report_date: '2025-04-01', value: 5.9, unit: '%', range_low: 4.0, range_high: 5.6 },
      { report_date: '2025-07-01', value: 6.3, unit: '%', range_low: 4.0, range_high: 5.6 },
    ],
    { windowSize: 3 }
  );

  assert.equal(res.hasEnoughPoints, true);
  assert.equal(res.shiftDirection, 'rising');
  assert.equal(res.latestMovingAverage, 5.9);
  assert.ok(res.slopePer30Days !== null && res.slopePer30Days > 0);
  assert.ok(res.projectedValue !== null && res.projectedValue > 6.1);
  assert.equal(res.projectedStatus, 'Above Range');
  assert.equal(res.projectedDate, '2025-09-30');
});

test('computePredictiveTrend identifies falling shift and checks custom alert bounds', () => {
  const res = computePredictiveTrend(
    [
      { report_date: '2025-11-15', value: 142, unit: 'mg/dL', range_low: 0, range_high: 100 },
      { report_date: '2026-03-01', value: 118, unit: 'mg/dL', range_low: 0, range_high: 100 },
    ],
    { windowSize: 3, customAlertMax: 100 }
  );

  assert.equal(res.hasEnoughPoints, true);
  assert.equal(res.effectiveWindow, 2);
  assert.equal(res.shiftDirection, 'falling');
  assert.equal(res.latestMovingAverage, 130);
  assert.ok(res.slopePer30Days !== null && res.slopePer30Days < 0);
  assert.equal(res.projectedStatus, 'Above Custom Alert');
});

test('computePredictiveTrend handles single reading safely without projection', () => {
  const res = computePredictiveTrend(
    [{ report_date: '2026-03-01', value: 13.8, unit: 'g/dL', range_low: 12, range_high: 16 }],
    { windowSize: 3 }
  );
  assert.equal(res.hasEnoughPoints, false);
  assert.equal(res.shiftDirection, 'insufficient_data');
  assert.equal(res.projectedValue, null);
  assert.deepEqual(res.movingAverage, [13.8]);
});

test('parseIsoDateMs parses YYYY-MM-DD cleanly and returns null on invalid input', () => {
  assert.equal(parseIsoDateMs('2026-03-01'), Date.UTC(2026, 2, 1));
  assert.equal(parseIsoDateMs('not-a-date'), null);
});
