import { NextRequest, NextResponse } from 'next/server';
import { requireLineUser } from '@/lib/auth/line-user';
import { readGoogleBindSession } from '@/lib/auth/oauth-session';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const sessionId = req.nextUrl.searchParams.get('sessionId');

  if (!sessionId) {
    return NextResponse.json(
      { error: 'セッションIDが指定されていません。' },
      { status: 400 }
    );
  }

  const session = readGoogleBindSession(sessionId, auth.user.lineUserId);
  if (!session) {
    return NextResponse.json(
      {
        error:
          '連携セッションの有効期限が切れました。最初からやり直してください。',
      },
      { status: 401 }
    );
  }

  return NextResponse.json(
    { locations: session.locations },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
