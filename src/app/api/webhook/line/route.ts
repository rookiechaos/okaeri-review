import { NextRequest, NextResponse } from 'next/server';
import {
  FollowEvent,
  MessageEvent,
  PostbackEvent,
  validateSignature,
  WebhookEvent,
} from '@line/bot-sdk';
import { prisma } from '@/lib/db';
import { lineService } from '@/services/line.service';
import { reviewWorkflowService } from '@/services/review-workflow.service';

export const runtime = 'nodejs';

const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || '';

export async function POST(req: NextRequest) {
  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  if (!channelSecret) {
    console.error('[LINE Webhook] Missing LINE_CHANNEL_SECRET');
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  }

  const signature = req.headers.get('x-line-signature');
  const rawBody = await req.text();

  if (!signature || !validateSignature(rawBody, channelSecret, signature)) {
    console.warn('[LINE Webhook] Invalid signature');
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let events: WebhookEvent[] = [];
  try {
    const parsed = JSON.parse(rawBody) as { events?: WebhookEvent[] };
    events = parsed.events ?? [];
  } catch {
    return NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });
  }

  await Promise.allSettled(
    events.map(async (event) => {
      try {
        switch (event.type) {
          case 'follow':
            await handleFollowEvent(event);
            break;
          case 'postback':
            await handlePostbackEvent(event);
            break;
          case 'message':
            await handleMessageEvent(event);
            break;
          default:
            break;
        }
      } catch (err) {
        console.error(`[LINE Webhook] Error handling event ${event.type}:`, err);
      }
    })
  );

  return NextResponse.json({ ok: true });
}

async function handleFollowEvent(event: FollowEvent): Promise<void> {
  const lineUserId = event.source.userId;
  if (!lineUserId) return;

  const existingBinding = await prisma.storeUser.findFirst({
    where: { lineUserId },
    include: { store: true },
  });

  if (existingBinding) {
    await lineService.switchUserRichMenu(lineUserId, 'bound');
    await lineService.replyText(
      event.replyToken,
      `おかえりなさいませ！「${existingBinding.store.storeName}」のGoogle口コミ通知を再開しました。`
    );
    return;
  }

  await lineService.switchUserRichMenu(lineUserId, 'unbound');
  const bindUrl = `https://liff.line.me/${LIFF_ID}/bind`;

  await lineService.replyText(
    event.replyToken,
    [
      'ご登録ありがとうございます！',
      'パソコン不要・LINEだけでGoogleマップの口コミ確認〜AI返信まで完結できる「おかえりレビュー」です。',
      '',
      '▼ まずは30秒でGoogleビジネスプロフィールと連携してください（初期費用0円）：',
      bindUrl,
    ].join('\n')
  );
}

async function handlePostbackEvent(event: PostbackEvent): Promise<void> {
  const lineUserId = event.source.userId;
  if (!lineUserId) return;

  const params = new URLSearchParams(event.postback.data);
  const action = params.get('action');

  if (action === 'publish_reply') {
    const reviewId = params.get('reviewId');
    const draftParam = params.get('draft');

    if (!reviewId) {
      await lineService.replyText(
        event.replyToken,
        '⚠️ 口コミIDの取得に失敗しました。画面を開き直してお試しください。'
      );
      return;
    }

    const result = await reviewWorkflowService.publishReviewReply({
      reviewId,
      operatorLineUserId: lineUserId,
      draftChoice: draftParam === 'b' ? 'b' : 'a',
    });

    await lineService.replyPublishReceipt(event.replyToken, result);
  }
}

async function handleMessageEvent(event: MessageEvent): Promise<void> {
  if (event.message.type !== 'text') return;
  const lineUserId = event.source.userId;
  if (!lineUserId) return;

  const text = event.message.text.trim();

  if (text.includes('レポート')) {
    const binding = await prisma.storeUser.findFirst({
      where: { lineUserId },
      include: { store: true },
    });

    if (!binding) {
      await lineService.replyText(
        event.replyToken,
        `まずは下のメニューから店舗連携を行ってください。\nhttps://liff.line.me/${LIFF_ID}/bind`
      );
      return;
    }

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const monthlyReviews = await prisma.review.findMany({
      where: {
        storeId: binding.storeId,
        googleCreateTime: { gte: startOfMonth },
      },
      select: { rating: true, status: true },
    });

    const total = monthlyReviews.length;
    const avgRating =
      total > 0
        ? (
            monthlyReviews.reduce((sum, r) => sum + r.rating, 0) / total
          ).toFixed(1)
        : '-';
    const repliedCount = monthlyReviews.filter(
      (r) => r.status === 'PUBLISHED' || r.status === 'ALREADY_REPLIED'
    ).length;

    await lineService.replyText(
      event.replyToken,
      [
        `📊 【${binding.store.storeName}】今月の口コミ速報`,
        `・新規口コミ数：${total} 件`,
        `・今月の平均評価：★ ${avgRating}`,
        `・返信完了数：${repliedCount} / ${total} 件`,
        '',
        '引き続き、新しい口コミが届き次第こちらにお知らせします！',
      ].join('\n')
    );
    return;
  }

  await lineService.replyText(
    event.replyToken,
    'メッセージありがとうございます！口コミの確認や設定変更は、画面下のメニューボタンから操作いただけます。'
  );
}
