import { Review, ReviewStatus, Store } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  AiGeneratedDrafts,
  GoogleReviewPayload,
  PublishReplyInput,
  PublishReplyResult,
} from '@/types/review';
import { aiReplyService } from './ai-reply.service';
import { googleGbpService, GoogleAuthExpiredError } from './google-gbp.service';
import { lineService } from './line.service';

const STAR_MAP: Record<GoogleReviewPayload['starRating'], number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
};

const RETRY_INTERVAL_MS = 15 * 60 * 1000;
const NOTIFICATION_WINDOW_MS = 24 * 60 * 60 * 1000;
const LEASE_MS = 90 * 1000;
const MAX_DRAFT_ATTEMPTS = 5;
const MAX_NOTIFICATION_ATTEMPTS = 7;
const WORK_BATCH_SIZE = 20;
const WORK_CONCURRENCY = 4;

const pendingStatuses = [
  ReviewStatus.FETCHED,
  ReviewStatus.AI_DRAFTED,
  ReviewStatus.FAILED,
];
const finishedNotification = { workflowNextAttemptAt: null, notificationPayload: null };

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function retryAfter(now: number, attempts: number): Date {
  return new Date(now + RETRY_INTERVAL_MS * 2 ** (attempts - 1));
}

function dueReviewWork(now: Date) {
  return {
    status: { in: pendingStatuses },
    store: { isActive: true },
    OR: [
      { workflowNextAttemptAt: { lte: now } },
      // Rows from before the queue was introduced have no scheduling metadata.
      {
        workflowNextAttemptAt: null,
        draftAttempts: 0,
        notificationAttempts: 0,
        createdAt: { gte: new Date(now.getTime() - NOTIFICATION_WINDOW_MS) },
        // A legacy failure with a draft may already have delivered its card.
        OR: [{ status: { not: ReviewStatus.FAILED } }, { aiDraftA: null }, { aiDraftA: '' }],
      },
    ],
    AND: [{ OR: [{ workflowLeaseUntil: null }, { workflowLeaseUntil: { lte: now } }] }],
  };
}

function providerSignal(deadline: number, maxTimeoutMs: number): AbortSignal {
  return AbortSignal.timeout(Math.max(1, Math.min(maxTimeoutMs, deadline - Date.now())));
}

export class ReviewWorkflowService {
  async importReviewPage(store: Store, reviews: GoogleReviewPayload[]): Promise<number> {
    const now = new Date();
    const data = reviews.flatMap((raw) => {
      const googleCreateTime = parseDate(raw.createTime);
      if (!raw.reviewId || !googleCreateTime) return [];

      const finalReplyText = raw.reviewReply?.comment || null;
      return [
        {
          storeId: store.id,
          googleReviewId: raw.reviewId,
          reviewerName: raw.reviewer?.displayName || 'Google ユーザー',
          rating: STAR_MAP[raw.starRating] ?? 5,
          reviewComment: raw.comment?.trim() || null,
          finalReplyText,
          status: finalReplyText ? ReviewStatus.ALREADY_REPLIED : ReviewStatus.FETCHED,
          googleCreateTime,
          repliedAt: parseDate(raw.reviewReply?.updateTime),
          workflowNextAttemptAt: finalReplyText ? null : now,
        },
      ];
    });
    if (!data.length) return 0;

    const imported = await prisma.review.createMany({ data, skipDuplicates: true });
    return imported.count;
  }

