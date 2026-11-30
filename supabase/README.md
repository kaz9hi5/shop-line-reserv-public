## Supabase（バックエンド）構成

このリポジトリでは Supabase をバックエンドとして利用します。

### ディレクトリ構成

```
supabase/
├── migrations/          # DB スキーマ（SQL マイグレーション）
│   └── 0000_consolidated_schema.sql  # 全スキーマ統合（public + マルチ店舗 shop_* ブートストラップ）
├── functions/           # Edge Functions（サーバーレス関数）
│   ├── _shared/        # 共通モジュール
│   │   ├── cors.ts     # CORS ヘッダー設定
│   │   ├── line.ts     # LINE Messaging API 送信クライアント
│   │   └── customer-auth.ts  # 顧客向けトークン管理
│   ├── send-line-message/  # LINE メッセージ送信 Edge Function
│   │   └── index.ts    # メイン処理（POST リクエスト受信、LINE メッセージ送信）
│   ├── admin-db-proxy/  # 管理画面データベース操作プロキシ Edge Function
│   │   └── index.ts    # メイン処理（端末情報による権限チェック）
│   ├── line-webhook/   # LINE Webhook 受信 Edge Function
│   │   └── index.ts    # お友達登録・解除イベント処理
│   └── customer-reservation/  # 顧客向け予約操作 Edge Function
│       └── index.ts    # トークン検証付き予約API
├── config.toml          # Supabase CLI 設定ファイル（ローカル開発用）
└── README.md           # このファイル
```

### データベーススキーマ（migrations/）

#### `0000_consolidated_schema.sql` - 統合スキーマ

**テーブル一覧（全 12 テーブル）：**

1. **`app_settings`** - アプリケーション全体の設定（シングルトン）
   - 新規予約・予約変更で選べる時刻の上限（開始の 1〜48 時間前。[files/menu-treatment-spec.md](../files/menu-treatment-spec.md) §1.8）
   - デフォルト営業時間（開始/終了、昼休憩）
   - 予約上限数設定（日毎・時間毎・両方）

2. **`admin_allowed_ips`** - 管理画面アクセス許可 IP アドレス（ホワイトリスト）
   - IP アドレス（主キー）
   - `device_fingerprint` - 端末識別用のデバイスフィンガープリント
   - `staff_id` - スタッフテーブルへの外部キー（オプショナル）
   - `auth_user_id` - Supabase AuthユーザーID（オプショナル、RLS用）
   - 物理削除対応

3. **`staff`** - 店員テーブル
   - 店員 ID（主キー）、名前、ロール（`manager` または `staff`）
   - 店長と店員 n の複数の名前が登録可能
   - 論理削除対応（`deleted_at`）
   - 初期データとして店長レコードが登録済み

4. **`treatments`** - 施術メニュー
   - 名前、概要、施術時間（分）、価格（円）
   - 物理削除対応

5. **`business_days`** - 営業日設定（日毎）
   - 日付（主キー）、`staff_id`（店員 ID）、状態（営業日/休日/定休日）
   - 店員ごとに営業日を設定可能
   - 物理削除対応

6. **`business_hours_overrides`** - 日毎の営業時間上書き設定
   - 日付（主キー）、`staff_id`（店員 ID）、開始/終了時間、昼休憩設定
   - 店員ごとに営業時間を設定可能
   - 物理削除対応

7. **`reservations`** - 予約情報
   - 顧客情報（名前、LINE ユーザー ID、LINE 表示名）
   - 施術情報（スナップショット保存）
   - 予約日時（`start_at`, `end_at`。来店時刻モデルは [files/menu-treatment-spec.md](../files/menu-treatment-spec.md) §1）
   - 予約経路（web/phone/admin）
   - `arrived_at` - 来店確認日時
   - `cancel_token` - キャンセル用トークン（UUID）
   - 論理削除対応（`deleted_at`）

8. **`customer_sessions`** - 顧客向け短期トークン
   - `token`（主キー）
   - `line_user_id` - トークン紐付け
   - `expires_at` - 有効期限
   - 物理削除対応

9. **`customer_action_counters`** - ユーザーアクション回数（LINE ユーザー ID 単位）
   - LINE ユーザー ID（主キー）
   - 予約キャンセル回数、予約変更回数を保持
   - 来店確認時に物理削除（回数リセット）

