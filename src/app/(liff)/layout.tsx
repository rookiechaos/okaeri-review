import React from 'react';
import type { Metadata, Viewport } from 'next';
import { LiffProvider } from '@/lib/line/liff-context';

export const metadata: Metadata = {
  title: 'おかえりレビュー｜店舗管理',
  description: 'LINEで完結する飲食店向けGoogle口コミ返信アシスタント',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function LiffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <LiffProvider>
      <div className="min-h-screen bg-stone-50 text-stone-900 antialiased selection:bg-emerald-100">
        <main className="mx-auto min-h-screen max-w-md bg-white shadow-sm">
          {children}
        </main>
      </div>
    </LiffProvider>
  );
}
