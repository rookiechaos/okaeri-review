import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { PersonaType, Prisma, UserRole } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireLineUser } from '@/lib/auth/line-user';
import { readGoogleBindSession } from '@/lib/auth/oauth-session';
import { lineService } from '@/services/line.service';

export const runtime = 'nodejs';

interface BindStoreRequestBody {
  sessionId?: string;
  googleLocationId?: string;
  personaType?: PersonaType;
  signatureMenu?: string;
}

const VALID_PERSONAS: PersonaType[] = ['izakaya', 'ramen', 'fine_dining'];

export async function POST(req: NextRequest) {
  const auth = await requireLineUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }
  const { lineUserId, displayName } = auth.user;

  let body: BindStoreRequestBody | null;
  try {
    body = (await req.json()) as BindStoreRequestBody | null;
  } catch {
    return NextResponse.json(
      { error: 'リクエスト形式が不正です。' },
      { status: 400 }
    );
  }

  const {
    sessionId,
    googleLocationId,
    personaType = 'izakaya',
    signatureMenu,
  } = body ?? {};

  if (
    typeof sessionId !== 'string' || !sessionId ||
    typeof googleLocationId !== 'string' || !googleLocationId ||
    (signatureMenu !== undefined && typeof signatureMenu !== 'string')
  ) {
    return NextResponse.json(
      { error: '必要な店舗情報が不足しています。' },
      { status: 400 }
    );
  }

  if (!VALID_PERSONAS.includes(personaType)) {
    return NextResponse.json(
      { error: '不正な店舗タイプが指定されました。' },
      { status: 400 }
    );
  }

  const session = readGoogleBindSession(sessionId, lineUserId);
  if (!session) {
    return NextResponse.json(
      {
        error:
          '認証セッションが無効または期限切れです。もう一度Googleログインからお試しください。',
      },
      { status: 401 }
    );
  }

  const matchedLocation = session.locations.find(
    (loc) => loc.googleLocationId === googleLocationId
  );
  if (!matchedLocation) {
    return NextResponse.json(
      { error: '選択された店舗の権限が確認できませんでした。' },
      { status: 403 }
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Use the store row to serialize reconnects for an existing location.
      await tx.$queryRaw`SELECT id FROM stores WHERE google_location_id = ${googleLocationId} FOR UPDATE`;
      const existingStore = await tx.store.findUnique({
        where: { googleLocationId },
        select: {
          id: true,
          googleAccountId: true,
          googleRefreshToken: true,
          users: {
            where: { lineUserId, role: UserRole.owner },
            select: { id: true },
          },
        },
      });
      const owner = existingStore?.users[0];
      if (existingStore && !owner) {
        return {
          ok: false,
          status: 403,
          error: 'この店舗を連携し直すには、登録済みのオーナーのLINEアカウントをお使いください。',
        } as const;
      }

      const previousRefreshToken = existingStore?.googleAccountId === matchedLocation.googleAccountId
        ? existingStore.googleRefreshToken
        : '';
      const googleRefreshToken = session.refreshToken || previousRefreshToken;
      if (!googleRefreshToken) {
        return {
          ok: false,
          status: 400,
          error: 'Googleからの長期アクセス許可（Refresh Token）が取得できませんでした。Googleアカウントのセキュリティ設定から一度アプリ連携を解除し、再度お試しください。',
        } as const;
      }

      const settings = {
        googleAccountId: matchedLocation.googleAccountId,
        storeName: matchedLocation.storeName,
        personaType,
        signatureMenu: signatureMenu?.trim() || null,
        googleAccessToken: session.accessToken,
        googleRefreshToken,
        tokenExpiresAt: new Date(session.expiresAt),
        isActive: true,
      };
      const select = { id: true, storeName: true, inviteCode: true };
      if (existingStore && owner) {
        const store = await tx.store.update({
          where: { id: existingStore.id },
          data: {
            ...settings,
            users: {
              update: {
                where: { id: owner.id },
                data: { displayName, notifyEnabled: true },
              },
            },
          },
          select,
        });
        return { ok: true, store } as const;
      }

      const store = await tx.store.create({
        data: {
          ...settings,
        googleLocationId,
          inviteCode: crypto.randomBytes(16).toString('hex'),
          users: { create: { lineUserId, displayName, role: UserRole.owner } },
        },
        select,
      });
      return { ok: true, store } as const;
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const { store } = result;

    await lineService.switchUserRichMenu(lineUserId, 'bound');

    const liffId = process.env.NEXT_PUBLIC_LIFF_ID || '';
    const inviteUrl = `https://liff.line.me/${liffId}/invite?code=${store.inviteCode}`;

    await lineService.pushTextMessage(
      [lineUserId],
      [
        `🎉 「${store.storeName}」の連携が完了しました！`,
        'これから新しいGoogle口コミが届き次第、AIが返信案を作成してこちらのLINEにお知らせします。',
        '',
        '👫 【ご夫婦・スタッフと共有する場合】',
        '以下の招待リンクをパートナーの方のLINEに送って開いてもらうと、同じ店舗の口コミ通知を2人で同時に受け取れます：',
        inviteUrl,
      ].join('\n')
    ).catch(() => {
      console.warn('[API POST /stores/bind] Could not send the binding notification.');
    });

    return NextResponse.json({
      ok: true,
      storeId: store.id,
      inviteCode: store.inviteCode,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: '店舗の連携が更新されました。時間をおいて再度お試しください。' },
        { status: 409 }
      );
    }
    console.error('[API POST /stores/bind] Error:', error);
    return NextResponse.json(
      { error: '店舗情報の保存中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