10. **`line_users`** - LINE ユーザー情報（お友達登録情報）
    - LINE ユーザー ID（主キー）
    - `channel_id`（`line_channels.channel_id` への外部キー）
    - LINE 表示名、名前、プロフィール画像 URL
    - お友達状態（`is_friend`フラグ）
    - お友達解除日時（`unfriended_at`）
    - 予約停止（`reservation_suspended`）。更新ルールは [技術スタック](../files/tech-stack.md) の「`line_users` の更新」
    - LINE Webhook を通じて自動保存

11. **`line_channels`** - LINE チャネル設定（Webhook `destination` 解決用）
    - `channel_id`（主キー、Webhook の `destination`）
    - `shop_id`（紐づく店舗ID）
    - `channel_secret`
    - `channel_access_token`

12. **`line_message_templates`** - LINE メッセージテンプレート
    - テンプレート ID（主キー）
    - `sort_order`（1〜3。役割は [tech-stack.md](../files/tech-stack.md)「LINE メッセージテンプレート管理」）
    - `is_active` - 有効/無効フラグ
    - `content` - メッセージ内容（JSONB）

**主な機能：**

- **自動更新タイムスタンプ**: `set_updated_at()` 関数とトリガー
- **予約スナップショット**: `reservations_apply_treatment_snapshot()` で施術情報をスナップショット保存（[files/menu-treatment-spec.md](../files/menu-treatment-spec.md) §1–§2）

**RLS（Row Level Security）設定**

すべてのテーブルに RLS が有効化されています。`anon` / `authenticated` には業務テーブルでは **SELECT を中心に許可**し、**INSERT/UPDATE/DELETE は許可しません**（書き込みは **`service_role` の Edge Function**）。`reservations` も同じです。条件の詳細は [tech-stack.md](../files/tech-stack.md) の RLS を参照。`customer_sessions` は `anon`/`authenticated` を明示拒否。

**注意**: `service_role` はクライアントに出さないこと。方針の詳細・漏洩パスワード保護は `docs/supabase-setup.md` および `docs/tech-stack.md` を参照。

**Auth（推奨）**: Dashboard → **Authentication** で **Leaked password protection** を有効化（[ドキュメント](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)）。

#### スキーマ運用方針

- 現在の仕様は **`public` 単一スキーマ** を前提に運用します。
- 店舗・チャネル解決は LINE Webhook の `destination` と `line_channels` テーブルで行います。
- 新規構築・運用では、`0000_consolidated_schema.sql` を基準に `line_channels` テーブルへチャネル設定を登録してください。

**来店確認/回数リセット機能**

- **`customer_action_counters`** テーブル: LINE ユーザー ID 単位で予約キャンセル回数（`cancel_count`）と予約変更回数（`change_count`）を保持
  - 予約変更時の論理削除はキャンセル回数にカウントしない（変更回数のみ +1）
  - 来店確認時に物理削除（レコードを削除して回数をリセット）
  - `line_users.is_friend` が true から false になったときも、同じ LINE ユーザー ID の行を物理削除する。詳細は [技術スタック](../files/tech-stack.md) の「`line_users` の更新」
- **`reservations.arrived_at`** カラム: 来店確認日時を記録（`timestamptz`型）
- **`mark_arrived_and_reset_counts(reservation_id)`** 関数: 予約IDを指定して、来店確認（`arrived_at`を設定）と回数リセット（`customer_action_counters`を物理削除）をまとめて実行
  - 予約が見つからない、または既に削除済みの場合はエラーを返す
- **注意**: 来店確認時に`arrived_at`をUPDATEすると、Database Webhookが発火して`send-line-message`が呼ばれる可能性があるが、`send-line-message`関数内で来店確認による更新と判断して予約完了メッセージを送信しない（`arrived_at`が`created_at`より1秒以上後の場合はスキップ）

**LINE ユーザー ID ベースの予約管理**

- **`reservations` テーブルの LINE 関連カラム**:
  - `line_user_id`（必須）: LINE ユーザー ID（主キーとして使用）
  - `line_display_name`（オプショナル）: LINE 表示名
- **`line_users` テーブル**: カラム意味とプロフィール更新ルール（Webhook の INSERT/PATCH、`sync-line-profile` 等）は [技術スタック](../files/tech-stack.md) の「LINE ユーザー ID ベースの予約管理」「`line_users` プロフィールの更新」を参照
- **予約フロー**: 顧客は URL パラメータまたは LIFF で `line_user_id` を取得し、`customer-reservation` Edge Function でトークン検証後に予約操作を実行

