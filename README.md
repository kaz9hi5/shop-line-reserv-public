# 店舗予約システム（公開スナップショット）

LINE アプリから受け付ける店舗向け予約システムの、ある時点のソースと仕様書です。コミット履歴は含みません。

## 仕様書を読む

- **GitHub 上**: 左ペインの [`files/`](https://github.com/kaz9hi5/shop-line-reserv-public/tree/main/files) を開くと、仕様書の Markdown が並んでいます
- **ページで読む**(https://kaz9hi5.github.io/shop-line-reserv-public/)

| 読みたいこと | 文書 |
| --- | --- |
| 何を作るか（要件・業務フロー） | [files/yoken.md](files/yoken.md) |
| 技術構成・DB・LINE 連携 | [files/tech-stack.md](files/tech-stack.md) |
| 顧客画面の設計 | [files/ui-design-customer.md](files/ui-design-customer.md) |
| 管理画面の設計 | [files/ui-design-admin.md](files/ui-design-admin.md) |
| メニュー・予約枠の仕様 | [files/menu-treatment-spec.md](files/menu-treatment-spec.md) |
| 管理画面の認証 | [files/admin-auth-flow-spec.md](files/admin-auth-flow-spec.md) |
| セットアップ（Supabase / LIFF / Vercel） | [files/supabase-setup.md](files/supabase-setup.md)、[files/liff-setup.md](files/liff-setup.md)、[files/vercel-setup.md](files/vercel-setup.md) |

## ソースの構成

| ディレクトリ | 内容 |
| --- | --- |
| [`web/`](web/) | 顧客画面・管理画面（Next.js / React / TypeScript）。起動手順は [web/README.md](web/README.md) |
| [`supabase/`](supabase/) | マイグレーションと Edge Functions。手順は [supabase/README.md](supabase/README.md) |
| [`scripts/`](https://github.com/kaz9hi5/shop-line-reserv-public/tree/main/scripts) | 店舗の初回登録、Edge Functions のデプロイ |

## 注意

- 環境変数・キー・店舗の実データは含みません。動かすには自分の Supabase / LINE チャネルが必要です
- このリポジトリは公開用の複製です。更新は反映されません
