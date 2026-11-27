import { ReviewStatus } from '@prisma/client';

/** Raw payload for a single review from the Google Business Profile API. */
export interface GoogleReviewPayload {
  reviewId: string;
  reviewer: {
    displayName: string;
    profilePhotoUrl?: string;
  };
  starRating: 'ONE' | 'TWO' | 'THREE' | 'FOUR' | 'FIVE';
  comment?: string;
  createTime: string;
  updateTime: string;
  reviewReply?: {
    comment: string;
    updateTime: string;
  };
}

/** JSON response from the AI reply generator. */
export interface AiGeneratedDrafts {
  detected_language: string;
  translated_review_ja: string;
  draft_a: string;
  draft_b: string;
  owner_advice: string;
}

/** Reply publication input with a LINE identity verified by the calling entry point. */
export interface PublishReplyInput {
  reviewId: string;
  operatorLineUserId: string;
  draftChoice?: 'a' | 'b';
  customReplyText?: string;
}

/** Reply publication result shared by the webhook and API route. */
export type PublishReplyResult =
  | {
      ok: true;
      reviewId: string;
      reviewerName: string;
      rating: number;
      finalReplyText: string;
    }
  | {
      ok: false;
      code:
        | 'NOT_FOUND'
        | 'ALREADY_PUBLISHED'
        | 'IN_PROGRESS'
        | 'EMPTY_TEXT'
        | 'TOKEN_EXPIRED'
        | 'GOOGLE_API_ERROR';
      message: string;
      repliedByName?: string;
    };

export { ReviewStatus };
