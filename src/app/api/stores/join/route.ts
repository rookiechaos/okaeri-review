import { NextRequest, NextResponse } from 'next/server';
import { UserRole } from '@prisma/client';
import { requireLineUser } from '@/lib/auth/line-user';
import { prisma } from '@/lib/db';
import { lineService } from '@/services/line.service';

export const runtime = 'nodejs';

const MAX_MEMBERS_PER_STORE = 5;

interface JoinStoreRequestBody {
  inviteCode?: string;
}

export async function GET(req: NextRequest) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const code = req.nextUrl.searchParams.get('code')?.trim();

  if (!code) {
    return NextResponse.json(
      { error: '招待コードが指定されていません。' },
      { status: 400 }
    );
  }

  try {
    const store = await prisma.store.findUnique({
      where: { inviteCode: code },
      select: {
        id: true,
        storeName: true,
        isActive: true,
        users: {
          where: { role: UserRole.owner },
          select: { displayName: true },
          take: 1,
        },
      },
    });

    if (!store || !store.isActive) {
      return NextResponse.json(
        {
          error:
            'この招待リンクは無効か、店舗の連携が解除されています。招待元に新しいリンクをご確認ください。',
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        storeId: store.id,
        storeName: store.storeName,
        inviterName: store.users[0]?.displayName || null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[API GET /stores/join] Error:', error);
    return NextResponse.json(
      { error: '招待情報の取得中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const { lineUserId } = auth.user;
  const displayName = auth.user.displayName?.trim() || undefined;

  let body: JoinStoreRequestBody | null;
  try {
    body = (await req.json()) as JoinStoreRequestBody | null;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。' },
      { status: 400 }
    );
  }

  const inviteCode = typeof body?.inviteCode === 'string' ? body.inviteCode.trim() : '';

  if (!inviteCode) {
    return NextResponse.json(
      { error: '必要なパラメータが不足しています。' },
      { status: 400 }
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock the store before checking the member limit and inserting a member.
      await tx.$queryRaw`SELECT id FROM stores WHERE invite_code = ${inviteCode} FOR UPDATE`;
      const store = await tx.store.findUnique({
        where: { inviteCode },
        select: {
          id: true,
          storeName: true,
          isActive: true,
          users: { select: { id: true, lineUserId: true, role: true, notifyEnabled: true } },
        },
      });

      if (!store || !store.isActive) {
        return { ok: false, status: 404, error: '有効な店舗が見つかりませんでした。' } as const;
      }

      const existingMember = store.users.find((user) => user.lineUserId === lineUserId);
      if (existingMember) {
        await tx.storeUser.update({
          where: { id: existingMember.id },
          data: { displayName, notifyEnabled: true },
        });
        return { ok: true, alreadyJoined: true, store } as const;
      }

      if (store.users.length >= MAX_MEMBERS_PER_STORE) {
        return {
          ok: false,
          status: 403,
          error: `1店舗あたりの共有上限（${MAX_MEMBERS_PER_STORE}名）に達しています。`,
        } as const;
      }

      await tx.storeUser.create({
        data: {
          storeId: store.id,
          lineUserId,
          displayName,
          role: UserRole.partner,
        },
      });
      return { ok: true, alreadyJoined: false, store } as const;
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const { store, alreadyJoined } = result;
    await lineService.switchUserRichMenu(lineUserId, 'bound');

    if (!alreadyJoined) {
      const ownerIds = store.users
        .filter((user) => user.role === UserRole.owner && user.notifyEnabled)
        .map((user) => user.lineUserId);
      const partnerLabel = displayName || 'パートナー';
      const notifications = await Promise.allSettled([
        lineService.pushTextMessage(
          [lineUserId],
          [
            `🎉 「${store.storeName}」の共有メンバーに参加しました！`,
            'これから新しいGoogle口コミが届くと、あなたのLINEにも同時に通知とAI返信案が届きます。',
            '※どちらか一方が返信すると、もう一方にも自動で完了通知が届くため二重返信の心配はありません。',
          ].join('\n')
        ),
        lineService.pushTextMessage(
          ownerIds,
          `👫 【共有完了】${partnerLabel}さんが「${store.storeName}」の口コミ管理メンバーに参加しました！`
        ),
      ]);
      if (notifications.some((notification) => notification.status === 'rejected')) {
        console.warn('[API POST /stores/join] Could not send all invitation notifications.');
      }
    }

    return NextResponse.json({
      ok: true,
      alreadyJoined,
      storeName: store.storeName,
    });
  } catch (error) {
    console.error('[API POST /stores/join] Error:', error);
    return NextResponse.json(
      { error: '店舗への参加処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
