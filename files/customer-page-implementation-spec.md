# お客様画面実装仕様書

## 概要

お客様画面の実装に必要な詳細仕様をまとめました。決定事項を反映し、実装を進めやすくするためのドキュメントです。

## 決定事項

### 1. LINE認証方法

- **LINE お友達登録済みユーザーに統一**（要件・Webhook 処理は [要件定義書](./yoken.md)、画面仕様は [UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.1a / §5）

### 2. 予約フローの順序

- **商品 → 日付 → 時間の順序で選択**

### 3. 状態管理

- 実装時に質疑で決定

## 画面構成

### 1. トップページ (`/`)

**目的**: 店舗の紹介と予約開始への導線

**主要要素**:

- ショップ情報
- 「予約する」ボタン

**実装詳細**:

- LINEアプリから遷移する場合、URLパラメータでLINEユーザーIDを受け取る
- 例: `/reserve?line_user_id={line_user_id}`
- リッチメニューから開く場合は **LIFF** 経由で起動し、LIFF で取得したユーザーIDを付与して予約画面へリダイレクトする（[LIFF ID 発行手順](liff-setup.md) 参照）
- LINEユーザーIDが存在しない場合はエラーメッセージを表示

### 2. 予約ページ (`/reserve`)

**目的**: 予約したい商品、日付、時間を選択

**選択順序**: 商品 → 日付 → 時間 → お名前 → 完了（UI は 5 ステップウィザード。詳細は [UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.2）

**実装ファイル**: `web/src/app/reserve/page.tsx`、`web/src/components/reserve/ReserveWizardStepIndicator.tsx`、`web/src/components/reserve/CustomerFontSize.tsx`、`web/src/components/reserve/ReserveWizardPageShell.tsx`（名前・完了）

**実装詳細**:

#### 2.1 Step 1: 商品選択（メニュー・人数）

- `treatments`テーブルから商品一覧を取得
- 各商品の表示:
  - 商品名
  - 商品の概要（フォーマット済み）
  - 施術時間（分）
  - 価格（円）
- 「次へ（日付を選ぶ）」で Step 2 へ。`validateGuestCountSelection` 相当のエラーは Step 1 内に表示
- 文字の大きさは Step 1 で選ぶ（仕様は [ui-design-customer.md](./ui-design-customer.md) §1.1.2）。状態は `CustomerFontSizeProvider` のメモリのみで、`reservation_state` には入れない

#### 2.2 Step 2: 日付選択

- カレンダー表示（週の始まりは月曜日）
- `business_days`テーブルから営業日を取得（スタッフごとに行がある）
- **予約可能日の定義（方針A）**: ある日付について、`status=open` の行が **1件以上**あり、かつその日の営業時間ロジック＋空き枠判定ロジック（`getAvailableTimeSlots` + `checkReservationLimit`）で **1枠以上予約可能時間がある**場合のみ、カレンダーで選択可能とする。
- 予約可能な日付の表示:
  - 上記の定義を満たす日付のみ日付ボタンとして表示
  - 未来日のみ選択可能（過去日は選択不可）
  - 日付範囲の取り込み・表示判定はAsia/Tokyo（JST）で行う（`getBusinessDays` の範囲フィルタは JST の `YYYY-MM-DD` を使用）
- 予約不可な日付の表示:
  - 全スタッフが `holiday`/`closed` のみ・または未設定だけの日は日付ボタンを表示しない（空欄）
  - `open` はあるが予約可能時間が0件の日も日付ボタンを表示しない（空欄）
- **表示範囲内に予約可能日が1日もない場合**:
  - カレンダー（曜日・日付グリッド）は表示せず、メッセージを表示: 「申し訳ありません。営業日設定をおまちください」
  - **週切り替え（前の週／次の週）は表示する**（別の2週間に営業日がある場合に移動できるようにするため）
  - 週を切り替えた結果、表示範囲内に営業日が現れた場合は通常どおりカレンダーを表示する
- 日付タップで Step 3 へ。メニューへ戻るリンクあり

#### 2.3 Step 3: 時間選択

**表示条件**: Step 3 かつ商品・日付選択済み。見出し「時間を選択」。

**レイアウト（時刻表）**

- **縦軸（行）**: `app_settings` の **デフォルト営業時間**（`default_open_time` 〜 `default_close_time`）を **1 時間ごと**に行化（例: `09:00~` / `10:00~` / `11:00~` …）。実装: `buildCustomerTimeSlotGrid`（`web/src/lib/time-slot-grid.ts`）
- **横軸（列）**: 左に行ラベル（`HH:00~`）、右に **枠の刻み**に応じた固定列数（[menu-treatment-spec.md](./menu-treatment-spec.md) §1.7）
- 各マスは `HH:mm` ＋ 記号で表示（ボタンスタイルは従来のグレー系を踏襲）

**凡例**（見出し直下に常時表示）

| 表示 | 意味 |
|------|------|
| `-` / `○` / 薄い `○` | [menu-treatment-spec.md](./menu-treatment-spec.md) §1.6 |

**営業時間の扱い（デフォルト vs 選択日）**

- **行の範囲（表の骨格）**: 常に **デフォルト営業時間**。個別営業時間でその日が短くても行数は変えない。
- **各マスの可否**: **選択日**の営業時間で判定（`business_hours_overrides` があれば上書き、なければデフォルトと同じ値を `getBusinessHoursForDate` で解決）。
  - 選択日の営業時間外・昼休憩・施術時間が終了時刻を超える開始時刻 → `-`
  - デフォルト営業時間内だが選択日が休み／短縮されている時間帯 → `-`
  - 個別営業時間でデフォルトより **長い**場合でも、表に出るのはデフォルト範囲内の行・列のみ（範囲外の時刻は行として出さない）

**枠の刻み・算出ロジック**

- 刻み・空き判定・グリッド記号: [menu-treatment-spec.md](./menu-treatment-spec.md) §1
- **実装**: `getAvailableTimeSlots`、`checkReservationLimit()`（上限時は薄い `○` / disabled）
- **当日（JST）**: `customer_same_day_lead_minutes` 未満で開始する枠は `-` 表示（`0` で無効）
- **予約できる時刻の上限**: [menu-treatment-spec.md](./menu-treatment-spec.md) §1.8。上限より前の開始枠は `-`。その日に残る枠が無ければ日付選択に出さない

**空状態**

- 選択可能な `○` が 1 つもない場合: 「予約可能な時間がありません」（赤）

**期限表示**

- 予約ページの時刻選択中は表示しない。名前確認ページ（`/reserve/name`）で表示
- 予約開始時刻から `reservation_deadline_hours`（1〜48）を引いて計算

#### 2.4 Step 3 の「次へ（お名前の確認）」

- 商品・日付・時間をすべて選択した後に Step 3 内で表示
- クリックすると名前確認ページに遷移

### 3. 名前確認ページ (`/reserve/name`)

**目的**: 予約用お名前の確認・入力、LINE 表示名の取得、予約内容の確認と登録（画面仕様は [UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.3）

**実装詳細**:

- 表示時: `buildLiffProfilePayloadForSync` + `syncLineUserProfile` で友だち確認、登録済み `line_users.name` の初期値、`line_display_name` の上書きを行い、取得できた LINE 表示名を画面表示（`web/src/lib/liff-profile-payload.ts`。更新ルールは [技術スタック](./tech-stack.md) の「`line_users` の更新」）
- 同期失敗時はエラーメッセージまたは友だち追加画面
- お名前入力フィールド:
  - 登録済みの `line_users.name` を初期値（未登録なら空。この画面で入力済みの値があるときはそれを維持）
  - バリデーション: 1文字以上、最大50文字程度
- 選択した商品・日時の表示。期限表示の文言は [ui-design-customer.md](./ui-design-customer.md) §1.1.3。計算は予約開始時刻から `reservation_deadline_hours` を引く（`web/src/app/reserve/name/page.tsx`）
- メニュー・日付・時間が無い状態でこのページを開いたときは、ステップ1へ戻す
- 「予約を確定する」ボタン:
  - お名前が入力されていて、選んだ開始時刻が [menu-treatment-spec.md](./menu-treatment-spec.md) §1.8 の上限内のときだけ有効
  - クリックすると `createCustomerReservation` で保存（`user_name` = お名前、`line_display_name` = 上記同期結果。名称の意味は [技術スタック](./tech-stack.md) の reservations / line_users 節）
  - 保存成功時 Edge 側で `line_users.name` を `user_name` と同期（値が変わったときのみ UPDATE）
  - 保存前に再度予約上限をチェック（二重チェック）
  - 保存成功後、予約下書きをセッションから消して予約完了ページに遷移する（消去の範囲は [ui-design-customer.md](./ui-design-customer.md) §4.1.4）。下書きが空になったことを理由にステップ1へは戻さない
- 「戻る」ボタン:
  - クリックすると予約ページに戻る
- `/reserve/confirm` を開くと `/reserve/name` を表示する

### 3.1 予約変更 (`/reserve/[id]/change`)

**目的**: テンプレート1の変更ボタンから、通常の予約ウィザードを開き直す。規則は [tech-stack.md](./tech-stack.md)「予約変更の処理フロー」。

**実装ファイル**: `web/src/app/reserve/[id]/change/page.tsx`。確定は `web/src/app/reserve/name/page.tsx` から Edge `customer-reservation` の `change`。

**実装詳細**:

- メッセージのボタンは LIFF URL（[liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」）。ページの URL は `/reserve/{id}/change?token={cancel_token}&line_user_id={line_user_id}`
- トークンが一致し、論理削除されておらず、元の予約の変更期限内のときだけウィザードへ進む
- 進むときにメニュー・日付・時間・入力中のお名前を消し、ステップ1から選ばせる
- 空き判定（カレンダー・時刻・確定時の上限）では、変更対象の予約だけを枠の消費から外す
- メニューと開始日時が元の予約と同じときは、お名前とLINE表示名だけが違っていても保存しない
- 差分があるときだけ新しい予約を作り、元の予約を論理削除する。キャンセル回数は増やさず、変更回数だけ増やす

### 3.2 予約キャンセル (`/reserve/[id]/cancel`)

**目的**: テンプレート1のキャンセルボタンから予約を取り消す。画面は [ui-design-customer.md](./ui-design-customer.md) §1.1.6。

**実装ファイル**: `web/src/app/reserve/[id]/cancel/page.tsx`

**実装詳細**:

- メッセージのボタンは LIFF URL（[liff-setup.md](./liff-setup.md)「予約メッセージの変更・キャンセルボタン」）。ページの URL は `/reserve/{id}/cancel?token={cancel_token}`
- トークンが一致し、論理削除されていないときだけ確認画面を出す
- 開始時刻から `reservation_deadline_hours` を引いた時刻を過ぎていると、ボタンは「店に行けない」。処理は「キャンセルする」と同じ
- 成功後、LINE アプリ内では `closeReserveLiffWindow`（`web/src/lib/liff-profile-payload.ts`）で画面を閉じる。閉じられないときは「キャンセル完了」を表示したままにする

### 4. 予約完了ページ (`/reserve/complete`)

**目的**: 予約登録完了を通知

**実装詳細**:

- 予約完了メッセージを表示
- 予約内容のサマリー表示:
  - 予約日時（YYYY年MM月DD日 HH:mm形式、JST）
  - 商品の概要（フォーマット済み）
  - 施術時間
  - 価格（円）
- トップページへのリンク
- 処理フロー:
  - DB保存後にEdge Functionが自動的にトリガーされ、予約確認LINEメッセージ（予約変更・キャンセル操作ボタン付き）を送信
  - ページ到達時、LINE アプリ内では `liff.closeWindow()` でウィザードを閉じる（`web/src/lib/liff-profile-payload.ts` の `closeReserveLiffWindow`）。閉じられないときはこのページを表示したままにする

## データフロー

### 1. LINEアプリからWebアプリへの遷移

```
LINEアプリ（メッセージ内のボタン）
  ↓
URL: /reserve?line_user_id={line_user_id}
  ↓
トップページまたは予約ページ
```

### 2. 予約フロー中の状態管理 ✅ 決定済み

**採用方式: ハイブリッド方式（URLパラメータ + セッションストレージ + React Context）**

詳細は [customer-page-state-management-proposal.md](customer-page-state-management-proposal.md) を参照してください。

**保持する状態:**

- LINEユーザーID（URLパラメータで保持）
- 選択した商品ID（セッションストレージ + React Context）
- 選択した日付（YYYY-MM-DD形式、セッションストレージ + React Context）
- 選択した時間（HH:mm形式、セッションストレージ + React Context）
- 入力した名前（セッションストレージ + React Context）

**実装のポイント:**

- URLパラメータ: LINEユーザーIDのみ（必須、デバッグ時の利便性）
- セッションストレージ: 選択状態の永続化（30分間有効）
- React Context: UI更新用のリアクティブな状態管理

### 3. 予約確定処理

```
名前確認ページ
  ↓
「予約を確定する」ボタンクリック
  ↓
予約上限チェック（二重チェック）
  ↓
createReservation()関数実行
  ↓
Supabase DBに保存
  ↓
Database Webhookが自動的にトリガー
  ↓
Edge Function (send-line-message) 実行
  ↓
LINEメッセージ送信
  ↓
予約完了ページを開き、LINE アプリ内ではウィザードを閉じる
```

## エラーハンドリング

**文言の正**: [input-validation.md](./input-validation.md) §4（ユーザー向けエラーメッセージ一覧）。顧客画面の表示は `web/src/lib/customer-errors.ts`。Edge の識別子は `supabase/functions/_shared/error-codes.ts` と `web/src/lib/edge-errors.ts`（同じ定数）。画面に出すのは、コードに文言があるときだけ。文言がないコードは出さず、処理は止めたうえでログにコードだけを残す（`_WARNING_` は `console.warn`、それ以外は `console.error`）。API の `error` 本文は出さない。以下は予約フロー実装向けの要点のみ。

### 1. LINE ユーザー ID・認証

- 未取得・LIFF 外など: §4.1 の layout / トークン発行まわりを参照
- 友だち未登録: 入口ブロック（[ui-design-customer.md](./ui-design-customer.md) §1.1.1a）。API は 403 と `error_code: EDGE_ERROR_FRIEND_REQUIRED`。表示文は顧客画面の定数
- 予約停止: 入口案内（[ui-design-customer.md](./ui-design-customer.md) §1.1.1b）。API は 403 と `error_code: EDGE_ERROR_RESERVATION_SUSPENDED`

### 2. 日付・上限

- 2週間に予約可能日がない: 日付セクションに §4.1 の案内文（商品選択は維持、週切り替え可）
- 予約可能日の取得に失敗したとき: コードに文言があればそれを出し、再読み込みできる。文言がないコードは文を出さず再読み込みだけ置き、取得済みの日付は残す。「予約可能な日がありません」は失敗中は出さない
- 時間枠・確定時の上限: §4.1 の定数。確定 API の日毎・時間毎は「別の時間帯を選択してください。」を付ける

### 3. 追加来店人数（人数メニュー親1人＋子オプション）

- 確認画面送信前と Edge `create` の両方で [menu-treatment-spec.md](./menu-treatment-spec.md) §2.5 に沿って検証。文言は §4.1

### 4. 予約確定その他

- セッション期限切れ・汎用失敗: §4.1

## 実装時の注意点

### 1. 日付・時刻の扱い

- すべての日付・時刻の処理はAsia/Tokyo（JST）で統一
- `Intl.DateTimeFormat`を使用してJSTで日付・時刻を取得・表示
- 予約日時の判定、期限の計算など、すべてJSTで行う

### 2. 予約上限数のチェックタイミング

- 日付選択時: 日毎の上限をチェック
- 時間選択時: 時間毎の上限をチェック
- 予約確定前: 再度上限をチェック（二重チェック）

### 3. セキュリティ

- LINEユーザーIDの検証（`line_users`テーブルに存在するか確認）
- 予約確定時の上限チェック（DB・API 双方）
- 予約上限の二重チェック

### 4. パフォーマンス

- 予約可能時間の算出は、選択した日付と商品の施術時間を考慮して効率的に実装
- 予約上限数のチェックは、必要最小限のタイミングで実行

## 実装順序

1. **トップページ** (`/`)
   - 基本的なレイアウト
   - LINEユーザーIDの取得と検証

2. **予約ページ** (`/reserve`)
   - 商品選択セクション
   - 日付選択セクション
   - 時間選択セクション
   - 状態管理の実装

3. **名前確認ページ** (`/reserve/name`)
   - お名前入力、LINE表示名の取得と表示
   - 予約内容の表示と予約確定処理

4. **予約完了ページ** (`/reserve/complete`)
   - 予約完了メッセージ
   - サマリー表示

## 次のステップ

1. 状態管理方法の決定（質疑で進める）
2. 実装の開始
3. 各画面の実装とテスト

---

**作成日**: 2026年1月26日
**バージョン**: 1.0
