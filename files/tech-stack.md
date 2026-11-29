# 技術スタック

## システムアーキテクチャ

システムは以下のアーキテクチャを採用します：

```
[LINEアプリ]
   ↓（お友達登録）
[LINE Webhook]
   ↓（ユーザー情報保存）
[Supabase DB (line_users)]
   ↓
[Web予約画面]
   ↓（直接CRUD）
[Supabase DB]
   ↓（保存後トリガー）
[Supabase Edge Function]
   ↓
[LINE Messaging API]
```

### 各コンポーネントの説明

- **LINE アプリ**: 顧客の予約エントリーポイント
  - LINE お友達登録でユーザー情報を取得
  - LINE メッセージで予約通知を受信
- **LINE Webhook**: LINE お友達登録イベントを受信
  - お友達登録時に`line_users`テーブルにユーザー情報を自動保存
  - お友達解除時に`is_friend`フラグを更新
- **Web 予約画面**: フロントエンド（顧客向け・管理画面）
  - LINE お友達登録済みユーザーが予約操作を実行
  - 管理画面のデータベース操作は Edge Function `admin-db-proxy` 経由で実行（端末情報による権限チェック）
- **Supabase DB**: データベース（予約情報、ユーザー情報の保存）
  - 全 9 テーブルを使用（`app_settings`, `admin_allowed_ips`, `staff`, `treatments`, `business_days`, `business_hours_overrides`, `reservations`, `customer_action_counters`, `line_users`）
  - 予約情報（`reservations`）は論理削除で管理
  - 店員情報（`staff`）は論理削除で管理（メンバー編集の削除＝論理削除）
  - その他のテーブルは物理削除で管理
  - 予約変更時は既存予約を論理削除し、新規予約を作成
  - データ保存後に Edge Function をトリガーして LINE メッセージ送信
- **Supabase Edge Function**: サーバーレス関数
  - `send-line-message`: DB 保存後に自動的にトリガーされ、LINE メッセージ通知を送信
  - `admin-db-proxy`: 管理画面のデータベース操作を代理実行し、端末情報に基づく権限チェックを実施
  - `line-webhook`: LINE Webhook イベントを受信し、お友達登録・解除時に`line_users`テーブルを更新
- **LINE Messaging API**: LINE メッセージ送信サービス

## フロントエンド

### フレームワーク

- **React**
  - ユーザーインターフェース構築のための JavaScript ライブラリ
  - コンポーネントベースの開発により、再利用可能な UI 部品を構築
  - 管理画面の複雑な UI（カレンダー、モーダル、一覧）に適している

- **Next.js**（推奨）
  - React ベースのフレームワーク
  - サーバーサイドレンダリング（SSR）と静的サイト生成（SSG）をサポート
  - ルーティング、API Routes、画像最適化などの機能を提供
  - 本番環境でのパフォーマンスと SEO に優れている
  - **画像最適化**: `next/image`コンポーネントを使用して画像を自動最適化
    - LINE プロフィール画像などの外部画像は`next.config.mjs`で`remotePatterns`を設定して許可
    - 自動的な遅延読み込み、レスポンシブ対応、WebP 形式への変換などを提供

- **TypeScript**
  - JavaScript に型システムを追加した言語
  - 型安全性により、開発時のエラーを早期発見可能
  - Supabase の型定義を活用して、データベーススキーマとの整合性を保証

### 開発時の注意（このリポジトリの構成）

- **Node.js**: **24.x**（`web/package.json` の `engines` と `web/.nvmrc`。Vercel ビルドも 24 系を指定）。型定義は `@types/node` **24 系列**（Node メジャーに合わせる）
- **コマンド実行ディレクトリ**:
  - フロントエンドは `web/` 配下に `package.json` があり、`yarn` / `npm` は **`web/` で実行**します
  - プロジェクトルート（`shop-line-reserv/`）には `package.json` が無いため、ルートで `yarn build` 等を実行するとエラーになります

### Supabase 公式クライアントライブラリ

- **@supabase/supabase-js**
  - Supabase の公式 JavaScript クライアントライブラリ
  - React、Vue、その他のフレームワークで使用可能
  - データベースの CRUD 操作、リアルタイム機能、認証機能を提供

**主な機能：**

- **データベース操作（CRUD）**
  - `supabase.from('table_name').select()` - データ取得
  - `supabase.from('table_name').insert()` - データ挿入
  - `supabase.from('table_name').update()` - データ更新
  - `supabase.from('table_name').delete()` - データ削除（論理削除の場合は update で deleted_at を設定）

- **リアルタイム機能**
  - `supabase.from('table_name').on('*', callback)` - データベース変更のリアルタイム購読
  - 予約情報の変更をリアルタイムで反映可能

- **認証機能**
  - LINE お友達登録済みユーザーの認証（LINE Loginは使用しない）
  - URLパラメータでLINEユーザーIDを受け取り、`line_users`テーブルで検証
  - セッション管理（予約フロー中の状態管理）

**インストール方法：**

```bash
npm install @supabase/supabase-js
```

**環境変数：**

フロントエンドで使用する環境変数は以下の通りです。Vercel の **Settings → Environment Variables** で設定します。

| 変数名                          | 説明                                                                                                                                                           | 必須             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase プロジェクトの URL                                                                                                                                    | 必須             |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase の匿名（anon）公開キー                                                                                                                                | 必須             |
| `NEXT_PUBLIC_RESERVE_LIFF_ID`   | 顧客向け予約用 LIFF ID（リッチメニュー等の導線）。未設定時は LIFF を使わず URL パラメータ等で LINE ユーザー ID が必要 | 予約を LIFF で開く場合は必須 |
| `NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID` | 管理画面店外ログイン用 LIFF ID（`NEXT_PUBLIC_RESERVE_LIFF_ID` とは別） | 店外 LIFF ログインを使う場合は必須 |
| `NEXT_PUBLIC_MAINTENANCE_SUPABASE_AWS_REGIONS` | 管理画面メンテナンスバナーで **Supabase Status を取得する**ときの対象 AWS リージョン。**カンマ区切り**。各要素は `^[a-z]{2}-[a-z0-9]+-\d+$` に一致すること（例: `ap-northeast-1`）。**未定義・空・いずれかの要素が不正なときは Supabase の Status は取得しない**（リクエストしない） | バナーで Supabase を見る場合は必須 |
| `NEXT_PUBLIC_MAINTENANCE_VERCEL_POPS` | 同上・**Vercel**。対象 PoP コードをカンマ区切り。各要素は `^[A-Za-z]{3}\d+$`（例: `HND1`）。**未定義・空・不正時は Vercel の Status は取得しない** | バナーで Vercel を見る場合は必須 |
| `NEXT_PUBLIC_MAINTENANCE_LINE_ENABLED` | 同上・**LINE**。`true` または `1` のときのみ LINE Status RSS を取得。**それ以外・未設定は LINE を取得しない** | バナーで LINE を見る場合は必須 |
| `NEXT_PUBLIC_APP_TITLE` | ブラウザのタイトル。未設定または空白のみのときは空。検索除外の仕様は [Vercel デプロイ手順](./vercel-setup.md)「ブラウザタイトルと検索除外」を参照 | 任意 |

**メンテナンスバナー**: 上記 3 変数のうち **いずれも有効にならない構成では、Status API／RSS への通信は行わずバナーも表示しない。** サービスごとに独立してオン／オフできる。詳細なフィルタ規則は [ui-design-admin.md](./ui-design-admin.md)「1.1.5.2 メンテナンスバナー」を参照する。

**注意**:

- `NEXT_PUBLIC_` プレフィックスが必要です（クライアント側から参照可能にするため）
- 環境変数を変更した後は必ず **Redeploy** が必要です
- `NEXT_PUBLIC_RESERVE_LIFF_ID` が設定されていない場合、LIFF 経由で予約画面にアクセスした際に「LINEユーザーIDが取得できませんでした」というエラーが表示されることがある

