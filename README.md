# Project Manager（Obsidian プラグイン）

Obsidian 上で、複数プロジェクトを横断して進捗とメンバーの負荷を見るプラグイン。

- 1件1Markdown のノート（プロジェクト・エピック・タスク・メンバー・スプリント・作業ログ）をデータとして使う
- 同じデータを、ビューを切り替えて多面的に見る
- 値の変更はすべてプラグインの画面で行う。ノートを直接編集しなくてよい
- 対応：Obsidian デスクトップ版（Windows）。モバイルは対象外

## 主な機能

| ビュー | 見られること |
| --- | --- |
| ダッシュボード | 全プロジェクトの進捗・遅れ・負荷の超過 |
| プロジェクト状況 | 1プロジェクトの進捗、マイルストーン、配分に対する予定・実績 |
| メンバー状況・メンバーダッシュボード | メンバーごとの負荷（全プロジェクト合算）と担当 |
| WBS・ガントチャート | 階層と日程、依存関係 |
| タスク一覧・カンバン・スプリント | タスクの絞り込み、ステータスやスプリントの移動 |
| 作業ログ・作業カレンダー | 日ごとの予定・実績の時間 |

- ほかに、警告一覧、データの健全性チェック、HTMLレポートの書き出し、プロジェクトの複製・アーカイブ
- 詳しい仕様は [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) 4章

## 導入（管理者）

1. `plugin/` で `npm run package` を実行し、`plugin/release/project-manager-<版>.zip` を作る
2. zip を Vault の `.obsidian/plugins/` に展開する（中は `project-manager/` フォルダごと）
3. Obsidian の設定 → コミュニティプラグインで「Project Manager」を有効にする

- 更新は手順1・2で3つのファイル（`main.js`・`manifest.json`・`styles.css`）を差し替える
  - 全員に Obsidian を開き直すよう知らせる。開き直すまでは古い版で動くため
- 運用の決まりは [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) 2章

## 使い方（利用者）

- プラグインの「使い方」ビューで見られる。正本は [docs/vault/guide.html](docs/vault/guide.html)

## 開発

### 準備

1. Node.js を入れる
2. `plugin/` で `npm install` を実行する
3. 開発用Vault を、リポジトリと同じ階層に `dev-projectmanager-plugin-vault` として作る
   - 別の場所にするときは、環境変数 `OBSIDIAN_VAULT` に場所を入れる
4. 開発用Vault に Hot Reload プラグインを入れると、ビルドのたびに自動で読み直される

- 本番の Vault では開発しない
- リポジトリに Vault は含めない

### コマンド（`plugin/` で実行）

```bash
npm install
npm run dev      # esbuild watch。ビルド成功のたびに開発用Vaultへ自動コピー
npm run build    # 使い方の HTML を TS に変換し、型チェックのあと本番ビルド（minify）
npm run deploy   # 本番ビルドして開発用Vaultへコピー
npm run package  # 本番ビルドして配布用の release/project-manager-<版>.zip を作る
npm version <版> --no-git-tag-version   # 版を上げる（manifest.json・versions.json も更新）
npm run lint     # eslint + eslint-plugin-obsidianmd
npm test         # Vitest で src/**/*.test.ts を1回実行
npm run test:watch                    # 変更を監視して再実行
npx vitest run src/calc/foo.test.ts -t "テスト名"   # 1ファイル・1テストだけ実行
npm run dummy        # 開発用Vaultにダミーデータ（約3,800件、dummy: true 付き）を作り直す
npm run dummy:clean  # ダミーデータだけを消す
```

- `npm run dummy -- --today YYYY-MM-DD` で、ダミーデータの基準日を決められる
- ダミーデータを作る・消すときは、Obsidian を閉じてから実行する

### フォルダ構成

| 場所 | 中身 |
| --- | --- |
| `plugin/` | プラグインのソースとビルド設定（公式 `obsidian-sample-plugin` ベース）。npm 関連はすべてここ |
| `plugin/src/` | ソース。フォルダの役割は設計書 1.2 |
| `plugin/scripts/` | デプロイ・ダミーデータ・配布用パッケージなどのスクリプト（設計書 12章） |
| `docs/` | 下の文書 |
| `docs/vault/guide.html` | 利用者向けの使い方の正本。ビルドで `plugin/src/generated/guideHtml.ts` になる |
| `docs/progress/` | 開発の進み具合（TASKS.md・HISTORY.md）。Git に入れない |
| `.tools/` | 開発者の手元だけで使う検査ツール。Git に入れない（LIBRARIES 7章） |
| `CLAUDE.md`・`.claude/` | Claude Code 向けの指示と設定 |

### 文書

| 文書 | 内容 |
| --- | --- |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | 何を作るか（仕様の正本） |
| [DESIGN.md](docs/DESIGN.md) | 今の作りと、そうした理由 |
| [DIAGRAMS.md](docs/DIAGRAMS.md) | クラス図・シーケンス図（Mermaid） |
| [CODING_GUIDELINES.md](docs/CODING_GUIDELINES.md) | このプロジェクト独自のコードの書き方 |
| [OBSIDIAN_BEST_PRACTICES.md](docs/OBSIDIAN_BEST_PRACTICES.md) | Obsidian API の使い方 |
| [UI_STYLE_GUIDE.md](docs/UI_STYLE_GUIDE.md) | 見た目の書き方 |
| [LIBRARIES.md](docs/LIBRARIES.md) | 使うライブラリ（版・ライセンス・用途） |
| [guide.html](docs/vault/guide.html) | 利用者向けの使い方 |

## ライセンス

0BSD（[plugin/LICENSE](plugin/LICENSE)）
