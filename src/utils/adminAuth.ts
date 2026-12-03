/**
 * Admin Authentication & Security Management (Client Utility Layer)
 * Communicates with server-side authentication endpoints (/api/admin/auth/*)
 * and manages portal-isolated admin sessions between grouplinks.app and adult.grouplinks.app.
 */

import { generateBackupRecoveryCodes, verifyTotpCode } from './totp';

export const AUTHORIZED_ADMIN_EMAIL = '';
export const DEFAULT_ADMIN_USERNAME = 'admin';
export const DEFAULT_ADMIN_PASSWORD = '';
export const DEFAULT_TOTP_SECRET = '';

const ADMIN_STORAGE_KEY_MAIN = 'nexus_admin_credentials_v2';
const ADMIN_STORAGE_KEY_ADULT = 'gl_adult_admin_credentials_v2';
const ADMIN_SESSION_KEY_MAIN = 'nexus_admin_session_token';
const ADMIN_SESSION_KEY_ADULT = 'gl_adult_admin_session_token';

export type TwoFactorMethod = 'email_otp' | 'authenticator';

export interface AdminCredentials {
  email: string;
  username: string;
  passwordHash: string;
  twoFactorEnabled: boolean;
  twoFactorMethod?: TwoFactorMethod;
  twoFactorSecret: string;
  backupCodes: string[];
  lastLogin?: string;
  updatedAt?: string;
}

export interface ResetRateLimitStatus {
  allowed: boolean;
  cooldownRemainingSeconds: number;
  isLockedOut: boolean;
  lockoutRemainingMinutes: number;
  attemptsInWindow: number;
  maxAttempts: number;
}

/**
 * Returns true when running on the isolated adult.grouplinks.app subdomain (or ?subdomain=adult).
 */
export function isAdultAdminPortal(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const host = window.location.hostname.toLowerCase();
    if (host.startsWith('adult.') || host.includes('adult.grouplinks.app')) {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    return params.get('subdomain') === 'adult';
  } catch {
    return false;
  }
}

function getStorageKey(): string {
  return isAdultAdminPortal() ? ADMIN_STORAGE_KEY_ADULT : ADMIN_STORAGE_KEY_MAIN;
}

function getSessionKey(): string {
  return isAdultAdminPortal() ? ADMIN_SESSION_KEY_ADULT : ADMIN_SESSION_KEY_MAIN;
}

function getCookieName(): string {
  return isAdultAdminPortal() ? 'gl_adult_admin_session' : 'gl_admin_session';
}

/**
 * Safely parses a fetch Response as JSON, gracefully handling HTML error pages
 * (e.g., 502/504/404 reverse-proxy responses starting with "<!DOCTYPE html>") instead of throwing
 * `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`.
 */
export async function safeParseApiResponse<T = any>(
  res: Response
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      error: res.ok ? undefined : `Server returned an empty response (HTTP ${res.status}).`,
    };
  }

  if (trimmed.startsWith('<') || trimmed.toLowerCase().startsWith('<!doctype')) {
    const portalHost = typeof window !== 'undefined' ? window.location.host : 'the server';
    return {
      ok: false,
      status: res.status,
      data: null,
      error:
        res.status === 502 || res.status === 503 || res.status === 504
          ? `Server gateway timeout (HTTP ${res.status}) on ${portalHost}. Please retry in a moment.`
          : `API endpoint returned an HTML page (HTTP ${res.status}) on ${portalHost}. Verify that ${portalHost} is routed to the Next.js Node.js application and not a static folder.`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return { ok: res.ok, status: res.status, data: parsed };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: `Invalid JSON response from server (HTTP ${res.status}). Please retry.`,
    };
  }
}