### Edge Functions（functions/）

#### `send-line-message` - LINE メッセージ送信 Edge Function

**機能：**

- LINE Messaging API を使用して LINE メッセージを送信する Edge Function
- POST リクエストで `reservation_id` または `to`（LINE ユーザー ID）と `messages` を受け取る
- 予約IDが指定された場合、予約情報を取得してメッセージを自動構築
- CORS 対応（OPTIONS リクエスト対応）
- **来店確認時のメッセージ送信制御**: 来店確認時に`arrived_at`をUPDATEすると、Database Webhookが発火して`send-line-message`が呼ばれる可能性があるが、`arrived_at`が`created_at`より1秒以上後の場合は来店確認による更新と判断し、予約完了メッセージを送信しない

**リクエスト形式（予約ID指定）：**

```json
{
  "reservation_id": "uuid-string"
}
```

**リクエスト形式（直接送信）：**

```json
{
  "to": "U1234567890abcdef1234567890abcdef",
  "messages": [
    {
      "type": "text",
      "text": "予約が確定しました..."
    }
  ]
}
```

**レスポンス形式：**

```json
{
  "ok": true,
  "result": { ... }
}
```

**Secrets（この Function）：** `WEB_APP_URL`、`RESERVE_LIFF_ID`（一覧は「Edge Function Secrets 一覧」参照）。送信用トークンは `line_channels`。

#### `admin-db-proxy` - 管理画面データベース操作プロキシ Edge Function

**機能：**

- 端末情報を取得して権限チェックを行い、データベース操作を実行
- 端末識別: User-Agent、Accept-Language、Accept-Encoding からデバイスフィンガープリントを生成
- 権限チェック: `admin_allowed_ips` テーブルから IP アドレスでレコードを取得し、`staff_id`が紐づいている場合は`staff`テーブルからロールを取得
- セッション自動作成機能: IPチェック後、`auth_user_id`が未設定の場合は自動的にSupabase Authユーザーを作成し、セッションを確立
- ロールベースアクセス制御:
  - 店員（`staff`）: `reservations`、`business_days`、`business_hours_overrides` テーブルのみアクセス可能
  - 店長（`manager`）: すべてのテーブルにアクセス可能

**リクエスト形式：**

```json
{
  "operation": "select|insert|update|delete|rpc",
  "table": "table_name",
  "query": { ... },
  "data": { ... }
}
```

