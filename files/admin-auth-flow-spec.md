# 管理画面認証フロー仕様（店内IP / 店外IP）

## 目的

- 管理画面認証を Supabase Auth 必須へ統一する
- 店内 IP / 店外 IP で認証導線を分岐する
- 認証後は `admin_shop_users` を基準に店舗権限を確定する

## フロー概要

1. `/admin` では `AdminAccessGate` が `resolve_admin_access_flow_context` を呼び、接続状態を判定する
2. 店内アクセス（`outside_ip = false`）:

- allowlist 未登録なら IP 追加フォームを表示し、manager name（パスワード）を入力して `gate_add_allowed_ip` で照合する
- allowlist 登録済みなら通常どおり管理画面へ進む

3. 店外アクセス（`outside_ip = true`）:

- セッション未確立時は、**招待リンク付き**の `/admin/login?invite=…` を経由して LIFF / LINE ログインする（`admin-line-login` が id_token と招待を検証し、必要なら `admin_line_auth_links` を自動登録してからログイン処理へ進む）。ゲートから任意 URL を開く導線は置かず、店外 IP での入口を増やさない（後述「店外アクセス面を増やさない」）。
- セッション確立後は `admin_shop_users` の所属に応じて画面遷移

4. ログイン後:

- `touch_trusted_device` を呼び、`trusted_devices` の利用時刻・IPを更新
- 所属店舗が1件なら自動選択、複数なら `/admin/select-shop` で選択

5. 管理 API 呼び出し時:

- `X-Current-Shop-Id` を `admin-db-proxy` に渡し、サーバー側で店舗スコープを強制

6. **許可 IP とセッションの整合（クライアント・ゲート）**

- **`is_admin_ip_allowed` で許可された IP でブラウザを使ったことがある**場合（同一オリジン内で記録）、その後ネットワークが切り替わり **許可リストに載らない IP** になったとき、`admin_shop_users` のいずれの所属でも **`outside_login_enabled` が true でない**ユーザーについては、**即時 `signOut` せず再確認モーダルを表示**する。再確認は **10 秒ごと最大 3 回（最大 30 秒）**行い、それでも店内判定へ戻らなければ **`signOut` して `/admin/login?reason=off_network` に誘導**する（店内で発行したセッションをテザリング等の店外経路へ持ち出さない）。
- **店外 LINE ログイン対象**（いずれかの所属で `outside_login_enabled=true`）は、許可リスト外 IP でも同一セッションを維持してよい。`is_admin_ip_allowed` は **`admin_allowed_ips` に載った IP のみ** true となるため、キャリア／自宅などの一般的な店外 IP は原則 false のままである。**ここを店外ユーザーにも適用して「許可リスト外なら常にセッション削除」とすると、LINE ログイン直後に毎回サインアウトされ運用不能になる**（店外ユーザーの IP をすべて allowlist に載せることは現実的でない）。
- **初回のみ**、許可リストに載る前にメールログインして `gate_add_allowed_ip` で IP を足す経路では、上記「許可 IP で使ったこと」フラグがまだ立っていないため、この自動ログアウトは発火しない。
- **ゲート前提の再走査**: （クライアント）`/admin/login` 以外で **`/admin` トップへルーティングしたとき**に、ローディング画面を出さず IP を取り直し **`is_admin_ip_allowed` を再評価**する。また **`visibilitychange` でタブが再度 visible** のときも同様に再走査する（テザリング切替後に別タブから戻る場合など）。あわせて **約 10 秒ごとのサイレント IP 更新**は従来どおり。これにより「トップへ戻した／タブに戻ったタイミングで許可 IP 外ならゲート側の処理（IP 追加フォーム・自動サインアウト等）に乗せる」意図とする。

## 店外アクセス面を増やさない（設計判断）

「店外 IP でも管理画面に触れるようにする」と「店外からこのシステムへ触れる経路を増やすこと」のバランスを取るため、次を採用する。

1. **`outside_login_enabled`** — 店外 LINE ログインの運用対象を DB 上で明示し、不要なユーザーは `false` にして紐付け対象から外す。
2. **招待リンク方式** — `admin_line_auth_links` は原則 **`invite` 付き初回ログインで自動登録**。ブラウザから **`/admin/login?line=1`** をひらくだけでは試せる状態を増やさない設計とする（無招待では既存リンクが無ければログイン不可のまま）。
3. **ゲートからの汎用「店外 LINE ログイン」ボタンを置かない** — 店外 IP で `/admin` に来たときに、ブラウザから追加の入口が増えないようにする（案内テキストと店内向けメールログインのみ）。
4. **SQL 手動投入は例外運用** — 障害対応や移行などに限定し、通常は店長発行の招待で完結させる。

