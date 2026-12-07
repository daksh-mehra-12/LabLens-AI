import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  Firestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  serverTimestamp,
  orderBy,
} from 'firebase/firestore';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)',
};
import {
  sanitizeFirestoreDocId,
  normalizePreferredLanguage,
  buildUserProfileCreatePayload,
  buildUserProfileUpdatePayload,
  buildVitalReadingCreatePayload,
  buildCloudReportCreatePayload,
  buildCloudReportUpdatePayload,
  buildHealthReminderCreatePayload,
  buildHealthReminderTogglePayload,
  buildBaselineAlertCreatePayload,
  buildBaselineAlertAckUpdatePayload,
  buildSavedComparisonCreatePayload,
  buildSavedComparisonUpdatePayload,
  AlertDirection,
  AlertStatus,
  VitalMetricType,
  CloudReportParameterSnapshot,
  ReminderCategoryType,
} from '../utils/firebasePayloads';
import { Report, HealthReminder } from '../types';
import { VitalReading } from '../utils/healthVitals';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

function createFirestoreDb(): Firestore {
  if (typeof window === 'undefined') {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreDb();
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

const ALLOWED_USER_PROFILE_KEYS = new Set([
  'uid',
  'email',
  'displayName',
  'preferredLanguage',
  'createdAt',
  'updatedAt',
]);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export function formatFirebaseAuthError(err: unknown): string | null {
  const code = getFirebaseErrorCode(err);
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return null;
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups for this site and try Continue with Google again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is not yet authorized in Firebase Authentication. You can sign in using your email and password below.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google Sign-In. Please check your connection and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts right now. Please wait a moment and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in method is not enabled in your Firebase project yet. Please use Continue with Google or your registered email and password.';
  }
  const msg = err instanceof Error ? err.message : 'Google sign-in failed. Please try again.';
  if (msg.includes('popup-closed-by-user')) return null;
  return msg;
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline') &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export function subscribeFirebaseAuth(cb: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(auth, googleProvider);
  const user = cred.user;
  // Non-blocking profile sync so Firestore hiccups never block Google sign-in
  void upsertUserProfile(user).catch(() => {});
  return user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function upsertUserProfile(user: FirebaseUser): Promise<void> {
  if (!user.emailVerified) return;

  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = buildUserProfileCreatePayload(
        {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          preferredLanguage: 'en',
        },
        serverTimestamp()
      );
      await setDoc(ref, payload);
      return;
    }

    const existing = snap.data() as Record<string, unknown> | undefined;
    const existingKeys = existing ? Object.keys(existing) : [];
    const hasLegacyOrInvalidSchema =
      existingKeys.length !== ALLOWED_USER_PROFILE_KEYS.size ||
      existingKeys.some((k) => !ALLOWED_USER_PROFILE_KEYS.has(k));

    if (hasLegacyOrInvalidSchema) {
      const lang =
        existing?.preferredLanguage === 'hi' || existing?.preferredLanguage === 'hinglish'
          ? existing.preferredLanguage
          : 'en';
      await deleteDoc(ref);
      const freshPayload = buildUserProfileCreatePayload(
        {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          preferredLanguage: lang,
        },
        serverTimestamp()
      );
      await setDoc(ref, freshPayload);
      return;
    }

    const updatePayload = buildUserProfileUpdatePayload(
      user.displayName,
      user.email,
      serverTimestamp()
    );
    if (existing?.displayName === updatePayload.displayName) {
      return;
    }
    await updateDoc(ref, updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserPreferredLanguageInCloud(
  userId: string,
  lang: string
): Promise<void> {
  const current = auth.currentUser;
  if (!current?.emailVerified || current.uid !== userId) return;
  const path = `users/${userId}`;
  try {
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await upsertUserProfile(current);
    }
    await updateDoc(ref, {
      preferredLanguage: normalizePreferredLanguage(lang),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================
// 1. Vital Readings (30-Day Health Trend Sparkline in Firestore)
// ============================================================
export interface CloudVitalReadingDoc {
  id: string;
  userId: string;
  metric: VitalMetricType;
  date: string;
  weightKg: number;
  systolic: number;
  diastolic: number;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function listVitalReadingsFromCloud(userId: string): Promise<VitalReading[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  const path = 'vitalReadings';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Omit<CloudVitalReadingDoc, 'id'>;
      return {
        id: d.id,
        date: data.date,
        weightKg: data.metric === 'weight' ? data.weightKg : undefined,
        systolic: data.metric === 'blood_pressure' ? data.systolic : undefined,
        diastolic: data.metric === 'blood_pressure' ? data.diastolic : undefined,
        note: data.note || undefined,
        source: 'manual' as const,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveVitalReadingInCloud(
  userId: string,
  reading: VitalReading
): Promise<string> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return reading.id;
  const safeId = sanitizeFirestoreDocId(`${userId}_${reading.id}`);
  const path = `vitalReadings/${safeId}`;
  const inferredMetric: 'weight' | 'blood_pressure' =
    typeof reading.weightKg === 'number' ? 'weight' : 'blood_pressure';
  try {
    const ref = doc(db, 'vitalReadings', safeId);
    const payload = buildVitalReadingCreatePayload(
      {
        userId,
        metric: inferredMetric,
        date: reading.date,
        weightKg: reading.weightKg,
        systolic: reading.systolic,
        diastolic: reading.diastolic,
        note: reading.note,
      },
      serverTimestamp()
    );
    await setDoc(ref, payload);
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteVitalReadingInCloud(
  userId: string,
  readingId: string
): Promise<void> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return;
  const docId = readingId.startsWith(`${userId}_`)
    ? sanitizeFirestoreDocId(readingId)
    : sanitizeFirestoreDocId(`${userId}_${readingId}`);
  const path = `vitalReadings/${docId}`;
  try {
    await deleteDoc(doc(db, 'vitalReadings', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================
// 2. Cloud Reports Archive (Decoded Lab Reports in Firestore)
// ============================================================
export interface CloudReportDoc {
  id: string;
  userId: string;
  reportId: string;
  fileName: string;
  labName: string;
  reportDate: string;
  totalParams: number;
  abnormalCount: number;
  summaryText: string;
  parameters: CloudReportParameterSnapshot[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

function normalizeClassificationStatus(
  raw: string
): 'In Range' | 'Below Range' | 'Above Range' | 'Needs Verification' | 'Unable to Classify' {
  if (
    raw === 'In Range' ||
    raw === 'Below Range' ||
    raw === 'Above Range' ||
    raw === 'Needs Verification' ||
    raw === 'Unable to Classify'
  ) {
    return raw;
  }
  const lower = raw.toLowerCase();
  if (lower.includes('high') || lower.includes('above')) return 'Above Range';
  if (lower.includes('low') || lower.includes('below')) return 'Below Range';
  if (lower.includes('normal') || lower.includes('range')) return 'In Range';
  return 'Needs Verification';
}

export function cloudReportDocToAppReport(docData: CloudReportDoc): Report {
  return {
    id: docData.reportId,
    owner_id: docData.userId,
    file_name: docData.fileName,
    mime_type: docData.fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png',
    status: 'completed',
    lab_name: docData.labName || undefined,
    report_date: docData.reportDate || undefined,
    created_at: docData.reportDate || new Date().toISOString(),
    privacy_mode: 'private_history',
    extracted_text_preview: docData.summaryText || 'Synced from Firebase Cloud Archive.',
    parameters: (docData.parameters || []).map((p) => ({
      id: p.id,
      report_id: docData.reportId,
      test_name: p.test_name,
      canonical_code: p.canonical_code || p.test_name.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
      section_panel: p.panel || 'General',
      raw_value: p.raw_value,
      numeric_value: p.numeric_value ?? undefined,
      unit: p.unit,
      range_low: p.reference_low ?? undefined,
      range_high: p.reference_high ?? undefined,
      confidence_score: 0.95,
      verification_status: p.is_verified ? 'user_verified' : 'auto_extracted',
      classification_status: normalizeClassificationStatus(p.status_label || 'In Range'),
    })),
  };
}

export async function listCloudReports(userId: string): Promise<Report[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  const path = 'cloudReports';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      cloudReportDocToAppReport({ id: d.id, ...(d.data() as Omit<CloudReportDoc, 'id'>) })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCloudReportInCloud(
  userId: string,
  report: Report
): Promise<string> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return report.id;
  const safeId = sanitizeFirestoreDocId(`${userId}_${report.id}`);
  const path = `cloudReports/${safeId}`;
  const params: CloudReportParameterSnapshot[] = (report.parameters || []).map((p) => ({
    id: p.id,
    test_name: p.test_name,
    canonical_code: p.canonical_code || '',
    panel: p.section_panel || 'General',
    raw_value: p.raw_value || (typeof p.numeric_value === 'number' ? String(p.numeric_value) : ''),
    numeric_value: typeof p.numeric_value === 'number' ? p.numeric_value : null,
    unit: p.unit || '',
    reference_low: typeof p.range_low === 'number' ? p.range_low : null,
    reference_high: typeof p.range_high === 'number' ? p.range_high : null,
    status_label: p.classification_status || 'In Range',
    is_verified:
      p.verification_status === 'user_verified' ||
      p.verification_status === 'auto_verified' ||
      p.verification_status === 'user_corrected',
  }));

  try {
    const ref = doc(db, 'cloudReports', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = buildCloudReportCreatePayload(
        {
          userId,
          reportId: report.id,
          fileName: report.file_name,
          labName: report.lab_name,
          reportDate: report.report_date || report.created_at?.slice(0, 10),
          summaryText: report.extracted_text_preview,
          parameters: params,
        },
        serverTimestamp()
      );
      await setDoc(ref, payload);
    } else {
      const updatePayload = buildCloudReportUpdatePayload(
        {
          labName: report.lab_name,
          reportDate: report.report_date || report.created_at?.slice(0, 10),
          summaryText: report.extracted_text_preview,
          parameters: params,
        },
        serverTimestamp()
      );
      await updateDoc(ref, updatePayload);
    }
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCloudReportInCloud(
  userId: string,
  reportId: string
): Promise<void> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return;
  const safeId = sanitizeFirestoreDocId(`${userId}_${reportId}`);
  const path = `cloudReports/${safeId}`;
  try {
    await deleteDoc(doc(db, 'cloudReports', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================
// 3. Health Reminders (Patient Reminders in Firestore)
// ============================================================
export interface CloudHealthReminderDoc {
  id: string;
  userId: string;
  title: string;
  reminderType: ReminderCategoryType;
  dueDate: string;
  notes: string;
  isCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function listHealthRemindersFromCloud(userId: string): Promise<HealthReminder[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  const path = 'healthReminders';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Omit<CloudHealthReminderDoc, 'id'>;
      return {
        id: d.id,
        user_id: data.userId,
        title: data.title,
        reminder_type: data.reminderType,
        due_date: data.dueDate,
        notes: data.notes || undefined,
        is_completed: Boolean(data.isCompleted),
        created_at: data.dueDate,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveHealthReminderInCloud(
  userId: string,
  reminder: HealthReminder
): Promise<string> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return reminder.id;
  const safeId = reminder.id.startsWith(`${userId}_`)
    ? sanitizeFirestoreDocId(reminder.id)
    : sanitizeFirestoreDocId(`${userId}_${reminder.id}`);
  const path = `healthReminders/${safeId}`;
  try {
    const ref = doc(db, 'healthReminders', safeId);
    const payload = buildHealthReminderCreatePayload(
      {
        userId,
        title: reminder.title,
        reminderType: reminder.reminder_type,
        dueDate: reminder.due_date,
        notes: reminder.notes ?? undefined,
        isCompleted: reminder.is_completed,
      },
      serverTimestamp()
    );
    await setDoc(ref, payload);
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function toggleHealthReminderInCloud(
  userId: string,
  reminderId: string,
  isCompleted: boolean
): Promise<void> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return;
  const safeId = reminderId.startsWith(`${userId}_`)
    ? sanitizeFirestoreDocId(reminderId)
    : sanitizeFirestoreDocId(`${userId}_${reminderId}`);
  const path = `healthReminders/${safeId}`;
  try {
    await updateDoc(
      doc(db, 'healthReminders', safeId),
      buildHealthReminderTogglePayload(isCompleted, serverTimestamp())
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteHealthReminderInCloud(
  userId: string,
  reminderId: string
): Promise<void> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return;
  const safeId = reminderId.startsWith(`${userId}_`)
    ? sanitizeFirestoreDocId(reminderId)
    : sanitizeFirestoreDocId(`${userId}_${reminderId}`);
  const path = `healthReminders/${safeId}`;
  try {
    await deleteDoc(doc(db, 'healthReminders', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================
// 4. Longitudinal Baseline Alert Acknowledgements
// ============================================================
export interface BaselineAlertAckRecord {
  id: string;
  userId: string;
  markerCode: string;
  markerName: string;
  reportId: string;
  latestValue: number;
  baselineValue: number;
  unit: string;
  direction: AlertDirection;
  status: AlertStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function listBaselineAlertAcks(userId: string): Promise<BaselineAlertAckRecord[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  const path = 'baselineAlerts';
  try {
    const q = query(collection(db, path), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BaselineAlertAckRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function acknowledgeBaselineAlertInCloud(
  userId: string,
  alert: {
    alertId: string;
    reportId: string;
    markerCode: string;
    markerName: string;
    latestValue: number;
    baselineValue: number;
    unit?: string;
    direction: 'above' | 'below' | 'above_normal' | 'below_normal';
  }
): Promise<void> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) return;

  const safeId = sanitizeFirestoreDocId(`${userId}_${alert.alertId}`);
  const path = `baselineAlerts/${safeId}`;
  try {
    const ref = doc(db, 'baselineAlerts', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = buildBaselineAlertCreatePayload(
        {
          userId,
          markerCode: alert.markerCode,
          markerName: alert.markerName,
          reportId: alert.reportId,
          latestValue: alert.latestValue,
          baselineValue: alert.baselineValue,
          unit: alert.unit,
          direction: alert.direction,
          status: 'acknowledged',
        },
        serverTimestamp()
      );
      await setDoc(ref, payload);
    } else {
      const existingStatus = (snap.data() as Partial<BaselineAlertAckRecord> | undefined)?.status;
      if (existingStatus === 'acknowledged') return;
      await updateDoc(ref, buildBaselineAlertAckUpdatePayload(serverTimestamp()));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ============================================================
// 5. Saved Split-Screen Report Comparisons
// ============================================================
export interface SavedComparisonRecord {
  id: string;
  userId: string;
  reportIdA: string;
  reportIdB: string;
  label: string;
  reportDateA: string;
  reportDateB: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function listSavedComparisons(userId: string): Promise<SavedComparisonRecord[]> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) return [];
  const path = 'savedComparisons';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SavedComparisonRecord, 'id'>) }));
  } catch {
    try {
      const qFallback = query(collection(db, path), where('userId', '==', userId), limit(50));
      const snap = await getDocs(qFallback);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SavedComparisonRecord, 'id'>) }));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
  }
}

export async function saveComparisonInCloud(
  userId: string,
  payload: Omit<SavedComparisonRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  if (!auth.currentUser?.emailVerified || auth.currentUser.uid !== userId) {
    throw new Error('Please sign in with Google to save cloud comparisons.');
  }

  const safeId = sanitizeFirestoreDocId(`${userId}_${payload.reportIdA}_${payload.reportIdB}`);
  const path = `savedComparisons/${safeId}`;
  try {
    const ref = doc(db, 'savedComparisons', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const docPayload = buildSavedComparisonCreatePayload(
        {
          userId,
          reportIdA: payload.reportIdA,
          reportIdB: payload.reportIdB,
          label: payload.label,
          reportDateA: payload.reportDateA,
          reportDateB: payload.reportDateB,
          notes: payload.notes,
        },
        serverTimestamp()
      );
      await setDoc(ref, docPayload);
    } else {
      const updatePayload = buildSavedComparisonUpdatePayload(
        payload.label,
        payload.notes,
        serverTimestamp()
      );
      await updateDoc(ref, updatePayload);
    }
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSavedComparisonInCloud(docId: string): Promise<void> {
  if (!auth.currentUser?.emailVerified) return;

  const path = `savedComparisons/${docId}`;
  try {
    await deleteDoc(doc(db, 'savedComparisons', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
