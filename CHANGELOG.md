# Changelog

## [Unreleased]

### Added

- 共有 lint（`scottlz0310/.github` の `workflow-lint`）を、commit 時（lefthook）と CI に導入した。ワークフローの構文と意味を検査する。

### Changed

- `.gitignore` に `.env.*`（`.env.example` は除く）を追加し、`.env.production` などの環境変数ファイルを誤ってコミットしないようにした。
- Bun の版を、CI の `latest`（未固定）から `mise.toml` の固定（1.4.5）に変え、CI は `jdx/mise-action` で入れるようにした。開発の準備に `mise install` が必要になる。
- CI の依存関係のインストールを `bun install --frozen-lockfile` にし、`bun.lock` と食い違う状態で通らないようにした。Renovate の `package-managers/bun` プリセットを継承し、Bun の依存関係と Bun 本体の更新をまとめるようにした。
- Hono v5 への移行準備として、`serveStatic` の読み込み元を `hono/bun` から独立パッケージ `@hono/bun` に変更した。

## [0.3.1] - 2026-12-06

### Fixed

- 1 万件規模のメール情報を取得すると、約 3,700 件目で Gmail の分単位クォータ（403 "Quota exceeded ... Units per minute per user"）を超え、再試行を使い切って 500 になる問題を修正した。原因は 40 並列で約 84 件/秒の速度が出ていたこと。この速度では約 40 秒で上限に達し、再試行の待ち時間の合計（31 秒）でも回復できなかった。
  - メタデータ取得は、サーバー全体で呼び出しの開始を 40 件/秒に揃える。間隔は前の呼び出しが実際に始まった時刻から測り、タイマーが遅れても複数がまとめて始まらない。実測では 40 件/秒で 5 分（12,002 件）続けても制限に当たらず、50 件/秒以上では約 90 秒で当たった。
  - 100 件のうち 1 件でも失敗したら、同じバッチの残りの Gmail 呼び出しと再試行を止める。失敗を返した後に、待機中の処理がクォータを消費し続けない。
  - それでも超過した場合、サーバーは 429 と `{ error, retryAfterSeconds }`（`Retry-After` ヘッダー付き）を返す。画面は「Gmail の利用上限に達したため待機中（残り〇秒）」と表示して待ち、同じバッチを自動で取り直す。
  - 取得が失敗したときは、取得済みの一覧を残したまま失敗したバッチから「続きから再開」できる。
  - API の想定外の例外を Hono 既定のテキスト（`Internal Server Error`）ではなく `{ error }` の JSON で返し、画面にエラー内容を表示できるようにした。

## [0.3.0] - 2026-12-05

### Added