export function getAdminCredentials(): AdminCredentials {
  if (typeof window === 'undefined') {
    return {
      email: '',
      username: 'admin',
      passwordHash: '',
      twoFactorEnabled: true,
      twoFactorMethod: 'authenticator',
      twoFactorSecret: '',
      backupCodes: [],
    };
  }

  try {
    const raw = localStorage.getItem(getStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.email) {
        return parsed;
      }
    }
  } catch {}

  return {
    email: '',
    username: 'admin',
    passwordHash: '',
    twoFactorEnabled: true,
    twoFactorMethod: 'authenticator',
    twoFactorSecret: '',
    backupCodes: [],
  };
}

export function saveAdminCredentials(creds: AdminCredentials): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = { ...creds, passwordHash: '' };
    localStorage.setItem(getStorageKey(), JSON.stringify(sanitized));
  } catch {}
}

export function updateTwoFactorSettings(
  enabled: boolean,
  method: TwoFactorMethod = 'authenticator',
  newSecret?: string,
  verificationCode?: string
): { success: boolean; error?: string } {
  const creds = getAdminCredentials();
  creds.twoFactorEnabled = enabled;
  creds.twoFactorMethod = method;

  if (enabled && method === 'authenticator' && newSecret) {
    if (!verificationCode || !verifyTotpCode(newSecret, verificationCode, 1)) {
      return {
        success: false,
        error: 'Invalid 6-digit code from Google Authenticator. Verify that your device time is synchronized.',
      };
    }
    creds.twoFactorSecret = newSecret;
    if (!creds.backupCodes || creds.backupCodes.length === 0) {
      creds.backupCodes = generateBackupRecoveryCodes(6);
    }
  }

  creds.updatedAt = new Date().toISOString();
  saveAdminCredentials(creds);
  return { success: true };
}

export function refreshBackupCodes(): string[] {
  const creds = getAdminCredentials();
  const newCodes = generateBackupRecoveryCodes(6);
  creds.backupCodes = newCodes;
  saveAdminCredentials(creds);
  return newCodes;
}

export function getAdminSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    // Purge legacy tokens from localStorage if any remain
    localStorage.removeItem(ADMIN_SESSION_KEY_MAIN);
    localStorage.removeItem(ADMIN_SESSION_KEY_ADULT);
    localStorage.removeItem('gl_admin_session');
    localStorage.removeItem('gl_adult_admin_session');
    localStorage.removeItem('nexus_admin_session');

    const adultPortal = isAdultAdminPortal();
    const sessionKey = getSessionKey();
    const fromSession = sessionStorage.getItem(sessionKey);
    if (fromSession) {
      if (adultPortal && fromSession.startsWith('gl_adm_main_')) {
        sessionStorage.removeItem(sessionKey);
        return null;
      }
      if (!adultPortal && fromSession.startsWith('gl_adm_adult_')) {
        sessionStorage.removeItem(sessionKey);
        return null;
      }
      return fromSession;
    }

    const cookieRegex = adultPortal
      ? /(?:^|;\s*)gl_adult_admin_session=([^;]+)/
      : /(?:^|;\s*)(?:gl_admin_session|nexus_admin_session)=([^;]+)/;
    const cookieMatch = document.cookie.match(cookieRegex);
    if (cookieMatch && cookieMatch[1]) {
      const decoded = decodeURIComponent(cookieMatch[1]);
      if (adultPortal && !decoded.startsWith('gl_adm_adult_')) return null;
      if (!adultPortal && decoded.startsWith('gl_adm_adult_')) return null;
      return decoded;
    }
  } catch {}
  return null;
}

export function getPortalHeaders(): Record<string, string> {
  return isAdultAdminPortal() ? { 'x-adult-subdomain': 'true' } : {};
}

export function getAdminAuthHeaders(): Record<string, string> {
  const token = getAdminSessionToken();
  const portalHeaders = getPortalHeaders();
  if (token) {
    return {
      ...portalHeaders,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }
  return {
    ...portalHeaders,
    'Content-Type': 'application/json',
  };
}

export function isUserAdminLoggedIn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const token = getAdminSessionToken();
    if (!token) return false;
    if (isAdultAdminPortal()) {
      return token.startsWith('gl_adm_adult_');
    }
    return token.startsWith('gl_adm_') && !token.startsWith('gl_adm_adult_');
  } catch {
    return false;
  }
}

