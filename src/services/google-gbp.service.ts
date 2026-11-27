import type { Store } from '@prisma/client';
import { prisma } from '@/lib/db';
import type { GoogleReviewPayload } from '@/types/review';

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GBP_V4_BASE_URL = 'https://mybusiness.googleapis.com/v4';
const TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;

type GoogleCredentials = Pick<
  Store,
  'googleAccountId' | 'googleLocationId' | 'googleAccessToken' | 'googleRefreshToken' | 'tokenExpiresAt'
>;

const credentialFields = {
  googleAccountId: true,
  googleLocationId: true,
  googleAccessToken: true,
  googleRefreshToken: true,
  tokenExpiresAt: true,
} as const;

function googleCredentials(store: GoogleCredentials): GoogleCredentials {
  const { googleAccountId, googleLocationId, googleAccessToken, googleRefreshToken, tokenExpiresAt } = store;
  return { googleAccountId, googleLocationId, googleAccessToken, googleRefreshToken, tokenExpiresAt };
}

export class GoogleAuthExpiredError extends Error {
  #credentials: GoogleCredentials;

  constructor(store: Store, message = 'Google OAuth refresh token is invalid or expired') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
    this.#credentials = googleCredentials(store);
  }

  get credentials(): GoogleCredentials {
    return this.#credentials;
  }
}

export class GoogleReviewPageTokenError extends Error {
  constructor() {
    super('Google rejected the saved review page token');
    this.name = 'GoogleReviewPageTokenError';
  }
}

interface GoogleTokenRefreshResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
}

interface GoogleReviewsListResponse {
  reviews?: GoogleReviewPayload[];
  nextPageToken?: string;
}

