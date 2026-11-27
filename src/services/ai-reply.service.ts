import OpenAI from 'openai';
import { PersonaType } from '@prisma/client';
import {
  buildReviewReplySystemPrompt,
  buildReviewReplyUserPrompt,
} from '@/lib/ai/prompts';
import { AiGeneratedDrafts } from '@/types/review';

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const DEFAULT_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

export interface GenerateReplyDraftsInput {
  storeName: string;
  personaType: PersonaType;
  signatureMenu?: string | null;
  reviewerName: string;
  rating: number;
  reviewComment?: string | null;
}

const REPLY_DRAFTS_JSON_SCHEMA = {
  name: 'google_review_reply_drafts',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      detected_language: {
        type: 'string',
        description: '口コミの言語コード（例: ja, en, zh, ko。コメントなしの場合は ja）',
      },
      translated_review_ja: {
        type: 'string',
        description:
          '外国語口コミの場合のみ自然な日本語訳を入れる。日本語またはコメントなしの場合は空文字',
      },
      draft_a: {
        type: 'string',
        description: 'パターンAの返信文（お客様のコメントに深く寄り添う丁寧なバージョン）',
      },
      draft_b: {
        type: 'string',
        description: 'パターンBの返信文（少し簡潔で読みやすいバージョン）',
      },
      owner_advice: {
        type: 'string',
        description: '店主へのワンポイントアドバイス（40〜80文字程度）',
      },
    },
    required: [
      'detected_language',
      'translated_review_ja',
      'draft_a',
      'draft_b',
      'owner_advice',
    ],
    additionalProperties: false,
  },
} as const;

export class AiReplyService {
  async generateReplyDrafts(
    input: GenerateReplyDraftsInput,
    signal: AbortSignal
  ): Promise<AiGeneratedDrafts> {
    const systemPrompt = buildReviewReplySystemPrompt({
      storeName: input.storeName,
      personaType: input.personaType,
      signatureMenu: input.signatureMenu,
    });

    const userPrompt = buildReviewReplyUserPrompt({
      reviewerName: input.reviewerName,
      rating: input.rating,
      reviewComment: input.reviewComment,
    });

    const completion = await openai.chat.completions.create(
      {
        model: DEFAULT_MODEL,
        temperature: 0.4,
        max_tokens: 1200,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: REPLY_DRAFTS_JSON_SCHEMA,
        },
      },
      { maxRetries: 0, signal }
    );

    const rawContent = completion.choices[0]?.message?.content;
    if (!rawContent) {
      throw new Error('[AiReplyService] Empty response content from OpenAI');
    }

    const parsed = JSON.parse(rawContent) as AiGeneratedDrafts;

    return {
      detected_language: (parsed.detected_language || 'ja').toLowerCase().trim(),
      translated_review_ja: parsed.translated_review_ja?.trim() || '',
      draft_a: this.sanitizeForGooglePolicy(parsed.draft_a),
      draft_b: this.sanitizeForGooglePolicy(parsed.draft_b),
      owner_advice: parsed.owner_advice?.trim() || '',
    };
  }

  private sanitizeForGooglePolicy(text: string): string {
    if (!text) return '';
    return text
      .replace(/https?:\/\/[^\s]+/gi, '')
      .replace(/www\.[^\s]+/gi, '')
      .replace(/\b0\d{1,4}-\d{1,4}-\d{3,4}\b/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
}

export const aiReplyService = new AiReplyService();
