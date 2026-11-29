# 入力チェック設定一覧

管理画面の最低限バリデーション（未入力・文字数）と、Edge Functions の改ざん対策バリデーションをまとめます。

## 1. フロントエンド（管理画面）文字数設定

設定ファイル: `web/src/lib/input-validation.ts`

- `reservation.userName`: `50`
  - 対象: 予約作成モーダルの「お名前」
- `messageTemplate.altText`: `30`
  - 対象: メッセージテンプレート `altText`
- `messageTemplate.bodyText`: `120`
  - 対象: メッセージ本文（`MessageEditor`）
- `treatment.name`: `50`
  - 対象: メニュー名
- `treatment.description`: `500`
  - 対象: メニュー概要
- `staff.name`: `30`
  - 対象: メンバー編集（追加/更新）

### UI挙動ルール

- 未入力: 保存ボタンを `disabled`
- 文字数超過: 保存処理せず flash（または既存エラーメッセージ）で通知
- 正常入力: 既存どおり保存成功の flash を表示

## 2. Edge Functions（最終検証）

### `customer-reservation`

対象: `supabase/functions/customer-reservation/index.ts` の `create`

- 受け付けるキーを限定（ホワイトリスト）
  - `user_name`
  - `line_user_id`
  - `line_display_name`
  - `treatment_id`
  - `start_at`
  - `via`
- 検証内容
  - `user_name`: 必須、`<= 50`
  - `line_user_id`: 必須
  - `line_display_name`: `<= 100`
  - `treatment_id`: UUID形式
  - `start_at`: ISO日時文字列（UTC `Z`）
  - `via`: `web | phone | admin`

### `customer-reservation`（`sync-line-profile`）

対象: `supabase/functions/customer-reservation/index.ts` の `sync-line-profile`（内部は `_shared/line-user-profile-sync.ts`）

- 必須: 顧客トークン（`token`）
- 任意 body: `line_display_name`, `picture_url`（LIFF `getProfile()` の非空値のみ。どちらも取得のたびに上書き。空値では既存を消さない）
- 検証内容
  - `line_display_name`: 指定時は trim 後 `<= 100`
  - `picture_url`: 指定時は trim 後長さ `<= 2048`

### `admin-db-proxy`（`line_users` update）

対象: `line_users` テーブルの `update`（予約作成時の `name` 反映のみ）

- 更新可能列: `name` のみ
- 検証: 必須、trim 後 `<= 50`（`user_name` と同じ）

### `admin-db-proxy`

対象: `supabase/functions/admin-db-proxy/index.ts` の `reservations` `insert/update`

- 検証内容
  - `insert`: `user_name`, `line_user_id`, `treatment_id`, `start_at`, `via` を必須/形式検証
  - `update`: 変更対象フィールドのみ同じルールで検証
  - `line_display_name`: `<= 100`

## 3. 将来の変更手順（最小）

1. 文字数変更はまず `web/src/lib/input-validation.ts` を更新
2. 必要に応じて Edge Functions 側の上限（`50/100`）も同じ値へ更新
3. ユーザー向け文言を変えたら **§4** と実装（Web / Edge の共有ロジック）を同時に更新
4. このドキュメントを更新

## 4. ユーザー向けエラーメッセージ一覧

画面や flash にそのまま出る文言の単一ソースです。管理画面の flash は多くが `エラー: {本文}` 形式（本文のみ下表に記載）。

コードは次の3つに分ける。定数名の `ERROR` は失敗、`WARNING` は入力や上限など案内。ログはコードだけ。名前に `_WARNING_` を含むコードは `console.warn`、それ以外は `console.error`。

| 区分 | 定数の置き場 | 名前 |
| ---- | ------------ | ---- |
| Edge が返す識別子 | `supabase/functions/_shared/error-codes.ts` と `web/src/lib/edge-errors.ts`（同じ定数。Web は Edge のファイルを import しない） | `EDGE_ERROR_` / `EDGE_WARNING_`。値は定数名と同じ。文言は持たない |
| 顧客画面の表示 | `web/src/lib/customer-errors.ts` | `CUSTOMER_ERROR_` / `CUSTOMER_WARNING_`。Edge コードを顧客画面に出す文言もここだけ |
| 管理画面の表示 | `web/src/lib/admin-errors.ts` | `ADMIN_ERROR_` / `ADMIN_WARNING_`。招待や IP 保存など Edge コードの管理画面向け文言もここ |

文言がない、または空のコードは画面に出さない。その場合も処理は止め、API の `error` 本文は画面に出さない。

識別子の定数は Edge と Web で同じ内容をそれぞれのファイルに置く。`web` の `prebuild`（`web/scripts/check-edge-error-codes.mjs`）は、リポジトリ全体があるとき両ファイルが一致することを確認する。Vercel のビルドには `web/` だけが含まれるため、その確認はスキップする。

文面だけの列挙は [README.md](./error-messages.md) の「エラーメッセージ」。この節は状況と実装ファイルの対応。文言を変えたときは、定数と README の列挙も一緒に直す。

