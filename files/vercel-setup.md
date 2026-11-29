# Vercel デプロイ手順

## 概要

本プロジェクトのフロントエンド（Next.js）は **Vercel** にデプロイして運用します。顧客向け予約画面・管理画面は Vercel の URL で提供され、LIFF の Endpoint URL や LINE メッセージ内の予約変更・キャンセル URL にもこの URL を使用します。本ドキュメントでは、**Vercel プロジェクトの作成**、**環境変数の設定**、および **デプロイ手順**を説明します。内容は `docs/tech-stack.md` および `supabase/README.md` から抜粋・整理しています。

---

## 前提条件

- Supabase プロジェクトが作成済みであること（[Supabase セットアップ手順](./supabase-setup.md) を参照）
- LINE Developers で Messaging API チャネル・LIFF が設定済みであること（[LIFF ID 発行手順](./liff-setup.md) を参照）

---

## Vercel プロジェクト作成

### 1. Vercel にアクセス

1. ブラウザで [https://vercel.com](https://vercel.com) を開く
2. GitHub / GitLab / Bitbucket アカウントでログインする

### 2. プロジェクトのインポート

1. 「Add New」→「Project」を選択
2. 対象の Git リポジトリ（本プロジェクト）を選択
3. **Root Directory** に **`web`** を指定する（フロントエンドは `web/` 配下に `package.json` があるため）
4. Framework Preset は **Next.js** が自動検出されることを確認
5. 「Deploy」で初回デプロイを実行（この時点では環境変数未設定のためエラーになる場合あり）

### 3. ビルド設定の確認

- **Build Command**: `next build`（Next.js のデフォルト）
- **Output Directory**: 未指定（Next.js のデフォルト）
- **Install Command**: `yarn install` または `npm install`（`web/package.json` に従う）
- **Node.js バージョン**: **24.x**（`web/package.json` の `engines.node` および Vercel Project Settings → General → Node.js Version）。Next.js 14 運用に合わせる（詳細は [技術スタック](./tech-stack.md) の開発時の注意）

**注意**: コマンド実行のルートは **Root Directory で指定した `web`** です。プロジェクトルート（`shop-line-reserv/`）には `package.json` が無いため、Root Directory を `web` にしないとビルドに失敗します。ビルドに含まれるのは `web/` 配下だけなので、`web` から `supabase/` など外側のファイルは import できません。

---

## 環境変数の設定

Vercel の **Settings → Environment Variables** で以下を設定します。本番（Production）・プレビュー（Preview）・開発（Development）のいずれに適用するかも指定してください。

### 必須環境変数

| 変数名                                 | 説明                                                                                                                                                                                                       | 取得元・例                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase プロジェクトの URL                                                                                                                                                                                | Supabase ダッシュボード → Project Settings → API                               |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`        | Supabase の匿名（anon）公開キー                                                                                                                                                                            | 同上                                                                           |
| `NEXT_PUBLIC_RESERVE_LIFF_ID`          | 顧客向け予約画面用の LIFF ID（リッチメニュー等から `/reserve` を LIFF 経由で開く場合）。未設定時は LIFF 初期化を行わず、URL パラメータまたはセッションストレージから LINE ユーザー ID を取得する必要がある | LINE Developers → LIFF タブ。詳細は [LIFF ID 発行手順](./liff-setup.md) を参照 |
| `NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID` | 管理画面の店外 LINE ログイン用 LIFF ID（`/admin/login?line=1` 用。**予約用とは別アプリ**）。未設定時は店外 LIFF ログインが開始できない                                                                     | 同上（admin 用 LIFF）。[管理画面認証フロー](./admin-auth-flow-spec.md) も参照  |

店舗の切り替えは LINE Webhook の `destination` と DB の `line_channels` で店舗（チャネル）を解決する方針です（詳細は [技術スタック](./tech-stack.md) のマルチ店舗節を参照）。

### オプション（運用に応じて）

| 変数名                           | 説明                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_ADMIN_DB_PROXY_URL` | 管理画面用 Edge Function `admin-db-proxy` の URL。未設定時は Supabase の Edge Functions のデフォルト URL を組み立てて使用する想定 |
| `NEXT_PUBLIC_APP_TITLE`          | ブラウザのタイトル（`<title>`）。未設定、または空白だけのときは空にする                                                                 |

### ブラウザタイトルと検索除外

- ブラウザのタイトルは `NEXT_PUBLIC_APP_TITLE` のみ。未設定、または空白だけのときは空。`description` は出力しない
- 顧客向け画面と管理画面は同じオリジンで配信する。Vercel のドメインでも、利用者が向けた独自ドメインでも、検索結果には出さない
  - `/robots.txt` はすべてのクローラに `Disallow: /` を返す
  - 各 HTML の robots メタタグは `noindex, nofollow`

### 複数店舗・複数 LINE チャネルの場合

- 店舗と公式 LINE チャネルの対応は **Supabase の `line_channels` テーブル**で管理する（Webhook の `destination` = `channel_id`）。
- Vercel は **同一プロジェクトで複数店舗を扱う**構成でもよい（チャネルごとに別 LIFF / 別 Endpoint を切る場合は [LIFF ID 発行手順](./liff-setup.md) に従う）。

**重要**: 環境変数を追加・変更した後は **Redeploy** が必要です。

---

## デプロイと確認

1. 上記の環境変数を保存し、「Redeploy」で再デプロイする
2. デプロイ完了後、表示される URL（例: `https://your-app.vercel.app`）を控える
3. この URL を以下に設定する:
   - **Supabase Edge Functions の Secrets**: `WEB_APP_URL` と `RESERVE_LIFF_ID`。一覧は [supabase/README.md](../supabase/README.md)。手順の入口は [Supabase セットアップ手順](./supabase-setup.md)
   - **LIFF の Endpoint URL**: `https://your-app.vercel.app/reserve`（末尾スラッシュなし）。変更・キャンセルボタンの追加パスはこの末尾に付く。詳細は [LIFF ID 発行手順](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」

---

## 技術スタックとの対応（参考）

- フロントエンドの技術スタック（Next.js、React、TypeScript、Supabase クライアントなど）は `docs/tech-stack.md` の「フロントエンド」を参照
- 開発時は **`web/` ディレクトリで** `yarn` / `npm` を実行する（ルートで `yarn build` 等を実行するとエラーになります）

---

**作成日**: 2026年3月  
**バージョン**: 1.0