export class GoogleGbpService {
  async fetchReviewPage(
    store: Store,
    pageToken: string | null,
    signal: AbortSignal
  ): Promise<{ reviews: GoogleReviewPayload[]; nextPageToken: string | null }> {
    const locationResource = this.buildV4LocationResourceName(store);
    const url = new URL(`${GBP_V4_BASE_URL}/${locationResource}/reviews`);
    url.searchParams.set('pageSize', '50');
    url.searchParams.set('orderBy', 'updateTime desc');
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const response = await this.fetchWithAutoRefresh(store, url.toString(), {
      method: 'GET',
      cache: 'no-store',
      signal,
    });

    if (pageToken && (response.status === 400 || response.status === 410)) {
      throw new GoogleReviewPageTokenError();
    }
    if (!response.ok) {
      throw new Error(`[GoogleGbpService] Review listing failed (${response.status})`);
    }

    const data = (await response.json()) as GoogleReviewsListResponse;
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      (data.reviews !== undefined && !Array.isArray(data.reviews)) ||
      (data.nextPageToken !== undefined && typeof data.nextPageToken !== 'string')
    ) {
      throw new Error('[GoogleGbpService] Invalid review page response');
    }
    return { reviews: data.reviews ?? [], nextPageToken: data.nextPageToken || null };
  }

  async replyToReview(
    store: Store,
    googleReviewId: string,
    replyComment: string
  ): Promise<void> {
    const locationResource = this.buildV4LocationResourceName(store);
    const url = `${GBP_V4_BASE_URL}/${locationResource}/reviews/${encodeURIComponent(
      googleReviewId
    )}/reply`;

    const response = await this.fetchWithAutoRefresh(store, url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        comment: replyComment,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `[GoogleGbpService] replyToReview failed (${response.status}): ${errorBody}`
      );
    }
  }

  private async fetchWithAutoRefresh(
    store: Store,
    url: string,
    init: RequestInit
  ): Promise<Response> {
    let accessToken = await this.getValidAccessToken(store, false, init.signal);

    let response = await fetch(url, {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.status === 401) {
      accessToken = await this.getValidAccessToken(store, true, init.signal);
      response = await fetch(url, {
        ...init,
        headers: {
          ...init.headers,
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (response.status === 401) {
        throw new GoogleAuthExpiredError(
          store,
          `Unauthorized even after refreshing token for store ${store.id}`
        );
      }
    }

    return response;
  }

  private async getValidAccessToken(
    store: Store,
    forceRefresh: boolean,
    signal?: AbortSignal | null
  ): Promise<string> {
    const isExpired =
      store.tokenExpiresAt.getTime() - TOKEN_EXPIRY_BUFFER_MS <= Date.now();

    if (!forceRefresh && !isExpired && store.googleAccessToken) {
      return store.googleAccessToken;
    }

    const replacement = await this.useReplacementCredentials(store);
    if (replacement) return replacement;

    if (!store.googleRefreshToken) {
      throw new GoogleAuthExpiredError(
        store,
        `Missing refresh token for store ${store.id}`
      );
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      throw new Error(
        '[GoogleGbpService] Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET'
      );
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: store.googleRefreshToken,
      grant_type: 'refresh_token',
    });

    const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (!tokenRes.ok) {
      const error = await tokenRes.json().catch(() => null) as { error?: string } | null;
      if (error?.error === 'invalid_grant') {
        const replacement = await this.useReplacementCredentials(store);
        if (replacement) return replacement;
        throw new GoogleAuthExpiredError(store);
      }
      throw new Error(
        `[GoogleGbpService] Google token refresh failed (${tokenRes.status})`
      );
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenRefreshResponse;
    if (!tokenData.access_token) {
      throw new Error('[GoogleGbpService] Google did not return an access token');
    }
    const nextExpiresAt = new Date(
      Date.now() + (tokenData.expires_in ?? 3600) * 1000
    );

    const [credentials] = await prisma.store.updateManyAndReturn({
      where: { id: store.id, isActive: true, ...googleCredentials(store) },
      data: {
        googleAccessToken: tokenData.access_token,
        tokenExpiresAt: nextExpiresAt,
        ...(tokenData.refresh_token
          ? { googleRefreshToken: tokenData.refresh_token }
          : {}),
      },
      select: credentialFields,
    });

    if (!credentials) {
      const replacement = await this.useReplacementCredentials(store);
      if (replacement) return replacement;
      throw new Error('[GoogleGbpService] Google connection changed during token refresh');
    }

    // Reuse the refreshed credentials for the other pages in this scan.
    Object.assign(store, credentials);
    return credentials.googleAccessToken;
  }

  private async useReplacementCredentials(store: Store): Promise<string | null> {
    const latest = await prisma.store.findUnique({
      where: { id: store.id },
      select: { ...credentialFields, isActive: true },
    });

    if (
      !latest?.isActive ||
      latest.googleAccountId !== store.googleAccountId ||
      latest.googleLocationId !== store.googleLocationId
    ) {
      throw new Error('[GoogleGbpService] Google connection changed during the request');
    }

    if (
      latest.googleAccessToken === store.googleAccessToken &&
      latest.googleRefreshToken === store.googleRefreshToken &&
      latest.tokenExpiresAt.getTime() === store.tokenExpiresAt.getTime()
    ) {
      return null;
    }
    if (!latest.googleAccessToken || latest.tokenExpiresAt.getTime() <= Date.now()) {
      throw new Error('[GoogleGbpService] Google replacement token is not ready');
    }

    Object.assign(store, googleCredentials(latest));
    return latest.googleAccessToken;
  }

  private buildV4LocationResourceName(store: Store): string {
    const loc = store.googleLocationId.replace(/^\/+/, '');
    if (loc.startsWith('accounts/')) {
      return loc;
    }
    const acc = store.googleAccountId.startsWith('accounts/')
      ? store.googleAccountId
      : `accounts/${store.googleAccountId}`;
    const cleanLoc = loc.startsWith('locations/') ? loc : `locations/${loc}`;
    return `${acc}/${cleanLoc}`;
  }
}

export const googleGbpService = new GoogleGbpService();
