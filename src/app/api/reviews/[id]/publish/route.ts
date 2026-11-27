import { NextRequest, NextResponse } from 'next/server';
import { requireLineUser } from '@/lib/auth/line-user';
import { reviewWorkflowService } from '@/services/review-workflow.service';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, message: auth.message },
      { status: auth.status }
    );
  }

  const { id: reviewId } = await params;
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { ok: false, message: 'リクエスト形式が不正です。' },
      { status: 400 }
    );
  }

  const { customReplyText, draftChoice } = body as Record<string, unknown>;

  if (
    !reviewId ||
    (customReplyText !== undefined && typeof customReplyText !== 'string') ||
    (draftChoice !== undefined && draftChoice !== 'a' && draftChoice !== 'b')
  ) {
    return NextResponse.json(
      { ok: false, message: 'リクエストの内容が不正です。' },
      { status: 400 }
    );
  }

  if (customReplyText !== undefined && customReplyText.trim().length > 4096) {
    return NextResponse.json(
      { ok: false, message: '返信文は4096文字以内で入力してください。' },
      { status: 400 }
    );
  }

  try {
    const result = await reviewWorkflowService.publishReviewReply({
      reviewId,
      operatorLineUserId: auth.user.lineUserId,
      customReplyText,
      draftChoice,
    });

    if (!result.ok) {
      const statusMap: Record<string, number> = {
        NOT_FOUND: 404,
        ALREADY_PUBLISHED: 409,
        IN_PROGRESS: 409,
        EMPTY_TEXT: 400,
        TOKEN_EXPIRED: 401,
        GOOGLE_API_ERROR: 502,
      };
      return NextResponse.json(result, {
        status: statusMap[result.code] ?? 400,
      });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error(`[API POST /reviews/${reviewId}/publish] Error:`, error);
    return NextResponse.json(
      {
        ok: false,
        message: 'サーバーエラーが発生しました。時間をおいて再度お試しください。',
      },
      { status: 500 }
    );
  }
}