### 4.1 顧客予約（`/reserve`）

表示は `web/src/lib/customer-errors.ts` の対応表だけを使う。

文言を付けないコード: `CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED`（商品一覧）、`CUSTOMER_ERROR_SETTINGS_LOAD_FAILED`（設定）、`CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED`（時刻枠）。いずれも取得を終了し、画面上のエラー文は出さない。

| 状況 | 表示文言 | 主な実装 |
| ---- | -------- | -------- |
| LINE ユーザー ID 未取得 | LINEユーザーIDが取得できませんでした。LINEアプリから再度アクセスしてください。 | `web/src/app/reserve/layout.tsx` |
| LIFF 外アクセス | LINEアプリからアクセスしてください。 | 同上 |
| 友だち未登録 | LINE公式アカウントにお友達登録が必要です。（専用画面。§1.1.1a。コード `EDGE_ERROR_FRIEND_REQUIRED`） | `web/src/lib/customer-errors.ts` / `web/src/components/reserve/ReserveFriendRequiredScreen.tsx` |
| 予約停止 | ただいまこのアカウントからの予約を受け付けていません。ご用の方は店舗へお問い合わせください。（専用画面。[ui-design-customer.md](./ui-design-customer.md) §1.1.1b。コード `EDGE_ERROR_RESERVATION_SUSPENDED`） | `web/src/lib/customer-errors.ts` / `web/src/components/reserve/ReserveReservationSuspendedScreen.tsx` |
| トークン発行・LINE ユーザー不明 | LINEユーザーが確認できませんでした。LINEアプリから再度アクセスしてください。 | `layout.tsx` / Edge `ensureLineUserIsFriend` |
| トークン発行失敗 | 認証トークンの取得に失敗しました。LINEアプリから再度アクセスしてください。 | `layout.tsx` |
| メニュー未選択 | メニューを1つ以上選んでください。 | `web/src/app/reserve/page.tsx` |
| 予約可能日なし（2週間） | この期間に予約可能な日がありません。別の週をご確認いただくか、営業日・空き状況の設定をご確認ください。 | 同上 |
| 予約・変更の受付期限を過ぎた枠 | この日時は予約・変更の受付期限を過ぎています。別の日時を選んでください。 | `web/src/app/reserve/name/page.tsx` / Edge `create` |
| 予約可能日の取得失敗 | 予約可能日の取得に失敗しました。しばらくしてから再読み込みしてください。 | `web/src/app/reserve/page.tsx` |
| 名前ページ・LINE 取得失敗 | LINEユーザー情報の取得に失敗しました。 | `web/src/app/reserve/name/page.tsx` |
| 確認前・トークンなし | 認証トークンが見つかりません。LINEアプリから再度アクセスしてください。 | `name/page.tsx` 等 |
| 追加人数（オプション未選択なのに人数あり） | 追加人数は、該当オプションを選んだときだけ指定できます。 | `web/src/lib/headcount-reservation.ts` |
| 追加人数未入力 | 追加来店人数を入力してください。 | 同上（Edge `customer-reservation` でも検証） |
| 追加人数範囲外 | 追加来店人数は 0〜{上限} の範囲で入力してください（時間毎の上限から親1人分を除いた人数）。 | 同上 |
| 予約上限（確認前チェック） | 日毎・時間毎の文言、または「予約上限に達しています。別の時間帯を選択してください。」 | `web/src/lib/reservations.ts` |
| 予約上限（日毎） | 日毎の上限数（{n}件）に達しています。現在の予約数: {m}件 | 同上 / Edge `create` |
| 予約上限（時間毎） | 時間毎の上限数（{n}）に達しています。現在使用: {m} | 同上 / Edge `create` |
| 上限確認の失敗 | 予約上限の確認に失敗しました。しばらくしてから再試行してください。 | `reservations.ts` |
| 上限確認の失敗（名前確認の例外） | 予約上限の確認に失敗しました。 | `name/page.tsx` |
| 予約確定 API・上限系 | 日毎・時間毎の文言のうしろに「 別の時間帯を選択してください。」 | `name/page.tsx` |
| セッション期限切れ | セッションの有効期限が切れました。LINEアプリから再度アクセスして、最初からやり直してください。 | 確認・キャンセル等 |
| 予約確定失敗 | 予約の確定に失敗しました。 | `name/page.tsx` |
| 変更リンクのパラメータ不足 | 予約IDまたはトークンが指定されていません | `reserve/[id]/change/page.tsx` |
| 変更期限超過 | この予約は変更期限を過ぎているため、変更できません。 | 同上 / Edge `change` |
| 変更内容が同じ | メニューまたは日時を変更してください。お名前とLINE表示名だけの変更はできません。 | `name/page.tsx` / Edge `change` |
| 予約変更失敗 | 予約の変更に失敗しました。 | `name/page.tsx` |
| 予約 ID なし | 予約IDが指定されていません。 | `complete/page.tsx` |
| 予約情報なし | 予約情報が見つかりませんでした。 | 同上 |
| 予約情報の読み込み失敗 | 予約情報の読み込みに失敗しました。 | `complete/page.tsx` / キャンセル |
| キャンセルパラメータ不足 | 予約IDまたはトークンが指定されていません | `reserve/[id]/cancel/page.tsx` |
| キャンセル対象なし | 予約が見つかりませんでした | 同上 |
| キャンセル済み | この予約は既にキャンセルされています | 同上 |
| キャンセル失敗 | キャンセルに失敗しました。 | 同上 |

