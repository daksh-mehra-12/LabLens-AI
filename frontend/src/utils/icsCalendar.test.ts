import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeIcsText,
  formatIcsUtcDate,
  foldIcsLine,
  inferFollowUpOffsetDays,
  buildVisitReadyCalendarEvents,
  generateIcsContent,
} from './icsCalendar';
import { Report, VisitReadyData } from '../types';

const sampleReport: Report = {
  id: 'rep-abc-123',
  owner_id: 'user-1',
  file_name: 'Metabolic_Panel_2026.pdf',
  status: 'verified',
  report_date: '2026-03-10',
  lab_name: 'Apex Diagnostics',
  panel_category: 'Metabolic & Lipid Panel',
  created_at: '2026-03-10T10:00:00Z',
  parameters: [
    {
      id: 'p1',
      report_id: 'rep-abc-123',
      test_name: 'HbA1c',
      numeric_value: 6.2,
      unit: '%',
      reference_range_raw: '4.0 - 5.6',
      verification_status: 'user_verified',
      classification_status: 'Above Range',
    },
    {
      id: 'p2',
      report_id: 'rep-abc-123',
      test_name: 'Hemoglobin',
      numeric_value: 14.1,
      unit: 'g/dL',
      reference_range_raw: '12.0 - 15.5',
      verification_status: 'user_verified',
      classification_status: 'In Range',
    },
  ],
};

const sampleVisitReady: VisitReadyData = {
  report_id: 'rep-abc-123',
  language: 'en',
  report_summary: 'HbA1c is mildly elevated; discuss repeat testing in 3 weeks.',
  abnormal_parameters: [
    {
      test_name: 'HbA1c',
      value: '6.2',
      unit: '%',
      reference_range: '4.0 - 5.6',
      status: 'Above Range',
    },
  ],
  key_discussion_points: ['Review HbA1c trend; check fasting glucose'],
  suggested_questions: [
    {
      category: 'Follow-up',
      question_text: 'Should we schedule a repeat HbA1c test in 3 months?',
      rationale: 'Track glycemic trend after dietary adjustments.',
      context_trigger: 'Above Range',
    },
  ],
  clinical_disclaimer: 'Educational only.',
};

test('escapeIcsText escapes commas, semicolons, backslashes, and newlines', () => {
  const escaped = escapeIcsText('Line 1; item, path\\foo\nLine 2');
  assert.equal(escaped, 'Line 1\\; item\\, path\\\\foo\\nLine 2');
});

test('formatIcsUtcDate formats UTC date to RFC 5545 format', () => {
  const d = new Date(Date.UTC(2026, 2, 15, 10, 30, 0));
  assert.equal(formatIcsUtcDate(d), '20260315T103000Z');
});

test('foldIcsLine folds lines exceeding 75 characters with CRLF + space', () => {
  const longLine = 'DESCRIPTION:' + 'A'.repeat(120);
  const folded = foldIcsLine(longLine);
  const parts = folded.split('\r\n');
  assert.equal(parts[0].length, 75);
  assert.ok(parts[1].startsWith(' '));
});

test('inferFollowUpOffsetDays parses timeframe mentions and abnormal counts', () => {
  assert.equal(inferFollowUpOffsetDays(sampleVisitReady, sampleReport), 21);
  assert.equal(inferFollowUpOffsetDays(null, sampleReport), 7);
});

test('buildVisitReadyCalendarEvents creates consultation and retest events with valid ICS output', () => {
  const fixedNow = new Date(Date.UTC(2026, 2, 10, 12, 0, 0));
  const events = buildVisitReadyCalendarEvents(sampleReport, sampleVisitReady, fixedNow);
  assert.equal(events.length, 2);
  assert.match(events[0].summary, /Follow-Up Consultation/);
  assert.match(events[0].description, /HbA1c/);
  assert.match(events[1].summary, /Follow-Up Lab Retest/);

  const ics = generateIcsContent(events, fixedNow);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('BEGIN:VALARM\r\n'));
  assert.ok(ics.includes('DTSTART:20260331T100000Z'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});
