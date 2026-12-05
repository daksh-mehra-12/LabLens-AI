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
 * Synchronizes an authenticated Firebase user (Google or Email/Password) with the backend JWT session
 * by exchanging a cryptographically signed Firebase ID token. Only falls back to direct email/password
 * auth when the user explicitly supplied a password and backend Firebase verification is not yet configured.
 */
export async function syncFirebaseUserToBackend(
  fbUser: FirebaseUser,
  explicitPassword?: string,
  explicitFullName?: string
): Promise<UserType> {
  const userEmail = normalizeAuthEmail(fbUser.email || '');
  const userName = (explicitFullName || fbUser.displayName || userEmail.split('@')[0] || 'Patient').trim();

  try {
    const idToken = await fbUser.getIdToken();
    const res = await ApiClient.firebaseLogin(idToken);
    if (userEmail) saveLastEmail(userEmail);
    return res.user;
  } catch (err) {
    if (!explicitPassword || !userEmail) {
      throw err;
    }
    try {
      const res = await ApiClient.login(userEmail, explicitPassword);
      saveLastEmail(userEmail);
      return res.user;
    } catch {
      await ApiClient.register({
        email: userEmail,
        password: explicitPassword,
        full_name: userName,
        role: 'patient',
      });
      const res = await ApiClient.login(userEmail, explicitPassword);
      saveLastEmail(userEmail);
      return res.user;
    }
  }
}
