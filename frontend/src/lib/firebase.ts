import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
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
  getDocs,
  serverTimestamp,
  orderBy,
} from 'firebase/firestore';
import {
  normalizeAuthEmail,
  sanitizeFirestoreDocId,
  buildUserProfileCreatePayload,
  buildUserProfileUpdatePayload,
  buildBaselineAlertCreatePayload,
  buildBaselineAlertAckUpdatePayload,
  buildSavedComparisonCreatePayload,
  buildSavedComparisonUpdatePayload,
  AlertDirection,
  AlertStatus,
} from '../utils/firebasePayloads';

interface FirebaseAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const localConfigModules = import.meta.glob<{ default?: FirebaseAppletConfig }>(
  '../../../firebase-applet-config.json',
  { eager: true }
);
const localConfig: FirebaseAppletConfig =
  Object.values(localConfigModules)[0]?.default || {};

const envApiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
const firebaseConfig: FirebaseAppletConfig = envApiKey
  ? {
      apiKey: envApiKey,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
      appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
      firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '(default)',
    }
  : localConfig;

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('your-')
);

const app = isFirebaseConfigured
  ? getApps().length > 0
    ? getApps()[0]
    : initializeApp(firebaseConfig)
  : null;

const firebaseAuth: Auth | null = app ? getAuth(app) : null;
const firebaseDb: Firestore | null = app
  ? firebaseConfig.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app)
  : null;

export const auth: Auth = firebaseAuth ?? ({ currentUser: null } as unknown as Auth);
export const db: Firestore | null = firebaseDb;
const googleProvider = isFirebaseConfigured ? new GoogleAuthProvider() : null;

function createFirebaseNotConfiguredError(): Error & { code: string } {
  const err = new Error('Firebase authentication is not configured.') as Error & { code: string };
  err.code = 'auth/configuration-not-found';
  return err;
}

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

export function isFirebaseEmailPasswordDisabledError(err: unknown): boolean {
  const code = getFirebaseErrorCode(err);
  return code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found';
}

async function testConnection() {
  if (!firebaseDb) return;
  try {
    await getDocFromServer(doc(firebaseDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void testConnection();
}

export function subscribeFirebaseAuth(cb: (user: FirebaseUser | null) => void) {
  if (!firebaseAuth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(firebaseAuth, cb);
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  if (!firebaseAuth || !googleProvider) {
    throw createFirebaseNotConfiguredError();
  }
  const cred = await signInWithPopup(firebaseAuth, googleProvider);
  const user = cred.user;
  await upsertUserProfile(user);
  return user;
}

export async function registerWithEmailPassword(
  email: string,
  password: string,
  displayName: string
): Promise<FirebaseUser> {
  if (!firebaseAuth) {
    throw createFirebaseNotConfiguredError();
  }
  const normalizedEmail = normalizeAuthEmail(email);
  const cred = await createUserWithEmailAndPassword(firebaseAuth, normalizedEmail, password);
  const user = cred.user;
  const cleanName = displayName.trim().slice(0, 120);
  if (cleanName) {
    await updateProfile(user, { displayName: cleanName }).catch(() => {});
  }
  if (!user.emailVerified) {
    // Non-blocking verification email so Firestore owner-verified writes unlock after confirmation
    void sendEmailVerification(user).catch(() => {});
  } else {
    await upsertUserProfile(user);
  }
  return user;
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<FirebaseUser> {
  if (!firebaseAuth) {
    throw createFirebaseNotConfiguredError();
  }
  const normalizedEmail = normalizeAuthEmail(email);
  const cred = await signInWithEmailAndPassword(firebaseAuth, normalizedEmail, password);
  const user = cred.user;
  if (user.emailVerified) {
    await upsertUserProfile(user).catch(() => {});
  }
  return user;
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  if (!firebaseAuth) return;
  await sendPasswordResetEmail(firebaseAuth, normalizeAuthEmail(email));
}

export async function signOutFirebase(): Promise<void> {
  if (!firebaseAuth) return;
  await signOut(firebaseAuth);
}

export async function upsertUserProfile(user: FirebaseUser): Promise<void> {
  // Firestore rules enforce verified email on writes; defer profile write until email is verified
  if (!firebaseDb || !user.emailVerified) return;

  const path = `users/${user.uid}`;
  try {
    const ref = doc(firebaseDb, 'users', user.uid);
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
    } else {
      const payload = buildUserProfileUpdatePayload(
        user.displayName,
        user.email,
        serverTimestamp()
      );
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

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
  if (!firebaseDb) return [];
  const path = 'baselineAlerts';
  try {
    const q = query(collection(firebaseDb, path), where('userId', '==', userId));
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
  if (!firebaseDb || !auth.currentUser?.emailVerified) return;

  const safeId = sanitizeFirestoreDocId(`${userId}_${alert.alertId}`);
  const path = `baselineAlerts/${safeId}`;
  try {
    const ref = doc(firebaseDb, 'baselineAlerts', safeId);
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
      // Terminal state in firestore.rules: already acknowledged alerts do not need re-writing
      if (existingStatus === 'acknowledged') return;
      await updateDoc(ref, buildBaselineAlertAckUpdatePayload(serverTimestamp()));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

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
  if (!firebaseDb) return [];
  const path = 'savedComparisons';
  try {
    const q = query(
      collection(firebaseDb, path),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SavedComparisonRecord, 'id'>) }));
  } catch {
    // Fallback without orderBy if composite index is still warming up
    try {
      const qFallback = query(collection(firebaseDb, path), where('userId', '==', userId));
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
  if (!firebaseDb || !auth.currentUser?.emailVerified) {
    throw new Error('Please verify your email address or sign in with Google to save cloud comparisons.');
  }

  const safeId = sanitizeFirestoreDocId(`${userId}_${payload.reportIdA}_${payload.reportIdB}`);
  const path = `savedComparisons/${safeId}`;
  try {
    const ref = doc(firebaseDb, 'savedComparisons', safeId);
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
  if (!firebaseDb || !auth.currentUser?.emailVerified) return;

  const path = `savedComparisons/${docId}`;
  try {
    await deleteDoc(doc(firebaseDb, 'savedComparisons', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
