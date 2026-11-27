import { NextRequest, NextResponse } from 'next/server';
import { requireLineUser } from '@/lib/auth/line-user';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';

const responseHeaders = { 'Cache-Control': 'private, no-store' };

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await params;

  if (!id) {
    return NextResponse.json(
      { error: '口コミIDが指定されていません。' },
      { status: 400 }
    );
  }

  try {
    const review = await prisma.review.findFirst({
      where: {
        id,
        store: { users: { some: { lineUserId: auth.user.lineUserId } } },
      },
      select: {
        id: true,
        reviewerName: true,
        rating: true,
        reviewComment: true,
        translatedCommentJa: true,
        aiDraftA: true,
        aiDraftB: true,
        ownerAdvice: true,
        finalReplyText: true,
        status: true,
        store: {
          select: {
            storeName: true,
          },
        },
      },
    });

    if (!review) {
      return NextResponse.json(
        { error: '対象の口コミが見つかりませんでした。' },
        { status: 404, headers: responseHeaders }
      );
    }

    return NextResponse.json({ review }, { headers: responseHeaders });
  } catch (error) {
    console.error(`[API GET /reviews/${id}] Error:`, error);
    return NextResponse.json(
      { error: '口コミ情報の取得中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
