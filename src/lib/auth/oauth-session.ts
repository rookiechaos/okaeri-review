import crypto from 'crypto';
import type { NextRequest } from 'next/server';

export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/auth/google/callback';
export const GOOGLE_OAUTH_STATE_COOKIE = 'okaeri_google_oauth_state';
export const GOOGLE_OAUTH_SESSION_SECONDS = 15 * 60;

export interface PendingGoogleLocation {
  googleAccountId: string;
  googleLocationId: string;
  storeName: string;
  address?: string;
}

export interface OAuthBindSessionPayload {
  purpose: 'google-bind';
  lineUserId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  locations: PendingGoogleLocation[];
  exp: number;
}

export interface OAuthStatePayload {
  purpose: 'google-oauth-state';
  lineUserId: string;
  exp: number;
}

export function googleOAuthOrigin(req: NextRequest) {
  const url = new URL(req.nextUrl.origin);
  // Use the request host because NextURL normalizes loopback hosts to localhost.
  url.host = req.headers.get('host') ?? url.host;
  return url.origin;
}

export function googleOAuthStateCookieOptions(protocol: string) {
  return {
    path: GOOGLE_OAUTH_CALLBACK_PATH,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: protocol === 'https:',
  };
}

export function readGoogleBindSession(sessionId: string, lineUserId: string) {
  const session = decryptPayload<OAuthBindSessionPayload>(sessionId);
  if (
    session?.purpose !== 'google-bind' ||
    session.lineUserId !== lineUserId ||
    session.expiresAt <= Date.now()
  ) {
    return null;
  }
  return session;
}

function getEncryptionKey(): Buffer {
  const secret =
    process.env.GOOGLE_CLIENT_SECRET || process.env.LINE_CHANNEL_SECRET;
  if (!secret) {
    throw new Error('Set GOOGLE_CLIENT_SECRET or LINE_CHANNEL_SECRET to enable OAuth sessions.');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptPayload<T extends object>(payload: T): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([
    cipher.update(json, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
}

export function decryptPayload<T extends { exp: number }>(
  token: string
): T | null {
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 28) return null;

    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');

    const parsed = JSON.parse(decrypted) as T;
    if (!Number.isFinite(parsed.exp) || Date.now() >= parsed.exp) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