詳細は [Vercel デプロイ手順](./vercel-setup.md) および [LIFF ID 発行手順](./liff-setup.md) を参照してください。

**使用例：**

```typescript
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseKey);

// 予約の参照（書き込みは Edge Function。ブラウザから INSERT / UPDATE / DELETE はしない）
const { data, error } = await supabase
  .from("reservations")
  .select("*")
  .is("deleted_at", null);
```

#### マルチ店舗対応（LINEチャネル分離）

- 店舗識別は、LINE Webhook の `destination`（チャネルID）を起点に行う
- `line_channels` テーブルで `destination` と `shop_id` を紐づけ、予約・通知処理の対象店舗を確定する
- `line_users.channel_id` を保持し、通知送信時は `line_users.channel_id` -> `line_channels` で送信チャネルを解決する。`channel_id` が空のときは送らない。店舗の初回登録と、チャネルが 1 件のときの空 `channel_id` の埋めは [liff-setup.md](./liff-setup.md) の `scripts/register-shop.sh`
- Webhook URL の `shop_id` クエリや Edge Function の `X-Shop-Id` ヘッダーは使用しない

**`line_channels` テーブル**

- `shop_id`（このチャネルの店舗。`app_settings.shop_id`）
- `channel_id`（Webhook の `destination`）
- `channel_secret`
- `channel_access_token`
- `line_users.channel_id` への参照元として利用

**店舗判定フロー**

1. LINE Webhook で受信した `body.destination` を取得
2. `line_channels.channel_id = destination` でチャネルを特定
3. `line_channels.shop_id` を確定し、`line_users.channel_id` に保存して以降の予約処理・通知処理を実行

**実装例**

```ts
const destination = body.destination;

const channel = await supabase
  .from("line_channels")
  .select("*")
  .eq("channel_id", destination)
  .single();

const shopId = channel.data?.shop_id;
```

**店舗ごとに別 LINE チャネルを使う場合**

- LINE チャネル・LIFF・Webhook URL・Edge Functions の設定手順は [LIFF ID 発行手順](liff-setup.md) を参照する。
- Database Webhook は 通知送信時は `line_users.channel_id` 経由でチャネルを判定する。

### その他の推奨ライブラリ

- **React Query / TanStack Query**
  - サーバー状態管理とキャッシュ機能
  - Supabase とのデータフェッチを効率化
  - 自動リトライ、キャッシュ更新、楽観的更新をサポート

- **React Hook Form**
  - フォーム管理ライブラリ
  - 予約フォームの実装に適している
  - バリデーション機能が充実

- **date-fns または dayjs**
  - 日付操作ライブラリ
  - 予約日時の計算、表示フォーマットに使用

- **Zod または Yup**
  - スキーマバリデーションライブラリ
  - TypeScript との相性が良い（Zod 推奨）
  - フォーム入力値の検証に使用

### UI ライブラリ・コンポーネント

- **Tailwind CSS**
  - ユーティリティファーストの CSS フレームワーク
  - 迅速な UI 開発と一貫したデザインシステムの構築に適している
  - レスポンシブデザインの実装が容易

- **shadcn/ui**（推奨）
  - React コンポーネントライブラリ
  - Tailwind CSS と Radix UI をベースにしたアクセシブルなコンポーネント
  - カレンダー、モーダル、フォームなどの UI 部品を提供
  - カスタマイズが容易

- **React Calendar / react-big-calendar**
  - カレンダーコンポーネントライブラリ
  - 管理画面の日別予約カレンダー実装に使用

### 状態管理

- **React Context API + useReducer**
  - 軽量な状態管理ソリューション
  - 小〜中規模のアプリケーションに適している
  - 予約情報、認証状態などのグローバル状態管理に使用

- **顧客向け画面の状態管理（ハイブリッド方式）**
  - **URLパラメータ**: LINEユーザーIDのみ（必須、デバッグ時の利便性）
  - **セッションストレージ**: 予約フロー中の選択状態の永続化（30分間有効）
  - **React Context**: UI更新用のリアクティブな状態管理
  - 詳細は `docs/customer-page-state-management-proposal.md` を参照してください

- **Zustand**（オプション）
  - 軽量な状態管理ライブラリ
  - Context API よりもシンプルでパフォーマンスに優れる
  - 必要に応じて採用を検討

### パフォーマンス最適化

#### 営業日カレンダーの保存処理の最適化

**問題点:**

- settingsページ（`web/src/app/admin/settings/page.tsx`）で営業日カレンダーの保存処理が遅い（5秒以上）
- 月の全日付（約30日）を毎回順次保存していたため、API呼び出しが多くなり処理時間が長くなっていた

**解決策:**

1. **変更検出による最適化**
   - 初期状態（`initialDayStatus`、`initialDayHours`）を保持
   - 変更があった日付のみを保存対象とする
   - 変更のない日付は保存処理をスキップ

2. **並列処理の実装**
   - `Promise.all()`を使用して複数のAPI呼び出しを並列実行
   - 営業日設定（`business_days`）と営業時間上書き（`business_hours_overrides`）の保存を並列化
   - 変更があった日付の保存処理を並列実行

**実装詳細:**

- `handleSave`関数内で、変更があった日付のみを抽出
- `business_days`と`business_hours_overrides`の保存処理を`Promise.all()`で並列実行
- 保存成功後に初期状態を更新して、次回の変更検出に備える

**効果:**

- 変更が少ない場合、保存時間が数秒から数百ミリ秒まで短縮可能
- 変更があった日付のみを保存するため、不要なAPI呼び出しを削減
- 並列処理により、複数の日付の保存処理を同時実行して全体の処理時間を短縮

### 管理画面のアクセス制御実装

#### IPベース認証とSupabase Auth統合

管理画面では、**IPベース認証を維持しつつ、Supabase Authのセッション管理とRLS（Row Level Security）を活用**しています。

**基本方針:**

- ログイン画面は作成しない（IPベース認証を維持）
- 初回アクセス時に自動的にSupabase Authセッションを作成
- 既存のIPベース認証フローを維持しつつ、段階的に移行
- RLSポリシーで`auth.uid()`を使用してセキュリティを強化

- **AdminAccessContext** (`web/src/components/admin/AdminAccessContext.tsx`)
  - IP アドレスの検出と許可状態を管理する React Context
  - `getClientIp()` を使用して外部 API から IP アドレスを取得
  - IP は **初回取得 + 10 秒おきに自動再取得**
  - 許可判定は RPC `is_admin_ip_allowed(p_ip, p_device_fingerprint)` を使用（判定は **IP と device_fingerprint の両方が一致する必要がある**。`admin_allowed_ips` の direct select はしない）。見つからない場合に staff_id が既に紐づいているケースではIP-Onlyにフォールバック
  - **Supabase Authセッション管理**: IP許可後に自動的にSupabase Authセッションを作成・管理
  - 既存のセッションがある場合は使用し、ない場合は新規作成

- **AdminAccessGate** (`web/src/components/admin/AdminAccessGate.tsx`)
  - IP アドレスベースのアクセス制御を実装するコンポーネント
  - 許可されていない IP からのアクセスをブロックし、403 エラーを表示
  - 403 画面から現在の IP を許可リストへ追加可能（エラーハンドリング付き）
  - 403 画面で追加する際は、店長名照合に成功した場合でも **`admin_allowed_ips.staff_id` は `null` のまま登録**する（紐づけ編集は設定画面「アクセス許可」タブで行う）
  - 追加操作は「店長名（`staff`テーブルの`role=manager`の`name`）の一致」を必須とする（RPC `gate_add_allowed_ip` 内で検証）
  - 403 画面には「IP を再取得」ボタンは置かず、IP 再取得は自動更新で行う

- **アクセス許可（許可 IP・メンバー）**（`web/src/components/admin/AdminIpAccessSection.tsx`、設定 `/admin/settings` の「アクセス許可」タブ内。店長のみ表示）
  - 許可 IP アドレスリストの管理、IP の削除（拒否）、`admin_allowed_ips.staff_id` の編集（スタッフ紐づけ）
  - メンバー（スタッフ）の追加・名前更新・削除（店長のみ操作可）
  - 現在の IP の自動検出と表示

