import Link from 'next/link';
import { LiffRoot } from '@/lib/line/liff-root';

export default function HomePage() {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  const bindHref = liffId ? `https://liff.line.me/${liffId}/bind` : '/bind';

  return (
    <LiffRoot liffId={liffId}>
      <div className="mx-auto max-w-2xl px-6 py-16">
        <span className="inline-block rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-bold text-emerald-800">
          個人飲食店・ご夫婦経営店向け｜初期費用 0円・パソコン不要
        </span>

        <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight text-stone-900 sm:text-4xl">
          Googleマップの口コミ返信を、
          <br />
          いつものLINEで30秒完結。
        </h1>

        <p className="mt-4 text-base leading-relaxed text-stone-600">
          「おかえりレビュー」は、仕込みや営業で忙しい飲食店オーナー様のための口コミ公関アシスタントです。新しい口コミが届くとAIが丁寧な敬語・外国語バイリンガル返信案を自動作成し、LINEからワンタップで公開できます。
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href={bindHref}
            className="inline-flex items-center justify-center rounded-xl bg-[#06C755] px-6 py-4 text-base font-bold text-white shadow-md transition hover:opacity-95"
          >
            LINEで店舗連携を始める（無料）
          </Link>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="text-2xl">🇯🇵</div>
            <h2 className="mt-2 font-bold text-stone-900">飲食店特化の敬語AI</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              居酒屋・ラーメン・高級和食など業態に合わせた自然な接客口調で返信案を作成します。
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="text-2xl">🌏</div>
            <h2 className="mt-2 font-bold text-stone-900">インバウンド双方向翻訳</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              英語・中国語・韓国語の口コミを日本語訳付きで通知し、相手言語＋日本語の併記返信を生成。
            </p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="text-2xl">👫</div>
            <h2 className="mt-2 font-bold text-stone-900">ご夫婦・スタッフ共有</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              1店舗を2つのLINEで同時管理。片方が返信すると自動共有され二重返信を防ぎます。
            </p>
          </div>
        </div>
      </div>
    </LiffRoot>
  );
}
