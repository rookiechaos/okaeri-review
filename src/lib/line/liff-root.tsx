'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';

export function LiffRoot({
  children,
  liffId,
}: {
  children: ReactNode;
  liffId?: string;
}) {
  const [status, setStatus] = useState<'landing' | 'loading' | 'error'>('landing');
  const initialization = useRef<Promise<void> | null>(null);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (
      !query.has('liff.state') &&
      !query.has('access_token') &&
      !fragment.has('access_token')
    ) {
      return;
    }

    if (!liffId) {
      setStatus('error');
      return;
    }

    setStatus('loading');
    // The LIFF SDK consumes the original URL and performs the secondary redirect.
    initialization.current ??= import('@line/liff').then(async ({ default: liff }) => {
      await liff.init({ liffId });
    });

    let active = true;
    void initialization.current.then(
      () => {
        if (active) setStatus('landing');
      },
      () => {
        if (active) setStatus('error');
      }
    );

    return () => {
      active = false;
    };
  }, [liffId]);

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      {status === 'landing' ? (
        children
      ) : (
        <div className="flex min-h-screen items-center justify-center p-6 text-center text-sm">
          {status === 'loading' ? (
            <p role="status">LINE アプリを開いています。</p>
          ) : (
            <p role="alert">
              LINE との接続に失敗しました。LINE からリンクを開き直してください。
            </p>
          )}
        </div>
      )}
    </div>
  );
}