- **AdminNav** (`web/src/components/admin/AdminNav.tsx`)
  - 管理画面のナビゲーションメニュー
    - 予約一覧と予約受付（`/admin?view=calendar`）— 全ロール
    - 営業日と時間設定（`/admin/business-hours`）— 全ロール（営業日・日毎時間）
    - 設定（`/admin/settings`）— 店長のみ
  - 店員が `/admin/settings` に直接アクセスした場合は `/admin/business-hours` へリダイレクト

- **AdminSettingsShared** (`web/src/components/admin/AdminSettingsShared.tsx`)
  - `variant="full"`: 設定画面（タブ: アクセス許可 / 店の営業情報 / メニュー / 送信メッセージ）
  - `variant="personal-hours"`: `/admin/business-hours`（営業日カレンダー・日毎上書きのみ。デフォルト営業時間は設定タブで編集）
  - **店の営業情報タブ**: 予約枠の刻み → デフォルト営業時間 → 定休曜日の順（刻みの意味は [menu-treatment-spec.md](./menu-treatment-spec.md) §1.7、UI 手順は [ui-design-admin.md](./ui-design-admin.md)）。下部に保存ボタン1つ。未保存時は `isAppSettingsPristineInJst` で営業時間・定休曜日ブロックをロック
  - **保存スコープ**: `slotInterval`（枠の刻みのみ）/ `hours`（枠の刻み＋デフォルト営業時間＋定休曜日）/ `days`（営業日・上書き）/ `limits`（予約できる時刻の上限・当日締切・所要時間・予約上限数。営業時間は上書きしない）
  - **一括営業日設定**（`variant="personal-hours"`）: 「営業日を設定」で表示月の残り日を `default_closed_weekdays` に従い生成。上書きポリシー C（未設定・`closed` のみ）。即時 `business_days` upsert
  - 店の営業情報タブ下段: 予約できる時刻の上限は「日」プルダウン＋「時間」スライダー → `reservation_deadline_hours`（[menu-treatment-spec.md](./menu-treatment-spec.md) §1.8）、当日締切は `customer_same_day_lead_minutes`（現在時刻基準と UI 上明示）
- **business-hours-time** (`web/src/lib/business-hours-time.ts`)
  - 枠刻み型（15/30/60）・`buildTimeOptionsForInterval`（管理画面の日毎上書き用 `HH:mm` 一覧）・`getMinuteOptionsForInterval`（時・分プルダウンの分）・`alignTimeToSlotInterval`（刻み変更時の再整合）・JST での `created_at`/`updated_at` 比較
- **time-slot-grid** (`web/src/lib/time-slot-grid.ts`)
  - 顧客向け時刻表: デフォルト営業時間を **1 時間 1 行**、列数は枠刻みに連動（[menu-treatment-spec.md](./menu-treatment-spec.md) §1.7）
  - `buildCustomerTimeSlotGrid` / `collectTimesForLimitCheck` / `slotGridColsClass`
  - 行ラベル `HH:00~`、マス状態: `none`（`-`）/ `available`（`○`）/ `limit`（disabled `○`）
  - **行範囲** = デフォルト営業時間、**マス判定** = 選択日の営業時間（`getBusinessHoursForDate`）
  - `CUSTOMER_SLOT_INTERVAL_MINUTES` は未設定時のフォールバック（15）。実運用は DB の `customer_slot_interval_minutes`
- **availability** (`web/src/lib/availability.ts`)
  - `getAvailableTimeSlots()` は `app_settings.customer_slot_interval_minutes` を参照（引数未指定時）。ループ刻み＝顧客が選べる開始時刻の間隔

### 開発ツール

- **ESLint**
  - JavaScript/TypeScript のコード品質チェックツール
  - コーディング規約の統一

- **Prettier**
  - コードフォーマッター
  - コードスタイルの自動統一

- **Husky + lint-staged**
  - Git フック管理ツール
  - コミット前の自動リント・フォーマット実行

### 参考資料・ドキュメント

- **Supabase 公式ドキュメント**
  - https://supabase.com/docs
  - React/Next.js との統合ガイド
  - リアルタイム機能、認証、データベース操作の詳細

- **React 公式ドキュメント**
  - https://react.dev
  - 最新の React 機能とベストプラクティス

- **Next.js 公式ドキュメント**
  - https://nextjs.org/docs
  - ルーティング、API Routes、デプロイメントガイド

- **Supabase + React チュートリアル**
  - Supabase 公式の React 統合チュートリアル
  - 認証、データベース操作、リアルタイム機能の実装例

## バックエンド

- **Supabase**
  - データベース、認証、API 機能を提供
  - **Supabase Edge Function**: サーバーレス関数（保存後 LINE メッセージ送信のみ）
  - **IP アドレス制限機能**: 管理画面へのアクセスを特定 IP アドレスに制限
  - **Row Level Security (RLS)**: データベースレベルでのアクセス制御

### Edge Functions（Deno）とエディタ設定

Supabase Edge Functions は **Deno** で動作し、`https://esm.sh/...` のようなリモート import を使います。
エディタが Node/TypeScript として解釈すると `TS2307`（モジュール/型宣言が見つからない）が出るため、
このリポジトリでは以下を追加して **`supabase/functions` を Deno として解析**するようにしています。

- `.vscode/settings.json`（`deno.enablePaths` に `supabase/functions` を指定）
- `supabase/functions/deno.json`（Deno 用 compilerOptions）

### リポジトリ内のバックエンド資産

詳細は [`supabase/README.md`](../supabase/README.md) を参照してください。

#### ディレクトリ構成

```
supabase/
├── migrations/                    # DB スキーマ（SQL マイグレーション）
│   └── 0000_consolidated_schema.sql  # 統合済みスキーマ
├── functions/                    # Edge Functions（サーバーレス関数）
│   ├── _shared/                 # 共通モジュール
│   │   ├── cors.ts              # CORS ヘッダー設定
│   │   ├── line.ts              # LINE Messaging API 送信クライアント
│   ├── send-line-message/       # LINE メッセージ送信 Edge Function
│   │   └── index.ts             # メイン処理
│   ├── admin-db-proxy/          # 管理画面データベース操作プロキシ Edge Function
│   │   └── index.ts             # メイン処理（端末情報による権限チェック）
│   ├── line-webhook/            # LINE Webhook 受信 Edge Function
│   │   └── index.ts             # お友達登録・解除イベント処理
│   ├── customer-reservation/    # 顧客向け予約操作 Edge Function
│   │   └── index.ts             # トークン検証付き予約API
├── config.toml                   # Supabase CLI 設定（ローカル開発用）
└── README.md                    # Supabase 構成の詳細ドキュメント
```

#### データベーススキーマ（migrations/）

**`0000_consolidated_schema.sql` - 統合スキーマ**

定義されているテーブル：

1. **`app_settings`** - アプリケーション設定（店舗単位。主キー `shop_id`、初期行 `default`）
   - `reservation_deadline_hours` — 新規予約・予約変更で選べる時刻の上限（1〜48 時間。意味は [menu-treatment-spec.md](./menu-treatment-spec.md) §1.8）
   - `customer_same_day_lead_minutes` — 当日予約枠の最短リード（0〜1440 分。現在時刻基準で枠を非表示）
   - 予約枠の刻み（`customer_slot_interval_minutes`）— 顧客向け時刻グリッドの間隔（[menu-treatment-spec.md](./menu-treatment-spec.md) の予約枠の刻み）
   - デフォルト営業時間（開始/終了、昼休憩）
   - `default_closed_weekdays` — 店舗共通の定休曜日テンプレート（`smallint[]`。`0=日` … `6=土`。空配列＝定休なし）。一括営業日設定の生成に使用
   - `shop_hours_configured` — 設定タブ「店の営業情報」で `hours` スコープ保存済みか。営業日カレンダーの操作可否に使用
   - 予約上限（日毎・時間毎・モード）