  async publishReviewReply(
    input: PublishReplyInput
  ): Promise<PublishReplyResult> {
    const { reviewId, operatorLineUserId, draftChoice, customReplyText } = input;
    const memberReview = {
      id: reviewId,
      store: { users: { some: { lineUserId: operatorLineUserId } } },
    };

    const [review] = await prisma.review.updateManyAndReturn({
      where: {
        ...memberReview,
        status: {
          in: [
            ReviewStatus.NOTIFIED,
            ReviewStatus.AI_DRAFTED,
            ReviewStatus.FAILED,
          ],
        },
      },
      data: {
        status: ReviewStatus.POSTING,
      },
      include: { store: true },
    });

    if (!review) {
      const current = await prisma.review.findFirst({
        where: memberReview,
        select: { status: true, storeId: true, repliedByLineUserId: true },
      });

      if (!current) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          message: '対象の口コミが見つかりませんでした。',
        };
      }
      if (current.status === ReviewStatus.PUBLISHED) {
        const replier = current.repliedByLineUserId
          ? await prisma.storeUser.findFirst({
              where: {
                storeId: current.storeId,
                lineUserId: current.repliedByLineUserId,
              },
            })
          : null;

        return {
          ok: false,
          code: 'ALREADY_PUBLISHED',
          message: 'この口コミはすでに返信済みです。',
          repliedByName: replier?.displayName ?? undefined,
        };
      }
      return {
        ok: false,
        code: 'IN_PROGRESS',
        message: '現在返信を送信中です。少々お待ちください。',
      };
    }

    const textToPublish = (
      customReplyText ??
      (draftChoice === 'b' ? review.aiDraftB : review.aiDraftA) ??
      ''
    ).trim();

    if (!textToPublish) {
      await prisma.review.update({
        where: { id: reviewId },
        data: { status: ReviewStatus.NOTIFIED },
      });
      return {
        ok: false,
        code: 'EMPTY_TEXT',
        message: '返信文が空のため送信できませんでした。',
      };
    }

    try {
      await googleGbpService.replyToReview(
        review.store,
        review.googleReviewId,
        textToPublish
      );

      await prisma.review.update({
        where: { id: reviewId },
        data: {
          status: ReviewStatus.PUBLISHED,
          ...finishedNotification,
          finalReplyText: textToPublish,
          repliedByLineUserId: operatorLineUserId,
          repliedAt: new Date(),
        },
      });

      this.notifySpouseReplyCompleted(
        review.store,
        review,
        operatorLineUserId
      ).catch((err) => console.warn('[Workflow] Spouse sync notify failed:', err));

      return {
        ok: true,
        reviewId: review.id,
        reviewerName: review.reviewerName,
        rating: review.rating,
        finalReplyText: textToPublish,
      };
    } catch (error) {
      if (error instanceof GoogleAuthExpiredError) {
        const paused = await prisma.store.updateMany({
          where: { id: review.storeId, isActive: true, ...error.credentials },
          data: { isActive: false },
        });
        await prisma.review.update({
          where: { id: reviewId },
          data: { status: ReviewStatus.FAILED },
        });
        if (!paused.count) {
          return {
            ok: false,
            code: 'GOOGLE_API_ERROR',
            message: 'Googleとの連携状態が変更されました。もう一度お試しください。',
          };
        }
        return {
          ok: false,
          code: 'TOKEN_EXPIRED',
          message:
            'Googleとの連携期限が切れています。メニューから再連携してください。',
        };
      }

      console.error(
        `[Workflow] Google reply API failed for review ${reviewId}:`,
        error
      );
      await prisma.review.update({
        where: { id: reviewId },
        data: { status: ReviewStatus.FAILED },
      });

      return {
        ok: false,
        code: 'GOOGLE_API_ERROR',
        message:
          'Googleへの送信中にエラーが発生しました。少し時間をおいて再度お試しください。',
      };
    }
  }

  private async notifySpouseReplyCompleted(
    store: Store,
    review: Review,
    operatorLineUserId: string
  ): Promise<void> {
    const allUsers = await prisma.storeUser.findMany({
      where: { storeId: store.id, notifyEnabled: true },
    });

    const operator = allUsers.find((u) => u.lineUserId === operatorLineUserId);
    const spouses = allUsers.filter((u) => u.lineUserId !== operatorLineUserId);

    if (spouses.length === 0) return;

    const operatorName = operator?.displayName || 'パートナー';
    await lineService.pushTextMessage(
      spouses.map((s) => s.lineUserId),
      `✅ 【対応完了共有】\n${operatorName}さんが「${review.reviewerName}」様（★${review.rating}）の口コミへ返信を完了しました。`
    );
  }

  async recoverStuckReviews(deadline = Date.now() + 45_000): Promise<number> {
    const now = new Date();
    await prisma.review.updateMany({
      where: {
        notificationStartedAt: { lte: new Date(now.getTime() - NOTIFICATION_WINDOW_MS) },
        notificationPayload: { not: null },
      },
      data: finishedNotification,
    });
    if (Date.now() >= deadline) return 0;

    const dueReviews = await prisma.review.findMany({
      where: dueReviewWork(now),
      select: { id: true },
      orderBy: [
        { workflowNextAttemptAt: { sort: 'asc', nulls: 'first' } },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
      take: WORK_BATCH_SIZE,
    });

    let notified = 0;
    for (let i = 0; i < dueReviews.length && Date.now() < deadline; i += WORK_CONCURRENCY) {
      const batch = dueReviews.slice(i, i + WORK_CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map(({ id }) => this.processDueReview(id, deadline))
      );
      for (const result of results) {
        if (result.status === 'rejected') {
          console.error('[Workflow] Review processing failed:', result.reason);
        } else if (result.value) {
          notified++;
        }
      }
    }
    return notified;
  }

  private async processDueReview(reviewId: string, deadline: number): Promise<boolean> {
    const now = new Date();
    if (now.getTime() >= deadline) return false;

    const claim = { id: reviewId, workflowLeaseUntil: new Date(now.getTime() + LEASE_MS) };
    const [review] = await prisma.review.updateManyAndReturn({
      where: { id: reviewId, ...dueReviewWork(now) },
      data: { workflowLeaseUntil: claim.workflowLeaseUntil },
      include: { store: true },
    });
    if (!review) return false;

    try {
      if (Date.now() >= deadline) return false;
      const drafted = review.aiDraftA
        ? review
        : await this.generateDrafts(review.store, review, claim, deadline);
      if (!drafted || Date.now() >= deadline) return false;
      return await this.deliverNotification(review.store, drafted, claim, deadline);
    } finally {
      await prisma.review.updateMany({
        where: claim,
        data: { workflowLeaseUntil: null },
      });
    }
  }

  private async generateDrafts(
    store: Store,
    review: Review,
    claim: { id: string; workflowLeaseUntil: Date },
    deadline: number
  ): Promise<Review | null> {
    const where = { ...claim, status: { in: pendingStatuses } };
    const attempts = review.draftAttempts + 1;
    if (attempts > MAX_DRAFT_ATTEMPTS) {
      await prisma.review.updateMany({ where, data: { workflowNextAttemptAt: null } });
      return null;
    }

    const attempt = await prisma.review.updateMany({
      where,
      data: {
        draftAttempts: attempts,
        workflowNextAttemptAt: attempts < MAX_DRAFT_ATTEMPTS ? retryAfter(Date.now(), attempts) : null,
      },
    });
    if (!attempt.count) return null;

    let drafts: AiGeneratedDrafts;
    try {
      drafts = await aiReplyService.generateReplyDrafts(
        {
          storeName: store.storeName,
          personaType: store.personaType,
          signatureMenu: store.signatureMenu,
          reviewerName: review.reviewerName,
          rating: review.rating,
          reviewComment: review.reviewComment,
        },
        providerSignal(deadline, 15_000)
      );
      if (!drafts.draft_a) throw new Error('Missing primary draft');
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[Workflow] AI draft generation failed for review ${review.id} (${reason}).`);
      await prisma.review.updateMany({ where, data: { status: ReviewStatus.FAILED } });
      return null;
    }

    const [drafted] = await prisma.review.updateManyAndReturn({
      where,
      data: {
        reviewLanguage: drafts.detected_language,
        translatedCommentJa: drafts.translated_review_ja || null,
        aiDraftA: drafts.draft_a,
        aiDraftB: drafts.draft_b,
        ownerAdvice: drafts.owner_advice,
        status: ReviewStatus.AI_DRAFTED,
        workflowNextAttemptAt: new Date(),
      },
    });
    return drafted ?? null;
  }

  private async deliverNotification(
    store: Store,
    review: Review,
    claim: { id: string; workflowLeaseUntil: Date },
    deadline: number
  ): Promise<boolean> {
    const now = Date.now();
    const startedAt = review.notificationStartedAt ?? new Date(now);
    const expiresAt = startedAt.getTime() + NOTIFICATION_WINDOW_MS;
    if (now >= expiresAt || review.notificationAttempts >= MAX_NOTIFICATION_ATTEMPTS) {
      await prisma.review.updateMany({ where: claim, data: finishedNotification });
      return false;
    }

    const where = { ...claim, status: { in: pendingStatuses } };
    const recipients = await prisma.storeUser.findMany({
      where: { storeId: store.id, notifyEnabled: true },
      select: { lineUserId: true },
      orderBy: { lineUserId: 'asc' },
    });
    const lineUserIds = recipients.map(({ lineUserId }) => lineUserId);
    const payload = review.notificationPayload ??
      (lineUserIds.length ? lineService.buildNewReviewNotification(lineUserIds, store, review) : null);
    if (!payload) {
      // A newly linked shop can have no eligible recipients yet.
      await prisma.review.updateMany({
        where,
        data: {
          workflowNextAttemptAt: now - review.createdAt.getTime() < NOTIFICATION_WINDOW_MS
            ? retryAfter(now, 1)
            : null,
        },
      });
      return false;
    }

    if (review.notificationPayload) {
      const { to } = JSON.parse(review.notificationPayload) as { to: string[] };
      if (to.some((id) => !lineUserIds.includes(id))) {
        // A retry must keep its original recipients. Stop if they are no longer eligible.
        await prisma.review.updateMany({ where, data: finishedNotification });
        return false;
      }
    }

    const sendDeadline = Math.min(deadline, expiresAt);
    if (Date.now() >= sendDeadline) return false;
    const attempts = review.notificationAttempts + 1;
    const retryAt = retryAfter(now, attempts);
    const nextAttemptAt = attempts < MAX_NOTIFICATION_ATTEMPTS && retryAt.getTime() < expiresAt
      ? retryAt
      : null;
    const attempt = await prisma.review.updateMany({
      where: { ...where, store: { isActive: true } },
      data: {
        notificationPayload: payload,
        notificationStartedAt: startedAt,
        notificationAttempts: attempts,
        workflowNextAttemptAt: nextAttemptAt,
      },
    });
    if (!attempt.count || Date.now() >= sendDeadline) return false;

    const result = await lineService.sendNewReviewNotification(
      payload, review.id, providerSignal(sendDeadline, 5_000)
    );
    if (result.accepted) {
      await prisma.$transaction([
        prisma.review.updateMany({ where: claim, data: finishedNotification }),
        prisma.review.updateMany({ where, data: { status: ReviewStatus.NOTIFIED } }),
      ]);
      return true;
    }

    const retrying = result.retryable && nextAttemptAt !== null;
    console.warn(
      `[Workflow] LINE notification attempt ${attempts} for review ${review.id} failed ` +
      `(${result.status ?? 'network'}). ${retrying ? 'Retry scheduled.' : 'Stopped.'}`
    );
    if (!retrying) await prisma.review.updateMany({ where: claim, data: finishedNotification });
    return false;
  }
}

export const reviewWorkflowService = new ReviewWorkflowService();
