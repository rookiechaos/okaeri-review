# おかえりレビュー | Okaeri Review

[日本語](#日本語) · [デモ](#デモで見る操作の流れ) · [English](#english)

## 日本語

おかえりレビューは、日本の個人経営やご夫婦で営む飲食店向けに、Google マップの口コミを LINE で管理・返信するためのツールです。Google ビジネス プロフィールの新着口コミを確認し、お店の雰囲気に合わせた返信案を AI が2件作成して、LINE で通知します。店主は返信案を編集してから Google に公開でき、家族やスタッフを招待して同じ店舗を管理できます。

外国語の口コミには、通知に日本語訳を添え、原文の言語と日本語を併記した返信案を作成できます。居酒屋、ラーメン店、高級和食店向けの文体を選べます。

[飲食店向け ご利用ガイド](docs/restaurant-guide.ja.md)

### デモで見る操作の流れ

架空の居酒屋と2名のテストユーザーで、店舗連携から口コミへの返信までを確認しました。画面はローカルの検証環境で撮影したものです。データの保存には一時的な PostgreSQL を使用し、Google、LINE、OpenAI とのやり取りはローカルの模擬サービスで再現しました。

![店舗連携から口コミへの返信までの流れと検証結果](pics/00-sandbox-overview.png)

#### 1. Google ビジネス プロフィールと店舗を連携する

「Googleアカウントで連携する」を押し、デモ用の確認画面で許可します。対象の店舗と返信の文体を選び、必要に応じて看板メニューを入力して連携を完了します。

| Google 連携を開始 | 連携を許可 |
| :---: | :---: |
| [<img src="pics/01-connect-google.png" alt="Google アカウントで連携を始める画面" width="260">](pics/01-connect-google.png) | [<img src="pics/02-simulated-google-consent.png" alt="Google 連携の許可を確認するデモ画面" width="260">](pics/02-simulated-google-consent.png) |

| 店舗と返信の文体を設定 | 店舗連携が完了 |
| :---: | :---: |
| [<img src="pics/03-store-settings.png" alt="店舗、返信の文体、看板メニューの設定画面" width="260">](pics/03-store-settings.png) | [<img src="pics/04-store-connected.png" alt="店舗連携の完了画面" width="260">](pics/04-store-connected.png) |

#### 2. 家族やスタッフを招待する

店主は LINE に届いた招待リンクを家族やスタッフに共有します。招待された人がリンクを開いて参加すると、店主とメンバーの両方が新着口コミの通知を受け取れます。

| 招待を確認 | 店舗に参加 |
| :---: | :---: |
| [<img src="pics/05-partner-invite.png" alt="招待された店舗と招待者を確認する画面" width="260">](pics/05-partner-invite.png) | [<img src="pics/06-partner-joined.png" alt="招待された店舗への参加完了画面" width="260">](pics/06-partner-joined.png) |

#### 3. 新着口コミと返信案を確認する

定期取得で英語と日本語の口コミが1件ずつ取り込まれ、それぞれ2つの返信案が作成されました。LINE の通知から口コミ画面を開き、返信案を選んで文章を編集します。画面内の英語は、口コミの原文と日英併記の返信案です。

| 口コミの原文・日本語訳・返信案 | 返信内容を編集 |
| :---: | :---: |
| [<img src="pics/07-review-drafts.png" alt="英語の口コミ、日本語訳、2つの返信案を確認する画面" width="260">](pics/07-review-drafts.png) | [<img src="pics/08-edited-reply.png" alt="返信案を選択して文章を編集する画面" width="260">](pics/08-edited-reply.png) |

#### 4. 返信を公開する

1件目は画面で編集した返信を送信し、2件目は LINE のボタン操作を再現した Webhook で返信案 B を送信しました。模擬 Google サービスにそれぞれ1回届き、両方の口コミが返信済みになりました。

| 編集した返信の送信完了 | LINE から送信した口コミの返信済み表示 |
| :---: | :---: |
| [<img src="pics/09-reply-published.png" alt="編集した返信を送信した後の完了画面" width="260">](pics/09-reply-published.png) | [<img src="pics/10-webhook-reply-verified.png" alt="LINE 経由で送信した口コミの返信済み画面" width="260">](pics/10-webhook-reply-verified.png) |

#### 検証結果とサービスの呼び出し履歴

月次レポートでは2件中2件が返信済みと表示されました。同じ返信の再送信を防止し、作成から31日経った口コミの本文と日本語訳が消去されることも確認しました。

![Google の認証、返信案の生成、LINE 通知、返信の送信を記録した呼び出し履歴](pics/11-provider-trace.png)

### 外部サービスの設定

1. **LINE** — LINE 公式アカウントで Messaging API を有効にします。同じプロバイダー配下の LINE ログインチャネルに、`openid` と `profile` スコープを持つ LIFF アプリを追加します。こうすることで、両チャネルで同じ LINE ユーザー ID を使用できます。`LINE_LOGIN_CHANNEL_ID` に LINE ログインチャネルの ID、`NEXT_PUBLIC_LIFF_ID` に LIFF アプリの ID を設定します。Webhook URL に `https://your-domain.example/api/webhook/line` を設定し、Webhook を有効にします。あいさつと応答をアプリ側で行う場合は、LINE Official Account Manager で既定の「あいさつメッセージ」と「応答メッセージ」を無効にします。[LIFF の設定](https://developers.line.biz/ja/docs/liff/registering-liff-apps/) · [LINE ユーザー ID](https://developers.line.biz/ja/docs/messaging-api/getting-user-ids/) · [Webhook の設定](https://developers.line.biz/ja/docs/messaging-api/building-bot/)
2. **LIFF のルーティング** — エンドポイントには、`https://your-domain.example/` のように、HTTPS でデプロイしたアプリのルート URL を設定します。アプリは LIFF URL に `/bind`、`/invite`、`/reviews/{id}` のいずれかを追加します。LINE では、設定したエンドポイントと遷移先ページの両方で `liff.init()` を実行する必要があります。ルート URL で LIFF の初回リダイレクトを処理し、遷移先ページで LINE のログイン情報を取得します。[LIFF のリダイレクト](https://developers.line.biz/ja/docs/liff/opening-liff-app/)
3. **Google Cloud** — Google ビジネス プロフィール API の利用承認を受け、My Business Account Management API、My Business Business Information API、Google My Business API を有効にします。ウェブアプリ用の OAuth クライアントを作成し、`https://your-domain.example/api/auth/google/callback` を承認済みのリダイレクト URI として登録します。`GOOGLE_REDIRECT_URI` にも同じ URL を設定します。外部向けアプリがテスト公開中の場合、ビジネス プロフィールのスコープで発行されたリフレッシュトークンは7日で失効します。店舗の利用開始前に OAuth 同意画面を本番公開用に設定します。[API の基本設定](https://developers.google.com/my-business/content/basic-setup?hl=ja) · [OAuth の実装](https://developers.google.com/my-business/content/implement-oauth?hl=ja) · [トークンの有効期限](https://developers.google.com/identity/protocols/oauth2?hl=ja#expiration)

### ローカルでの起動

プロジェクトのルートで依存関係をインストールし、環境変数のテンプレートをコピーします。

```sh
npm install
cp .env.example .env
```

[環境変数の例](.env.example)を参照して、PostgreSQL、LINE、Google OAuth、OpenAI の設定値を入力します。`db:push` には開発用のデータベースを使用します。LINE と Google のコールバックにはデプロイ先またはトンネルの HTTPS URL を使用し、各コンソールに対応する URL を登録します。

```sh
npm run db:generate
npm run db:push
npm run dev
```

開発サーバーは `http://localhost:3000` で起動します。Webhook をテストする場合は、別のターミナルで `cloudflared tunnel --url http://localhost:3000` を実行して公開できます。

### 定期取得

[vercel.json](vercel.json) は、`/api/cron/poll-reviews` を15分ごとに実行する設定です。Vercel プロジェクトに `CRON_SECRET` を設定すると、Vercel が認証ヘッダーにその値を付けて送信します。15分間隔で実行するには、1日に複数回の実行に対応した Vercel プランが必要です。定期取得の際には、作成から30日を超えたレコードに保存されている口コミ本文と日本語訳も消去します。[Vercel Cron の制限](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Cron の認証](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#securing-cron-jobs)

口コミはページ単位で保存し、保存が終わった時点の取得位置を店舗ごとに記録します。処理時間内に取得しきれなかったページは次回に引き継ぎます。最初の取得は店舗連携の7日前までを対象とし、実行時点から最長30日分です。以降は最後に完了した取得位置を基準に、中断中の新着分も取り込みます。

新着口コミの LINE 通知が一時的に失敗した場合は、同じ送信内容と再試行キーで送信間隔を延ばしながら再試行します。再試行は最初の送信から24時間以内です。LINE がすでに受け付けた通知は送信済みとして扱います。

この更新より前に失敗し、返信案が残っている口コミは、LINE のトークで通知の有無を個別に確認してください。

既存のデータベースを使う場合は、デプロイ前に `npm run db:push` で取得位置と再試行用の項目を追加します。

### ディレクトリ構成

| パス | 内容 |
| --- | --- |
| `src/app/(liff)/` | 店舗連携、招待への参加、口コミ返信の編集を行う LINE 画面 |
| `src/app/api/` | Google OAuth、店舗設定、招待、口コミ詳細と返信公開、LINE Webhook、定期取得 |
| `src/services/` | 同時公開を防ぐ口コミ処理、Google トークンの更新、LINE のプッシュと応答、OpenAI による JSON 形式の返信案生成 |
| `src/lib/` | 共有 Prisma クライアント、AI 返信用プロンプト、AES-256-GCM で暗号化した OAuth セッション、LIFF のコンテキスト、LINE Flex Message のテンプレート |
| `src/types/` | 口コミと返信に関する共通の型定義 |
| [prisma/schema.prisma](prisma/schema.prisma) | 店舗、メンバー、口コミの PostgreSQL モデル |
| [vercel.json](vercel.json) | Vercel の定期実行設定 |

## English

Okaeri Review helps independent restaurants in Japan manage and reply to Google Maps reviews from LINE. It checks the restaurant's Google Business Profile for new reviews, prepares two AI reply drafts in a tone suited to the restaurant, and sends a LINE notification. The owner can edit a draft before publishing it to Google and invite a partner or staff member to manage the same location.

For reviews in other languages, the app can include a Japanese translation in the notification and draft a bilingual reply. Reply styles are available for izakaya, ramen shops, and fine dining.

### Set up the external services

1. **LINE** — Enable the Messaging API for your LINE Official Account. Add a LIFF app with the `openid` and `profile` scopes to a LINE Login channel under the same provider, so both channels use the same LINE user IDs. Set `LINE_LOGIN_CHANNEL_ID` to the LINE Login channel ID and `NEXT_PUBLIC_LIFF_ID` to the LIFF app ID. Set the webhook URL to `https://your-domain.example/api/webhook/line` and enable webhooks. If the app handles greetings and replies, turn off the default greeting and auto-response messages in LINE Official Account Manager. [LIFF setup](https://developers.line.biz/en/docs/liff/registering-liff-apps/) · [LINE user IDs](https://developers.line.biz/en/docs/messaging-api/getting-user-ids/) · [Webhook setup](https://developers.line.biz/en/docs/messaging-api/building-bot/)
2. **LIFF routing** — Set the LIFF endpoint to the root URL of your HTTPS deployment, for example `https://your-domain.example/`. The app appends `/bind`, `/invite`, or `/reviews/{id}` to the LIFF URL. LINE requires `liff.init()` at the configured endpoint as well as the destination page. The root URL initializes the SDK for the first redirect. The destination page initializes it to access the LINE login token. [LIFF redirects](https://developers.line.biz/en/docs/liff/opening-liff-app/)
3. **Google Cloud** — Obtain access to the Google Business Profile APIs and enable the My Business Account Management API, My Business Business Information API, and Google My Business API. Create a web OAuth client and register `https://your-domain.example/api/auth/google/callback` as an authorized redirect URI. Set `GOOGLE_REDIRECT_URI` to that exact URL. For external apps in Testing, refresh tokens for the Business Profile scope expire after seven days. Configure the consent screen for production before onboarding restaurants. [Business Profile setup](https://developers.google.com/my-business/content/basic-setup) · [OAuth setup](https://developers.google.com/my-business/content/implement-oauth) · [Token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)

### Run locally

From the project root, install the dependencies and copy the environment template.

```sh
npm install
cp .env.example .env
```

Fill in [the environment variables](.env.example) for PostgreSQL, LINE, Google OAuth, and OpenAI. Use a development database for `db:push`. Use the deployed HTTPS URL or an HTTPS tunnel for LINE and Google callbacks, and register the corresponding URLs in both consoles.

```sh
npm run db:generate
npm run db:push
npm run dev
```

The development server runs at `http://localhost:3000`. To expose it for webhook testing, you can run `cloudflared tunnel --url http://localhost:3000` in a second terminal.

### Scheduled polling

[vercel.json](vercel.json) schedules `/api/cron/poll-reviews` every 15 minutes. Set `CRON_SECRET` in your Vercel project so Vercel sends it in the authorization header. The 15-minute schedule requires a Vercel plan that supports sub-daily cron jobs. The polling job also clears stored original review text and Japanese translations from records created more than 30 days ago. [Vercel cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Cron authentication](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#securing-cron-jobs)

Reviews are saved one page at a time. Each location records its position after the page is saved, so the next run can pick up where the last one stopped. The first scan looks back seven days before the location was connected, for up to 30 days before the run. Later scans use the last completed checkpoint to catch up after interruptions.

For transient LINE delivery errors, new-review notifications retry with backoff and reuse the original payload and retry key. Retries stay within 24 hours of the first attempt. A notification already accepted by LINE is treated as sent.

For reviews that failed before this update and already have reply drafts, check the LINE chat for the original notification.

For an existing database, run `npm run db:push` before deployment to add the polling and retry fields.

### Project structure

| Path | Contents |
| --- | --- |
| `src/app/(liff)/` | LINE screens for connecting a location, accepting an invitation, and editing review replies |
| `src/app/api/` | Google OAuth, location setup, invitations, review details and publishing, LINE webhooks, and scheduled polling |
| `src/services/` | Review workflow with a concurrent publishing guard, Google token refresh, LINE push and reply messages, and OpenAI JSON drafts |
| `src/lib/` | Shared Prisma client, AI reply prompts, AES-256-GCM OAuth sessions, LIFF context, and LINE Flex Message templates |
| `src/types/` | Shared review and reply types |
| [prisma/schema.prisma](prisma/schema.prisma) | PostgreSQL models for locations, members, and reviews |
| [vercel.json](vercel.json) | Vercel cron schedule |
