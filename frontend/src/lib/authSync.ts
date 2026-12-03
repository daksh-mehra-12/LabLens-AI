import { User as FirebaseUser } from 'firebase/auth';
import { ApiClient } from './api';
import { User as UserType } from '../types';
import { normalizeAuthEmail } from '../utils/firebasePayloads';

export const LAST_EMAIL_STORAGE_KEY = 'lablens_last_email';
export const MANUAL_LOCK_STORAGE_KEY = 'lablens_manual_lock';

export function getSavedLastEmail(): string {
  try {
    return window.localStorage.getItem(LAST_EMAIL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLastEmail(email: string): void {
  const normalized = normalizeAuthEmail(email);
  if (!normalized) return;
  try {
    window.localStorage.setItem(LAST_EMAIL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
}

export function isManuallyLocked(): boolean {
  try {
    return window.sessionStorage.getItem(MANUAL_LOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setManualLock(locked: boolean): void {
  try {
    if (locked) {
      window.sessionStorage.setItem(MANUAL_LOCK_STORAGE_KEY, '1');
    } else {
      window.sessionStorage.removeItem(MANUAL_LOCK_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Synchronizes an authenticated Firebase user (Google or Email/Password) with the backend JWT session.
 * If the container's local SQLite file was reset between sessions, this automatically re-provisions
 * the backend record so the user seamlessly retains access without losing their login.
 */
export async function syncFirebaseUserToBackend(
  fbUser: FirebaseUser,
  explicitPassword?: string,
  explicitFullName?: string
): Promise<UserType> {
  const userEmail = normalizeAuthEmail(fbUser.email || `${fbUser.uid}@lablens.app`);
  const userName = (explicitFullName || fbUser.displayName || userEmail.split('@')[0] || 'Patient').trim();
  const primaryPass = explicitPassword || `fb_${fbUser.uid.slice(0, 18)}_LabLens!`;

  try {
    const res = await ApiClient.login(userEmail, primaryPass);
    saveLastEmail(userEmail);
    return res.user;
  } catch {
    try {
      await ApiClient.register({
        email: userEmail,
        password: primaryPass,
        full_name: userName,
        role: 'patient',
      });
      const res = await ApiClient.login(userEmail, primaryPass);
      saveLastEmail(userEmail);
      return res.user;
    } catch {
      // If the primary email already exists in SQLite with a different password (e.g. Google sign-in after password signup)
      const linkedEmail = `cloud_${fbUser.uid.slice(0, 18).toLowerCase()}@lablens.app`;
      const derivedPass = `fb_${fbUser.uid.slice(0, 18)}_LabLens!`;
      try {
        const res = await ApiClient.login(linkedEmail, derivedPass);
        saveLastEmail(userEmail);
        return { ...res.user, email: userEmail, full_name: userName };
      } catch {
        await ApiClient.register({
          email: linkedEmail,
          password: derivedPass,
          full_name: userName,
          role: 'patient',
        });
        const res = await ApiClient.login(linkedEmail, derivedPass);
        saveLastEmail(userEmail);
        return { ...res.user, email: userEmail, full_name: userName };
      }
    }
  }
}
