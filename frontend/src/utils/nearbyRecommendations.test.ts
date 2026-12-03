import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveHealthCareContext,
  rankFacilitiesForContext,
} from './nearbyRecommendations';
import { NearbyFacility, Report } from '../types';

function makeReport(overrides: Partial<Report> = {}): Report {
  return {
    id: 'rep-1',
    owner_id: 'user-1',
    file_name: 'Comprehensive_FollowUp_Panel_Feb2026.pdf',
    file_hash_sha256: 'abc123',
    privacy_mode: 'PRIVATE_HISTORY',
    status: 'VERIFIED',
    report_date: '2026-03-01',
    lab_name: 'Metropolis Healthcare Ltd',
    created_at: '2026-03-01T10:00:00Z',
    parameters: [
      {
        id: 'p1',
        report_id: 'rep-1',
        test_name: 'HbA1c',
        canonical_code: 'HBA1C',
        section_panel: 'Blood Glucose & Diabetes',
        raw_text: 'HbA1c 5.8 % 4.0 - 5.6',
        numeric_value: 5.8,
        unit: '%',
        reference_range_raw: '4.0 - 5.6',
        verification_status: 'user_verified',
        classification_status: 'Above Range',
        ocr_confidence: 0.99,
      },
      {
        id: 'p2',
        report_id: 'rep-1',
        test_name: 'Fasting Blood Glucose',
        canonical_code: 'GLUCOSE_FASTING',
        section_panel: 'Blood Glucose & Diabetes',
        raw_text: 'Fasting Blood Glucose 108 mg/dL 70 - 99',
        numeric_value: 108,
        unit: 'mg/dL',
        reference_range_raw: '70 - 99',
        verification_status: 'user_verified',
        classification_status: 'Above Range',
        ocr_confidence: 0.99,
      },
      {
        id: 'p3',
        report_id: 'rep-1',
        test_name: 'LDL Cholesterol',
        canonical_code: 'LDL',
        section_panel: 'Lipid Profile',
        raw_text: 'LDL Cholesterol 118 mg/dL < 100',
        numeric_value: 118,
        unit: 'mg/dL',
        reference_range_raw: '< 100',
        verification_status: 'user_verified',
        classification_status: 'Above Range',
        ocr_confidence: 0.99,
      },
      {
        id: 'p4',
        report_id: 'rep-1',
        test_name: 'Hemoglobin',
        canonical_code: 'HGB',
        section_panel: 'CBC',
        raw_text: 'Hemoglobin 13.8 g/dL 12.0 - 15.5',
        numeric_value: 13.8,
        unit: 'g/dL',
        reference_range_raw: '12.0 - 15.5',
        verification_status: 'user_verified',
        classification_status: 'In Range',
        ocr_confidence: 0.99,
      },
    ],
    ...overrides,
  };
}

test('deriveHealthCareContext prioritizes Endocrinologist and Cardiologist for elevated glycemic and lipid markers', () => {
  const report = makeReport();
  const ctx = deriveHealthCareContext([report]);

  assert.equal(ctx.hasFlaggedMarkers, true);
  assert.equal(ctx.recommendedSpecialtyId, 'endocrinologist');
  assert.equal(ctx.flaggedParameters.length, 3);
  assert.equal(ctx.recommendations[0].specialtyId, 'endocrinologist');
  assert.equal(ctx.recommendations[0].priority, 'primary');
  assert.ok(ctx.recommendations.some((r) => r.specialtyId === 'cardiologist'));
  assert.ok(ctx.recommendations.some((r) => r.specialtyId === 'general_physician'));
});

test('deriveHealthCareContext falls back to routine General Physician when all parameters are in range', () => {
  const healthyReport = makeReport({
    parameters: [
      {
        id: 'p1',
        report_id: 'rep-1',
        test_name: 'Hemoglobin',
        raw_text: 'Hemoglobin 14.0 g/dL',
        numeric_value: 14.0,
        unit: 'g/dL',
        verification_status: 'user_verified',
        classification_status: 'In Range',
      },
    ],
  });

  const ctx = deriveHealthCareContext([healthyReport]);
  assert.equal(ctx.hasFlaggedMarkers, false);
  assert.equal(ctx.recommendedSpecialtyId, 'general_physician');
  assert.equal(ctx.recommendations[0].priority, 'routine');
});

test('deriveHealthCareContext handles empty reports gracefully', () => {
  const ctx = deriveHealthCareContext([]);
  assert.equal(ctx.hasFlaggedMarkers, false);
  assert.equal(ctx.recommendedSpecialtyId, 'all');
  assert.equal(ctx.sourceReportName, null);
});

test('rankFacilitiesForContext surfaces specialty-matched hospitals ahead of generic clinics', () => {
  const ctx = deriveHealthCareContext([makeReport()]);
  const facilities: NearbyFacility[] = [
    {
      id: 'clinic-generic',
      name: 'Neighborhood Dental & Walk-In',
      facility_type: 'Clinic',
      specialties: ['Dental'],
      address: 'Main St',
      distance_km: 1.2,
      lat: 12.93,
      lon: 77.62,
      phone: '+91-80-11111111',
      directions_url: 'https://maps.google.com',
      open_hours: '9 AM - 6 PM',
      verified_source: 'OpenStreetMap',
    },
    {
      id: 'st-johns',
      name: "St. John's Medical College Hospital",
      facility_type: 'Multi-Specialty Teaching Hospital',
      specialties: ['General Physician', 'Endocrinologist', 'Cardiologist'],
      address: 'Koramangala, Bengaluru',
      distance_km: 1.9,
      lat: 12.9298,
      lon: 77.6203,
      phone: '+91-80-22065000',
      directions_url: 'https://maps.google.com',
      open_hours: '24 Hours',
      verified_source: 'OpenStreetMap & Official Hospital Registry',
    },
  ];

  const ranked = rankFacilitiesForContext(facilities, ctx, 'all');
  assert.equal(ranked[0].id, 'st-johns');
  assert.equal(ranked[0].matchBadge, 'Top Context Match');
  assert.ok(ranked[0].matchedDepartments.includes('Endocrinologist'));
  assert.ok(ranked[0].matchedDepartments.includes('Cardiologist'));
  assert.equal(ranked[1].matchBadge, 'Nearby Care');
});