2. **`admin_allowed_ips`** - 管理画面アクセス許可 IP（ホワイトリスト）
   - IP アドレス（主キー）、物理削除対応
   - `device_fingerprint` カラム - 端末識別用のデバイスフィンガープリント （gate_add_allowed_ips による 追加/更新でupsertされる）
   - `staff_id` カラム - スタッフテーブルへの外部キー（オプショナル）
   - `auth_user_id` カラム - Supabase AuthユーザーID（オプショナル、初回アクセス時に自動生成）
   - **ロールの取得**: `staff_id`が紐づいている場合は`staff.role`からロールを取得（`manager`または`staff`）
   - **ホワイトリスト機能**: このテーブルに登録されている IP アドレスのみ管理画面にアクセス可能
   - **アクセス許可画面からの遷移制御**: `admin_allowed_ips.staff_id`が設定されていて`staff.name`が設定されている場合のみ、アクセス画面から他の画面への遷移が許可される
   - **Supabase Auth統合**: 初回アクセス時に自動的に`auth.users`レコードを作成し、`auth_user_id`を設定
   - **インデックス**: `auth_user_id`カラムに部分インデックス（NULL値以外のみ）を設定（RLSポリシーで`auth_user_id = auth.uid()`を使用するため）

3. **`staff`** - 店員テーブル（新規追加）
   - 店員 ID（主キー）、名前、ロール（`manager` または `staff`）
   - 店長と店員 n の複数の名前が登録可能
   - `admin_allowed_ips`テーブルと n:1 の関係
   - **初期データ**: ロールが`manager`のレコードが登録済み、名前は「店長」
   - **削除方式**: `staff`テーブルは論理削除で運用（`deleted_at`カラムを持つ想定）
   - **削除制約**: 店長（`role=manager`）は削除できない
   - **店員削除時の関連データの扱い**:
     - `business_days` / `business_hours_overrides` の 2 テーブルにある、削除対象店員（`staff_id`一致）のレコードは **物理削除**

4. **`treatments`** - 施術メニュー
   - 名前、概要、施術時間（分）、価格（円）、物理削除対応

5. **`business_days`** - 営業日設定（日毎）
   - 日付（主キー）、状態（営業日/休日/定休日）、`staff_id`（店員 ID、店員の営業日を紐付け）
   - **物理削除テーブル**: `deleted_at`カラムなし、削除は物理削除（`.delete()`）
   - 店員は自分の営業日のみ設定可能（店員 ID で紐付け）
   - **一括営業日設定**（`/admin/business-hours` の「営業日を設定」）: `app_settings.default_closed_weekdays` に基づき、ログイン中 `staff_id` の対象日を upsert。上書きは未設定・`closed` のみ（`open` / `holiday` は維持）

6. **`business_hours_overrides`** - 日毎の営業時間上書き
   - 日付（主キー）、開始/終了時間、昼休憩設定、`staff_id`（店員 ID、店員の営業時間を紐付け）
   - **物理削除テーブル**: `deleted_at`カラムなし、削除は物理削除（`.delete()`）
   - 店員は自分の営業時間のみ設定可能（店員 ID で紐付け）

7. **`reservations`** - 予約情報
   - ユーザー情報（名前、LINE ユーザー ID、LINE 表示名）
   - 施術情報（スナップショット保存）
   - 予約日時（`start_at` = 来店時刻。`end_at` は `start_at` と同値。詳細は [menu-treatment-spec.md](./menu-treatment-spec.md) §1）
   - 予約経路（web/phone/admin）
   - `arrived_at` カラム - 来店確認日時
   - 論理削除対応（`deleted_at`カラムあり）
   - 来店時刻モデル（[menu-treatment-spec.md](./menu-treatment-spec.md) §1）

8. **`customer_action_counters`** - ユーザーアクション回数（LINE ユーザー ID 単位）
   - LINE ユーザー ID（主キー）
   - 予約キャンセル回数、予約変更回数を保持
   - **予約変更フローで発生する「既存予約の論理削除」はキャンセル回数にカウントしない**（変更回数のみ +1）
   - 来店確認時に物理削除（レコードを削除）
   - `line_users.is_friend` が true から false になったときも、同じ LINE ユーザー ID の行を物理削除する

9. **`line_users`** - LINE ユーザー情報（お友達登録情報）
   - LINE ユーザー ID（主キー）
   - LINE 表示名、名前、プロフィール画像 URL
   - お友達状態（`is_friend`フラグ）
   - お友達解除日時（`unfriended_at`）
   - 予約停止（`reservation_suspended`）。意味と更新元は下の「`line_users` の更新」
   - LINE Webhook を通じて自動保存

10. **`customer_sessions`** - 顧客向け短期トークン

- `token`（主キー）
- `line_user_id`（トークン紐付け）
- `expires_at`（有効期限）

**テーブルの削除方式：**

- **論理削除テーブル**（`deleted_at`カラムあり）: `reservations`、`staff`
  - 削除時は`deleted_at`にタイムスタンプを設定
  - データは物理的には残り、履歴として保持可能

-- **物理削除テーブル**（`deleted_at`カラムなし）: `app_settings`、`admin_allowed_ips`、`treatments`、`business_days`、`business_hours_overrides`、`customer_action_counters`、`line_users`、`customer_sessions`

- 削除時はデータベースから完全に削除
- Edge Function 経由で操作する際、`deleted_at`を参照しないように自動的にフィルタリング
- `customer_action_counters`は来店確認時、および `line_users.is_friend` が true から false になったときに物理削除される

**現在使用中のテーブル一覧（全 10 テーブル）:**

1. `app_settings` - アプリケーション設定
2. `admin_allowed_ips` - 管理画面アクセス許可 IP（ホワイトリスト、ロール・デバイスフィンガープリント）
3. `staff` - 店員テーブル（店長・店員の名前を管理、初期データとして店長レコードが登録済み）
4. `treatments` - 施術メニュー
5. `business_days` - 営業日設定（店員 ID で紐付け）
6. `business_hours_overrides` - 日毎の営業時間上書き（店員 ID で紐付け）
7. `reservations` - 予約情報（LINE ユーザー ID ベース、論理削除）
8. `customer_action_counters` - ユーザーアクション回数（LINE ユーザー ID 単位、来店確認時と `is_friend` が false になったときに物理削除）
9. `line_users` - LINE ユーザー情報（お友達登録情報、LINE Webhook で自動保存）
10. `customer_sessions` - 顧客向け短期トークン（Edge Functionで発行・検証）

**主な機能：**

- **自動更新タイムスタンプ**: `set_updated_at()` 関数とトリガー
- **予約スナップショット**: `reservations_apply_treatment_snapshot()` で施術情報・数量表示・所要時間を保存（[menu-treatment-spec.md](./menu-treatment-spec.md) §2）

**日付・時刻の扱い（タイムゾーン）**

- **タイムゾーン**: すべての日付・時刻の処理は **Asia/Too（JST）** で統一
- **データベース**: Supabase の `timestamptz` 型を使用（UTC で保存）
- **フロントエンド**: `Intl.DateTimeFormat` を使用して Asia/Tokyo タイムゾーンで日付・時刻を取得・表示
- **実装方法**:
  - `Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ... })` を使用
  - 日付比較や判定処理では、JST に変換してから比較を行う
  - 予約済みのお客様の判定、過去日の判定など、すべての日付判定で JST を使用
- **適用範囲**:
  - 予約日時の表示・比較
  - 新規予約・予約変更で選べる時刻の上限と、キャンセル期限の計算（同じ `reservation_deadline_hours`）
  - 過去日・未来日の判定
  - お客様検索時の予約済み判定
  - LINE メッセージ送信時の日付フォーマット

**RLS（Row Level Security）設定**

