export type PreferredLanguage = 'en' | 'hi' | 'hinglish';
export type AlertDirection = 'above' | 'below';
export type AlertStatus = 'active' | 'acknowledged';
export type VitalMetricType = 'weight' | 'blood_pressure';
export type ReminderCategoryType =
  | 'follow_up_test'
  | 'medication_refill'
  | 'routine_checkup'
  | 'fasting_prep'
  | 'doctor_appointment';

const VALID_REMINDER_TYPES = new Set<ReminderCategoryType>([
  'follow_up_test',
  'medication_refill',
  'routine_checkup',
  'fasting_prep',
  'doctor_appointment',
]);

export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function sanitizeFirestoreDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  return (cleaned || 'doc').slice(0, 110);
}

export function normalizeAlertDirection(direction: string): AlertDirection {
  return direction === 'below' || direction === 'below_normal' ? 'below' : 'above';
}

export function normalizePreferredLanguage(lang?: string): PreferredLanguage {
  if (lang === 'hi' || lang === 'hinglish') return lang;
  return 'en';
}

export function normalizeReminderType(type?: string): ReminderCategoryType {
  if (type && VALID_REMINDER_TYPES.has(type as ReminderCategoryType)) {
    return type as ReminderCategoryType;
  }
  return 'follow_up_test';
}

export function normalizeIsoDate(dateStr?: string): string {
  const trimmed = (dateStr || '').trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return new Date().toISOString().slice(0, 10);
}

export interface UserProfileCreateInput {
  uid: string;
  email: string | null | undefined;
  displayName: string | null | undefined;
  preferredLanguage?: string;
}

