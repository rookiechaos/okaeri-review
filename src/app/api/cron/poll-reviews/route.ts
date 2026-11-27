import { NextRequest, NextResponse } from 'next/server';
import type { Store } from '@prisma/client';
import { prisma } from '@/lib/db';
import { GoogleAuthExpiredError } from '@/services/google-gbp.service';
import { lineService } from '@/services/line.service';
import { reviewBackfillService } from '@/services/review-backfill.service';
import { reviewWorkflowService } from '@/services/review-workflow.service';

export const runtime = 'nodejs';
export const maxDuration = 60;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const RUN_BUDGET_MS = 50_000;
const WORKFLOW_RESERVE_MS = 22_000;
const MAX_STORES_PER_RUN = 25;

async function pauseStoreWithExpiredAuthorization(
  store: Store,
  error: GoogleAuthExpiredError,
  deadline: number
) {
  const paused = await prisma.store.updateMany({
    where: { id: store.id, isActive: true, ...error.credentials },
    data: { isActive: false },
  });
  if (paused.count === 0 || Date.now() >= deadline) return;

  const users = await prisma.storeUser.findMany({
    where: { storeId: store.id, notifyEnabled: true },
    select: { lineUserId: true },
  });
  const bindUrl = `https://liff.line.me/${process.env.NEXT_PUBLIC_LIFF_ID}/bind`;
  await lineService.pushTextMessage(
    users.map((user) => user.lineUserId),
    [
      `⚠️ 【${store.storeName}】Googleアカウントとの連携期限が切れました。`,
      '新しい口コミの通知を再開するには、以下のリンクから再ログインしてください：',
      bindUrl,
    ].join('\n')
  );
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const summary = {
    cleanedExpiredTexts: 0,
    recoveredStuckReviews: 0,
    storesProcessed: 0,
    newReviewsProcessed: 0,
    pagesFetched: 0,
    storesWithPendingBackfill: 0,
    storeErrors: 0,
  };
  const deadline = Date.now() + RUN_BUDGET_MS;
  const pollDeadline = deadline - WORKFLOW_RESERVE_MS;

  try {
    const thirtyDaysAgo = new Date(Date.now() - THIRTY_DAYS_MS);
    const cleanupResult = await prisma.review.updateMany({
      where: {
        createdAt: { lt: thirtyDaysAgo },
        OR: [
          { reviewComment: { not: null } },
          { translatedCommentJa: { not: null } },
        ],
      },
      data: {
        reviewComment: null,
        translatedCommentJa: null,
      },
    });
    summary.cleanedExpiredTexts = cleanupResult.count;

    const activeStores = await prisma.store.findMany({
      where: { isActive: true },
      orderBy: [
        { reviewPollAttemptedAt: { sort: 'asc', nulls: 'first' } },
        { id: 'asc' },
      ],
      take: MAX_STORES_PER_RUN,
    });

    for (const store of activeStores) {
      if (Date.now() >= pollDeadline) break;
      try {
        const poll = await reviewBackfillService.pollStore(store, pollDeadline);
        if (poll.pagesFetched > 0) summary.storesProcessed++;
        summary.pagesFetched += poll.pagesFetched;
        summary.newReviewsProcessed += poll.reviewsImported;
        if (poll.continuationPending) summary.storesWithPendingBackfill++;
      } catch (err) {
        summary.storeErrors++;
        console.error(
          `[Cron poll-reviews] Error processing store ${store.id} (${store.storeName}):`,
          err
        );

        if (err instanceof GoogleAuthExpiredError) {
          try {
            await pauseStoreWithExpiredAuthorization(store, err, pollDeadline);
          } catch (error) {
            console.error(`[Cron poll-reviews] Could not pause or notify store ${store.id}:`, error);
          }
        }
      }
    }

    summary.recoveredStuckReviews = await reviewWorkflowService.recoverStuckReviews(deadline);

    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    console.error('[Cron poll-reviews] Fatal error:', error);
    return NextResponse.json(
      { ok: false, error: 'Cron execution failed', summary },
      { status: 500 }
    );
  }
}