**Secrets（この Function）：** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`（一覧は「Edge Function Secrets 一覧」参照。通常はプラットフォームが注入）

#### `line-webhook` - LINE Webhook 受信 Edge Function

**機能：**

- LINE Webhook イベントを受信し、お友達登録・解除イベントを処理
- 受信した `destination` を `line_channels.channel_id` で照合し、対象店舗（`shop_id`）を確定
- お友達登録時（`follow`）: `is_friend` と `channel_id` を INSERT または PATCH
- お友達解除時（`unfollow`）: `is_friend` と `unfriended_at` を更新
- 表示名・画像 URL は Webhook では設定しない（詳細は [技術スタック](../files/tech-stack.md) の「`line_users` の更新」）
- 署名検証によるセキュリティ確保

**Secrets（この Function）：** 一覧の共通 `SUPABASE_*`。署名検証と店舗解決は `line_channels`。

#### `customer-reservation` - 顧客向け予約操作 Edge Function

**機能：**

- 顧客向け予約操作（作成・閲覧・キャンセル）をトークン検証付きで実行
- トークン発行: `issue-token` エンドポイントで短期トークンを発行（LINE ユーザー ID を検証）
- トークン検証: すべての予約操作でトークンの有効期限をチェック
- 予約操作: `create`, `list`, `get`, `cancel` エンドポイントを提供
- プロフィール同期: `sync-line-profile` で LIFF `getProfile()` 由来の表示名と画像 URL を上書きする（ルールは [技術スタック](../files/tech-stack.md) の「`line_users` の更新」）
- トークンの有効期限は `CUSTOMER_TOKEN_TTL_MINUTES` で制御（未設定時は 3 分）

**重要**: この Edge Function は顧客向けのため、**匿名アクセスを許可する必要があります**。デプロイ時は `--no-verify-jwt` フラグを付けてください：

```bash
supabase functions deploy customer-reservation --no-verify-jwt
```

これにより、認証なしでアクセスできるようになります（Edge Function内で独自のトークン検証を実装しています）。

**エンドポイント：**

- `POST /issue-token`: トークン発行（`line_user_id` を検証）
- `POST /create`: 予約作成（`line_users.name` を `user_name` と同期。既存と同じなら更新しない）
- `POST /list`: 予約一覧取得（日付範囲指定）
- `POST /get`: 予約詳細取得
- `POST /cancel`: 予約キャンセル
- `POST /sync-line-profile`: `line_users` プロフィール同期（要顧客トークン）

**Secrets（この Function）：** `CUSTOMER_TOKEN_TTL_MINUTES`（任意）、共通の `SUPABASE_*`（一覧参照）

#### `_shared/cors.ts` - CORS ヘッダー設定

- Edge Functions 用の CORS ヘッダーを定義
- `access-control-allow-origin`, `access-control-allow-headers`, `access-control-allow-methods` を設定

#### `_shared/line.ts` - LINE Messaging API 送信クライアント

- LINE Messaging API を使用してメッセージを送信する共通関数
- 呼び出し元が渡した `line_channels.channel_access_token` で LINE Messaging API を呼ぶ
- HTTP リクエストで LINE Messaging API を呼び出し
- プッシュメッセージの送信に対応

#### `_shared/customer-auth.ts` - 顧客向けトークン管理

- `ensureLineUserIsFriend`: `line_users.is_friend = true` のみ許可（未登録・解除は拒否。LIFF 自動登録はしない）
- `assertReservationNotSuspended`: `reservation_suspended = true` は拒否。ルールは [技術スタック](../files/tech-stack.md) の「`line_users` の更新」
- `issueCustomerToken`: 友だち確認と予約停止確認のあと、短期トークンを発行して`customer_sessions`テーブルに保存
- `verifyCustomerToken`: トークンの有効期限をチェックして検証

### Edge Function Secrets 一覧

設定場所: Dashboard → **Project Settings → Edge Functions → Secrets**（または `supabase secrets set`）。  
下表が **単一の正**。各 Function 説明の「Secrets（この Function）」は、ここへの参照です。

| Secret | 用途 | 使う Function / 備考 |
|---|---|---|
| `SUPABASE_URL` | プロジェクト URL | 共通（多くの場合プラットフォームが自動注入） |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role（RLS バイパス） | 共通（自動注入されることが多い） |
| `WEB_APP_URL` | 予約用 LIFF の Endpoint のオリジン。`RESERVE_LIFF_ID` が無いときの変更・キャンセル URL のベース | `send-line-message` |
| `RESERVE_LIFF_ID` | 予約用 LIFF ID。変更・キャンセルボタンを `https://liff.line.me/{このID}/...` にする。値は `NEXT_PUBLIC_RESERVE_LIFF_ID` と同じ。URL の形は [liff-setup.md](../files/liff-setup.md)「予約メッセージの変更・キャンセルボタン」 | `send-line-message` |
| `CUSTOMER_TOKEN_TTL_MINUTES` | 顧客トークン有効期限（分、省略時 3） | `customer-reservation`（任意） |
| `ADMIN_LINE_INVITE_SECRET` | 店外ログイン招待トークン署名 | `admin-invite-issue` / `admin-line-login`（**同一値必須**） |
| `LINE_CHANNEL_ID` | LINE Login のチャネル ID | `admin-line-login`（id_token 検証） |
| `ADMIN_LINE_INVITE_TTL_SEC` | 招待有効秒（省略時 3 日、上限 30 日） | 招待系（任意） |

**LINE チャネル資格情報:** 1 店舗でも複数店舗でも `line_channels`（`shop_id` / `channel_id` / `channel_secret` / `channel_access_token`）。店舗の初回登録（店長の Auth ユーザー、`app_settings`、店長 `staff`、`admin_shop_users`、`line_channels`）は [liff-setup.md](../files/liff-setup.md) の `scripts/register-shop.sh`。

**ローカル開発:** `supabase/functions/.env.example` を `.env` にコピーし、少なくとも `ADMIN_LINE_INVITE_SECRET` を設定する。

LINE Channel / Webhook / LIFF の取得手順は [files/liff-setup.md](../files/liff-setup.md) を参照。

### セットアップ手順

#### 1. Supabase プロジェクト作成