export const isAdminAuthenticated = isUserAdminLoggedIn;
export const checkAdminSession = isUserAdminLoggedIn;

/**
 * Verifies admin session directly with the server (works even when the HttpOnly cookie
 * is not readable via document.cookie).
 */
export async function verifyAdminSessionWithServer(): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/auth/session', {
      method: 'GET',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    const parsed = await safeParseApiResponse<{ authenticated?: boolean }>(res);
    return Boolean(parsed.ok && parsed.data?.authenticated);
  } catch {
    return false;
  }
}

export async function checkAdminSetupStatus(): Promise<{ needsSetup: boolean }> {
  try {
    const res = await fetch('/api/admin/auth/setup', {
      method: 'GET',
      credentials: 'same-origin',
      headers: getPortalHeaders(),
      cache: 'no-store',
    });
    const parsed = await safeParseApiResponse<{ needsSetup?: boolean }>(res);
    return { needsSetup: Boolean(parsed.ok && parsed.data?.needsSetup) };
  } catch {
    return { needsSetup: false };
  }
}

export async function submitAdminInitialSetup(
  email: string,
  password: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth/setup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({ email, password }),
    });
    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || parsed.error || 'Failed to complete administrator setup.',
      };
    }
    if (data.token) {
      setAdminLoginSession(data.token);
    } else {
      setAdminLoginSession(true);
    }
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Setup request failed.',
    };
  }
}

export function setAdminLoginSession(tokenOrBool: string | boolean): void {
  if (typeof window === 'undefined') return;
  try {
    // Security: Admin tokens must never reside in localStorage
    localStorage.removeItem(ADMIN_SESSION_KEY_MAIN);
    localStorage.removeItem(ADMIN_SESSION_KEY_ADULT);
    localStorage.removeItem('gl_admin_session');
    localStorage.removeItem('gl_adult_admin_session');
    localStorage.removeItem('nexus_admin_session');

    const sessionKey = getSessionKey();
    const cookieName = getCookieName();

    // Host-only cookies (no domain=.grouplinks.app) so main & adult portals remain strictly isolated
    if (typeof tokenOrBool === 'string') {
      sessionStorage.setItem(sessionKey, tokenOrBool);
      document.cookie = `${cookieName}=${encodeURIComponent(tokenOrBool)}; path=/; max-age=604800; SameSite=Lax`;
    } else if (tokenOrBool === true) {
      const existingToken = sessionStorage.getItem(sessionKey);
      if (existingToken) {
        document.cookie = `${cookieName}=${encodeURIComponent(existingToken)}; path=/; max-age=604800; SameSite=Lax`;
      }
    } else {
      sessionStorage.removeItem(sessionKey);
      document.cookie = `${cookieName}=; path=/; max-age=0; SameSite=Lax`;
      // Also clear any legacy wildcard cookie from older versions
      const hostname = window.location.hostname.toLowerCase();
      if (hostname === 'grouplinks.app' || hostname.endsWith('.grouplinks.app')) {
        document.cookie = `gl_admin_session=; path=/; max-age=0; SameSite=Lax; domain=.grouplinks.app`;
      }
    }
  } catch (err) {
    console.warn('Error updating admin session storage:', err);
  }
}

export async function clearAdminSession(): Promise<void> {
  setAdminLoginSession(false);
  try {
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getPortalHeaders(),
    });
  } catch {}
}

export const clearAdminLoginSession = clearAdminSession;

/**
 * Validates primary username/email & password against server API
 */
export async function verifyAdminPrimaryCredentials(
  usernameOrEmail: string,
  passwordAttempt: string
): Promise<{
  success: boolean;
  requires2FA: boolean;
  twoFactorMethod?: TwoFactorMethod;
  otpDispatched?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({ usernameOrEmail, password: passwordAttempt }),
    });

    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      return {
        success: false,
        requires2FA: false,
        error: data?.error || parsed.error || 'Invalid administrator username, email, or password.',
      };
    }

    return {
      success: true,
      requires2FA: Boolean(data.requires2FA),
      twoFactorMethod: data.twoFactorMethod || 'authenticator',
      otpDispatched: Boolean(data.otpDispatched),
      message: data.message,
    };
  } catch (err: any) {
    return {
      success: false,
      requires2FA: false,
      error: err?.message || 'Connection to authentication service failed.',
    };
  }
}

