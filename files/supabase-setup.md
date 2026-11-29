# Supabase セットアップ手順

## 概要

本プロジェクトのバックエンドは **Supabase** を利用します。データベース（予約情報・LINE ユーザー情報・管理画面用設定など）、LINE Webhook 受信、LINE メッセージ送信、管理画面のデータベース操作プロキシ、顧客向け予約 API はすべて Supabase 上で動作します。本ドキュメントでは、**Supabase プロジェクトの作成**、**マイグレーションの適用**、**Edge Functions のデプロイ**、**環境変数（Secrets）の設定**、および **Database Webhooks の設定**を説明します。内容は `docs/tech-stack.md` および `supabase/README.md` から抜粋・整理しています。

---

## ディレクトリ構成

```
supabase/
├── migrations/                    # DB スキーマ（SQL マイグレーション）
│   └── 0000_consolidated_schema.sql       # 統合スキーマ（public・RLS・関数など）
├── functions/                     # Edge Functions（サーバーレス関数）
│   ├── _shared/                   # 共通モジュール
│   │   ├── cors.ts                # CORS ヘッダー設定
│   │   ├── line.ts                # LINE Messaging API 送信クライアント
│   │   └── customer-auth.ts      # 顧客向けトークン管理
│   ├── send-line-message/        # LINE メッセージ送信
│   ├── admin-db-proxy/            # 管理画面 DB 操作プロキシ（端末情報による権限チェック）
│   ├── line-webhook/              # LINE Webhook 受信（お友達登録・解除）
│   └── customer-reservation/     # 顧客向け予約操作（トークン検証付き）
├── config.toml                    # Supabase CLI 設定（ローカル開発用）
└── README.md                      # 詳細は supabase/README.md を参照
```

---

## 1. Supabase プロジェクト作成

