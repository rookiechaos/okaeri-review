'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLiff } from '@/lib/line/liff-context';

interface InvitePreviewData {
  storeId: string;
  storeName: string;
  inviterName: string | null;
}

function InviteJoinContent() {
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get('code');
  const { isReady, error: liffError, authorizedFetch, closeWindow } = useLiff();

  const [preview, setPreview] = useState<InvitePreviewData | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(true);
  const [isJoining, setIsJoining] = useState(false);
  const [isJoined, setIsJoined] = useState(false);
  const [alreadyJoined, setAlreadyJoined] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || liffError) return;
    if (!inviteCode) {
      setIsLoadingPreview(false);
      setPageError('招待コードが見つかりません。招待リンクを再度ご確認ください。');
      return;
    }

    let cancelled = false;
    const previewUrl = `/api/stores/join?code=${encodeURIComponent(inviteCode)}`;
    async function loadInvitePreview() {
      setIsLoadingPreview(true);
      setPageError(null);
      try {
        const res = await authorizedFetch(previewUrl);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '招待情報の取得に失敗しました');
        }
        if (!cancelled) {
          setPreview(data as InvitePreviewData);
        }
      } catch (err) {
        if (!cancelled) {
          setPageError(
            err instanceof Error ? err.message : '読み込みエラーが発生しました'
          );
        }
      } finally {
        if (!cancelled) setIsLoadingPreview(false);
      }
    }

    loadInvitePreview();
    return () => {
      cancelled = true;
    };
  }, [inviteCode, isReady, liffError, authorizedFetch]);

  const handleConfirmJoin = async () => {
    if (!inviteCode || !isReady || liffError) return;

    setIsJoining(true);
    setPageError(null);

    try {
      const res = await authorizedFetch('/api/stores/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteCode }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || '参加処理に失敗しました');
      }

      setAlreadyJoined(Boolean(data.alreadyJoined));
      setIsJoined(true);
      setTimeout(() => {
        closeWindow();
      }, 1800);
    } catch (err) {
      setPageError(
        err instanceof Error ? err.message : '通信エラーが発生しました'
      );
    } finally {
      setIsJoining(false);
    }
  };

  if (!isReady || (!liffError && isLoadingPreview)) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-stone-500">招待情報を確認中...</p>
      </div>
    );
  }

  if (liffError || pageError) {
    return (
      <div className="p-6">
        <div className="rounded-2xl bg-red-50 p-5 text-sm leading-relaxed text-red-700">
          {liffError || pageError}
        </div>
        <button
          type="button"
          onClick={closeWindow}
          className="mt-4 w-full rounded-xl bg-stone-800 py-3.5 text-sm font-bold text-white"
        >
          画面を閉じる
        </button>
      </div>
    );
  }

  if (isJoined && preview) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-3xl">
          👫
        </div>
        <h2 className="text-xl font-bold text-stone-900">
          {alreadyJoined
            ? 'すでに連携済みです！'
            : `「${preview.storeName}」に参加しました！`}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-stone-600">
          公式アカウントを友だち追加すると、新しい口コミの通知がLINEに届きます。この画面は自動的に閉じます...
        </p>
      </div>
    );
  }

  if (!preview) return null;

  return (
    <div className="flex min-h-screen flex-col justify-between p-6">
      <div>
        <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          👫 ご夫婦・スタッフ共有招待
        </span>

        <h1 className="mt-4 text-xl font-bold leading-snug text-stone-900">
          「{preview.storeName}」の
          <br />
          口コミ管理メンバーに招待されています
        </h1>

        {preview.inviterName && (
          <p className="mt-2 text-xs text-stone-500">
            招待者：{preview.inviterName} さん
          </p>
        )}

        <div className="mt-6 space-y-3.5 rounded-2xl bg-stone-50 p-4 text-sm">
          <div className="flex items-start gap-3">
            <span className="text-base">📩</span>
            <div>
              <p className="font-semibold text-stone-800">
                新しい口コミを2人で同時受信
              </p>
              <p className="text-xs text-stone-500">
                店舗にGoogle口コミが投稿されると、あなたのLINEにも自動で通知とAI返信案が届きます。
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="text-base">🛡️</span>
            <div>
              <p className="font-semibold text-stone-800">
                二重返信の自動防止
              </p>
              <p className="text-xs text-stone-500">
                どちらか一方が「返信する」をタップすると、もう一方にも完了通知が届くため入れ違いを防げます。
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="text-base">🔑</span>
            <div>
              <p className="font-semibold text-stone-800">
                Googleパスワードの共有は不要
              </p>
              <p className="text-xs text-stone-500">
                オーナー様のGoogleアカウント情報を入力する必要なく、そのままご利用いただけます。
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-8 pb-4">
        <button
          type="button"
          onClick={handleConfirmJoin}
          disabled={isJoining}
          className="w-full rounded-xl bg-[#06C755] py-4 text-base font-bold text-white shadow-md transition active:scale-[0.99] disabled:opacity-50"
        >
          {isJoining ? '参加処理中...' : 'この店舗の通知を受け取る（参加する）'}
        </button>
        <p className="mt-2.5 text-center text-[11px] leading-relaxed text-stone-400">
          ※通知を受け取るには、このLINE公式アカウントの「友だち追加」が必要です
        </p>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6">
          <p className="text-sm text-stone-500">読み込み中...</p>
        </div>
      }
    >
      <InviteJoinContent />
    </Suspense>
  );
}