1. [Supabase](https://supabase.com) でアカウント作成・ログイン
2. 「New Project」でプロジェクト作成
3. プロジェクト名、データベースパスワード、リージョンを設定

#### 2. マイグレーション適用

**方法 A: Supabase 管理画面（SQL Editor）**

- 左メニュー「SQL Editor」を開く
- `supabase/migrations/` の SQL をファイル名順に実行する。適用済みのファイルは再実行しない

**方法 B: Supabase CLI（推奨）**

```bash
# Supabase CLI インストール（未インストールの場合）
npm install -g supabase

# プロジェクトにリンク
supabase link --project-ref your-project-ref

# マイグレーション適用
supabase db push
```

#### 3. Edge Function のデプロイ

**方法 A: Supabase 管理画面**

- 左メニュー「Edge Functions」を開く
- 「Create a new function」をクリック
- Function 名: `send-line-message`
- ファイルをアップロード/作成

**方法 B: Supabase CLI（推奨）**

`customer-reservation` はブラウザから `Authorization: Bearer ...` なしで呼ばれるため、**必ず** `--no-verify-jwt` 付きでデプロイする必要があります。運用ミス防止のため、手動で個別コマンドを打たず `./scripts/deploy-edge-functions.sh` を使用してください。

```bash
# 必須オプション込み。未指定は Management API（--use-api）でデプロイする
# 方針は docs/supabase-setup.md「3. Edge Functions のデプロイ」
./scripts/deploy-edge-functions.sh

# ローカル Docker でバンドルするとき
USE_API=0 ./scripts/deploy-edge-functions.sh

# Secrets は「Edge Function Secrets 一覧」に従って設定
supabase secrets set SUPABASE_URL=https://xxxxx.supabase.co
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
supabase secrets set WEB_APP_URL=https://your-app.vercel.app
supabase secrets set RESERVE_LIFF_ID=1234567890-AbcdEfgh
supabase secrets set CUSTOMER_TOKEN_TTL_MINUTES=3
supabase secrets set ADMIN_LINE_INVITE_SECRET=your-long-random-secret
```

```bash
cp supabase/functions/.env.example supabase/functions/.env
# .env を編集後、Edge Functions を再起動
```

#### 4. 環境変数の設定

詳細は上記 **「Edge Function Secrets 一覧」** を参照。Dashboard の設定場所は「Project Settings」→「Edge Functions」→「Secrets」。

#### 5. Database Webhooks の設定（保存後 LINE メッセージ送信用）

**予約確定メッセージ送信用（INSERT イベント）:**

- 「Database」→「Webhooks」→「Create a new webhook」
- テーブル: `reservations`
- イベント: `INSERT`（予約作成時のみ送信）
- HTTP Request: Edge Function の URL（例: `https://xxx.supabase.co/functions/v1/send-line-message`）
- HTTP Method: `POST`
- HTTP Headers: `Authorization: Bearer <SERVICE_ROLE_KEY>`（Secret 設定）
- Request Body: `{ "reservation_id": "{{ $1.id }}" }`

**キャンセル完了メッセージ送信用（UPDATE イベント）:**

- 「Database」→「Webhooks」→「Create a new webhook」
- テーブル: `reservations`
- イベント: `UPDATE`（予約更新時、`deleted_at`が NULL → 非NULL になった場合）
- HTTP Request: 上記と同様に `send-line-message` の URL を設定
- HTTP Method: `POST`
- HTTP Headers:
  - `Authorization: Bearer <SERVICE_ROLE_KEY>`（Secret 設定）
  - `Content-Type: application/json`
- Request Body: `{ "reservation_id": "{{ $1.id }}" }`
- **Filter**: `deleted_at` が NULL から非NULL に変更された場合のみトリガー（Supabase の Webhook 設定でフィルタ条件を設定）

**注意**: Webhook は手動で設定する必要があります。マイグレーションファイルでは自動化されていません。店舗ごとに別 LINE チャネルを使う場合でも、URL で `shop_id` を渡さず `destination` から判定します。

### ローカル開発（Supabase CLI / Docker）

ローカルで Supabase を Docker 上で動かす手順（前提環境・config.toml の設定・フロントの .env.local・Edge Functions の serve・Database Webhooks の扱い）は **[files/supabase-setup.md](../files/supabase-setup.md) の「ローカル Docker で動かす手順」** を参照してください。

```bash
supabase start
supabase db reset
supabase functions serve
supabase stop
```

### 参考リンク

- [Supabase 公式ドキュメント](https://supabase.com/docs)
- [Supabase Edge Functions ドキュメント](https://supabase.com/docs/guides/functions)
- [Supabase CLI ドキュメント](https://supabase.com/docs/guides/cli)
