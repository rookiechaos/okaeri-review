'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useLiff } from '@/lib/line/liff-context';

interface ReviewDetailData {
  id: string;
  reviewerName: string;
  rating: number;
  reviewComment: string | null;
  translatedCommentJa: string | null;
  aiDraftA: string | null;
  aiDraftB: string | null;
  ownerAdvice: string | null;
  finalReplyText: string | null;
  status: string;
  store: {
    storeName: string;
  };
}

const EMOTIONAL_WORDS_REGEX =
  /(嘘|うそ|営業妨害|警察|訴える|二度と来るな|二度と来ないで|最低|勝手|文句|クレーマー|出禁)/;

export default function ReviewEditPage() {
  const { id } = useParams<{ id: string }>();
  return <ReviewEditor key={id} reviewId={id} />;
}

function ReviewEditor({ reviewId }: { reviewId: string }) {
  const { isReady, error: liffError, authorizedFetch, closeWindow } = useLiff();

  const [review, setReview] = useState<ReviewDetailData | null>(null);
  const [selectedDraft, setSelectedDraft] = useState<'a' | 'b'>('a');
  const [replyText, setReplyText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [showCalmWarning, setShowCalmWarning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || liffError) return;

    let cancelled = false;
    async function fetchReview() {
      setIsLoading(true);
      try {
        const res = await authorizedFetch(
          `/api/reviews/${encodeURIComponent(reviewId)}`
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '口コミ情報の取得に失敗しました');
        }
        if (!cancelled) {
          const item: ReviewDetailData = data.review;
          setReview(item);
          setReplyText(item.finalReplyText || item.aiDraftA || '');
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : '読み込みエラーが発生しました'
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchReview();
    return () => {
      cancelled = true;
    };
  }, [authorizedFetch, isReady, liffError, reviewId]);

  const handleSelectDraft = (variant: 'a' | 'b') => {
    if (!review) return;
    setSelectedDraft(variant);
    const nextText = variant === 'a' ? review.aiDraftA : review.aiDraftB;
    if (nextText) {
      setReplyText(nextText);
    }
  };

  const handlePrePublish = () => {
    if (!review || !replyText.trim()) return;

    if (review.rating <= 2 && EMOTIONAL_WORDS_REGEX.test(replyText)) {
      setShowCalmWarning(true);
      return;
    }

    executePublish();
  };

  const executePublish = async () => {
    if (!review || liffError) return;
    setShowCalmWarning(false);
    setIsPublishing(true);
    setErrorMsg(null);

    try {
      const res = await authorizedFetch(
        `/api/reviews/${encodeURIComponent(review.id)}/publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customReplyText: replyText.trim(),
          }),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || data.error || '返信の公開に失敗しました');
      }

      setIsDone(true);
      setTimeout(() => {
        closeWindow();
      }, 1500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '送信中にエラーが発生しました'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  if (!isReady || (isLoading && !liffError)) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-stone-500">口コミ詳細を読み込み中...</p>
      </div>
    );
  }

  if (liffError || (errorMsg && !review)) {
    return (
      <div className="p-6">
        <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {liffError ?? errorMsg}
        </div>
      </div>
    );
  }

  if (!review) return null;

  if (review.status === 'PUBLISHED' || isDone) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl">
          ✅
        </div>
        <h2 className="text-lg font-bold text-stone-900">
          {isDone ? 'Googleへの返信を公開しました！' : 'この口コミはすでに返信済みです'}
        </h2>
        <div className="mt-4 w-full rounded-xl bg-stone-50 p-4 text-left text-xs leading-relaxed text-stone-700 whitespace-pre-wrap">
          {replyText}
        </div>
        <button
          type="button"
          onClick={closeWindow}
          className="mt-6 w-full rounded-xl bg-stone-800 py-3.5 text-sm font-bold text-white"
        >
          画面を閉じてLINEへ戻る
        </button>
      </div>
    );
  }

  const isLowRating = review.rating <= 2;

  return (
    <div className="p-5 pb-12">
      <div className="border-b border-stone-200 pb-3">
        <p className="text-xs text-stone-500">{review.store.storeName}</p>
        <div className="mt-1 flex items-center justify-between">
          <span className="text-sm font-bold text-stone-900">
            {review.reviewerName} 様
          </span>
          <span
            className={`text-sm font-bold ${
              isLowRating ? 'text-red-600' : 'text-amber-500'
            }`}
          >
            {'★'.repeat(review.rating)}
            {'☆'.repeat(5 - review.rating)} ({review.rating}.0)
          </span>
        </div>
      </div>

      <div className="mt-4 rounded-xl bg-stone-50 p-3.5 text-sm">
        <p className="whitespace-pre-wrap leading-relaxed text-stone-800">
          {review.reviewComment || '（コメントなし・星評価のみの投稿です）'}
        </p>
        {review.translatedCommentJa && (
          <div className="mt-2.5 border-t border-stone-200 pt-2.5 text-xs text-stone-600">
            <span className="font-bold text-stone-700">🇯🇵 日本語訳：</span>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed">
              {review.translatedCommentJa}
            </p>
          </div>
        )}
      </div>

      {isLowRating && review.ownerAdvice && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-900">
          <span className="font-bold">💡 PRアドバイス：</span>
          {review.ownerAdvice}
        </div>
      )}

      <div className="mt-5">
        <label className="block text-xs font-bold text-stone-700">
          AI返信テンプレートを選択・編集
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => handleSelectDraft('a')}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              selectedDraft === 'a'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-stone-600'
            }`}
          >
            パターンA（丁寧・共感）
          </button>
          <button
            type="button"
            onClick={() => handleSelectDraft('b')}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              selectedDraft === 'b'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-stone-600'
            }`}
          >
            パターンB（簡潔・スマート）
          </button>
        </div>
      </div>

      <div className="mt-3">
        <textarea
          rows={9}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          maxLength={4096}
          className="w-full rounded-xl border border-stone-300 p-3.5 text-sm leading-relaxed text-stone-900 focus:border-emerald-600 focus:outline-none"
        />
        <div className="mt-1 flex justify-between text-[11px] text-stone-400">
          <span>※URLや電話番号はGoogle規約により非表示になります</span>
          <span>{replyText.length} / 4096文字</span>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="mt-5">
        <button
          type="button"
          onClick={handlePrePublish}
          disabled={isPublishing || !replyText.trim()}
          className={`w-full rounded-xl py-4 text-base font-bold text-white shadow-md transition disabled:opacity-50 ${
            isLowRating ? 'bg-slate-800' : 'bg-[#06C755]'
          }`}
        >
          {isPublishing ? 'Googleに公開中...' : 'Googleマップに返信を公開する'}
        </button>
      </div>

      {showCalmWarning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-5">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-red-600">
              ⚠️ 送信前のご確認
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-stone-700">
              返信文の中に、閲覧した新規のお客様から「感情的・攻撃的」と受け取られる可能性のある表現が含まれています。
              <br />
              <br />
              Googleマップの返信はすべてのお客様に公開されます。このまま送信してもよろしいですか？
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowCalmWarning(false)}
                className="w-full rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white"
              >
                文面を見直す（おすすめ）
              </button>
              <button
                type="button"
                onClick={executePublish}
                className="w-full rounded-xl border border-stone-300 py-2.5 text-xs font-medium text-stone-600"
              >
                このまま公開する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
