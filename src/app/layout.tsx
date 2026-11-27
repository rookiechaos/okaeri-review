import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'おかえりレビュー｜LINEで完結する飲食店向けGoogle口コミ管理',
  description:
    'パソコン不要・初期費用0円。日本の個人飲食店・ご夫婦経営店のためのGoogleマップ口コミAI返信アシスタント',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