すべてのテーブルに RLS が有効化されています。`anon` / `authenticated`（ブラウザからの anon キー・ログインユーザー）に対しては、**業務テーブルの書き込みはポリシーで許可しません**（PostgREST 直叩きでは INSERT/UPDATE/DELETE 不可）。読み取り（SELECT）だけを許可します。実際の更新系処理は **Edge Function が `service_role` で実行**し、RLS をバイパスしたうえで関数内・プロキシ内で権限チェックを行います（Supabase Database linter の過剰許可ポリシー警告を避ける方針）。

- **`app_settings`**: `anon` / `authenticated` は読み取りのみ。更新は `service_role`（Edge）のみ
- **`admin_allowed_ips`**: 読み取りのみ（IP チェック用）。作成・更新・削除は `service_role`（Edge）のみ
- **`staff`**: 論理削除されていない行の読み取りのみ。作成・更新・削除は `service_role`（Edge）のみ
- **`treatments`**: 読み取りのみ（顧客向けページ）。作成・更新・削除は `service_role`（Edge）のみ
- **`business_days`**: 読み取りのみ。作成・更新・削除は `service_role`（Edge）のみ
- **`business_hours_overrides`**: 読み取りのみ。作成・更新・削除は `service_role`（Edge）のみ
- **`reservations`**: ログイン済み管理者の SELECT のみ（未削除行。判定は Data API に出さない `private.is_admin_authenticated_user`。`staff.auth_user_id`、`admin_allowed_ips.auth_user_id`、有効な `admin_shop_users` のいずれか）。INSERT / UPDATE / DELETE は `customer-reservation` と `admin-db-proxy`（`service_role`）のみ
- **トリガー専用の `SECURITY DEFINER`**（`sync_staff_auth_user_on_shop_user_change` など）は `anon` / `authenticated` から実行できない
- **`customer_sessions`**: `anon` / `authenticated` は明示的に拒否。Edge の `service_role` で発行・参照
- **`customer_action_counters`**: 読み取りのみ。更新・作成・削除は `service_role`（Edge）のみ
- **`line_users`**: 読み取りのみ。作成・更新・削除は `service_role`（Edge）のみ（LINE Webhook 等）
- **`line_message_templates`**: 読み取りのみ。作成・更新・削除は `service_role`（Edge）のみ

**注意**: `service_role` キーはクライアントに埋め込まないこと。

**Auth（漏洩パスワード保護）**: Supabase Dashboard の **Authentication** で **Leaked password protection** を有効にすることを推奨（設定のみでマイグレーション対象外）。詳細は [Password security](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection) を参照。

**来店確認/回数リセット機能**

- **`customer_action_counters`** テーブル: LINE ユーザー ID 単位で予約キャンセル回数（`cancel_count`）と予約変更回数（`change_count`）を保持
  - 予約変更時の論理削除はキャンセル回数にカウントしない（変更回数のみ +1）
  - 来店確認時に物理削除（レコードを削除して回数をリセット）
  - `line_users.is_friend` が true から false になったときも、同じ LINE ユーザー ID の行を物理削除する
- **`reservations.arrived_at`** カラム: 来店確認日時を記録（`timestamptz`型）
- **`mark_arrived_and_reset_counts(reservation_id)`** 関数: 予約IDを指定して、来店確認（`arrived_at`を設定）と回数リセット（`customer_action_counters`を物理削除）をまとめて実行
  - 予約が見つからない、または既に削除済みの場合はエラーを返す
- **注意**: 来店確認時に`arrived_at`をUPDATEすると、Database Webhookが発火して`send-line-message`が呼ばれる可能性があるが、`send-line-message`関数内で来店確認による更新と判断して予約完了メッセージを送信しない（`arrived_at`が`created_at`より1秒以上後の場合はスキップ）

**LINE ユーザー ID ベースの予約管理**

- **`reservations` テーブルの LINE 関連カラム**:
  - `line_user_id`（必須）: LINE ユーザー ID（主キーとして使用）
  - `user_name`（必須）: 予約に使うお名前（顧客が名前確認で入力・編集した名称）
  - `line_display_name`（オプショナル）: LINE 表示名（`line_users.line_display_name` 相当のスナップショット。編集後のお名前とは別）
- **`line_users` テーブル**: LINE お友達登録情報を管理
  - `line_user_id`（主キー）: LINE ユーザー ID
  - `channel_id`: Webhook の `destination`（Messaging API チャネル ID）
  - `line_display_name`: LINE 表示名（顧客予約の名前確認で `getProfile()` できた非空値のたびに `sync-line-profile` で上書き。顧客予約画面の表示・管理画面の友だち検索に使用）
  - `picture_url`: LINE プロフィール画像 URL（顧客予約の名前確認で `getProfile()` できた非空値のたびに `sync-line-profile` で上書き）
  - `name`: スタッフ向けの予約用お名前（顧客・管理の予約作成時に `user_name` を表示・入力し、変更があれば DB を更新。予約行の `user_name` も同じ値）
  - `is_friend`: お友達状態（`false` の場合はブロック/お友達解除）
  - `unfriended_at`: お友達解除日時
  - `reservation_suspended`: スタッフが顧客の予約・変更・キャンセルを止めているか。既定は `false`。来店確認でも `follow` / `unfollow` でも変わらない
