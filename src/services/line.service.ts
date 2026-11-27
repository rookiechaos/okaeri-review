import { messagingApi, FlexMessage } from '@line/bot-sdk';
import { Review, Store } from '@prisma/client';
import {
  buildNewReviewFlexMessage,
  buildPublishReceiptFlexMessage,
} from '@/lib/line/flex-templates';
import { PublishReplyResult } from '@/types/review';

const { MessagingApiClient } = messagingApi;

const client = new MessagingApiClient({
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || '',
});

const LINE_MULTICAST_URL = 'https://api.line.me/v2/bot/message/multicast';

type NotificationResult =
  | { accepted: true }
  | { accepted: false; retryable: boolean; status: number | null };

const RICH_MENU_IDS = {
  unbound: process.env.LINE_RICHMENU_UNBOUND_ID || '',
  bound: process.env.LINE_RICHMENU_BOUND_ID || '',
} as const;

export class LineService {
  buildNewReviewNotification(
    lineUserIds: string[],
    store: Store,
    review: Review
  ): string {
    const flexMessage = buildNewReviewFlexMessage(store, review);
    return JSON.stringify({ to: lineUserIds, messages: [flexMessage] });
  }

  async sendNewReviewNotification(
    payload: string,
    retryKey: string,
    signal: AbortSignal
  ): Promise<NotificationResult> {
    let response: Response;
    try {
      response = await fetch(LINE_MULTICAST_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN || ''}`,
          'Content-Type': 'application/json',
          'X-Line-Retry-Key': retryKey,
        },
        body: payload,
        signal,
        redirect: 'error',
      });
    } catch {
      return { accepted: false, retryable: true, status: null };
    }

    if (response.status === 429) {
      const error = await response.json().catch(() => null);
      return {
        accepted: false,
        retryable: error?.message === 'The API rate limit has been exceeded. Try again later.',
        status: response.status,
      };
    }

    await response.body?.cancel().catch(() => {});
    if (
      response.ok ||
      (response.status === 409 && response.headers.has('x-line-accepted-request-id'))
    ) {
      return { accepted: true };
    }

    return { accepted: false, retryable: response.status >= 500, status: response.status };
  }

  async pushTextMessage(lineUserIds: string[], text: string): Promise<void> {
    const uniqueIds = Array.from(new Set(lineUserIds.filter(Boolean)));
    if (uniqueIds.length === 0 || !text.trim()) return;

    await client.multicast({
      to: uniqueIds,
      messages: [{ type: 'text', text: text.trim() }],
    });
  }

  async replyMessages(
    replyToken: string,
    messages: messagingApi.Message[]
  ): Promise<void> {
    if (!replyToken || messages.length === 0) return;

    await client.replyMessage({
      replyToken,
      messages: messages.slice(0, 5),
    });
  }

  async replyText(replyToken: string, text: string): Promise<void> {
    if (!replyToken || !text.trim()) return;
    await this.replyMessages(replyToken, [{ type: 'text', text: text.trim() }]);
  }

  async replyPublishReceipt(
    replyToken: string,
    result: PublishReplyResult
  ): Promise<void> {
    const receiptFlex = buildPublishReceiptFlexMessage(result);
    await this.replyMessages(replyToken, [
      receiptFlex as unknown as messagingApi.Message,
    ]);
  }

  async switchUserRichMenu(
    lineUserId: string,
    state: 'unbound' | 'bound'
  ): Promise<void> {
    const richMenuId = RICH_MENU_IDS[state];
    if (!lineUserId || !richMenuId) {
      return;
    }

    try {
      await client.linkRichMenuIdToUser(lineUserId, richMenuId);
    } catch (error) {
      console.warn(
        `[LineService] Failed to link ${state} rich menu for user ${lineUserId}:`,
        error
      );
    }
  }

  async getUserProfile(
    lineUserId: string
  ): Promise<{ displayName: string; pictureUrl?: string } | null> {
    try {
      const profile = await client.getProfile(lineUserId);
      return {
        displayName: profile.displayName,
        pictureUrl: profile.pictureUrl,
      };
    } catch (error) {
      console.warn(`[LineService] Failed to get profile for ${lineUserId}:`, error);
      return null;
    }
  }
}

export const lineService = new LineService();
