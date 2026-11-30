# 店舗予約システム

LINE アプリから受け付ける店舗向け予約。顧客画面は Next.js、API は Supabase Edge Functions。

- 要件: [files/yoken.md](./yoken.md)
- 顧客画面: [files/ui-design-customer.md](./ui-design-customer.md)
- 管理画面: [files/ui-design-admin.md](./ui-design-admin.md)
- 開発の起動: [web/README.md](../web/README.md)
- バックエンド: [supabase/README.md](../supabase/README.md)

## エラーメッセージ

画面に出す文は2つに分け、API は識別子だけを返す。定数名の `ERROR` は失敗、`WARNING` は入力や上限などの案内。文がないコードは画面に出さず、処理は止める。ログにはコードだけを残す。

| 区分 | 置き場 | 中身 |
| --- | --- | --- |
| Edge の識別子 | [supabase/functions/_shared/error-codes.ts](https://github.com/kaz9hi5/shop-line-reserv-public/blob/main/supabase/functions/_shared/error-codes.ts) と [web/src/lib/edge-errors.ts](https://github.com/kaz9hi5/shop-line-reserv-public/blob/main/web/src/lib/edge-errors.ts)（同じ定数） | `EDGE_ERROR_` / `EDGE_WARNING_` が 27 件。値は定数名と同じ。文はない |
| 顧客画面の文 | [web/src/lib/customer-errors.ts](https://github.com/kaz9hi5/shop-line-reserv-public/blob/main/web/src/lib/customer-errors.ts) の `CUSTOMER_MESSAGES` | 対応 43 件。空が 3 件。空でない 40 件のうち、同じ文を2コードで使うものが3組あるので、文は 37 件 |
| 管理画面の文 | [web/src/lib/admin-errors.ts](https://github.com/kaz9hi5/shop-line-reserv-public/blob/main/web/src/lib/admin-errors.ts) の `ADMIN_MESSAGES` | 対応 27 件。招待失敗は2コードで同じ文なので、文は 26 件 |

どの画面のどの操作かは [files/input-validation.md](./input-validation.md) §4。メニュー編集の flash など、上の2つの対応表に無い文もそこにある。文言を変えたときは、定数とこの列挙を一緒に直す。

Edge の識別子に文は無い。顧客画面か管理画面が、そのコードを表示するときに文を付ける。

### 顧客画面（37）

`CUSTOMER_MESSAGES` の空でない文。セッション期限切れ、「この予約は既にキャンセルされています」、「予約IDまたはトークンが指定されていません」は、それぞれ2コードが同じ文。

空の3件は `CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED`（商品一覧）、`CUSTOMER_ERROR_SETTINGS_LOAD_FAILED`（設定）、`CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED`（時刻枠）。取得は止め、文は出さない。

- LINE公式アカウントにお友達登録が必要です。
- LINEユーザーが確認できませんでした。LINEアプリから再度アクセスしてください。
- 認証トークンの取得に失敗しました。LINEアプリから再度アクセスしてください。
- セッションの有効期限が切れました。LINEアプリから再度アクセスして、最初からやり直してください。
- この予約は既にキャンセルされています
- この日時は予約・変更の受付期限を過ぎています。別の日時を選んでください。
- 追加人数は、該当オプションを選んだときだけ指定できます。
- 追加来店人数を入力してください。
- 追加来店人数は 0〜{上限} の範囲で入力してください（時間毎の上限から親1人分を除いた人数）。
- 日毎の上限数（{n}件）に達しています 別の時間帯を選択してください。
- 時間毎の上限数（{n}）に達しています 別の時間帯を選択してください。
- LINEユーザーIDが取得できませんでした。LINEアプリから再度アクセスしてください。
- LINEアプリからアクセスしてください。
- 認証情報がありません。LINEアプリから再度アクセスしてください。
- 認証トークンが見つかりません。LINEアプリから再度アクセスしてください。
- 予約可能日の取得に失敗しました。しばらくしてから再読み込みしてください。
- LINEユーザー情報の取得に失敗しました。
- 予約上限の確認に失敗しました。しばらくしてから再試行してください。
- 予約上限の確認に失敗しました。
- 予約の確定に失敗しました。
- この予約は変更期限を過ぎているため、変更できません。
- メニューまたは日時を変更してください。お名前とLINE表示名だけの変更はできません。
- 予約の変更に失敗しました。
- 予約IDが指定されていません。
- 予約情報が見つかりませんでした。
- 予約情報の読み込みに失敗しました。
- 予約IDまたはトークンが指定されていません
- 予約が見つかりませんでした
- キャンセルに失敗しました。
- この期間に予約可能な日がありません。別の週をご確認いただくか、営業日・空き状況の設定をご確認ください。
- メニューを1つ以上選んでください。
- 日毎の上限数（{n}件）に達しています。現在の予約数: {m}件
- 時間毎の上限数（{n}）に達しています。現在使用: {m}
- 予約上限に達しています。別の時間帯を選択してください。
- 友だち追加が完了していない可能性があります。もう一度お試しください。
- 友だち追加は完了しました。反映まで少々お待ちいただき、LINE のメニューから予約画面をもう一度開いてください。
- 友だち追加が完了しました。LINE のメニューから予約画面をもう一度開いてください。

### 管理画面（26）

`ADMIN_MESSAGES` の文。招待失敗は2コードが同じ文。

- サーバー設定が不完全です。システム管理者に連絡してください。
- 店長のみ招待リンクを発行できます。
- 招待リンクの発行は、店内の許可ネットワークから行ってください。
- 対象ユーザーをこの店舗で招待できません。別店舗・無効化・未登録などの可能性があります。設定を確認してください。
- ログインセッションが無効です。再度ログインしてからお試しください。
- 店舗 ID が取得できません。ページを再読み込みしてください。
- 対象ユーザー ID が空です。
- 招待リンクの発行に失敗しました。
- ログインが必要です。
- 招待リンクの応答が不正です。
- メールアドレスまたはパスワードが Supabase Auth の登録内容と一致しません。 ※ この結果は IP 許可リストとは無関係です（ログイン成功後にアプリ側で IP を判定します）。
- メール確認が済んでいません。Supabase でユーザーを確認済みにするか、確認メールのリンクから完了してください。
- ログインに失敗しました。
- admin-line-login に接続できませんでした。Supabase Edge Function（admin-line-login）がデプロイされているか、端末のネットワークを確認してください。
- LIFF の読み込みに失敗しました（Load failed）。次を確認してください: LINE Developers の LIFF Endpoint が {origin}/admin/login/line と一致している。Vercel の NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID が LINE Login チャネルの LIFF ID（数字-英字）。招待 URL が https://liff.line.me/（LIFF ID）?invite=… 形式。LIFF Scope に openid が含まれている。
- LIFF ID または Endpoint URL が一致していません。LINE Developers の設定を確認してください。
- LINE ログインに失敗しました。
- LIFF ID が空です。
- NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID には URL ではなく LIFF ID（例: 1234567890-AbCdEfGh）だけを設定してください。
- Supabase の Edge Function が一時的に利用できません（混雑やメンテナンスの可能性があります）。しばらく待ってから再度お試しください。
- リクエストが集中しています。少し待ってから再度お試しください。
- 認証または権限の問題で Edge Function にアクセスできませんでした。ログイン状態と IP 許可を確認してください。
- Edge Function に接続できませんでした。ネットワークと Supabase の状態を確認し、再度お試しください。
- Edge Function が一時的にエラーを返しました（HTTP {status}）。しばらく待ってから再度お試しください。
- Supabase のスキーマキャッシュ更新中のため、一時的にIPを保存できませんでした。数秒待って再試行してください。
- 不明なエラーが発生しました。