- Codecov のカバレッジ対象に client（`client/src`）と `.github/scripts` を追加し、server・client・scripts の 3 フラグで送るようにした。各アップロードは自動検出を止め（`disable_search`）、対応する lcov だけを送る。`codecov.yml` で project・patch とも 80% を基準とし、3 件そろうまで判定しない（`after_n_builds: 3`）。client はテストが読み込まないファイルやエントリポイントも分母に含め、lcov のパスをリポジトリルート基準で出力する。
- Codecov の無料プランは project のステータスを出さないため、3 つの lcov の合計を `codecov.yml` の project 基準で検査する `coverage:gate` を CI に追加した。partial は Codecov と同じく未カバーとして数える。
- 未テストだった範囲のテストを追加した。Gmail API の実呼び出し（一覧のページ送り・`batchDelete`・メタデータ取得）、削除進捗の SSE 配信、OAuth コールバック（state 検証・トークン交換・セッション保存）、client の App・Dashboard・DeleteProgress・API 呼び出し・`useMetadataScan`、リマインダーの GitHub API 呼び出しと起動処理。
- DB の場所を環境変数 `GMAIL_MANAGER_DB_PATH` で変更できるようにした（既定は従来どおり `data/gmail-manager.db`）。
- 正規表現によるメールの二次絞り込みを追加（#243）。送信元・件名・本文スニペットを照合対象に選べ、大文字・小文字の区別を切り替えられる。不正なパターンは入力欄にエラーを表示し、検索と削除に進めない。
- 検索結果のメール一覧（送信元・件名・日時・スニペット）と、Gmail の該当メールを別タブで開くリンクを追加（#243）。メタデータは `POST /api/mails/metadata` で 100 件ずつ（サーバー側は並列 40 で）取得し、進捗表示・中断・段階的な一覧描画に対応。中断でリクエストが切断されると、サーバーは処理中のバッチでも新しい Gmail 呼び出しとリトライを始めず、エラーではなく 499 として 1 行だけ記録する。Gmail の応答に `id`・`internalDate`・`snippet` が欠けている場合は、空の値で補わずにエラーにする。正規表現の照合はブラウザ側で行い、パターンを変えても再取得しない。
- `bunfig.toml` に `minimumReleaseAge = 259200`（3 日）を追加し、公開から 3 日未満の版を bun が新規に解決しないようにした。lock file maintenance は Renovate の minimumReleaseAge を回避するための防御で、frozen install には影響しない。
- OAuth セッションの有効期限間近（残り5分未満）でのリフレッシュトークンによるアクセストークン自動更新を追加（#143）。Google OAuth2 クライアントを DI 可能な構成とし、トークンローテーション・失効・一時エラー時のセッション維持をテスト。
- 無人運用・最小権限の設計方針（CI に認証情報を配置しないセキュリティ境界、常駐バッチ環境の要件、`batchDelete` と `gmail.modify` のトレードオフ）を `docs/gmail-manager.md` に明文化（#143）。
- OAuth 利用確認を毎月 GitHub の運用 Issue で通知する workflow と手動実行・同月の重複投稿防止を追加（#142）。Google の認証情報を CI に保存せず、期限不明時の確認手順と実行履歴を整備。
- リマインダーの通知先は Organization 名ではなく担当ユーザー `@scottlz0310-user` を指定。

### Changed

- テストしやすい構成に整理した。ルート（auth・mails・jobs）は依存を受け取るファクトリにして `index.ts` で組み立て、`GmailService` は Gmail クライアントを、`JobRunner` は削除操作と結果の記録先（`deleteResults.ts`）を受け取る。Google OAuth の呼び出しは `AuthClient` の背後に置いた。テストの `mock.module` を廃止し、ファイルをまたいだモックの漏れでカバレッジが歪まないようにした。client の認証 API 呼び出しは `api/authApi.ts` に、リマインダーの起動処理は `main()` に分けた。
- 削除ジョブ `POST /api/jobs` の入力を検索条件（`query`）から確認画面で提示した message ID の配列（`ids`）に変更（#243）。確認時の件数と削除対象が一致し、正規表現で絞り込んだメールだけを削除できる。`ids` 以外のキー（旧形式の `query` との混在を含む）は、ジョブを開始せず 400 で拒否する。
- 結果画面で「抽出・閲覧」と「削除の確認」を分離し、削除は確認パネルで対象件数と完全削除であることを示してから実行するようにした（#243）。
- Gmail API のレート制限を HTTP ステータスでも検出してリトライするようにした（#243）。対象は 429 と、文言が rate limit または quota exceeded の 403（実機の分単位クォータ超過は後者で返る）。
- `docs/gmail-manager.md` のクォータの数値を現行の公式値（ユーザー単位 6,000 units/分、`batchDelete` は 50 units/呼び出し）に修正した（#243）。
- API の型と定数を `shared/mailApi.ts` に集約し、サーバーの `MailQuery` とクライアントの `SearchParams` の二重定義を解消した（#243）。
- CI とルートの `test` スクリプトでクライアントのテスト（vitest）も実行するようにした（#243）。
- Biome を 2.6.3 へ更新して設定を移行し、Markdown・YAML の検査を維持する。lefthook の対象を biome.json とそろえ、pre-push で lint・型検査・サーバーとリマインダーのテストを全体実行する。
- ルートの型検査が直接使う TypeScript を devDependencies に明示し、workspace 内の間接的な配置に依存しないようにした。採用済みの版は維持する。
- `.gitattributes` でテキストを LF に統一し、Windows の `core.autocrlf=true` の新規 clone でも未変更ファイルが pre-push の整形違反にならないようにした。
- OAuth2 クライアント生成およびトークン更新ロジックを `server/src/services/googleAuth.ts` にモジュール化・共通化（#143）。
- 自分用のローカル利用・BYO クライアント・External/Testing 継続の OAuth 運用方針を明文化（#147）。同意画面とテストユーザーの設定、完全削除権限、トークン失効時の再ログインを README に追記し、初期設計の OAuth 節を現行実装に合わせて修正。
- `renovate.json` の `extends` から、中央プリセットで解除済みの非推奨プリセット（`options/automerge`・`options/schedule`・`options/security`）への参照を削除した。スケジュール・待機期間・自動マージ等は中央側で既に解除されているため更新の挙動は変わらず、Dependency Dashboard の警告表示が消える。