export function buildUserProfileCreatePayload<T>(
  input: UserProfileCreateInput,
  timestamp: T
) {
  const email = normalizeAuthEmail(input.email || 'patient@lablens.app').slice(0, 254);
  const displayName = (input.displayName?.trim() || email.split('@')[0] || 'Patient').slice(0, 120);
  return {
    uid: input.uid.slice(0, 128),
    email: email.length >= 3 ? email : 'patient@lablens.app',
    displayName: displayName.length >= 1 ? displayName : 'Patient',
    preferredLanguage: normalizePreferredLanguage(input.preferredLanguage),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildUserProfileUpdatePayload<T>(
  displayName: string | null | undefined,
  email: string | null | undefined,
  timestamp: T,
  preferredLanguage?: string
) {
  const safeName = (
    displayName?.trim() ||
    normalizeAuthEmail(email || '').split('@')[0] ||
    'Patient'
  ).slice(0, 120);
  const payload: {
    displayName: string;
    updatedAt: T;
    preferredLanguage?: PreferredLanguage;
  } = {
    displayName: safeName.length >= 1 ? safeName : 'Patient',
    updatedAt: timestamp,
  };
  if (preferredLanguage) {
    payload.preferredLanguage = normalizePreferredLanguage(preferredLanguage);
  }
  return payload;
}

export interface VitalReadingCreateInput {
  userId: string;
  metric: VitalMetricType;
  date: string;
  weightKg?: number;
  systolic?: number;
  diastolic?: number;
  note?: string;
}

export function buildVitalReadingCreatePayload<T>(
  input: VitalReadingCreateInput,
  timestamp: T
) {
  const clamp = (val: number | undefined, max: number) => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
    return Math.min(val, max);
  };
  return {
    userId: input.userId.slice(0, 128),
    metric: (input.metric === 'weight' ? 'weight' : 'blood_pressure') as VitalMetricType,
    date: normalizeIsoDate(input.date),
    weightKg: input.metric === 'weight' ? clamp(input.weightKg, 500) : 0,
    systolic: input.metric === 'blood_pressure' ? clamp(input.systolic, 350) : 0,
    diastolic: input.metric === 'blood_pressure' ? clamp(input.diastolic, 250) : 0,
    note: (input.note || '').trim().slice(0, 120),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export interface CloudReportParameterSnapshot {
  id: string;
  test_name: string;
  canonical_code: string;
  panel: string;
  raw_value: string;
  numeric_value: number | null;
  unit: string;
  reference_low: number | null;
  reference_high: number | null;
  status_label: string;
  is_verified: boolean;
}

export interface CloudReportCreateInput {
  userId: string;
  reportId: string;
  fileName: string;
  labName?: string;
  reportDate?: string;
  summaryText?: string;
  parameters: CloudReportParameterSnapshot[];
}

function sanitizeReportParameters(
  params: CloudReportParameterSnapshot[]
): CloudReportParameterSnapshot[] {
  return (Array.isArray(params) ? params : []).slice(0, 100).map((p, idx) => ({
    id: String(p.id || `p_${idx}`).slice(0, 80),
    test_name: String(p.test_name || 'Parameter').slice(0, 120),
    canonical_code: String(p.canonical_code || '').slice(0, 80),
    panel: String(p.panel || 'General').slice(0, 80),
    raw_value: String(p.raw_value ?? '').slice(0, 40),
    numeric_value: typeof p.numeric_value === 'number' && Number.isFinite(p.numeric_value) ? p.numeric_value : null,
    unit: String(p.unit || '').slice(0, 40),
    reference_low: typeof p.reference_low === 'number' && Number.isFinite(p.reference_low) ? p.reference_low : null,
    reference_high: typeof p.reference_high === 'number' && Number.isFinite(p.reference_high) ? p.reference_high : null,
    status_label: String(p.status_label || 'In Range').slice(0, 40),
    is_verified: Boolean(p.is_verified),
  }));
}

export function buildCloudReportCreatePayload<T>(
  input: CloudReportCreateInput,
  timestamp: T
) {
  const safeParams = sanitizeReportParameters(input.parameters);
  const abnormalCount = safeParams.filter(
    (p) => p.status_label === 'Above Range' || p.status_label === 'Below Range'
  ).length;
  return {
    userId: input.userId.slice(0, 128),
    reportId: (input.reportId.trim() || 'report').slice(0, 128),
    fileName: (input.fileName.trim() || 'Lab_Report.pdf').slice(0, 200),
    labName: (input.labName || '').trim().slice(0, 160),
    reportDate: (input.reportDate || '').trim().slice(0, 40),
    totalParams: safeParams.length,
    abnormalCount,
    summaryText: (input.summaryText || '').trim().slice(0, 1000),
    parameters: safeParams,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildCloudReportUpdatePayload<T>(
  input: Omit<CloudReportCreateInput, 'userId' | 'reportId' | 'fileName'>,
  timestamp: T
) {
  const safeParams = sanitizeReportParameters(input.parameters);
  const abnormalCount = safeParams.filter(
    (p) => p.status_label === 'Above Range' || p.status_label === 'Below Range'
  ).length;
  return {
    labName: (input.labName || '').trim().slice(0, 160),
    reportDate: (input.reportDate || '').trim().slice(0, 40),
    totalParams: safeParams.length,
    abnormalCount,
    summaryText: (input.summaryText || '').trim().slice(0, 1000),
    parameters: safeParams,
    updatedAt: timestamp,
  };
}

export interface HealthReminderCreateInput {
  userId: string;
  title: string;
  reminderType?: string;
  dueDate: string;
  notes?: string;
  isCompleted?: boolean;
}

export function buildHealthReminderCreatePayload<T>(
  input: HealthReminderCreateInput,
  timestamp: T
) {
  return {
    userId: input.userId.slice(0, 128),
    title: (input.title.trim() || 'Health Reminder').slice(0, 160),
    reminderType: normalizeReminderType(input.reminderType),
    dueDate: (input.dueDate.trim() || normalizeIsoDate()).slice(0, 40),
    notes: (input.notes || '').trim().slice(0, 300),
    isCompleted: Boolean(input.isCompleted),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildHealthReminderTogglePayload<T>(isCompleted: boolean, timestamp: T) {
  return {
    isCompleted: Boolean(isCompleted),
    updatedAt: timestamp,
  };
}

export interface BaselineAlertCreateInput {
  userId: string;
  markerCode: string;
  markerName: string;
  reportId: string;
  latestValue: number;
  baselineValue: number;
  unit?: string;
  direction: 'above' | 'below' | 'above_normal' | 'below_normal';
  status?: AlertStatus;
}

export function buildBaselineAlertCreatePayload<T>(
  input: BaselineAlertCreateInput,
  timestamp: T
) {
  return {
    userId: input.userId.slice(0, 128),
    markerCode: (input.markerCode.trim() || 'UNKNOWN_MARKER').slice(0, 80),
    markerName: (input.markerName.trim() || 'Lab Parameter').slice(0, 120),
    reportId: (input.reportId.trim() || 'report').slice(0, 128),
    latestValue: Number.isFinite(input.latestValue) ? input.latestValue : 0,
    baselineValue: Number.isFinite(input.baselineValue) ? input.baselineValue : 0,
    unit: (input.unit || '').trim().slice(0, 40),
    direction: normalizeAlertDirection(input.direction),
    status: (input.status === 'active' ? 'active' : 'acknowledged') as AlertStatus,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildBaselineAlertAckUpdatePayload<T>(timestamp: T) {
  return {
    status: 'acknowledged' as const,
    updatedAt: timestamp,
  };
}

export interface SavedComparisonCreateInput {
  userId: string;
  reportIdA: string;
  reportIdB: string;
  label: string;
  reportDateA?: string;
  reportDateB?: string;
  notes?: string;
}

export function buildSavedComparisonCreatePayload<T>(
  input: SavedComparisonCreateInput,
  timestamp: T
) {
  const safeLabel = (
    input.label.trim() ||
    `${input.reportDateA || 'Report A'} vs ${input.reportDateB || 'Report B'}`
  ).slice(0, 160);
  return {
    userId: input.userId.slice(0, 128),
    reportIdA: (input.reportIdA.trim() || 'report_a').slice(0, 128),
    reportIdB: (input.reportIdB.trim() || 'report_b').slice(0, 128),
    label: safeLabel.length >= 1 ? safeLabel : 'Saved Report Comparison',
    reportDateA: (input.reportDateA || '').trim().slice(0, 40),
    reportDateB: (input.reportDateB || '').trim().slice(0, 40),
    notes: (input.notes || '').trim().slice(0, 500),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildSavedComparisonUpdatePayload<T>(
  label: string,
  notes: string | undefined,
  timestamp: T
) {
  const safeLabel = (label.trim() || 'Saved Report Comparison').slice(0, 160);
  return {
    label: safeLabel,
    notes: (notes || '').trim().slice(0, 500),
    updatedAt: timestamp,
  };
}