- **`line_users` の更新**（単一ソース）
  - **`line-webhook`（`follow` / `unfollow`）**: `is_friend`・`channel_id`・`unfriended_at` のみ。`reservation_suspended`・`line_display_name` / `picture_url` は Webhook では設定しない。`message` / `postback` による自動登録は行わない。`is_friend` が true から false になったとき、同じ LINE ユーザー ID の `customer_action_counters` を物理削除する。
  - **予約停止**: 管理画面の「予約を止める」「予約を再開する」が `set_line_user_reservation_suspended` で `reservation_suspended` だけを更新する。一覧は `list_customers_cancel_count_at_least`（キャンセル回数の閾値以上、または予約停止中）。UI は [ui-design-admin.md](./ui-design-admin.md)。顧客入口は [ui-design-customer.md](./ui-design-customer.md) §1.1.1b。
  - **`customer-reservation`（`sync-line-profile`）**: LIFF `getProfile()` の表示名・画像 URL を body で受け取る。`line_display_name` と `picture_url` は非空値があるたびに上書きする。未送信や空値では既存値を消さない。`channel_id` が空で `line_channels` が 1 件だけのときは、その `channel_id` を書く。顧客 Web では名前確認（[UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.3）で友だち確認、`name` の表示、LIFF プロフィール送信、`line_display_name` の表示と予約保存に使う。
  - **LIFF からの友だち自動登録は行わない**（`is_friend` は Webhook の follow/unfollow のみ）。
  - **予約作成時**: `reservations.user_name` に入力したお名前を保存。`line_users.name` を同値に同期（既存と同じなら更新しない）。`line_display_name` は LINE 表示名が分かるときだけ予約行に含める（顧客: Edge create、管理: admin-db-proxy）。
- **予約フロー**: 顧客は URL パラメータまたは LIFF で `line_user_id` を取得し、`customer-reservation` Edge Function でトークン検証後に予約操作を実行

**`0005_admin_role_and_device.sql` - 店長・店員の権限管理**

- `admin_allowed_ips` テーブルに `device_fingerprint` カラムを追加（端末識別用）
- `admin_allowed_ips` テーブルに `staff_id` カラムを追加（スタッフテーブルへの外部キー）
- ロールは`staff_id`が紐づいている場合は`staff.role`から取得（`manager`または`staff`）
- 端末情報による店長・店員の区別を可能にする

#### Edge Functions（functions/）

**`send-line-message` - LINE メッセージ送信 Edge Function**

- **機能**: LINE Messaging API を使用して LINE メッセージを送信
- **リクエスト**: POST で `to`（LINE ユーザー ID）と `messages`（メッセージ配列）を受け取る。店舗は Webhook の `destination` を `line_channels` で解決して特定する
- **CORS 対応**: OPTIONS リクエスト対応
- **送信トークン**: `line_users.channel_id` から `line_channels.channel_access_token` を引く。チャネル登録は [liff-setup.md](./liff-setup.md)。メッセージ内 URL 用の Secret は `WEB_APP_URL` と `RESERVE_LIFF_ID`（一覧は [supabase/README.md](../supabase/README.md)、ボタン URL の形は [liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」）
- **来店確認時のメッセージ送信制御**:
  - 来店確認時に`arrived_at`をUPDATEすると、Database Webhookが発火して`send-line-message`が呼ばれる可能性がある
  - `send-line-message`関数内で、`arrived_at`が`created_at`より1秒以上後の場合は来店確認による更新と判断し、予約完了メッセージを送信しない
  - これにより、来店確認時に誤って予約完了メッセージが送信されることを防止

**`admin-db-proxy` - 管理画面データベース操作プロキシ Edge Function**

- **機能**: 端末情報を取得して権限チェックを行い、データベース操作を実行
- **端末識別**: User-Agent、Accept-Language、Accept-Encoding からデバイスフィンガープリントを生成
- **権限チェック**: `admin_allowed_ips` テーブルから IP アドレスでレコードを取得し、`staff_id`が紐づいている場合は`staff`テーブルからロールを取得
- **セッション自動作成機能**: IPチェック後、`auth_user_id`が未設定の場合は自動的にSupabase Authユーザーを作成し、セッションを確立
- **ロールベースアクセス制御**:
  - 店員（`staff`）: `reservations`、`business_days`、`business_hours_overrides` テーブルのみアクセス可能
  - 店長（`manager`）: すべてのテーブルにアクセス可能
- **リクエスト形式**: POST で `operation`（select/insert/update/delete/rpc）、`table`、`query`、`data` などを受け取る
- **レスポンス形式**: `{ ok: boolean, data?: any, error?: string, role?: string, session?: { access_token, refresh_token, expires_at }, auth_user_id?: string }`
- **必要な環境変数**:
  - `SUPABASE_URL` - Supabase プロジェクトの URL
  - `SUPABASE_SERVICE_ROLE_KEY` - Supabase Service Role Key（RLS をバイパス、Authユーザー作成用）

**テーブルタイプの扱い:**

- **物理削除テーブル**（`deleted_at`カラムなし）: `app_settings`、`admin_allowed_ips`、`treatments`、`business_days`、`business_hours_overrides`、`customer_action_counters`
  - 削除操作は物理削除（`.delete()`）を使用
  - `select`、`update`、`delete`操作で`deleted_at`を参照しない（自動的にフィルタリング）
  - 存在しないレコードの削除は成功として扱う（べき等性）

- **論理削除テーブル**（`deleted_at`カラムあり）: `reservations`、`staff`
  - 削除操作は論理削除（`deleted_at`を設定）を使用
  - `select`操作で`deleted_at IS NULL`を条件に追加可能

**削除操作の仕様（Idempotent Operation）:**

- **削除操作はべき等性（Idempotent）を持つ**: 存在しないレコードを削除しようとした場合、エラーではなく成功として扱います
- **理由**: 同じ削除操作を複数回実行しても結果が同じになるべき（べき等性の原則）
- **対象テーブル**: すべてのテーブルで適用されますが、特に物理削除テーブルで重要です
- **実装詳細**:
  - 物理削除テーブルの場合、存在しないレコードの削除は成功として扱います
  - 論理削除テーブル（`reservations`）の場合も同様に、既に削除済みのレコードの削除は成功として扱います
  - エラーメッセージに以下の文字列が含まれる場合、削除は成功として扱われます：
    - `"No rows"` - 削除対象の行が存在しない
    - `"not found"` - レコードが見つからない
    - `"PGRST116"` - Supabase PostgREST のエラーコード（レコードが見つからない）

**エラーメッセージの意味:**

- **`"No rows"`**: 削除操作を実行したが、条件に一致する行が存在しなかったことを示します。これはエラーではなく、削除操作が正常に完了したことを意味します（削除対象が既に存在しない状態）。
- **`"not found"`**: 指定されたレコードが見つからなかったことを示します。削除操作においては、これは正常な状態です（削除対象が既に存在しない）。
- **`"PGRST116"`**: Supabase PostgREST（RESTful API レイヤー）のエラーコードで、レコードが見つからないことを示します。`PGRST116` は「No rows returned」を意味し、削除操作においては正常な状態です。

**`_shared/cors.ts`** - CORS ヘッダー設定

- Edge Functions 用の CORS ヘッダーを定義

**`_shared/line.ts`** - LINE Messaging API 送信クライアント

- LINE Messaging API を使用してメッセージを送信する共通関数
- 環境変数から認証情報を取得して HTTP リクエストを送信
- プッシュメッセージの送信に対応

### IP アドレス制限の実装

管理画面へのアクセス制限は、フロントエンド側で実装します。

**IP アドレスリストの扱い：**

- アクセスリストに追加した IP アドレスは「許可」として扱う
- リストから削除した IP アドレスは「拒否」として扱う
- ホワイトリスト方式（リストに存在する IP のみ許可、それ以外は拒否）

**実装方法：**

- フロントエンド側で IP アドレスをチェックし、許可 IP 以外からのアクセスをブロック
- 許可 IP アドレスリストは Supabase DB に保存（`admin_allowed_ips` テーブル）
- IP アドレスの検出は外部 API（ipify.org）を使用
- `AdminAccessContext` コンポーネントで IP アドレスの検出と許可状態の管理を実装
- `AdminAccessGate` コンポーネントでアクセス制御を実装
  - IP アドレスが許可されている場合でも、`getCurrentRole()`を実行してロールを検証
  - `role`が`"unauthorized"`の場合は 403 画面を表示し、管理画面へのアクセスをブロック
  - これにより、各ページで個別にロールチェックを行う必要がなく、一箇所で制御できる
- **Edge Function 経由のデータベース操作**: `admin-db-proxy` Edge Function を使用してすべてのデータベース操作を実行
- **端末情報による識別**: User-Agent などのブラウザ情報からデバイスフィンガープリントを生成し、端末を識別
- **ロールベースアクセス制御**: 店長（`manager`）と店員（`staff`）のロールに基づいてアクセス権限を制御
  - 店員: `reservations`、`business_days`、`business_hours_overrides` テーブルのみアクセス可能
  - 店長: すべてのテーブルにアクセス可能
  - **`staff_id`が`null`の IP アドレスの権限判定**
    - アクセスした IP や fingerprint と紐づく`admin_allowed_ips`にレコードがある場合、`staff_id`が`null`の IP アドレスを店長として扱うのは、`admin_allowed_ips`テーブルの他レコードと紐づく`staff`テーブルのレコードに`manager`が無い場合のみ
    - `admin_allowed_ips`テーブルの他のレコード（現在のレコード以外）で、`staff_id`が紐づいていて、その`staff`の`role`が`manager`のものが存在する場合は、`staff_id`が`null`の IP アドレスは未認証として扱う
    - **店長として認めた場合の自動紐づけ**
      - `staff_id`が`null`で店長として扱うと認めた場合、`staff`テーブルの初期レコード（`role=manager`）を自動的に`admin_allowed_ips.staff_id`に紐づける
      - これにより、以降のアクセスでは通常の店長権限として動作する
    - **不明な存在の制御**
      - `role`が`null`（`staff_id`が`null`で店長として認められなかった場合）は、すべての操作を拒否する
      - `admin_allowed_ips`と`staff`テーブルへの`select`操作も含めて、管理画面のどこも操作できない
  - **IP アクセスチェック時のロール検証**
    - IP アドレスが許可リストに登録されている場合でも、`AdminAccessGate`コンポーネントで`getCurrentRole()`を実行し、ロールを検証する
    - `role`が`"unauthorized"`の場合は、403 画面を表示し、管理画面へのアクセスをブロックする
    - これにより、各ページで個別にロールチェックを行う必要がなく、一箇所で制御できる
    - 各ページでは、`manager`/`staff`の判定のみを行い、UI 表示の制御に使用する

**IP 管理機能の実装詳細：**

- **IP アドレスの検出**: `getClientIp()` 関数で外部 API から IP アドレスを取得
- **許可状態のチェック**: `isIpAllowed()` 関数で DB から許可 IP リストを確認
- **IP 追加・削除**: `addAllowedIp()` / `removeAllowedIp()` 関数で DB に CRUD 操作を実行
- **状態管理**: React Context API を使用して IP アドレスと許可状態を管理
- **自動更新**: IP 追加・削除時にコンテキストの状態を自動更新し、許可状態を再チェック

**IP アドレス制限（ホワイトリスト）：**

- `admin_allowed_ips`テーブルに登録されている IP アドレスのみ管理画面にアクセス可能
- IP アドレスリストは店長が管理（店長のみアクセス可能）
- ホワイトリスト方式（リストに存在する IP のみ許可、それ以外は拒否）

**Supabase Auth統合:**

- **セッション自動作成**: IP許可後、`auth_user_id`が未設定の場合は自動的にSupabase Authユーザーを作成し、セッションを確立
- **セッション管理**: `AdminAccessContext`でSupabase Authセッションを管理
  - 既存のセッションがある場合は使用
  - セッションがない場合は、Edge Function経由で新規作成
- **RLSポリシー**: `auth.uid()`ベースのRLSポリシーを使用してデータベースレベルのセキュリティを強化
  - `admin_allowed_ips.auth_user_id = auth.uid()`の条件でアクセス制御
  - Edge Function経由のアクセスは引き続きservice_roleでバイパス（Edge Function内で権限チェック）
- **データベーススキーマ**: `admin_allowed_ips`テーブルに`auth_user_id`カラムを追加
  - 部分インデックス（NULL値以外のみ）を設定
  - 初回アクセス時に自動的に`auth.users`レコードを作成

## LINE API

- **LINE Messaging API**
  - 予約完了通知の送信
  - 予約変更完了通知の送信
  - 予約キャンセル完了通知の送信
  - メッセージ内に予約変更・キャンセル操作ボタンを含める

- **LINE Webhook**
  - LINE お友達登録イベント（`follow`）の受信
  - LINE お友達解除イベント（`unfollow`）の受信
  - LINE メッセージイベントの受信
  - ポストバックイベント（ボタン操作）の受信
  - 署名検証によるセキュリティ確保
  - お友達登録・解除で `line_users` を更新（プロフィール列の扱いは本文「`line_users` プロフィールの更新」）

### LINE メッセージテンプレート管理

**テンプレート型と sort_order の対応関係：**

- **sort_order=1**: `buttons`型（ボタンテンプレート）。予約確定メッセージ
  - 予約詳細テキスト + 変更ボタン・キャンセルボタン
  - ボタンは次の2つで固定する。ラベルは「予約を変更」「予約をキャンセル」。管理画面に表示のオンオフとラベル編集はない
  - 絵文字対応
  - `sort_order=2` と排他。管理画面のラジオで、**新規予約の確定**に使う方を 1 つ選ぶ
  - **予約変更の完了**（顧客・管理画面とも）は、新規予約でテンプレート2を選んでいても、このテンプレートの保存内容を送る。`is_active` は見ない。変更・キャンセルボタンの URL は変更後の予約を指す

- **sort_order=2**: `text`型（テキストメッセージ）。予約確定メッセージ
  - テキストのみ
  - `actions`不要（ボタンなし）
  - 絵文字対応
  - `sort_order=1` と排他。管理画面のラジオで、新規予約の確定に使う方を 1 つ選ぶ。予約変更の完了には使わない

- **sort_order=3**: `text`型。予約キャンセル完了メッセージ
  - テキストのみ（ボタンなし）。絵文字対応
  - 利用する／しないの選択はない。保存した内容を常に送信に使う（`is_active=true`）
  - 予約変更の完了では送らない

**実装上の注意点：**

- `sort_order`とテンプレート型は固定対応関係
- ユーザーが型を選択する必要はない
- 各`sort_order`ごとに異なる UI とバリデーションを実装
- `buttons`型の `actions` は変更・キャンセルの2つ。ラベルは「予約を変更」「予約をキャンセル」で固定
- `text`型では`actions`は不要（通常のテキストメッセージ）

### 予約キャンセルの処理フロー

予約キャンセルは以下のフローで実装します：

**処理フロー（ユーザー操作を含む）：**

1. **予約完了メッセージのキャンセルボタン押下**
   - 予約確定時に送信される LINE メッセージ（`sort_order=1`の`buttons`型テンプレート）にキャンセルボタンが含まれる
   - キャンセルボタンの URL は `{cancel_url}`。形は [liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」。ページは `/reserve/{id}/cancel?token={cancel_token}`
   - ユーザーがキャンセルボタンを押下すると、キャンセルページに遷移

2. **キャンセルページ表示**
   - URLパラメータの`token`（`cancel_token`）と予約IDで予約情報を検証
   - トークンが一致しない場合、または予約が既にキャンセル済みの場合はエラーを表示
   - 画面要素と期限内・期限超過のボタンは [ui-design-customer.md](./ui-design-customer.md) §1.1.6

3. **キャンセル実行**
   - ユーザーが「キャンセルする」ボタンまたは「店に行けない」ボタンを押下
   - `cancelCustomerReservation` が予約を論理削除（`deleted_at`）し、キャンセル回数をインクリメント
   - LINE アプリ内では `liff.closeWindow()` で画面を閉じ、トーク画面に戻る。閉じられないときは「キャンセル完了」を表示したままにする

4. **キャンセル完了メッセージ送信**
   - DB保存後に Database Webhook が自動的にトリガーされる
   - Edge Function `send-line-message`が実行され、キャンセル完了のLINEメッセージ（`sort_order=3`の`text`型テンプレート）を送信

**実装方法：**

- LINE メッセージのボタン操作からキャンセルページに遷移し、ユーザーが確認後にキャンセルを実行
- キャンセルページから Supabase CRUD に直接接続して論理削除を実行
- DB 保存後に Edge Function がトリガーされ、LINE メッセージ送信を実行
- 論理削除により予約履歴を保持
- 「キャンセルする」ボタン・「店に行けない」ボタンどちらも同じ処理フロー（論理削除を実行）

**Database Webhook の設定（キャンセル完了メッセージ送信用）：**

Supabase ダッシュボードで以下の設定を行います：

1. 「Database」→「Webhooks」→「Create a new webhook」
2. **テーブル**: `reservations`
3. **イベント**: `UPDATE`（予約更新時、deleted_at が NULL → 非NULL になった場合）
4. **HTTP Request**: Edge Function の URL（`https://xxx.supabase.co/functions/v1/send-line-message`）
5. **HTTP Method**: `POST`
6. **HTTP Headers**:
   - `Authorization: Bearer <SERVICE_ROLE_KEY>`（Secret 設定）
   - `Content-Type: application/json`
7. **Request Body**:
   ```json
   {
     "reservation_id": "{{ $1.id }}"
   }
   ```
   HTTP Request の標準ペイロード（予約 ID は `record.id`）でも予約を特定する。ダッシュボード手順の正は [supabase-setup.md](./supabase-setup.md)「Database Webhooks の設定」。
8. **Filter**: `deleted_at` が NULL から非NULL に変更された場合のみトリガー（Supabase の Webhook 設定でフィルタ条件を設定）

**注意**: Webhook は手動で設定する必要があります。マイグレーションファイルでは自動化されていません。

**予約キャンセル完了メッセージテンプレート：**

- `sort_order=3`: キャンセル完了メッセージ用テンプレート（`text`型）
- デフォルトメッセージ: 「予約をキャンセルしました。」
- 変数は予約確定メッセージと同様に編集可能（`{user_name}`, `{reservation_date}`, `{reservation_time}`, `{treatment_name}` など）

**予約キャンセルページのセキュリティ：**

- ページは `/reserve/{id}/cancel?token={cancel_token}`。メッセージのボタン URL は [liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」
- `cancel_token`は予約作成時に自動生成（UUID）
- トークンが一致する場合のみ予約キャンセルページにアクセス可能

### 予約変更の処理フロー

管理画面の予約変更も、顧客への通知は同じです。

**顧客の操作**

1. テンプレート1の変更ボタン（`/reserve/{id}/change?token={cancel_token}`）から、通常の予約ウィザードを開く。期限内だけ入れる
2. メニューと日時は未入力。お名前の初期値は新規予約と同じ（登録済みの `line_users.name`。未登録なら空。LINE 表示名では埋めない）
3. このあいだデータベースは更新しない。元の予約は有効なまま、他のお客様からは枠を占有したまま。空き判定では変更対象の予約だけを枠の消費から外す
4. 途中で LINE を閉じても、元の予約は残る
5. 確定時にメニューと開始日時が元の予約と同じなら、お名前とLINE表示名だけが違っていても、データベースも LINE も更新しない。変更回数も増やさない
6. メニューまたは開始日時に差分があるときだけ、1回の確定で新しい予約を作り、元の予約を論理削除する。お名前もその値にする。同じ LINE ユーザーであることを確認する。キャンセル回数は増やさず、変更回数だけ +1 する

**メッセージ**

- キャンセル完了（`sort_order=3`）は送らない
- 新規予約の確定でテンプレート2を選んでいても、変更完了はテンプレート1（`sort_order=1`）の保存内容だけを送る。`is_active` は見ない
- ボタンの URL は変更後の予約を指す
- 管理画面からの予約変更も同じ。メニューと開始日時が同じときは送信しない。メニューまたは開始日時に差分があるときはテンプレート1だけ送る

画面の入り方は [ui-design-customer.md](./ui-design-customer.md)「予約変更」。管理画面の操作は [ui-design-admin.md](./ui-design-admin.md) の予約変更を参照する。

## 顧客向け画面の実装

### 状態管理方法

顧客向け画面では、予約フロー中の状態を保持するために**ハイブリッド方式**を採用しています。

**アーキテクチャ:**

- **URLパラメータ**: LINEユーザーIDのみ（必須）
- **セッションストレージ**: 選択状態の永続化（30分間有効）
- **React Context**: UI更新用のリアクティブな状態管理

**保持する状態:**

- LINEユーザーID（URLパラメータで保持）
- 選択した商品ID（セッションストレージ + React Context）
- 選択した日付（YYYY-MM-DD形式、セッションストレージ + React Context）
- 選択した時間（HH:mm形式、セッションストレージ + React Context）
- 入力した名前（セッションストレージ + React Context）

**実装のポイント:**

- LINEアプリ内ブラウザでも動作する（セッションストレージは利用可能）
- デバッグ時にURLをコピーして再現可能（LINEユーザーIDをURLパラメータで指定）
- ページリロード時にも状態を復元可能
- セキュリティ: タブを閉じると自動的に削除される

詳細は `docs/customer-page-state-management-proposal.md` を参照してください。

### LINE認証方法

- **LINE お友達登録済みユーザーに統一**（Webhook・`line_users` の詳細は [要件定義書](./yoken.md)、画面仕様は [UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.1a / §5）
- 予約入口でトークン発行時に `line_users.is_friend = true` かつ `reservation_suspended = false` を必須とする。予約作成・変更・キャンセルでも `reservation_suspended` を再確認する
- 名前確認表示時に `sync-line-profile` で `line_display_name` を取得値で更新し、予約行に反映する（[UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.3。更新ルールは「`line_users` の更新」）
- LIFF 設定（友だち追加オプション・`liff.requestFriendship()`）は [LIFF ID 発行手順](./liff-setup.md) を参照
- LINEユーザーIDの取得方法（優先順位）:
  1. URLパラメータ `line_user_id` から取得
  2. セッションストレージから取得
  3. **LIFF経由で取得**（`NEXT_PUBLIC_RESERVE_LIFF_ID` が設定されている場合）
     - LIFFアプリ内で実行されている場合、`liff.getProfile()` でLINEユーザーIDを取得
     - ログインしていない場合は自動的にログイン画面に遷移
- リッチメニューやトーク内リンクから開く場合は **LIFF** 経由とする。LINE チャネル・LIFF の設定は [LIFF ID 発行手順](liff-setup.md) を参照
- **LIFF SDK**: `@line/liff` パッケージを使用してLIFF機能を実装

### 顧客向け短期トークン検証

- 顧客の予約作成/閲覧/キャンセルは **短期トークン** を必須とする
- トークンは Edge Function `customer-reservation` で発行・検証
- トークンの有効期限は `CUSTOMER_TOKEN_TTL_MINUTES` で制御（未設定時は 3 分）

**フロー図（顧客向け短期トークン）**

```mermaid
sequenceDiagram
  participant Client
  participant EdgeFn
  participant DB

  Client->>EdgeFn: issue-token(line_user_id)
  EdgeFn->>DB: validate line_user_id
  EdgeFn-->>Client: token

  Client->>EdgeFn: create(token, reservation)
  EdgeFn->>EdgeFn: verify token
  EdgeFn->>DB: insert reservation
  EdgeFn-->>Client: reservation

  Client->>EdgeFn: cancel(token, reservation_id)
  EdgeFn->>EdgeFn: verify token
  EdgeFn->>DB: update deleted_at
  EdgeFn-->>Client: ok
```

### 予約フローの順序

- **商品 → 日付 → 時間の順序で選択**
- 商品を選択すると、次の日付選択セクションが表示される
- 日付を選択すると、次の時間選択セクションが表示される
- 商品・日付・時間をすべて選択した後に「次へ」ボタンが有効化される

### 実装ファイル

- `web/src/contexts/ReservationContext.tsx`: 状態管理用のReact Context
- `web/src/lib/line-users.ts`: LINEユーザー情報取得関数
- `web/src/app/reserve/`: 予約ページ関連の実装
- `web/src/app/reserve/name/`: 名前確認・LINE表示名取得・予約確定
- `web/src/app/reserve/complete/`: 予約完了ページ

詳細は `docs/customer-page-implementation-spec.md` を参照してください。

## Supabase Auth統合

### 概要

既存のIPベース認証を維持しつつ、Supabase Authのセッション管理とRLS（Row Level Security）を活用するため、`admin_allowed_ips`テーブルと`auth.uid()`を紐付けて運用します。

### 基本方針

- **ログイン画面は作成しない**（IPベース認証を維持）
- **初回アクセス時に自動的にSupabase Authセッションを作成**
- **既存のIPベース認証フローを維持**しつつ、段階的に移行
- **RLSポリシーで`auth.uid()`を使用**してセキュリティを強化

### 期待される効果

- RLSポリシーによるデータベースレベルのセキュリティ強化
- セッション管理の標準化
- 既存機能への影響を最小限に抑制

### 実装内容

#### データベーススキーマ変更

- `admin_allowed_ips`テーブルに`auth_user_id`カラムを追加（Supabase AuthユーザーID）
- 部分インデックス（NULL値以外のみ）を設定（RLSポリシーで`auth_user_id = auth.uid()`を使用するため）

#### Edge Function改修

- `admin-db-proxy` Edge Functionにセッション自動作成機能を追加
- IPチェック後、`auth_user_id`が未設定の場合は自動的にSupabase Authユーザーを作成
- セッショントークンを生成してクライアント側に返却

#### フロントエンド改修

- `AdminAccessContext`にSupabase Authセッション管理を追加
- IP許可後に自動的にセッションを確立
- 既存のセッションがある場合は使用

#### RLSポリシー更新

- 既存のRLSポリシーを`auth.uid()`ベースに変更
- `admin_allowed_ips.auth_user_id = auth.uid()`の条件を追加
- Edge Function経由のアクセスは引き続きservice_roleでバイパス（Edge Function内で権限チェック）

---

**作成日**: 2024 年
**更新日**: 2026年1月26日
**バージョン**: 1.2