/**
 * Validates 2FA code (Authenticator TOTP, Email OTP, or Emergency Backup Key) against server
 */
export async function verifyAdmin2FACode(
  codeAttempt: string
): Promise<{ success: boolean; error?: string; usedBackupCode?: boolean; token?: string }> {
  try {
    const res = await fetch('/api/admin/auth/verify-2fa', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({ code: codeAttempt }),
    });

    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || parsed.error || 'Invalid verification code or emergency backup key.',
      };
    }

    if (data.token) {
      setAdminLoginSession(data.token);
    } else {
      setAdminLoginSession(true);
    }

    return {
      success: true,
      token: data.token,
      usedBackupCode: data.usedBackupCode,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Verification service request failed.',
    };
  }
}

export const verifyAdminLoginOtp = verifyAdmin2FACode;

/**
 * Requests 6-digit email OTP from server
 */
export async function requestAdminLoginOtp(
  emailOrUsername?: string
): Promise<{ success: boolean; email: string; message: string; cooldownRemainingSeconds?: number }> {
  try {
    const res = await fetch('/api/admin/auth/send-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({ email: emailOrUsername || '' }),
    });

    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      const detailedMsg = [data?.error || parsed.error, data?.hint].filter(Boolean).join(' ');
      return {
        success: false,
        email: '',
        message: detailedMsg || 'Failed to dispatch email verification code.',
      };
    }

    return {
      success: true,
      email: '',
      message: data.message || 'A 6-digit verification code was sent to the configured administrator email.',
      cooldownRemainingSeconds: 60,
    };
  } catch (err: any) {
    return {
      success: false,
      email: '',
      message: err?.message || 'Error connecting to email service.',
    };
  }
}

/**
 * Request password reset OTP from server
 */
export async function requestPasswordReset(
  emailInput: string
): Promise<{ success: boolean; message: string; cooldownRemainingSeconds?: number }> {
  try {
    const res = await fetch('/api/admin/auth/reset-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({ action: 'request', email: emailInput }),
    });

    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      return {
        success: false,
        message: data?.error || parsed.error || 'Password reset request failed.',
      };
    }

    return {
      success: true,
      message: data.message || 'Password reset code sent to the configured administrator email.',
      cooldownRemainingSeconds: 60,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Failed to request password reset.',
    };
  }
}

/**
 * Confirm password reset with OTP on server
 */
export async function confirmPasswordReset(
  emailInput: string,
  otpAttempt: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch('/api/admin/auth/reset-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getPortalHeaders(),
      },
      body: JSON.stringify({
        action: 'confirm',
        email: emailInput,
        otp: otpAttempt,
        newPassword,
      }),
    });

    const parsed = await safeParseApiResponse<any>(res);
    const data = parsed.data;
    if (!parsed.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || parsed.error || 'Failed to reset password.',
      };
    }

    if (data.token) {
      setAdminLoginSession(data.token);
    } else {
      setAdminLoginSession(true);
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Password reset verification failed.',
    };
  }
}

export function getResetRateLimitStatus(): ResetRateLimitStatus {
  return {
    allowed: true,
    cooldownRemainingSeconds: 0,
    isLockedOut: false,
    lockoutRemainingMinutes: 0,
    attemptsInWindow: 0,
    maxAttempts: 3,
  };
}

export function getLoginOtpRateLimitStatus(): ResetRateLimitStatus {
  return {
    allowed: true,
    cooldownRemainingSeconds: 0,
    isLockedOut: false,
    lockoutRemainingMinutes: 0,
    attemptsInWindow: 0,
    maxAttempts: 5,
  };
}