友だち未登録の API は HTTP 403 で、`error` と `error_code` は `EDGE_ERROR_FRIEND_REQUIRED`。画面の文は顧客画面の定数だけ。UI 仕様は [ui-design-customer.md](./ui-design-customer.md) §1.1.1a。予約停止の API は HTTP 403 で `EDGE_ERROR_RESERVATION_SUSPENDED`。UI 仕様は [ui-design-customer.md](./ui-design-customer.md) §1.1.1b。

### 4.2 管理画面 — メニュー編集

保存時 flash の本文（`エラー: ` プレフィックス付き）。検証: `web/src/lib/headcount-reservation.ts`。

| 状況 | 表示文言 |
| ---- | -------- |
| 人数単位なのに時間毎上限未設定 | 単位「人数」を使うには、店の営業情報で「時間毎」の上限数を設定してください。 |
| 人数が上限外 | 人数は 1〜{max} の範囲で設定してください（時間毎の予約上限に合わせています） |
| 追加人数子・単位が「無」でない | 追加人数入力の子オプションは単位「無」にしてください（人数は予約時に入力します）。 |
| 追加人数を親に設定 | 追加人数入力は子オプションのみ設定できます。 |
| 親が人数1人でない | 追加人数入力を使うには、親メニューを単位「人数」かつ1人に設定してください。 |
| 親人数が1以外 | 追加人数入力を使う親メニューは、人数を1人に固定してください。 |
| 追加人数子が2つ以上 | 同じ親の下で、追加人数入力を有効にできる子オプションは1つまでです。 |
| 追加人数の子がある親に単位「分」の子 | 追加人数入力の子がある親には、単位「分」の子オプションは追加できません。別の子は単位「無」にしてください。 |
| 単位「分」の子がある親に追加人数 | 単位「分」の子がある親には、追加人数入力を設定できません。追加人数と一緒に付けられる子は単位「無」だけです。 |
| 設定保存時・人数メニューと上限不整合 | 人数単位のメニュー（{名前…}）があります。先にメニューを変更するか、時間毎の予約上限を設定してください。 |
| 設定保存時・人数が上限超過 | 人数が時間毎の上限（{max}）を超えるメニューがあります: {名前…} |
| 設定保存時・追加人数が親以外 | 「{名前}」は子オプションのみ追加人数入力を設定できます。 |

子がいる親メニューの削除はボタン無効（文言はツールチップ・注釈）。DB 削除失敗時は「メニューの削除に失敗しました」等の汎用 flash。

### 4.3 管理画面 — その他（代表）

| 状況 | 表示文言 | 参照 |
| ---- | -------- | ---- |
| 招待リンク発行 | `EDGE_ERROR_INVITE_*` と `ADMIN_ERROR_INVITE_*` の対応文 | `web/src/lib/admin-errors.ts`（呼び出しは `formatAdminInviteIssueError`） |
| LINE 店外ログイン | `fetchAdminCredentialsFromLineIdToken` 内の日本語 | `web/src/lib/admin-line-login.ts` |
| メッセージテンプレート | 「エラー: …」＋文字数など | `MessageTemplatesSection.tsx` |
| メンバー名文字数 | エラー: 店員名は{n}文字以内で入力してください | `AdminIpAccessSection.tsx` |

### 4.4 Edge Functions（顧客 API が返すコード）

`customer-reservation` は JSON の `error` と `error_code` に Edge コードを返す。画面文言は §4.1。

- 追加人数: `EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION` / `EDGE_WARNING_GUEST_COUNT_REQUIRED` / `EDGE_WARNING_GUEST_COUNT_RANGE`（`error_params.max`）
- 受付期限: `EDGE_WARNING_DEADLINE_PASSED`
- 日毎上限: `EDGE_WARNING_DAILY_LIMIT`（`error_params.limit`。確定 API の文言は「 別の時間帯を選択してください。」付き）
- 時間毎上限: `EDGE_WARNING_HOURLY_LIMIT`（同上）
- 友だち未登録: `EDGE_ERROR_FRIEND_REQUIRED`（403）
- 予約停止: `EDGE_ERROR_RESERVATION_SUSPENDED`（403）
- 予約なし: `EDGE_ERROR_RESERVATION_NOT_FOUND`（404）
- キャンセル済み: `EDGE_ERROR_ALREADY_CANCELLED`（409）

入力形式エラー（`user_name is required` 等）は開発・改ざん検知向けの英語メッセージ。通常 UI では §4.1 のクライアント側チェックを通過した後にのみ `create` を呼ぶ。画面は `error` 本文を出さず、§4.1 のコードに解決できたときだけ文言を出す。