### Fixed

- 検索フォームの「〇日以上前のメール」を空欄にすると値が 0 になり、入力検証（1 以上）でフォーム全体を送信できなかった問題を修正した。空欄は日数の指定なしとして検索する。
- server のテストが利用者のローカル DB（`data/gmail-manager.db`）にセッションを書き込み・削除していた問題を修正した。DB はエントリポイント（`server/src/index.ts`）で開いて各所へ渡す構成にし、テストは自前のメモリ上の DB を使う。`GMAIL_MANAGER_DB_PATH` や `NODE_ENV` が設定されていても、server/ とルートのどちらから実行しても実 DB に触れない。
- GitHub Actions の CI にジョブ単位の最小権限を明示し、Code scanning の権限未指定の指摘に対応。
- Codecov のアップロード認証を GitHub Actions の OIDC に移行し、アップロードを行うジョブにのみ `id-token: write` を付与。

## [0.2.0] - 2026-03-27

### Changed

- **アーキテクチャを全面刷新**（Next.js/Supabase → Hono + Bun + Vite + SQLite）
  - Docker 不要・`bun install` だけで起動できるローカルツールに最適化
  - 4層アーキテクチャ（UseCase / Service / Repository / Adapter）を廃止し、2層（GmailService / JobRunner）に簡素化
  - Supabase Auth を廃止し、Google OAuth を `googleapis` で直実装
  - PostgreSQL + Supabase Realtime を廃止し、SQLite（bun:sqlite）+ SSE に置き換え

### Added

- **`server/src/services/JobRunner.ts`**: chunk 分割・進捗管理・SSE 通知・DB 記録を一元管理
- **`server/src/routes/jobs.ts`**: `GET /api/jobs/:id/stream` SSE エンドポイント（削除進捗をリアルタイム push）
- **`server/src/db/index.ts`**: 起動時に `CREATE TABLE IF NOT EXISTS` でテーブル自動作成（マイグレーション不要）
- **`client/src/components/DeleteProgress.tsx`**: SSE で進捗バーをリアルタイム更新
- 削除完了画面に実行時間（秒）・処理速度（件/秒）を表示
- Biome（lint / format）・lefthook（pre-commit フック）・GitHub Actions（CI / Release）を追加

### Fixed

- Bun のデフォルト `idleTimeout`（10秒）による SSE 切断を `idleTimeout: 0` で解消
- `/api/auth/me` が `https://mail.google.com/` スコープのみでは Google userinfo API に 401 を返す問題を修正（`email` スコープ追加・`id_token` からメールアドレスを取得）
- SSE `done` イベントに `durationMs` が含まれていなかった問題を修正

## [0.1.0] - 2026-03-26

### Added

- Next.js 15 (App Router + TypeScript + Tailwind CSS) プロジェクト初期構築
- Supabase ローカル開発環境設定（Auth + PostgreSQL + Realtime）
- Drizzle ORM スキーマ定義（`messages`、`sync_state` テーブル）
- レイヤードアーキテクチャ実装骨格（UseCase / Service / Repository / Adapter）
- Google OAuth フロー設定（`supabase/config.toml`）
- Gmail API アダプタ（検索・batchDelete + リトライ）
- メール検索・削除 API ルート（`/api/mails/search`、`/api/mails/delete`）
- 設計ドキュメント（`docs/gmail-manager.md`）
