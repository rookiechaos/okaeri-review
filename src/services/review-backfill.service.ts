import type { Store } from '@prisma/client';
import { prisma } from '@/lib/db';
import type { GoogleReviewPayload } from '@/types/review';
import {
  googleGbpService,
  GoogleReviewPageTokenError,
} from './google-gbp.service';
import { reviewWorkflowService } from './review-workflow.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_STORE_LOOKBACK_MS = 7 * DAY_MS;
const FIRST_POLL_HISTORY_LIMIT_MS = 30 * DAY_MS;
const WATERMARK_OVERLAP_MS = 60 * 60 * 1000;
const POLL_LEASE_MS = 65 * 1000;
const REQUEST_TIMEOUT_MS = 7 * 1000;
const REQUESTS_PER_STORE = 3;

function timestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function reviewsInWindow(
  reviews: GoogleReviewPayload[],
  cutoff: number,
  isFirstScan: boolean
): GoogleReviewPayload[] {
  return reviews.filter((review) => {
    if (!review || typeof review.reviewId !== 'string' || !review.reviewId) return false;
    const created = timestamp(review.createTime);
    if (created === null) return false;
    const updated = timestamp(review.updateTime) ?? created;
    return (isFirstScan ? created : Math.max(updated, created)) >= cutoff;
  });
}

function pagePrecedesCutoff(reviews: GoogleReviewPayload[], cutoff: number): boolean {
  // Stop on a wholly older page because Google sorts by update time, not creation time.
  return reviews.length > 0 && reviews.every((review) => {
    const updated = timestamp(review?.updateTime);
    const created = timestamp(review?.createTime);
    return updated !== null && updated < cutoff && (created === null || created < cutoff);
  });
}

export const reviewBackfillService = {
  async pollStore(store: Store, deadline: number): Promise<{
    pagesFetched: number;
    reviewsImported: number;
    continuationPending: boolean;
  }> {
    const result = { pagesFetched: 0, reviewsImported: 0, continuationPending: true };
    const now = new Date();
    if (now.getTime() >= deadline) return result;

    const leaseUntil = new Date(now.getTime() + POLL_LEASE_MS);
    const [current] = await prisma.store.updateManyAndReturn({
      where: {
        id: store.id,
        isActive: true,
        OR: [{ reviewPollLeaseUntil: null }, { reviewPollLeaseUntil: { lte: now } }],
      },
      data: { reviewPollAttemptedAt: now, reviewPollLeaseUntil: leaseUntil },
    });
    if (!current) return result;

    const lease = { id: current.id, reviewPollLeaseUntil: leaseUntil };
    const activeLease = { ...lease, isActive: true };
    const startedAt = current.reviewPollStartedAt ?? now;
    const watermark = current.reviewPollWatermark;
    const cutoff = watermark
      ? watermark.getTime() - WATERMARK_OVERLAP_MS
      : Math.max(
          current.createdAt.getTime() - FIRST_STORE_LOOKBACK_MS,
          startedAt.getTime() - FIRST_POLL_HISTORY_LIMIT_MS
        );
    let token = current.reviewPollStartedAt ? current.reviewPollPageToken : null;
    const visitedTokens = new Set<string>();

    try {
      if (!current.reviewPollStartedAt) {
        const checkpoint = await prisma.store.updateMany({
          where: activeLease,
          data: { reviewPollStartedAt: startedAt, reviewPollPageToken: null },
        });
        if (checkpoint.count === 0) return result;
      }

      for (let attempt = 0; attempt < REQUESTS_PER_STORE; attempt++) {
        const timeLeft = deadline - Date.now();
        if (timeLeft <= 0) break;
        if (token) visitedTokens.add(token);

        let page;
        try {
          page = await googleGbpService.fetchReviewPage(
            current,
            token,
            AbortSignal.timeout(Math.min(timeLeft, REQUEST_TIMEOUT_MS))
          );
        } catch (error) {
          if (error instanceof GoogleReviewPageTokenError) {
            const reset = await prisma.store.updateMany({
              where: activeLease,
              data: { reviewPollPageToken: null },
            });
            if (reset.count === 0) break;
            token = null;
            visitedTokens.clear();
            continue;
          }
          if (Date.now() >= deadline && error instanceof Error && error.name === 'TimeoutError') {
            break;
          }
          throw error;
        }

        result.pagesFetched++;
        if (Date.now() >= deadline) break;
        const reviews = reviewsInWindow(page.reviews, cutoff, watermark === null);
        if (reviews.length > 0) {
          result.reviewsImported += await reviewWorkflowService.importReviewPage(current, reviews);
        }

        // A later scan overlaps this scan's start to pick up changes made during pagination.
        if (!page.nextPageToken || pagePrecedesCutoff(page.reviews, cutoff)) {
          const completed = await prisma.store.updateMany({
            where: activeLease,
            data: {
              reviewPollWatermark: watermark && watermark > startedAt ? watermark : startedAt,
              reviewPollStartedAt: null,
              reviewPollPageToken: null,
            },
          });
          result.continuationPending = completed.count === 0;
          break;
        }

        if (visitedTokens.has(page.nextPageToken)) {
          await prisma.store.updateMany({
            where: activeLease,
            data: { reviewPollPageToken: null },
          });
          throw new Error('[ReviewBackfill] Google repeated a review page token');
        }

        const checkpoint = await prisma.store.updateMany({
          where: activeLease,
          data: { reviewPollPageToken: page.nextPageToken },
        });
        if (checkpoint.count === 0) break;
        token = page.nextPageToken;
      }

      return result;
    } finally {
      await prisma.store.updateMany({
        where: lease,
        data: { reviewPollLeaseUntil: null },
      });
    }
  },
};
