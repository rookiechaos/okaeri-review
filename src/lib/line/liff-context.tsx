'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import liff from '@line/liff';

interface LiffContextValue {
  isReady: boolean;
  error: string | null;
  authorizedFetch: (path: string, options?: RequestInit) => Promise<Response>;
  closeWindow: () => void;
}

const LiffContext = createContext<LiffContextValue | null>(null);

export function LiffProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    async function initLiff() {
      const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
      if (!liffId) {
        if (mounted) {
          setError('LIFF IDが設定されていません。管理者にお問い合わせください。');
          setIsReady(true);
        }
        return;
      }

      try {
        await liff.init({ liffId });
        if (!mounted) return;

        if (!liff.isLoggedIn()) {
          liff.login({ redirectUri: window.location.href });
          return;
        }

        const token = liff.getIDToken();
        if (token) {
          setIdToken(token);
        } else {
          setError('LINEの認証情報を取得できませんでした。画面を開き直してください。');
        }
        setIsReady(true);
      } catch (err) {
        console.error('[LIFF Init Error]:', err);
        if (mounted) {
          setError('LINEとの接続に失敗しました。画面を閉じて再度お試しください。');
          setIsReady(true);
        }
      }
    }

    initLiff();
    return () => {
      mounted = false;
    };
  }, []);

  const authorizedFetch = useCallback(
    async (path: string, options?: RequestInit) => {
      if (!idToken) {
        throw new Error('LINEの認証情報を取得できませんでした。画面を開き直してください。');
      }

      const url = new URL(path, window.location.origin);
      if (url.origin !== window.location.origin) {
        throw new Error('LINE認証はこのアプリの接続先にのみ使用できます。');
      }

      const headers = new Headers(options?.headers);
      headers.set('Authorization', `Bearer ${idToken}`);
      return fetch(url, { ...options, headers, cache: 'no-store', redirect: 'error' });
    },
    [idToken]
  );

  const closeWindow = useCallback(() => {
    if (liff.isInClient()) {
      liff.closeWindow();
    } else {
      window.close();
    }
  }, []);

  return (
    <LiffContext.Provider
      value={{ isReady, error, authorizedFetch, closeWindow }}
    >
      {children}
    </LiffContext.Provider>
  );
}

export function useLiff() {
  const context = useContext(LiffContext);
  if (!context) throw new Error('useLiff must be used within LiffProvider.');
  return context;
}
