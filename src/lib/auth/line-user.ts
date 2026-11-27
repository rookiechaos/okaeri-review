const LINE_ID_TOKEN_VERIFY_URL = 'https://api.line.me/oauth2/v2.1/verify';

type LineAuthResult =
  | { ok: true; user: { lineUserId: string; displayName?: string } }
  | { ok: false; status: 401 | 503; message: string };

const unauthorized = {
  ok: false,
  status: 401,
  message: 'LINEの認証を確認できませんでした。画面を開き直してください。',
} as const;

const unavailable = {
  ok: false,
  status: 503,
  message: 'LINEの認証を利用できません。時間をおいて再度お試しください。',
} as const;

export async function requireLineUser(request: Request): Promise<LineAuthResult> {
  const authorization = request.headers.get('authorization') ?? '';
  const idToken = /^Bearer ([^\s,]+)$/i.exec(authorization)?.[1];
  if (!idToken) return unauthorized;

  const channelId = process.env.LINE_LOGIN_CHANNEL_ID?.trim();
  if (!channelId) return unavailable;

  try {
    const response = await fetch(LINE_ID_TOKEN_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 400 || response.status === 401) return unauthorized;
    if (!response.ok) return unavailable;

    const { iss, aud, sub, exp, name } = (await response.json()) as {
      iss?: unknown;
      aud?: unknown;
      sub?: unknown;
      exp?: unknown;
      name?: unknown;
    };

    if (
      iss !== 'https://access.line.me' ||
      aud !== channelId ||
      typeof sub !== 'string' ||
      !sub ||
      typeof exp !== 'number' ||
      !Number.isFinite(exp) ||
      exp <= Date.now() / 1000
    ) {
      return unauthorized;
    }

    return {
      ok: true,
      user: {
        lineUserId: sub,
        displayName: typeof name === 'string' ? name.trim() || undefined : undefined,
      },
    };
  } catch {
    return unavailable;
  }
}