## アクセスフロー図

図の並び: **パターンA**（初回・基盤の載せ方） → **接続前段**（有効化済み利用者の、IP より前の入口） → **パターンB**（IP 以降の店内／店外）。日々の画面の流れは、接続前段を経てからパターンB になる。

**閲覧用 HTML**: [admin-auth-flow-diagrams.html](https://kaz9hi5.github.io/shop-line-reserv-public/files/admin-auth-flow-diagrams.html)

### パターンA: 初回 — 店舗の**最初の管理者**（`admin_shop_users` で `role=manager`）を1行追加するまで

店舗を管理する基盤として `auth.users` が必要。`admin_shop_users` の登録は **上から1本の流れ**（店外・店内で二重化しない）とし、**先頭の1名**を **管理者（`role=manager`）** として入れたうえで運用を広げる。

**前提（パターンA完了後）**

1. `auth.users` の管理ユーザーが用意されている
2. `admin_shop_users` に最初の1行（`role=manager`）が登録されている
3. `staff` テーブルに同一 `shop_id` の店長行（`role=manager`）が存在し、`admin_shop_users.shop_id` と一致している
4. 店内ネットワークから見えるグローバル IP が `admin_allowed_ips` に登録済み（`gate_add_allowed_ip` 等）
5. 店長は店内 IP からメールログイン等で管理画面に入れる状態になっている

**`staff`（店長行）と `admin_shop_users` の `shop_id` は一致させる**

- 手動で `auth.users` と `admin_shop_users` だけを入れる場合、**当該店舗の `shop_id` について `staff.role = 'manager'` の行が同じ `shop_id` で存在する**ように準備する。マイグレーション等で **`staff` の初期店長が `shop_id = 'default'` のみ**になっているのに、**`admin_shop_users` の `shop_id` だけ別文字列**にすると、店舗スコープ付きの処理で店長の `staff` が解決できず失敗する（例: 設定画面で現在店長の `staff_id` を求める処理）。
- どちらかに合わせる: **`admin_shop_users.shop_id` を `staff` 店長行の `shop_id` に揃える**か、**`staff` にその `shop_id` の店長行を追加・更新する**。

**招待リンクによる自動登録フロー（`invite` → `admin_line_auth_links`）の前提**

- **店内側の IP が allowlist に載っていること**が先にある（店舗から見えるグローバル IP を `gate_add_allowed_ip` で登録済み）。この状態で初めて、店長は **店内ネットワーク経由で** メールログイン等により安定して管理画面に入れる。
- そのうえで店長が **設定 → アクセス許可タブ** から **`admin-invite-issue` で招待を発行**するときに、対象ユーザーの当該店舗行について **`outside_login_enabled` が自動で `true` に更新**される（事前に UI でフラグを立てる必要はない）。**店長がブラウザから招待発行する操作は、原則この「店内 IP として許可済み」の環境から行う前提**とする（店外ゲートだけでは設定できない）。
- スタッフ側は **`/admin/login?invite=…`** を LINE アプリ内で開く（旧 `/admin/login/external` はミドルウェアで同一ページへリダイレクト）。初回ログイン時に `admin-line-login` が招待を検証して **`admin_line_auth_links` を自動登録**する（手動 SQL はフォールバック運用）。

（フロー図は [admin-auth-flow-diagrams.html#pattern-a](https://kaz9hi5.github.io/shop-line-reserv-public/files/admin-auth-flow-diagrams.html#pattern-a) を参照）

### 接続前段: セッションと `admin_shop_users`（**IP チェックより前**の共通入口）

日々 `manager` / `staff`（またはログイン前の来訪者）が導線に乗ると、**先に**「誰のセッションか」と「店舗権限が付いているか」が判断される。ここを満たさない限り、下の**パターンB**（店外・店内の IP 別挙動）に進まない。未整備のときは**パターンA**（または同等の行登録）で整えてから再度アクセスする。

（フロー図は [admin-auth-flow-diagrams.html#pre-entry](https://kaz9hi5.github.io/shop-line-reserv-public/files/admin-auth-flow-diagrams.html#pre-entry) を参照）

### パターンB: `admin_shop_users` が揃ったあとの**店外・店内**（**IP チェック**以降の日常運用）

接続前段（セッション＋`admin_shop_users`）を満たしたうえでの、`inside_ip` / `outside_ip` に応じた分岐。図中の**拒否**系は、照合失敗・紐付け不整合・端末扱いなど、当該導線上の失敗を示す（DB に行が無いケースの主因は**接続前段**のところに整理した）。

（フロー図は [admin-auth-flow-diagrams.html#pattern-b](https://kaz9hi5.github.io/shop-line-reserv-public/files/admin-auth-flow-diagrams.html#pattern-b) を参照）

補足:

- **接続前段**は、パターンB という名前に**含めず**、IP より前の「セッションと `admin_shop_users`」を示す。パターンAは **初回だけ**の行の載せ方（＋店外なら「店内 allowlist 済み」を経たうえでの招待による LINE 紐付け）、**パターンB**は、接続前段を**満たしたあと**の **IP 別**の入り方だけを図示する。
- **招待発行**は、図の順序どおり **店内側で allowlist に載っているネットワークから入った店長セッション**を前提とする（パターンB の店内ブランチに相当）。発行 API が **`outside_login_enabled` を自動更新**する。
- 店舗権限判定は `admin_shop_users`（`user_id` / `shop_id` / `role`）を参照する。
- 管理 API は `X-Current-Shop-Id` と JWT を照合して、`admin-db-proxy` 側で店舗スコープを強制する。
- `店内から管理画面を使う`の allowlist 追加は `gate_add_allowed_ip(p_ip, p_device_fingerprint, p_manager_name)` で role=managerのname（パスワード） を照合してから実行する。

## データモデル

### admin_shop_users

- `user_id` (uuid, auth.users.id)
- `shop_id` (text)
- `role` (`manager` / `staff`)
- `is_active` (boolean)
- `outside_login_enabled` (boolean, 店外ログイン運用の対象フラグ)

> ## ⚠️ 必須初期設定: 管理に使う **各 Auth ユーザー** につき `admin_shop_users` を **少なくとも1行**
>
> 主キーは `(user_id, shop_id)` である。管理画面の権限解決は「ログイン中の `user_id`」と「いま選択中 / 扱う `shop_id`」の組み合わせで行われる。  
> **対象ユーザーについて `is_active = true` な行が1件も無い** 場合、ログインできても店舗に紐づかず、管理画面に進めない（`shops` が空、API の店舗スコープが付かない等）。
>
> **「最低1行」の意味**
>
> - **1人（1つの `user_id`）** を起点に数える。システム全体の合計が1行で足りる、という意味ではない。
> - **単一店舗だけ** 担当し、**常にその店だけ** なら、その人に必要な行は **原則1行**（`user_id` × その `shop_id`）で足りる。
>
> **さらに INSERT（行の追加）が要る** のは、次のようなとき。既存行の `role` や `is_active` だけ変えるなら `UPDATE` でよい。
>
> | 状況                                                                                                           | 理由（PK / 挙動）                                                                          |
> | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
> | 新しい担当者（**新しい Auth ユーザー**）に管理画面を使わせる                                                   | 行は `user_id` 単位。人が増えればその人ごとに少なくとも1行。                               |
> | **同じ人**が **複数 `shop_id`** のデータにアクセスする（店舗選択に複数出す、`X-Current-Shop-Id` で切り替える） | `(user_id, shop_id)` の組が店舗の数ぶん要る。未登録の `shop_id` ではその店向け操作が不可。 |
> | 運用中に **新しい店舗**（新しい `shop_id`）を追加し、**既存ユーザー**にその店舗の画面も使わせる                | 新しい組 `(既存 user_id, 新 shop_id)` の行を足す。                                         |
>
> 逆に、**同じ (user_id, shop_id) で役割の変更**（`role` 変更）や **利用停止**（`is_active = false`）は **行を足さず** `UPDATE` で足りる。
>
> ```sql
> -- 例: 対象ユーザーを default 店舗の manager として有効化
> insert into public.admin_shop_users (user_id, shop_id, role, is_active, outside_login_enabled)
> values ('xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', 'default', 'manager', true, true)
> on conflict (user_id, shop_id) do update
> set role = excluded.role,
>     is_active = excluded.is_active,
>     outside_login_enabled = excluded.outside_login_enabled;
> ```
>
> - `role` は `manager` または `staff`
> - 複数店舗にまたがる利用者は、**扱う店舗（`shop_id`）の数**だけ行を持つ
> - `is_active = false` の行は権限判定上は所属なしと同様に扱われる（`UPDATE` で止める運用可）

### `staff` と `admin_shop_users` の `shop_id` 整合（初期設定で必ず揃える）

管理 API（`admin-db-proxy`）は `X-Current-Shop-Id` により **`staff` を `shop_id` でスコープ**する。ログイン中ユーザーの権限が `admin_shop_users` で `role = manager` と判定されても、**その `shop_id` に対応する `staff` 行（少なくとも店長として解決する `role = 'manager'`）が無い**と、画面や保存処理で店長の `staff_id` を求める箇所が失敗する。

**よくある誤り**: シード／マイグレーション由来の **`staff` の店長行だけ `shop_id = 'default'`** のままにし、**`admin_shop_users` の `shop_id` だけ** `'default'` 以外（任意の店舗コード）にした状態で運用を始めること。

**準備の原則**: 各店舗ごとに、**`admin_shop_users` に登録する `shop_id` と同一の `shop_id`** を **`staff.role = 'manager'` の行**に付与する（既存店長行の `shop_id` を `UPDATE` する、または `admin_shop_users.shop_id` を初期 `staff` に合わせて `'default'` にする、のいずれかで **両方のテーブルで文字列が一致**すること）。

## 手動整備: Auth のメールと `shop_id` の命名（推奨テンプレ）

### 手動で `auth.users` を追加する場合の **メール** 命名

Supabase Auth の **Create a new user** や `signInWithPassword` の `email` は **有効なメール形式**であればよい。**実在の受信トレイに届く必要はない**（`Auto Confirm User?` をオンにすれば、通知先としての到達を前提にしない）。

「メールアドレスの形に見える」ことは、**受信口であることの要件ではなく**、**ログイン用の一意な識別子**としての慣習に近い。専用の捨てドメイン（例: `@shop.local`）をプロジェクト内で揃えておくと、手動と自動生成（後述）の区別がしやすい。

**推奨パターン（到達不要・社内用の前提）**

| 用途                     | 例（`shop_id` は下節のルール想定）                                  |
| ------------------------ | ------------------------------------------------------------------- |
| 店舗のマネージャー枠     | `admin.{shop_id}.manager@shop.local`                                |
| 店舗のスタッフ枠         | `admin.{shop_id}.staff.01@shop.local`（連番）                       |
| 1人1アカウントに人名略号 | `admin.{shop_id}.tanaka@shop.local`（**ローマ字・数字**に限定推奨） |

**ルール（運用）**

- ローカル部は、Auth が受理する範囲に収め、**日本語やフル幅文字は使わない**（英字・数字・ドット等が無難）
- プロジェクト内で **同じ `email` が二重登録されない**こと（一意制約）
- 本番と検証で分けるなら接頭辞を付けてもよい（例: `stg.admin.default.manager@shop.local`）
- Edge のスタッフ自動作成（`createAuthUserForStaff` 等）では **`氏名をサニタイズ@shop.local`** 形式で生成する。**手動作成と併用するなら、上記テンプレに揃えるか、自動生成系と混在させない**と決めておく

### `shop_id`（店舗識別子）の命名

`shop_id` は `text` で、**予約・設定・`admin_shop_users`・`line_channels` など、店舗付きの全テーブルとヘッダ `X-Current-Shop-Id` を結ぶ**ための**論理キー**である。スキーマ上、形式に対する厳格な `CHECK` は無いが、**一度決めた文字列の完全一致**でシステム全体が一貫する。誤字・揺れは**別店舗扱い**になりうる。

**推奨パターン**

| 状況                               | 例                   | 備考                                                         |
| ---------------------------------- | -------------------- | ------------------------------------------------------------ |
| 単一店舗                           | `default`            | 本リポジトリの初期データ・既存行の慣習                       |
| 複数店舗                           | `shibuya`, `ueno-01` | 小文字 **ASCII**（`a-z` `0-9`、区切りは **ハイフン**）を推奨 |
| テスト併用（非推奨のうえで同一DB） | `stg-shibuya` 等     | 本番/検証の分離は**原則別プロジェクト**が安全                |

**ルール（運用）**

- **改行・前後スペース・大文字/小文字の混在**を避け、表記（例: 常に小文字）を統一する
- マルチ店舗では **`line_channels.shop_id`** も**同一**の `shop_id` 文字列に揃える（LINE の `destination` → 店舗解決の前提）
- 後から**リネームはコストが高い**（データ・紐付け一括）ため、導入時点で**安定した**識別子にする
- 表示名（店名の日本語等）は、別カラムやアプリ設定で持ち、`shop_id` を人が読みやすい文にしなくてもよい

## 初期設定手順（店外ログイン運用を含む）

1. [liff-setup.md](./liff-setup.md) の `scripts/register-shop.sh` で、その店舗の店舗スキーマ、Auth ユーザー、`app_settings`、店長 `staff`、`admin_shop_users`（`role=manager`）、`line_channels` を登録する。スキーマ名は liff-setup の手順。メールの形は下記「手動で `auth.users` を追加する場合のメール命名」のマネージャー枠。再実行は同じメールを再利用し、パスワード・店長名・営業時間は変えない。`outside_login_enabled` は変えない。
2. 追加の利用者は `admin_shop_users` に、対象 **利用者（`user_id`）ごと** に少なくとも1行登録する（扱う `shop_id` ごとに1行。上記の「必須初期設定」参照）。店外 LINE を使わせるスタッフについては、**招待発行時に `outside_login_enabled` が自動で `true` になる**（事前に手で true にしておく必要はない）。最初の店長については、手順 1 が同じ `shop_id` の `staff.role = 'manager'` と `admin_shop_users` を揃える（上記「`staff` と `admin_shop_users` の `shop_id` 整合」参照）。
3. **店内ネットワークから見えるグローバル IP** を **`gate_add_allowed_ip`** で `admin_allowed_ips` に登録する（パターンB の店内ブランチと同様）。これにより **店内 IP として許可済み**の環境から店長・スタッフがメールログインできるようになる。**招待運用に進む前の前提**とする。
4. 店外ログインを使うスタッフには、対象店舗の**公式 LINE アカウントを友だち追加**してもらう（**招待リンクの発行や店外 IP 許可だけでは友だちにはならない**。別途、友だち追加が必要）
5. **同じく店内セッションの店長**が **設定 → アクセス許可タブ** から **`admin-invite-issue`**（UI: 「招待リンクを発行」）を呼び、対象ユーザーの **`invite_token`** を取得する。この呼び出しで当該 `(user_id, shop_id)` 行の **`outside_login_enabled` が `true` に更新**される（API は `Authorization: Bearer <JWT>` と `X-Current-Shop-Id` が必須。フロントでは `issueAdminLineInvite` を利用）
6. 共有する URL は **`/admin/login?invite=<token>`**（LIFF Endpoint は **`https://<domain>/admin/login?line=1`** を推奨。招待 URL はクエリに `invite` のみ付与。**旧 `/admin/login/external`** はミドルウェアでリダイレクトされる）
7. スタッフが **LINE アプリ内**でその URL を開き、`admin-line-login` が id_token と `invite` を検証したうえで **`admin_line_auth_links` を自動登録**し、ログインまで完了する

補足:

- 店外ログインを望まない `manager` / `staff` には **`admin-invite-issue` で招待を発行しない**（発行すると当該店舗行は `outside_login_enabled=true` になる）。すでに true になってしまった場合は DB で `false` に戻す運用とする。
- **`invite` が無い**状態で既に `admin_line_auth_links` に行が無いユーザーは、店外からはログインできない（手動 SQL は例外運用）。

### 公式 LINE 友だちに関する運用（店外ログイン）

- **`outside_login_enabled` を true にする／招待リンクを発行する**操作は、管理画面の店外 IP アクセス許可であり、**公式 LINE アカウントの友だち追加とは無関係**である。友だち状態は自動では変わらない。
- 店外ログイン運用では、招待 URL を渡す**前に**、対象の店長・店員に公式アカウントの**友だち追加を依頼**する。
- ビジネス運用上、店長・店員として管理に関わる LINE 友だちを**誤って削除（ブロック）しない**よう注意する。
- 誤って友だち解除した場合は、**友だち追加からやり直し**が必要。必要に応じて招待リンクの再発行や `admin_line_auth_links` の状態確認も行う。

（図付き説明: [admin-auth-flow-diagrams.html#line-friend](https://kaz9hi5.github.io/shop-line-reserv-public/files/admin-auth-flow-diagrams.html#line-friend)）

```sql
-- 例: 店外ログインの事前リンク（line_user_id -> auth_user_id）
insert into public.admin_line_auth_links (line_user_id, auth_user_id)
values ('Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx')
on conflict (line_user_id) do update
set auth_user_id = excluded.auth_user_id;
```

注意:

- **招待なし**で `admin_line_auth_links` が未登録のユーザーは、`admin-line-login` は `not_linked` で失敗する
- **`invite` あり**の場合は上記検証後に自動でリンクが作成される（`admin-invite-issue` 側で対象行の `outside_login_enabled` が true 済みであることと整合）
- `line_user_id` は LIFF / LINE ログインで取得する値（`id_token.sub`）を基準にする

### 運用マニュアル: 店外ログインURLをLINEアプリから開く

`/admin/login?line=1` および **`invite` 付き URL** はブラウザからも開けるが、`admin-line-login` の認証成立には **LINE アプリ内で開く**ことが前提。Safari/Chrome など外部ブラウザで開くと、`id_token` を取得できず認証に失敗する場合がある。**招待トークンはクエリ `invite` で渡す**（初回紐付け時）。

LIFF は **Messaging API チャネルには追加できず**、**LINE Login チャネル**配下で管理する。`reserve` 用と `admin` 用の導線を作る為に同じ LINE Login チャネル内で **LIFFアプリ（LIFF ID）を用途別に複数作成**して使い分ける。

**推奨導線（本番運用）**

- LINE Official Account Manager の **リッチメニュー** か **チャット** を利用し、お店の公式アカウントに友達登録したスタッフに、店外ログインURLを案内する。おそらくチャットで案内する方が手軽。
- いかなる方法でも、管理者には「URLを直接コピーして外部ブラウザで開かず、LINEアプリ内の導線から開く」よう案内する。

**設定手順（要点）**

1. LINE Login チャネル側で、`admin` 用 LIFFアプリを作成し、Endpoint URL を **`https://<domain>/admin/login?line=1`** に設定する（後方互換で **`/admin/login/external`** もリダイレクトにより動作）
2. 環境ごとの店外ログイン導線を確定する（推奨: 環境変数 `NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID` の LIFF ID を使い `https://liff.line.me/<LIFF_ID>` とする）
   - `reserve` 用導線とは別の LIFF ID を使う
3. LINE Official Account Manager で対象公式アカウントを開く
4. リッチメニューのアクションに上記導線を設定して公開する
5. 管理者端末（LINEアプリ）でリッチメニューから開き、`/admin/login?line=1`（または旧 Endpoint）から LINE ログイン画面が起動することを確認する
6. 認証後、`admin_line_auth_links` に対象ユーザーの紐付けが作成されていることを確認する（招待経由なら初回ログインで自動）

**確認チェックリスト**

- LIFF 設定の URL と公開URLが一致している
- LIFF で `id_token` が取得できる（LINEアプリ内で実行）
- `admin-line-login` の Secrets に `LINE_CHANNEL_ID`（**LINE Login チャネルID**）と **`ADMIN_LINE_INVITE_SECRET`**（`admin-invite-issue` と**同一値**）が設定済み
- **`admin-invite-issue`** がデプロイされ、店長 JWT で発行できる
- `admin_shop_users.outside_login_enabled=true` の対象者だけを運用対象にしている

### trusted_devices

- `id` (uuid)
- `user_id` (uuid, auth.users.id)
- `device_id` (text)
- `last_ip` (inet)
- `last_used_at` (timestamptz)
- `revoked_at` (timestamptz, null で有効)

### admin_line_auth_links

- `line_user_id` (text, PK)
- `auth_user_id` (uuid, auth.users.id)
- `created_at` (timestamptz)

### device_sessions（任意）

- `id` (uuid)
- `user_id` (uuid, auth.users.id)
- `device_id` (text)
- `ip` (inet)
- `issued_at` / `expires_at`
- `revoked_at`

## 実装メモ

- 判定 RPC:
  - `resolve_admin_access_flow_context(p_ip, p_device_id, p_user_id)`
  - 戻り値: `inside_ip`, `outside_ip`, `trusted_device`, `shops`
- trusted device 更新:
  - `touch_trusted_device(p_user_id, p_device_id, p_ip)`
- 店外 LINE ログイン:
  - Edge Function `admin-line-login` が LIFF `id_token` を LINE API で検証する。任意の **`invite`** があれば署名付きトークンを検証し、該当ユーザーを `outside_login_enabled` 条件で確認したうえで **`admin_line_auth_links` を INSERT**。続けて既存リンクまたは今回確定した `auth_user_id` でログイン処理へ進む
  - Edge Function **`admin-invite-issue`** が店長のみ **`invite_token`** を発行する（Secrets: **`ADMIN_LINE_INVITE_SECRET`**、`ADMIN_LINE_INVITE_TTL_SEC` 省略時は **3 日**、上限 30 日）
  - 対応する Auth ユーザーに一時パスワードを払い出し、クライアントが `signInWithPassword` でセッション確立する
- 招待リンク発行 UI:
  - **設定 → アクセス許可タブ**（店長のみ）の「店外ログイン招待」カードから `issueAdminLineInvite()` で発行する。
  - 対象は当店舗の `admin_shop_users`（有効行）。発行成功時に中央モーダルで URL・有効期限（デフォルト 3 日、再発行で延長可）を表示しコピーできる。
  - `role=staff` の管理ユーザーは当タブに到達できず、招待関連の操作は一切行えない。
- UI:
  - `/admin/login`: デフォルトで店内向けメール/パスワードログイン。クエリ **`invite`** または **`line=1`** で LIFF/LINE（店外向け）フローに切り替え。旧 **`/admin/login/internal`**・**`/admin/login/external`** は `/admin/login` へリダイレクト
  - 複数店舗所属時は `/admin/select-shop` で選択
  - 選択結果はブラウザに `admin_current_shop_id` として保持
- プロキシヘッダ:
  - `X-Client-IP`: クライアント実IP（プロキシ配下での allowlist 判定用）
  - `X-Device-Fingerprint`: 端末同定用
  - `X-Current-Shop-Id`: 選択中店舗。未設定時クライアントは **`default`** を送ることがある（`admin_current_shop_id` 未保存時など）
- API 側の強制（`admin-db-proxy`）:
  - JWT でユーザーが確定しているとき、**ロール解決**は `X-Current-Shop-Id` と一致する `admin_shop_users` 行を優先し、**無い場合は「そのユーザーの先頭の有効所属」にフォールバック**する（ヘッダだけ `default` で実データが別 `shop_id` のときに 403 にならないようにする）。
  - **`effectiveShopId`** も同様に、ヘッダが所属と一致しないときは先頭の有効 `shop_id` を採用する。
  - 複数店舗所属時は引き続き `/admin/select-shop` と `admin_current_shop_id` でヘッダを正しく揃える。
  - `reservations` / `treatments` / `staff` / `business_days` / `business_hours_overrides` / `app_settings` / `line_message_templates` は shop スコープ条件を必ずマージする

## 運用上の注意

- **`ADMIN_DB_PROXY_DEBUG=1` の DEBUG_CONTEXT に `permission denied for table admin_shop_users` が出る場合**: DB 側で `service_role` に当該テーブルの GRANT が無い（または剥がされている）。`grant ... on public.admin_shop_users to service_role;` を実行する。Secrets の **`SUPABASE_SERVICE_ROLE_KEY` が誤って anon key 等になっている**ときも似た症状になり得るため、Dashboard の Edge Function Secrets も確認する。
- **招待リンク発行〜初回店外ログイン後の確認（最重要）**: `admin_shop_users` に対象 `auth_user_id` の `is_active = true` 行が存在することを最優先で確認する。SQL 例: `select user_id, shop_id, role, is_active from public.admin_shop_users where user_id = '<auth_user_uuid>';`。行が無い／`is_active = false` の場合は 403（role unresolved）の主因になる。
- `admin-line-login` には `LINE_CHANNEL_ID`（LIFF の id_token 検証で使用）と、招待機能を使う場合 **`ADMIN_LINE_INVITE_SECRET`**（発行側と共通）が必要
- `admin_line_auth_links` に事前の紐付けが無く、かつ **有効な `invite` も無い** LINE ユーザーは店外からログイン不可
