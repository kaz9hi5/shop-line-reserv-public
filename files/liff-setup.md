# LIFF ID 発行手順

## 概要

リッチメニューやトーク内のリンクから予約画面（Vercel の URL）を**直接**開くと、URL に `line_user_id` が含まれないため「LINEユーザーIDが取得できませんでした」というエラーが表示されます。

**LIFF（LINE Front-end Framework）** を経由して開くことで、LINE アプリ内ブラウザでユーザー情報を取得し、予約画面に `line_user_id` を付与して遷移できます。本ドキュメントでは、**LINE Developers でのチャネル追加手順**、**LINE Business（公式アカウントマネージャ）での設定**、および **LIFF ID 発行手順**を説明します。チャネル追加まわりは本リポジトリの `supabase/README.md` に記載の内容を抜粋・整理しています。

---

## LINE Developers でのチャネル追加手順

Messaging API チャネルがまだない場合、LINE Developers コンソールで次の手順でチャネルを追加します。

1. **LINE Developers にアクセス**
   - ブラウザで [https://developers.line.biz/](https://developers.line.biz/) を開く
   - LINE アカウントでログインする

2. **プロバイダーを作成**（未作成の場合）
   - コンソールで「Create a new provider」を選択
   - プロバイダー名を入力して作成

3. **チャネル（Messaging API）を作成**
   - 対象プロバイダーを選択
   - 「Create a new channel」→ **Messaging API** を選択
   - チャネル名、チャネル説明、大業種・小業種、メールアドレスなどを入力して作成

4. **Channel access token を発行**
   - 作成したチャネルの詳細画面を開く
   - **「Messaging API」** タブを開く
   - **「Channel access token」** の「Issue」でトークンを発行
   - 発行したトークンと **Channel secret**、チャネル ID（Webhook の `destination`）、`shop_id` を、その店舗の最初の店長と一緒に登録する。登録は `scripts/register-shop.sh` が行う。`line-webhook` は `line_channels` の `channel_secret` / `channel_access_token` で署名検証・プロフィール取得を行う。`send-line-message` は `line_users.channel_id` がこの `channel_id` と一致する行のトークンだけを使う。

     **`psql` のインストール（必須）**

     スクリプトは `command -v psql` でクライアントの有無を見る。無いと接続せず `psql is required` で終了する。macOS では PostgreSQL クライアントだけを入れ、その `bin` を PATH に通す。

     ```bash
     brew install libpq
     echo 'export PATH="$(brew --prefix libpq)/bin:$PATH"' >> ~/.zshrc
     source ~/.zshrc
     psql --version
     ```

     `psql --version` が表示されてから登録コマンドを実行する。

     **`DATABASE_URL`**

     ホスティング中の Supabase プロジェクトへ、IPv4 の共有プーラーで接続する URI を入れる。`[YOUR-PASSWORD]` だけをデータベースパスワードに置き換える。このプロジェクトの IPv4 接続文字列は次のとおり。ユーザー名は `postgres.[PROJECT_ID]`、ホストは `aws-1-ap-northeast-1.pooler.supabase.com`、ポートは `6543`。

     ```text
     postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres
     DATABASE_URL='postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT_ID].supabase.co:5432/postgres'

     postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@[POOERーHOST]:6543/postgres
     DATABASE_URL='postgresql://postgres.[PROJECT_ID]:[YOUR-PASSWORD]@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres'
     ```

     同じ文字列は Supabase Dashboard の対象プロジェクトで、画面上部の **Connect** に出る URI からもコピーできる。ホスト名とユーザー名は、その表示をそのまま使う。

     データベースパスワードは、プロジェクト作成時に設定した Postgres のパスワードである（[supabase-setup.md](./supabase-setup.md)「1. Supabase プロジェクト作成」）。Dashboard には再表示されない。忘れた場合は **Project Settings → Database** の **Reset database password** で発行し直してから URI に入れる。

     パスワードに URI の予約文字が含まれるときは、置き換え前にパーセントエンコードする。`@` は `%40`、`#` は `%23`、`%` は `%25`、`&` は `%26`、`?` は `%3F`、`/` は `%2F`、空白は `%20`。`@` をそのまま置くと、そこから先がホスト名として読まれる。

     DATABASE_URL=`postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT_ID].supabase.co:5432/postgres` は IPv6 専用である。
     IPv4 のみの Mac では名前が解決できず、`could not translate host name "db.[PROJECT_ID].supabase.co" to address: nodename nor servname provided, or not known` になる。
     DATABASE_URL=`postgresql://postgres.[PROJECT_ID]:[YOUR-PASSWORD]@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres` は IPv4 専用である。

     `scripts/register-shop.env.example` で有効な `DATABASE_URL` は IPv4 の共有プーラーである。IPv6 の接続文字列は同じファイルにコメントで置いてある。IPv6 で接続するときは、IPv4 の行をコメントにし、IPv6 の行のコメントを外す。両方を有効にすると、後の行が使われる。

     登録に渡す値は `scripts/register-shop.env.example` にまとめてある。これをコピーし、コピー先のプレースホルダだけを置き換えてからスクリプトを実行する。コピー先は git に含まれない。`scripts/register-shop.env.example` をそのまま渡すと登録せず終了する。サンプルはリポジトリに残す。

     ```bash
     cp scripts/register-shop.env.example scripts/register-shop.env
     ./scripts/register-shop.sh
     ```

     別店舗は、サンプルを別名でコピーしてそのパスを渡す。

     ```bash
     cp scripts/register-shop.env.example scripts/register-shop.shibuya.env
     ./scripts/register-shop.sh scripts/register-shop.shibuya.env
     ```

     スクリプトは次の順で1店舗を書く。店内 IP の許可、公式アカウントの友だち追加、招待発行は行わない。それらは [admin-auth-flow-spec.md](./admin-auth-flow-spec.md) の初期設定手順 3 以降。

     1. Auth Admin API `POST /auth/v1/admin/users` で店長ユーザーを作る（`email_confirm: true`）。同じメールが既にあるときはそのユーザーを使い、パスワードは変えない。
     2. `public.create_shop_schema` で店舗スキーマを用意する。スキーマ名は `shop_` に `SHOP_ID` を続け、ハイフンはアンダースコアにする（`shibuya-east` は `shop_shibuya_east`）。`public` の行はコピーしない。既にあるスキーマは同じ呼び出しで揃える。ここで失敗したときは、続く `public` への書き込みも戻る。
     3. `app_settings` に `SHOP_ID` の行を作る。既にある行の営業時間や予約上限は変えない。
     4. その `shop_id` に店長 `staff` が無いときだけ、`MANAGER_NAME` で店長行を作る。既にある店長行の名前は変えない。この名前は店内 IP 登録の照合に使う。
     5. `admin_shop_users` に `(user_id, shop_id, role=manager)` を書く。挿入時のトリガーが、同じ店舗の店長 `staff.auth_user_id` をこのユーザーに合わせる。既に別の Auth ユーザーへ紐づいているときは、ここまでの DB 更新を戻して終了する。`outside_login_enabled` は変えない。
     6. `line_channels` にチャネルを書く。同じ `channel_id` は `shop_id` と secret と token を上書きする。別の `channel_id` は行を増やす。チャネルがこの 1 件だけのとき、`channel_id` が空の `line_users` にも同じチャネル ID を書く。2 件目以降は空のまま残す。

     Auth ユーザーを作ったあとで DB が失敗したときは、その Auth ユーザーは残る。同じファイルで再実行すると、そのメールを再利用して DB だけやり直す。

     **結果の見方**

     成功すると `line_channels upserted: 1` まで出る。そこまで出ていれば、その実行は DB まで書き終えている。その前に `ERROR` で止まったときは、そのトランザクションの DB 更新は戻っており、`line_channels` は書いていない。`staff manager for this shop_id is already linked to another auth user` は、env のメールがその店舗の店長に紐づく Auth ユーザーと違うときに出る。

     再実行で、店長メールが既存の店長ユーザーと一致したときの例は次のとおり。`note` の行は、メールに `SHOP_ID` の文字列が無いときだけ出る。

     ```text
     note: MANAGER_EMAIL does not contain SHOP_ID=default
     auth user reused: <uuid> (email=...); password unchanged
     shop schema ensured: shop_default
     app_settings already present: default
     staff manager already present: default; name was not changed
     admin_shop_users upserted: 1 (user_id=<uuid>, shop_id=default, role=manager)
     line_channels upserted: 1 (channel_id=<チャネルID>, shop_id=default)
     line_channels rows: 1
     line_users.channel_id filled where null: 0
     ```

     | 出力 | 意味 |
     | --- | --- |
     | `note: MANAGER_EMAIL does not contain SHOP_ID=...` | メールに `SHOP_ID` の文字列が無い。失敗ではない |
     | `auth user created` | 新しい Auth ユーザーを作った |
     | `auth user reused` と `password unchanged` | 既存ユーザーを使った。パスワードは変えていない |
     | `shop schema ensured: shop_...` | その名前の店舗スキーマを用意した。`public` の行はコピーしていない |
     | `app_settings inserted` | 店舗行を追加した |
     | `app_settings already present` | 既存のまま。営業時間や予約上限は変えていない |
     | `staff manager inserted` | 店長行を追加した |
     | `staff manager already present` と `name was not changed` | 既存の店長のまま。名前は変えていない。このメールがその店長に紐づいている |
     | `admin_shop_users upserted: 1` | そのユーザーをその店舗の店長として書いた |
     | `line_channels upserted: 1` | その `channel_id` の行を書いた。既存なら `shop_id` と secret と token の上書き。別の `channel_id` なら行の追加 |
     | `line_channels rows` | `line_channels` の件数 |
     | `line_users.channel_id filled where null: 0` | チャネルが 1 件なので埋め処理は動いた。空の `channel_id` は 0 件だった。件数が 1 以上なら、その件数だけ埋めた |
     | `line_users.channel_id left null` | チャネルが 2 件以上なので、空の `channel_id` は埋めていない |

     置き換える項目は次のとおり。値は単一引用符のままにする。`SHOP_ID` の命名は [admin-auth-flow-spec.md](./admin-auth-flow-spec.md) の「`shop_id`（店舗識別子）の命名」。スクリプトは小文字の英数字をハイフンでつないだ形だけを受け付ける。

     | 名前 | 内容 |
     | --- | --- |
     | `DATABASE_URL` | 上の IPv4 接続文字列。`[YOUR-PASSWORD]` だけをデータベースパスワードに置き換える |
     | `SUPABASE_URL` | プロジェクト URL（例はサンプルにある） |
     | `SUPABASE_SERVICE_ROLE_KEY` | service_role。置き場所は [supabase-setup.md](./supabase-setup.md) |
     | `SHOP_ID` | この店舗の `app_settings.shop_id` |
     | `MANAGER_EMAIL` | 店長のログイン ID。サンプルは `admin.{shop_id}.manager@shop.local` |
     | `MANAGER_PASSWORD` | そのログインパスワード。再実行では変えない |
     | `MANAGER_NAME` | 店長 `staff.name`。店内 IP 登録で照合する名前 |
     | `LINE_CHANNEL_ID` | Messaging API チャネルのチャネル ID（Webhook の `destination`）。管理画面ログイン用 Secret `LINE_CHANNEL_ID` とは別チャネル |
     | `LINE_CHANNEL_SECRET` | そのチャネルの Channel secret |
     | `LINE_CHANNEL_ACCESS_TOKEN` | そのチャネルの Channel access token |

     ファイルが無い、項目が空、`[YOUR-PASSWORD]` が残っている、`SHOP_ID` の形が違う、渡したファイル名が `register-shop.env.example` のときは登録せず終了する。

5. **Webhook URL を設定**
   - 同じ「Messaging API」タブ内の **Webhook URL** に、`line-webhook` Edge Function の URL を登録する
   - 例: `https://xxxxx.supabase.co/functions/v1/line-webhook`（**URL に `?shop_id` は付けない**。複数店舗・複数チャネルでも **全チャネルで同じ Endpoint** を登録し、店舗の切り替えは Webhook の `destination` と `line_channels` で行う）
   - `line-webhook`のDetailタブにある「Verify JWT with legacy secret」をOFFして保存。LNE DeveloperのWebhook設定ページで、「検証」ボタンを押下しOKが表示される事を視認。以降は当該設定をONにしても利用可能。

### Supabase Edge Functions で使う LINE 関連の環境変数

Channel access token と Channel secret は Edge Function Secrets には置かない。上の `scripts/register-shop.sh` で `line_channels` に登録する。その他の Secret は **`supabase/README.md`** の「Edge Function Secrets 一覧」。

| 用途                               | 資格情報・Secrets の置き場所                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| line-webhook                       | **`public.line_channels`** の各行（`channel_secret` / `channel_access_token`）。Webhook の `destination` で行を特定する。                                                  |
| send-line-message                  | `line_users.channel_id` が指す **`line_channels.channel_access_token`** だけを使う。`channel_id` が空なら送らない。補足は [技術スタック](./tech-stack.md) のマルチ店舗節。 |
| customer-reservation（オプション） | `CUSTOMER_TOKEN_TTL_MINUTES`（デフォルト: 3）など。LINE Push 用の `LINE_CHANNEL_*` Secrets は本関数の前提にしない。                                                        |
| 共通                               | `WEB_APP_URL`（Vercel の URL）、`RESERVE_LIFF_ID`（予約用 LIFF ID。ボタン URL は下記「予約メッセージの変更・キャンセルボタン」） |

- **line-webhook**: Webhook ボディの `destination` で `line_channels` を引き、`public.line_users` に `channel_id` とお友達状態を保存する。表示名・画像 URL の更新ルールは [技術スタック](./tech-stack.md) の「`line_users` プロフィールの更新」を参照。
- **customer-reservation（sync-line-profile）**: 名前確認画面表示時に LIFF `getProfile()` の値で `line_users.line_display_name` と `picture_url` を上書きする（[UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.3。更新ルールは [技術スタック](./tech-stack.md) の「`line_users` の更新」）。
- **send-line-message**: Database Webhook や管理画面からの呼び出しで **`X-Shop-Id` や URL の `?shop_id` に依存しない**。送信トークンの解決は [技術スタック](./tech-stack.md)「マルチ店舗対応（LINEチャネル分離）」を参照。設定手順は [Supabase セットアップ](./supabase-setup.md) および `supabase/README.md` を参照。
- **Supabase Database Webhooks**（予約確定・キャンセルメッセージ送信用）の HTTP Request URL に **`shop_id` クエリは付けない**。

---

## LINE Business（公式アカウントマネージャ）での設定

LINE 公式アカウントと開発者チャネルの連携、およびリッチメニューの管理は **LINE 公式アカウントマネージャ**（[https://manager.line.biz/](https://manager.line.biz/)）で行います。

### チャネルと公式アカウントの連携

1. **LINE 公式アカウントマネージャ**にログインする
2. 対象の公式アカウントを選択（または新規作成）
3. **設定** などから **「開発者向け」** または **「Messaging API」** の連携設定を開く
4. LINE Developers で作成した **Messaging API チャネル**を、この公式アカウントに「接続」する
   - チャネルと公式アカウントが 1:1 で結びつくことで、Webhook や Messaging API がその公式アカウントで動作する

### リッチメニューの設定

1. 公式アカウントマネージャで **「リッチメニュー」** を開く
2. リッチメニューを作成または編集し、**「タップ時のアクション」** で「URL を開く」を選択
3. 開く URL に **LIFF の URL** を指定する（後述の LIFF ID 発行後に設定）
   - 形式: `https://liff.line.me/{LIFF_ID}`
   - これにより、リッチメニューから開いたときに LIFF 経由で LINE ユーザー ID を取得し、予約画面へリダイレクトできる

※ リッチメニューの作成・画像アップロードは公式アカウントマネージャで行い、一部の設定（例: デフォルトメニュー化）は LINE Developers の Messaging API からも行えます。

---

## LIFF ID 発行手順（LINE Developers コンソール）

### 1. コンソールにアクセス

1. ブラウザで **https://developers.line.biz/console/** を開く
2. LINE アカウントでログインする
3. 対象の **プロバイダー** を選択する
4. **Messaging API** のチャネル（公式アカウントと連携しているチャネル）を開く

### 2. LIFF タブを開く

- チャネル詳細画面で、上部または左メニューの **「LIFF」** タブをクリックする  
  （「Messaging API」「Bot」などと並んで表示されている）

### 3. LIFF アプリを追加

- **「追加」** または **「Add」** ボタンをクリックする
- 以下の項目を入力する

| 項目                                | 説明・入力例                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **LIFF app name**                   | 任意の名前（例: 予約アプリ）                                                                                                               |
| **Size**                            | **Full** または **Tall**。予約画面をフル表示する場合は **Full** を推奨                                                                     |
| **Endpoint URL**                    | LIFF が読み込むページの URL。予約用は `https://あなたのアプリ.vercel.app/reserve`（末尾スラッシュなし。変更・キャンセルボタンの追加パスがこの後ろに付く） |
| **Scope**                           | **profile** を選択（LINE ユーザー ID 取得に必要。`liff.getFriendship()` にも必要）。OpenID 連携が必要な場合は **profile と openid** を選択 |
| **Add friend option**               | **On (normal)** または **On (aggressive)**。LIFF 初回起動時の同意画面で友だち追加を促す（詳細は下記「友だち追加オプション」）              |
| **Optional: Send optional message** | 特になければオフのままでよい                                                                                                               |

- **「Add」** で保存する
- 保存後、**LIFF ID**（数値）が発行され、一覧に表示される。この値を控えておく

### 3.1 友だち追加オプション（顧客予約）

顧客予約で友だち未登録ユーザーをブロックし、公式の友だち追加 UI を使うため、次を設定する。

1. **LIFF の Size を Full にする**（`liff.requestFriendship()` の要件）
2. **Add friend option** を **On (normal)** または **On (aggressive)** にする
   - **normal**: LIFF 初回起動の同意画面に友だち追加チェックを表示
   - **aggressive**: 同意画面のあと、友だち追加確認画面を表示
3. **チャネル基本設定**で、Messaging API チャネルに **リンクされた LINE 公式アカウント** を設定する
4. **Scope** に **profile** を含める（`liff.getFriendship()` に必要）

アプリ側では、友だち未登録時に `liff.requestFriendship()` で公式サブウィンドウを表示する。Webhook で `line_users.is_friend` が更新されるまで数秒かかる場合があるため、追加後は自動リトライする。

画面仕様は [UI/UX設計書（顧客向け）](./ui-design-customer.md) §1.1.1a を参照。

### 4. リッチメニューの URL を LIFF 用に変更

- **LINE 公式アカウントマネージャ**（[manager.line.biz](https://manager.line.biz/)）で、リッチメニューの「タップ時のアクション」を編集する
- 開く URL を次の形式に設定する

```
https://liff.line.me/{LIFF_ID}
```

- `{LIFF_ID}` は、手順 3 で発行された数値に置き換える
- これにより、リッチメニューから開くときは常に **LIFF 経由**で起動し、Endpoint URL のページで LINE ユーザー ID を取得できる

## 動作フロー（参考）

### パターン1: LIFFのEndpoint URLを `/reserve` に設定する場合（推奨）

1. ユーザーがリッチメニューをタップ → 開く URL: `https://liff.line.me/{LIFF_ID}`
2. LINE が LIFF を起動し、設定した **Endpoint URL**（例: `https://xxx.vercel.app/reserve`）を表示する
3. `/reserve` ページ（`web/src/app/reserve/layout.tsx`）で **LIFF SDK** を用いて `liff.getProfile()` で **userId** を取得する
4. 取得した userId で予約フローを開始する

**この方法の利点**:

- LIFFのEndpoint URLを直接 `/reserve` に設定できるため、追加のランディングページが不要
- `/reserve/layout.tsx` で自動的にLIFF経由かどうかを判定し、適切にLINEユーザーIDを取得

### パターン2: LIFFのEndpoint URLを `/liff` に設定する場合

1. ユーザーがリッチメニューをタップ → 開く URL: `https://liff.line.me/{LIFF_ID}`
2. LINE が LIFF を起動し、設定した **Endpoint URL**（例: `https://xxx.vercel.app/liff`）を表示する
3. `/liff` ページ（Vercel 上で実装）で **LIFF SDK** を用いて `liff.getProfile()` などで **userId** を取得する
4. 取得した userId をクエリに付けて予約ページへリダイレクトする  
   例: `https://xxx.vercel.app/reserve?line_user_id={userId}`

**注意**: パターン2を使用する場合は、`/liff` ページを実装する必要があります。予約メッセージの変更・キャンセルボタンは Endpoint URL が `{WEB_APP_URL}/reserve` であることを前提にする（上記「予約メッセージの変更・キャンセルボタン」）。

**推奨**: パターン1を使用することを推奨します。`/reserve/layout.tsx` で自動的にLIFF経由かどうかを判定し、適切にLINEユーザーIDを取得するため、追加の実装が不要です。

### 予約メッセージの変更・キャンセルボタン

テンプレート1の「予約を変更」「予約をキャンセル」は、次の LIFF URL を開く。

```
https://liff.line.me/{LIFF_ID}/{reservationId}/change?token={cancel_token}&line_user_id={line_user_id}
https://liff.line.me/{LIFF_ID}/{reservationId}/cancel?token={cancel_token}&line_user_id={line_user_id}
```

予約用 LIFF の Endpoint URL は `{WEB_APP_URL}/reserve`（末尾スラッシュなし）。LIFF はこのパスの後ろに追加パスを付けるので、開いたあとのページは `/reserve/{id}/change` と `/reserve/{id}/cancel` になる。

`{LIFF_ID}` は Edge Function Secret `RESERVE_LIFF_ID`（値は `NEXT_PUBLIC_RESERVE_LIFF_ID` と同じ）。一覧は [supabase/README.md](../supabase/README.md)「Edge Function Secrets 一覧」。未設定のときは `{WEB_APP_URL}/reserve/...` をボタン URL にする。

## 環境変数

フロントエンドで LIFF を利用する場合、発行した LIFF ID を環境変数で設定する必要があります。

### 環境変数（用途別）

顧客向け予約と管理画面の店外ログインでは **別の LIFF アプリ（別 LIFF ID）** を使う。変数名を分けて設定する。

| 変数名                                 | 用途                                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_RESERVE_LIFF_ID`          | 顧客向け予約（`/reserve`）。Messaging 公式アカウントのリッチメニュー等から開く LIFF |
| `NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID` | 管理画面の店外 LINE ログイン（`/admin/login?line=1`）。LINE Login チャネル側の LIFF |

Vercel 側の環境変数一覧は [Vercel デプロイ手順](./vercel-setup.md) を参照。

---

**作成日**: 2026年3月  
**バージョン**: 1.0
