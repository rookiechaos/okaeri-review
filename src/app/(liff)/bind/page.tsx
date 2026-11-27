'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PersonaType } from '@prisma/client';
import { useLiff } from '@/lib/line/liff-context';

interface GoogleLocationOption {
  googleLocationId: string;
  storeName: string;
}

const PERSONA_OPTIONS: {
  value: PersonaType;
  title: string;
  desc: string;
  sample: string;
}[] = [
  {
    value: 'izakaya',
    title: '居酒屋・焼鳥・大衆酒場',
    desc: '親しみやすく元気で温かみのある接客口調',
    sample: '「またお仕事帰りにぜひお立ち寄りください！」',
  },
  {
    value: 'ramen',
    title: 'ラーメン・つけ麺専門店',
    desc: '職人としての誠実さと感謝が伝わる爽やかな口調',
    sample: '「また最高の一杯をご用意してお待ちしております！」',
  },
  {
    value: 'fine_dining',
    title: '高級和食・割烹・鮨',
    desc: '落ち着いた品格のある最上級の敬語（感嘆符なし）',
    sample: '「またのお越しを心よりお待ち申し上げております。」',
  },
];

function BindStoreContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('sessionId');
  const authError = searchParams.get('authError');
  const { isReady, error: liffError, authorizedFetch, closeWindow } = useLiff();

  const [locations, setLocations] = useState<GoogleLocationOption[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [personaType, setPersonaType] = useState<PersonaType>('izakaya');
  const [signatureMenu, setSignatureMenu] = useState('');

  const [isLoadingLocations, setIsLoadingLocations] = useState(false);
  const [isStartingGoogleAuth, setIsStartingGoogleAuth] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId || !isReady || liffError) return;

    let cancelled = false;
    const locationUrl = `/api/auth/google/pending-locations?sessionId=${encodeURIComponent(sessionId)}`;
    async function loadPendingLocations() {
      setIsLoadingLocations(true);
      setPageError(null);
      try {
        const res = await authorizedFetch(locationUrl);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '店舗情報の取得に失敗しました');
        }
        if (!cancelled) {
          const list: GoogleLocationOption[] = data.locations || [];
          setLocations(list);
          setSelectedLocationId(list[0]?.googleLocationId ?? '');
        }
      } catch (err) {
        if (!cancelled) {
          setPageError(
            err instanceof Error ? err.message : '店舗情報の読み込みに失敗しました'
          );
        }
      } finally {
        if (!cancelled) setIsLoadingLocations(false);
      }
    }

    loadPendingLocations();
    return () => {
      cancelled = true;
    };
  }, [sessionId, isReady, liffError, authorizedFetch]);

  const handleStartGoogleAuth = async () => {
    if (!isReady || liffError || isStartingGoogleAuth) return;

    setIsStartingGoogleAuth(true);
    setPageError(null);
    try {
      const res = await authorizedFetch('/api/auth/google/login', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || typeof data.authorizationUrl !== 'string') {
        throw new Error(data.error || 'Google連携を開始できませんでした');
      }
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : '通信エラーが発生しました');
      setIsStartingGoogleAuth(false);
    }
  };

  const handleSubmitBind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isReady || liffError || !sessionId || !selectedLocationId) return;

    setIsSubmitting(true);
    setPageError(null);

    try {
      const res = await authorizedFetch('/api/stores/bind', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          googleLocationId: selectedLocationId,
          personaType,
          signatureMenu: signatureMenu.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '店舗の連携に失敗しました');
      }

      setIsCompleted(true);
      setTimeout(() => {
        closeWindow();
      }, 1600);
    } catch (err) {
      setPageError(
        err instanceof Error ? err.message : '通信エラーが発生しました'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-stone-500">LINE情報を読み込み中...</p>
      </div>
    );
  }

  if (liffError) {
    return (
      <div className="p-6">
        <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {liffError}
        </div>
      </div>
    );
  }

  if (isCompleted) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-3xl">
          ✅
        </div>
        <h2 className="text-xl font-bold text-stone-900">店舗連携が完了しました！</h2>
        <p className="mt-2 text-sm text-stone-600">
          新しい口コミが届き次第、LINEにお知らせします。この画面は自動的に閉じます...
        </p>
      </div>
    );
  }

  if (!sessionId) {
    return (
      <div className="flex min-h-screen flex-col justify-between p-6">
        <div>
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
            初期費用 0円・パソコン不要
          </span>
          <h1 className="mt-4 text-2xl font-bold leading-snug text-stone-900">
            Googleマップの口コミ管理を、いつものLINEだけで。
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-600">
            お店に新しい口コミが届くと、AIがお店の雰囲気に合わせた丁寧な日本語・外国語返信案を自動作成。あなたは内容を確認してタップするだけで返信が完了します。
          </p>

          <div className="mt-6 space-y-3 rounded-2xl bg-stone-50 p-4 text-sm">
            <div className="flex items-start gap-3">
              <span className="text-lg">🇯🇵</span>
              <div>
                <p className="font-semibold text-stone-800">自然な接客敬語を自動生成</p>
                <p className="text-xs text-stone-500">居酒屋・ラーメン・和食など業態に合わせて言葉遣いを調整</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="text-lg">🌏</span>
              <div>
                <p className="font-semibold text-stone-800">外国人観光客の口コミも安心</p>
                <p className="text-xs text-stone-500">日本語訳の通知＋相手言語と日本語のバイリンガル返信</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="text-lg">👫</span>
              <div>
                <p className="font-semibold text-stone-800">ご夫婦・スタッフと共有可能</p>
                <p className="text-xs text-stone-500">1つの店舗を2つのLINEで同時に管理・二重返信を防止</p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 pb-4">
          {(pageError || authError) && (
            <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3.5 text-xs text-red-700">
              {pageError || 'Google連携を完了できませんでした。もう一度お試しください。'}
            </p>
          )}
          <button
            type="button"
            onClick={handleStartGoogleAuth}
            disabled={isStartingGoogleAuth}
            className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#06C755] px-5 py-4 text-base font-bold text-white shadow-md transition active:scale-[0.99] disabled:opacity-50"
          >
            <span>{isStartingGoogleAuth ? 'Google連携を準備中...' : 'Googleアカウントで連携する'}</span>
          </button>
          <p className="mt-2.5 text-center text-xs text-stone-400">
            ※Googleビジネスプロフィールを管理しているアカウントでログインしてください
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmitBind} className="p-6 pb-10">
      <h1 className="text-xl font-bold text-stone-900">店舗とAI口調の初期設定</h1>
      <p className="mt-1 text-xs text-stone-500">
        あと30秒で完了します（設定は後からいつでも変更可能です）
      </p>

      {pageError && (
        <div className="mt-4 rounded-xl bg-red-50 p-3.5 text-xs text-red-700">
          {pageError}
        </div>
      )}

      {isLoadingLocations ? (
        <div className="my-10 text-center text-sm text-stone-500">
          Googleマップの店舗情報を取得しています...
        </div>
      ) : locations.length === 0 ? (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">管理中の店舗が見つかりませんでした</p>
          <p className="mt-1 text-xs leading-relaxed">
            選択されたGoogleアカウントにオーナー権限のあるビジネスプロフィールが紐づいていない可能性があります。別のアカウントで再度お試しください。
          </p>
          <button
            type="button"
            onClick={handleStartGoogleAuth}
            disabled={isStartingGoogleAuth}
            className="mt-3 w-full rounded-lg bg-amber-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            別のGoogleアカウントでやり直す
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div>
            <label className="block text-sm font-bold text-stone-800">
              1. 連携する店舗を選択
            </label>
            <select
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-sm font-medium text-stone-900 focus:border-emerald-600 focus:outline-none"
            >
              {locations.map((loc) => (
                <option key={loc.googleLocationId} value={loc.googleLocationId}>
                  {loc.storeName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-stone-800">
              2. お店の雰囲気・AIの返信口調
            </label>
            <div className="mt-2 space-y-2.5">
              {PERSONA_OPTIONS.map((opt) => {
                const selected = personaType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPersonaType(opt.value)}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-stone-900">
                        {opt.title}
                      </span>
                      <span
                        className={`h-4 w-4 rounded-full border ${
                          selected
                            ? 'border-4 border-emerald-600 bg-white'
                            : 'border-stone-300'
                        }`}
                      />
                    </div>
                    <p className="mt-1 text-xs text-stone-600">{opt.desc}</p>
                    <p className="mt-1 text-[11px] text-emerald-700">
                      {opt.sample}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-stone-800">
              3. お店の看板メニュー・特徴（任意）
            </label>
            <p className="mt-0.5 text-xs text-stone-500">
              入力すると、AIが高評価の返信時にさりげなくおすすめしてくれます
            </p>
            <input
              type="text"
              value={signatureMenu}
              onChange={(e) => setSignatureMenu(e.target.value)}
              placeholder="例：自家製つくね、白レバー串、濃厚豚骨ラーメン"
              className="mt-2 w-full rounded-xl border border-stone-300 px-3.5 py-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#06C755] py-4 text-base font-bold text-white shadow-md transition disabled:opacity-50"
          >
            {isSubmitting ? '設定を保存中...' : 'この内容で連携を完了する'}
          </button>
        </div>
      )}
    </form>
  );
}

export default function BindPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6">
          <p className="text-sm text-stone-500">読み込み中...</p>
        </div>
      }
    >
      <BindStoreContent />
    </Suspense>
  );
}
