import { NextRequest, NextResponse } from 'next/server';
import { requireLineUser } from '@/lib/auth/line-user';
import {
  encryptPayload,
  GOOGLE_OAUTH_CALLBACK_PATH,
  GOOGLE_OAUTH_SESSION_SECONDS,
  GOOGLE_OAUTH_STATE_COOKIE,
  googleOAuthOrigin,
  googleOAuthStateCookieOptions,
  OAuthStatePayload,
} from '@/lib/auth/oauth-session';

export const runtime = 'nodejs';

const GOOGLE_AUTH_BASE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GBP_SCOPE = 'https://www.googleapis.com/auth/business.manage';

export async function POST(req: NextRequest) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const origin = googleOAuthOrigin(req);
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    `${origin}${GOOGLE_OAUTH_CALLBACK_PATH}`;

  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      { error: 'Google連携が設定されていません。管理者にお問い合わせください。' },
      { status: 500 }
    );
  }

  let callback: URL;
  try {
    callback = new URL(redirectUri);
  } catch {
    return NextResponse.json(
      { error: 'Google連携のリダイレクトURLが無効です。' },
      { status: 500 }
    );
  }
  if (callback.origin !== origin || callback.pathname !== GOOGLE_OAUTH_CALLBACK_PATH) {
    return NextResponse.json(
      { error: 'Google連携のリダイレクトURLをこのアプリと同じドメインに設定してください。' },
      { status: 500 }
    );
  }

  const stateToken = encryptPayload<OAuthStatePayload>({
    purpose: 'google-oauth-state',
    lineUserId: auth.user.lineUserId,
    exp: Date.now() + GOOGLE_OAUTH_SESSION_SECONDS * 1000,
  });

  const authUrl = new URL(GOOGLE_AUTH_BASE_URL);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GBP_SCOPE);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', stateToken);

  const response = NextResponse.json(
    { authorizationUrl: authUrl.toString() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, stateToken, {
    ...googleOAuthStateCookieOptions(callback.protocol),
    maxAge: GOOGLE_OAUTH_SESSION_SECONDS,
  });
  return response;
}
