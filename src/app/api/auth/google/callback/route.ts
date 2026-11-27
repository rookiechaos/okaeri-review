import { NextRequest, NextResponse } from 'next/server';
import {
  decryptPayload,
  encryptPayload,
  GOOGLE_OAUTH_CALLBACK_PATH,
  GOOGLE_OAUTH_SESSION_SECONDS,
  GOOGLE_OAUTH_STATE_COOKIE,
  googleOAuthOrigin,
  googleOAuthStateCookieOptions,
  OAuthBindSessionPayload,
  OAuthStatePayload,
  PendingGoogleLocation,
} from '@/lib/auth/oauth-session';

export const runtime = 'nodejs';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GBP_ACCOUNTS_URL =
  'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
const GBP_BUSINESS_INFO_BASE =
  'https://mybusinessbusinessinformation.googleapis.com/v1';

interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  token_type: string;
}

interface GbpAccountsResponse {
  accounts?: Array<{
    name: string;
    accountName?: string;
    type?: string;
  }>;
}

interface GbpLocationsResponse {
  locations?: Array<{
    name: string;
    title?: string;
    storefrontAddress?: {
      administrativeArea?: string;
      locality?: string;
      addressLines?: string[];
    };
  }>;
}

function buildBindRedirectUrl(req: NextRequest, query: Record<string, string>) {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  const search = new URLSearchParams(query).toString();

  if (liffId) {
    return `https://liff.line.me/${liffId}/bind?${search}`;
  }
  return `${googleOAuthOrigin(req)}/bind?${search}`;
}

export async function GET(req: NextRequest) {
  const errorParam = req.nextUrl.searchParams.get('error');
  const code = req.nextUrl.searchParams.get('code');
  const stateParam = req.nextUrl.searchParams.get('state');
  const stateMatches = Boolean(
    stateParam && req.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value === stateParam
  );

  const redirectToBind = (query: Record<string, string>) => {
    const response = NextResponse.redirect(buildBindRedirectUrl(req, query));
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    if (stateMatches) {
      response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, '', {
        ...googleOAuthStateCookieOptions(req.nextUrl.protocol),
        maxAge: 0,
      });
    }
    return response;
  };

  if (!stateMatches || !stateParam) {
    return redirectToBind({ authError: 'invalid_state' });
  }

  const state = decryptPayload<OAuthStatePayload>(stateParam);
  if (state?.purpose !== 'google-oauth-state' || !state.lineUserId) {
    return redirectToBind({ authError: 'invalid_state' });
  }
  if (errorParam || !code) {
    return redirectToBind({ authError: 'cancelled' });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return redirectToBind({ authError: 'server_error' });
  }
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    `${googleOAuthOrigin(req)}${GOOGLE_OAUTH_CALLBACK_PATH}`;

  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      console.error('[Google OAuth Callback] Token exchange failed:', tokenRes.status);
      return redirectToBind({ authError: 'token_exchange_failed' });
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      return redirectToBind({ authError: 'token_exchange_failed' });
    }

    const accountsRes = await fetch(GBP_ACCOUNTS_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    const locations: PendingGoogleLocation[] = [];

    if (accountsRes.ok) {
      const accountsData = (await accountsRes.json()) as GbpAccountsResponse;
      const accounts = accountsData.accounts ?? [];

      for (const acc of accounts) {
        const locUrl = `${GBP_BUSINESS_INFO_BASE}/${acc.name}/locations?readMask=name,title,storefrontAddress&pageSize=50`;
        const locRes = await fetch(locUrl, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });

        if (!locRes.ok) continue;

        const locData = (await locRes.json()) as GbpLocationsResponse;
        for (const loc of locData.locations ?? []) {
          const addr = loc.storefrontAddress;
          const formattedAddress = addr
            ? [
                addr.administrativeArea,
                addr.locality,
                ...(addr.addressLines ?? []),
              ]
                .filter(Boolean)
                .join('')
            : undefined;

          locations.push({
            googleAccountId: acc.name,
            googleLocationId: loc.name,
            storeName: loc.title || '名称未設定の店舗',
            address: formattedAddress,
          });
        }
      }
    } else {
      console.warn(
        '[Google OAuth Callback] Accounts fetch warning:',
        accountsRes.status
      );
    }

    const sessionId = encryptPayload<OAuthBindSessionPayload>({
      purpose: 'google-bind',
      lineUserId: state.lineUserId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
      locations,
      exp: Date.now() + GOOGLE_OAUTH_SESSION_SECONDS * 1000,
    });

    return redirectToBind({ sessionId });
  } catch (error) {
    console.error('[Google OAuth Callback] Unexpected error:', error);
    return redirectToBind({ authError: 'server_error' });
  }
}
