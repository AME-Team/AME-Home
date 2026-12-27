# AME-Home

AME の活動をまとめた静的サイトです。楽譜（Piascore / YouTube）、ソフトウェア（GitHub）、記事（Note / Qiita）への導線と、最新の公開物を一か所に集めています。

デザインは [AME-Design-Skills](https://github.com/AME-Team/AME-Design-Skills) の `ame-ui-philosophy` / `ame-ui-typography` に準拠しています。

## 技術スタック

- **Framework:** Next.js（App Router / Static Export）
- **Deployment:** GitHub Pages
- **Styling:** Tailwind CSS v4
- **Icons:** lucide-react

## 開発

```bash
npm install
npm run dev # http://localhost:3000/ja
```

## 検証

```bash
npm run check:static # すべての静的解析を一括実行
npm run typecheck
npm run lint:strict
npm run lint:css
npm run lint:md
npm run format:check
```

`npm run build` は `out/` に静的ファイルを出力します。プレビューは `npx serve out` で確認できます。

### 超厳格静的解析（pre-commit / PR CI）

`pre-commit` と GitHub Actions の `Code Check` は、同じ `.pre-commit-config.yaml` を
`pre-commit run --all-files` で実行します。コミット時は Husky 経由で `pre-commit run` が動きます。

- 対象拡張子は `.static-analysis.json` でフックへ対応付けており、未対応の拡張子が追加されると失敗します。
- 全ファイル共通で、末尾空白・改行コード・BOM・最終改行・マージマーカー・大容量ファイル・大文字小文字衝突・
  シンボリックリンク・shebang と実行権限を検査します。
- TypeScript は strict type-checked / stylistic type-checked の ESLint、`tsc --noEmit`、Prettier で検査します。
- CSS は stylelint、Markdown は markdownlint-cli2、YAML は yamllint、GitHub Actions は actionlint、
  シェルは shellcheck、誤字は codespell、秘密情報は gitleaks で検査します。
- JSON は厳格パーサーで構文・重複キー・改行コードを検査し、PNG / WebP / SVG はシグネチャ・CRC・寸法・
  禁止要素を検査します。
- `package.json` と `package-lock.json` の依存関係一致、`npm ls --depth=0`、`npm audit --audit-level=info` を実行します。
- 警告・info レベルの指摘も 0 件を必須とし、静的解析を回避する抑制コメントは検出した時点で失敗します。

初回のみ `pre-commit install-hooks` でフック環境を準備してください（Git フック自体は Husky が管理します）。

## デプロイ

`.github/workflows/deploy.yml` が `main` への push で GitHub Pages に配信します。`next.config.ts` の `basePath` は GitHub Actions 上でリポジトリ名から自動設定されます。

## 構成

- `src/app/(i18n)/[lang]/`: ページ本体（`ja` / `en`）
- `src/components/layout/`: Header / Footer / Section / Logo
- `src/components/sections/`: Hero / Music / Software / AtCoderStatus / Writing / About
- `src/components/theme/`: ライト・ダーク・システムのテーマ切替
- `src/data/site.ts`: 楽譜・リポジトリ・記事・外部リンクの一覧（更新はここ）
- `src/dictionaries/`: 日本語・英語の文言

## コンテンツ更新

楽譜を追加したときは `src/data/site.ts` の `SCORES` に、記事を追加したときは `POSTS` に追記します。日付は `YYYY-MM-DD` 形式で、表示はロケールに合わせて `Intl` で整形されます。掲載内容はビルド時点の情報です。