1. [Supabase](https://supabase.com) でアカウント作成・ログイン
2. 「New Project」でプロジェクト作成
3. プロジェクト名、データベースパスワード、リージョンを設定
4. 作成完了後、**Project Settings → API** で以下を控える:
   - **Project URL**（`SUPABASE_URL` として使用）
   - **anon (public) key**（フロントエンドの `NEXT_PUBLIC_SUPABASE_ANON_KEY` 用）
   - **service_role key**（Edge Functions の Secrets 用。漏洩に注意）

### 漏洩パスワード保護（推奨）

Database linter の `auth_leaked_password_protection` 対応として、**漏洩パスワード保護**を有効にすることを推奨します（マイグレーションでは設定できず、ダッシュボード操作です）。

1. Supabase Dashboard → **Authentication** → **Sign In / Providers** → **Email**（またはプロジェクトの UI に応じて **Password** / セキュリティ関連の項目）
2. **Leaked password protection**（表記は UI により異なる）をオンにする

詳細は [Password strength and leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) を参照してください。

---

## 2. マイグレーション適用

### 方法 A: Supabase 管理画面（SQL Editor）

1. 左メニュー「SQL Editor」を開く
2. `supabase/migrations/` の SQL をファイル名順に実行する。適用済みのファイルは再実行しない

### RLS の方針（最新 `0000`）

- **`anon` / `authenticated`（PostgREST 経由のクライアントキー）**: 多くの業務テーブルは **SELECT のみ**許可。`INSERT` / `UPDATE` / `DELETE` は **ポリシーを付けず**（＝拒否）とし、**Edge Function の `service_role`** でのみ書き込む想定です（Database linter の `rls_policy_always_true` 回避）。
- **`reservations`**: 書き込みポリシーはない。作成・更新・削除は Edge Function のみ。読み取り条件は [tech-stack.md](./tech-stack.md) の RLS を参照。

### Security Advisor: `auth_leaked_password_protection`

Auth の **漏洩パスワード保護**はデータベースマイグレーションでは有効化できません。本ドキュメント「§1. Supabase プロジェクト作成」内の **漏洩パスワード保護（推奨）** のとおり Dashboard でオンにしてください。

### 方法 B: Supabase CLI（推奨）

```bash
# Supabase CLI インストール（未インストールの場合）
npm install -g supabase

# プロジェクトにリンク
supabase link --project-ref your-project-ref

# マイグレーション適用
supabase db push
```

---

## 3. Edge Functions のデプロイ

### 方法 A: Supabase 管理画面

- 左メニュー「Edge Functions」で各関数を個別に作成・アップロード

### 方法 B: Supabase CLI（推奨）

```bash
# 必須オプション込み。未指定は Management API（--use-api）でデプロイする
./scripts/deploy-edge-functions.sh

# ローカル Docker でバンドルするとき
USE_API=0 ./scripts/deploy-edge-functions.sh
```

**重要**: `customer-reservation` Edge Functionは顧客向けのAPIのため、`--no-verify-jwt`フラグを付けてデプロイする必要があります。これにより、認証なしでアクセスできるようになります（Edge Function内で独自のトークン検証を実装しています）。

### デプロイ方針（必須）

- 顧客画面の `issue-token` / `list` などはブラウザから `Authorization: Bearer ...` なしで呼び出すため、`customer-reservation` は **常に** `--no-verify-jwt` が必要です。
- **`reservable-calendar`**: 顧客トークン検証後に、`public` スキーマの RPC `customer_reservable_days_in_range` を `service_role` で実行し、指定期間のうち「少なくとも1枠予約可能」な暦日（`YYYY-MM-DD`）だけを返します。空き判定は [menu-treatment-spec.md](./menu-treatment-spec.md) の予約モデルに従い DB 側で集約しています（予約できる時刻の上限は §1.8。RPC のスロット走査は店舗の予約枠の刻みを参照。顧客の時刻一覧 UI も同じ刻み）。
- **`list` + `for_availability: true`**: トークン検証後、期間内の全予約の `start_at` のみを返します（顧客向け時刻グリッドの上限カウント用）。従来の自分の予約のみの `list` とは別用途です。
- RPC `customer_reservable_days_in_range` は **`anon` / `authenticated` からの直接実行は REVOKE** してあり、ブラウザから PostgREST の `rpc` で叩かれない想定です（呼び出しは Edge のみ）。
- 手動コマンドの打ち間違いを防ぐため、Edge Functions の本番反映は原則 `./scripts/deploy-edge-functions.sh` を使用します。未指定では `--use-api`（Management API でバンドル）を付けます。ローカル Docker でバンドルするときは `USE_API=0` を付けます。
- CI/CD や運用手順書でも同スクリプトを呼び出す形に統一してください。

**CORS（管理画面）**: フロントは `admin-db-proxy` 呼び出し時に `X-Client-IP` を送ります。Chrome で `Request header field x-client-ip is not allowed by Access-Control-Allow-Headers` となる場合は、`supabase/functions/_shared/cors.ts` の `access-control-allow-headers` に `x-client-ip` が含まれる版をデプロイできているか確認し、`supabase functions deploy admin-db-proxy` を再実行してください。

Edge Functions は **Deno** で動作します。エディタで `supabase/functions` を Deno として解析する設定は `docs/tech-stack.md` の「Edge Functions（Deno）とエディタ設定」を参照してください。

---

## 4. 環境変数（Secrets）の設定

Supabase の **Project Settings → Edge Functions → Secrets** で以下を設定します。

### 共通（全 Edge Functions で使用）

| 変数名                      | 説明                                                           |
| --------------------------- | -------------------------------------------------------------- |
| `SUPABASE_URL`              | Supabase プロジェクトの URL                                    |
| `SUPABASE_SERVICE_ROLE_KEY` | Service Role Key（RLS バイパス・Auth ユーザー作成・DB 操作用） |

### send-line-message 用

| 変数名        | 説明                                                                    |
| ------------- | ----------------------------------------------------------------------- |
| `WEB_APP_URL` | Web アプリの URL（**Vercel の URL**）。予約用 LIFF の Endpoint のオリジン |
| `RESERVE_LIFF_ID` | 予約用 LIFF ID。ボタン URL の形は [liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」。一覧の正は [supabase/README.md](../supabase/README.md) |

Messaging API のチャネル ID・Channel secret・Channel access token は Secret に置かない。`line_channels` への登録、トークンの取得、Webhook URL は [LIFF ID 発行手順](./liff-setup.md)。

- `line-webhook` は Webhook ボディの `destination` で `line_channels` を引き、該当行の `channel_secret` で署名検証し、`channel_access_token` でプロフィール取得などを行う。

### customer-reservation 用（オプション）

| 変数名                       | 説明                                                |
| ---------------------------- | --------------------------------------------------- |
| `CUSTOMER_TOKEN_TTL_MINUTES` | 顧客向け短期トークンの有効期限（分）。未設定時は 3 |

---

## 5. Database Webhooks の設定

予約確定・キャンセル完了時に LINE メッセージを送るため、Supabase の **Database → Webhooks** で手動設定します。**HTTP Request URL に `shop_id` クエリは付けません**（店舗・チャネルは Webhook の `destination` と `line_channels` で解決する方針です。`send-line-message` 側の店舗解決は [技術スタック](./tech-stack.md) を参照）。

### 予約確定メッセージ送信用（INSERT）

1. 「Create a new webhook」をクリック
2. **テーブル**: `reservations`（該当スキーマを使う場合はそのスキーマ）
3. **イベント**: `INSERT`
4. **HTTP Request URL**:  
   `https://xxxxx.supabase.co/functions/v1/send-line-message`
5. **HTTP Method**: `POST`
6. **HTTP Headers**: `Authorization: Bearer <SERVICE_ROLE_KEY>`（Secret 設定を推奨）
7. **Request Body**: `{ "reservation_id": "{{ $1.id }}" }`。未設定でも、HTTP Request の標準ペイロード（予約 ID は `record.id`）を `send-line-message` が読む

### キャンセル完了メッセージ送信用（UPDATE）

1. 同様に「Create a new webhook」で作成
2. **テーブル**: `reservations`（該当スキーマを使う場合はそのスキーマ）
3. **イベント**: `UPDATE`
4. **HTTP Request URL**: 上記と同様に `send-line-message` の URL を設定（`shop_id` クエリは付けない）
5. **HTTP Method**: `POST`
6. **HTTP Headers**: `Authorization: Bearer <SERVICE_ROLE_KEY>`、`Content-Type: application/json`
7. **Request Body**: `{ "reservation_id": "{{ $1.id }}" }`。未設定でも、HTTP Request の標準ペイロード（予約 ID は `record.id`）を `send-line-message` が読む
8. **Filter**: `deleted_at` が NULL から非NULL に変更された場合のみトリガー（Supabase の Webhook 設定でフィルタ条件を設定）

**注意**: Webhook はマイグレーションでは自動化されていません。手動で設定する必要があります。

---

## 6. LINE Webhook URL の登録

LINE Developers コンソールの **Messaging API** タブで、**Webhook URL** に `line-webhook` Edge Function の URL を登録します。

- 例: `https://xxxxx.supabase.co/functions/v1/line-webhook`（**クエリに `shop_id` は付けない**。店舗は Webhook の `destination` と `line_channels` で判別する）
- 複数店舗で店舗ごとに別チャネルを使う場合: **チャネルごとに同じ URL を登録**し、各チャネル用の資格情報は `line_channels` に登録する

詳細は [LIFF ID 発行手順](./liff-setup.md) を参照してください。

---

## ローカル Docker で動かす手順

本番に近い Supabase 構成（DB・Auth・Edge Functions）をローカルで再現します。**Supabase のローカル開発は Docker ベース**で、`supabase start` が内部で Docker コンテナ（PostgreSQL, Auth, Storage, Kong API, Studio など）を起動します。

### 必要な環境

- **Docker 互換のコンテナランタイム**（いずれか）
  - Docker Desktop
  - OrbStack（macOS）
  - Podman / Rancher Desktop
- **Supabase CLI**
  - 例: `npm install -g supabase` または `brew install supabase/tap/supabase`
- **Node.js / Yarn**（フロントは `web/` で実行）

### config.toml の設定（本リポジトリでの推奨値）

- **`[api].port`**: `54321`（Supabase のデフォルト。`5432` は Postgres と競合するため避ける）
- **`[api].schemas`**: `public`（とデフォルトの `graphql_public`）を設定する。フロントは `public` スキーマを前提として接続する。
- **`[db.seed]`**: リポジトリに `supabase/seed.sql` が無いため `enabled = false`。seed を使う場合は `supabase/seed.sql` を用意して `enabled = true` に変更する。

### 手順（実行順）

#### 1. Supabase ローカルスタックの起動

```bash
cd /path/to/shop-line-reserv
supabase start
```

初回は Docker イメージの取得で時間がかかります。完了するとターミナルに **API URL**・**anon key**・**service_role key** などが表示されます。メモするか、あとで `supabase status` で再確認できます。

#### 2. マイグレーションの適用

```bash
supabase db reset
```

`supabase/migrations/` の SQL により、`public` の業務テーブル・`line_channels` などが作成されます。

#### 3. フロント用の環境変数（web/.env.local）

`supabase start` または `supabase status` で表示された値を使って、`web/.env.local` を用意します。

| 変数名                          | 値の例（ローカル）       |
| ------------------------------- | ------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`      | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 表示された anon key      |

必要に応じて `NEXT_PUBLIC_RESERVE_LIFF_ID`（予約用 LIFF）・`NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID`（管理ログイン用 LIFF）なども設定します。サンプルは `web/.env.local.example` を参照してください。

#### 4. Edge Functions のローカル実行

別ターミナルで、全関数をまとめて serve します。

```bash
cd /path/to/shop-line-reserv
supabase functions serve
```

個別に動かす場合は `supabase functions serve send-line-message` のように関数名を指定します。

- **シークレット（環境変数）**: ローカルでは `SUPABASE_URL`（例: `http://127.0.0.1:54321`）と `SUPABASE_SERVICE_ROLE_KEY`（`supabase status` で表示された値）を渡す必要があります。`supabase functions serve` はプロジェクトルートの `supabase/.env.local` を読みます（ファイルが無い場合は環境変数で渡すか、`--env-file` を利用）。
- **customer-reservation** は JWT 検証なしで呼ぶため、デフォルトで匿名アクセス可能です。

#### 5. Database Webhooks（ローカル）

本番では「予約 INSERT/UPDATE 時に Edge Function `send-line-message` を呼ぶ」Database Webhook を設定しています。**ローカルでは Supabase の Database Webhooks はそのままでは使えません**。開発時は Webhook を省略し、予約完了時の LINE 送信は手動テストや本番で確認する想定です。

#### 6. フロント（Next.js）の起動

```bash
cd web
yarn install
yarn dev
```

ブラウザで `http://localhost:3000` を開き、`NEXT_PUBLIC_SUPABASE_URL` がローカル（`http://127.0.0.1:54321`）になっていることを確認します。

- **管理画面**: IP 許可リスト（`admin_allowed_ips`）が必要です。ローカルでは Supabase Studio（`http://localhost:54323`）の SQL Editor で、`public.admin_allowed_ips` に自分の IP または `127.0.0.1` を 1 件 insert してください。

#### 7. 停止

```bash
supabase stop
```

完全にリセットする場合: `supabase stop --no-backup`。

### ローカルでのサービス一覧

| サービス    | URL（例）                     |
| ----------- | ----------------------------- |
| API（Kong） | http://127.0.0.1:54321        |
| Studio      | http://localhost:54323        |
| Postgres    | localhost:54322（直接接続用） |

---

## 技術スタック・詳細との対応

- データベーススキーマ（テーブル一覧・RLS・関数・トリガー）の詳細は `docs/tech-stack.md` の「リポジトリ内のバックエンド資産」「データベーススキーマ」を参照
- 各 Edge Function のリクエスト形式・レスポンス形式・権限制御の詳細は `supabase/README.md` を参照
- 複数店舗・複数 LINE チャネルは `docs/tech-stack.md` の「マルチ店舗対応（LINEチャネル分離）」および `supabase/README.md` を参照

---

**作成日**: 2026年3月  
**バージョン**: 1.0
