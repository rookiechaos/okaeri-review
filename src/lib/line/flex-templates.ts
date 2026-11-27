import {
  FlexBubble,
  FlexComponent,
  FlexMessage,
} from '@line/bot-sdk';
import { Review, Store } from '@prisma/client';
import { PublishReplyResult } from '@/types/review';

const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || '';

function buildLiffUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `https://liff.line.me/${LIFF_ID}${cleanPath}`;
}

function truncateText(text: string | null | undefined, maxLength: number): string {
  if (!text) return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength)}...`;
}

function formatStarRating(rating: number): string {
  const clamped = Math.max(1, Math.min(5, Math.round(rating)));
  return `${'★'.repeat(clamped)}${'☆'.repeat(5 - clamped)} (${clamped}.0)`;
}

function getCardTheme(rating: number) {
  if (rating <= 2) {
    return {
      headerBg: '#D32F2F',
      headerTitle: `⚠️ 要対応：低評価の口コミ (★${rating})`,
      starColor: '#D32F2F',
      primaryBtnColor: '#37474F',
    };
  }
  if (rating === 3) {
    return {
      headerBg: '#ED6C02',
      headerTitle: `📝 新しい口コミが届きました (★3)`,
      starColor: '#ED6C02',
      primaryBtnColor: '#06C755',
    };
  }
  return {
    headerBg: '#06C755',
    headerTitle: `🎉 高評価の口コミが届きました (★${rating})`,
    starColor: '#F59E0B',
    primaryBtnColor: '#06C755',
  };
}

export function buildNewReviewFlexMessage(
  store: Store,
  review: Review
): FlexMessage {
  const theme = getCardTheme(review.rating);
  const hasComment = Boolean(review.reviewComment?.trim());
  const hasTranslation = Boolean(review.translatedCommentJa?.trim());
  const draftPreview =
    truncateText(review.aiDraftA, 220) ||
    '（返信案の生成に失敗しました。編集画面から作成してください）';

  const bodyContents: FlexComponent[] = [
    {
      type: 'text',
      text: `${store.storeName} ｜ ${review.reviewerName} 様`,
      size: 'xs',
      color: '#6B7280',
      wrap: true,
    },
    {
      type: 'text',
      text: formatStarRating(review.rating),
      size: 'md',
      weight: 'bold',
      color: theme.starColor,
      margin: 'xs',
    },
    {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#F9FAFB',
      cornerRadius: 'md',
      paddingAll: 'md',
      margin: 'md',
      contents: [
        {
          type: 'text',
          text: hasComment
            ? truncateText(review.reviewComment, 150)
            : '（コメントなし・星評価のみの投稿です）',
          size: 'sm',
          color: hasComment ? '#111827' : '#9CA3AF',
          wrap: true,
        },
        ...(hasTranslation
          ? ([
              {
                type: 'separator',
                margin: 'sm',
                color: '#E5E7EB',
              },
              {
                type: 'text',
                text: `🇯🇵 日本語訳：${truncateText(review.translatedCommentJa, 150)}`,
                size: 'xs',
                color: '#374151',
                wrap: true,
                margin: 'sm',
              },
            ] as FlexComponent[])
          : []),
      ],
    },
    {
      type: 'box',
      layout: 'vertical',
      margin: 'lg',
      contents: [
        {
          type: 'text',
          text: '🤖 AI返信案（そのまま送信可能）',
          size: 'xs',
          weight: 'bold',
          color: '#059669',
        },
        {
          type: 'text',
          text: draftPreview,
          size: 'sm',
          color: '#1F2937',
          wrap: true,
          margin: 'xs',
        },
      ],
    },
  ];

  if (review.rating <= 2 && review.ownerAdvice) {
    bodyContents.push({
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FEF2F2',
      cornerRadius: 'md',
      paddingAll: 'sm',
      margin: 'md',
      contents: [
        {
          type: 'text',
          text: `💡 PRアドバイス：${truncateText(review.ownerAdvice, 100)}`,
          size: 'xs',
          color: '#991B1B',
          wrap: true,
        },
      ],
    });
  }

  const bubble: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: theme.headerBg,
      paddingAll: 'md',
      contents: [
        {
          type: 'text',
          text: theme.headerTitle,
          color: '#FFFFFF',
          weight: 'bold',
          size: 'sm',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: 'lg',
      contents: bodyContents,
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: 'md',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: theme.primaryBtnColor,
          height: 'sm',
          action: {
            type: 'postback',
            label: '✅ この内容で返信する',
            data: `action=publish_reply&reviewId=${review.id}&draft=a`,
            displayText: 'AI返信案でGoogleに返信します...',
          },
        },
        {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: {
            type: 'uri',
            label: '✏️ 文面を編集・別案(B)を見る',
            uri: buildLiffUrl(`/reviews/${review.id}`),
          },
        },
      ],
    },
  };

  return {
    type: 'flex',
    altText: `【${store.storeName}】★${review.rating}の新しい口コミが届きました`,
    contents: bubble,
  };
}

export function buildPublishReceiptFlexMessage(
  result: PublishReplyResult
): FlexMessage {
  if (result.ok) {
    const bubble: FlexBubble = {
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'lg',
        contents: [
          {
            type: 'text',
            text: '✅ Googleへの返信が完了しました',
            weight: 'bold',
            size: 'sm',
            color: '#059669',
          },
          {
            type: 'text',
            text: `対象：${result.reviewerName} 様（★${result.rating}）`,
            size: 'xs',
            color: '#4B5563',
            margin: 'sm',
          },
          {
            type: 'separator',
            margin: 'md',
          },
          {
            type: 'text',
            text: truncateText(result.finalReplyText, 160),
            size: 'xs',
            color: '#374151',
            wrap: true,
            margin: 'md',
          },
          {
            type: 'text',
            text: '※Googleマップ上の反映には数分かかる場合があります。',
            size: 'xxs',
            color: '#9CA3AF',
            wrap: true,
            margin: 'md',
          },
        ],
      },
    };

    return {
      type: 'flex',
      altText: `✅ ${result.reviewerName}様の口コミへの返信が完了しました`,
      contents: bubble,
    };
  }

  const isAlreadyReplied = result.code === 'ALREADY_PUBLISHED';
  const isTokenExpired = result.code === 'TOKEN_EXPIRED';

  const titleText = isAlreadyReplied
    ? 'ℹ️ すでに返信済みです'
    : '⚠️ 返信を完了できませんでした';

  const detailText =
    isAlreadyReplied && result.repliedByName
      ? `${result.repliedByName}さんがすでにこの口コミへ返信を完了しています。`
      : result.message;

  const bubble: FlexBubble = {
    type: 'bubble',
    size: 'kilo',
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: 'lg',
      contents: [
        {
          type: 'text',
          text: titleText,
          weight: 'bold',
          size: 'sm',
          color: isAlreadyReplied ? '#2563EB' : '#DC2626',
        },
        {
          type: 'text',
          text: detailText,
          size: 'xs',
          color: '#374151',
          wrap: true,
          margin: 'sm',
        },
      ],
    },
    ...(isTokenExpired
      ? {
          footer: {
            type: 'box',
            layout: 'vertical',
            paddingAll: 'md',
            contents: [
              {
                type: 'button',
                style: 'primary',
                color: '#2563EB',
                height: 'sm',
                action: {
                  type: 'uri',
                  label: 'Googleアカウントを再連携する',
                  uri: buildLiffUrl('/bind'),
                },
              },
            ],
          },
        }
      : {}),
  };

  return {
    type: 'flex',
    altText: titleText,
    contents: bubble,
  };
}
