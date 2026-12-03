export type PreferredLanguage = 'en' | 'hi' | 'hinglish';
export type AlertDirection = 'above' | 'below';
export type AlertStatus = 'active' | 'acknowledged';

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
  const safeLabel = (input.label.trim() || `${input.reportDateA || 'Report A'} vs ${input.reportDateB || 'Report B'}`).slice(0, 160);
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
