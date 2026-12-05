# Gmail管理システム 設計ドキュメント

> **初期設計の記録**：Next.js / Supabase を前提とした案は現在の実装と異なります。
> 現行構成は Hono + Bun + Vite + SQLite です。セットアップと運用方針は
> [README](../README.md#セットアップ)を参照してください。第8節は現行実装に合わせて更新しています。
> 他の節の将来拡張・公開案は、採用済みの仕様や現在の公開予定を示すものではありません。

---

## 1. 結論

本システムは以下の方針で設計する：

- Gmail API を直接利用（GASは不採用）
- Next.js (App Router) + TypeScript をフルスタックの中核とする
- Supabase（ローカル開発は `supabase local` / Docker）をDB・Auth・Realtimeに採用
- ORM は Drizzle ORM を採用
- UI は WebUI のみ（TUIフェーズは省略）
- Core ロジックと UI を完全分離したレイヤードアーキテクチャ
- 処理は同期APIで開始（非同期ジョブ化は将来判断）

本ドキュメントは確定仕様ではなく、拡張前提の設計たたき台とする。

---

## 2. 目的

### 2.1 主目的

- 肥大化したGmailの整理・最適化

### 2.2 機能要件

- 検索条件によるメール抽出
  - カテゴリ（Promotions / Social 等）
  - 期間（例：90日以上前）
  - 未読 / 既読
  - ラベル
  - 正規表現による二次絞り込み（送信元・件名・本文スニペットをクライアント側で照合）
  - 抽出したメールの一覧閲覧と Gmail 本家への遷移

- メール操作
  - 一括削除（batchDelete）
  - ラベル操作（付与 / 削除）

- 実行状態の可視化
  - WebUI（削除進捗をSupabase Realtimeでリアルタイム表示）

---

## 3. 非機能要件

- 冪等性（同一メールの多重処理防止）
- スケーラビリティ（将来的な並列処理対応）
- 可観測性（構造化ログ・状態追跡）
- 拡張性（UI・DB差し替え）

---

## 4. 全体アーキテクチャ

```
[ Next.js (App Router) ]
  ├ /app/page.tsx            ← WebUI (React)
  ├ /app/api/auth/callback   ← Google OAuth コールバック
  ├ /app/api/mails/search    ← 検索API
  └ /app/api/mails/delete    ← 削除API（同期・進捗はRealtime通知）
          ↓
[ Supabase ]
  ├ Auth (Google OAuth + Gmail scope)
  ├ PostgreSQL
  │   ├ messages    ← 処理状態管理
  │   └ sync_state  ← Gmail差分同期用 history_id
  └ Realtime        ← 削除進捗をWebUIにpush
          ↓
[ Gmail API (Google) ]
```

---

## 5. 技術スタック

### 5.1 フロントエンド / バックエンド

- Next.js (App Router)
- TypeScript
- React（UI）

### 5.2 実行環境

- ローカルPC専用
- 開発: `supabase start`（Docker）+ `next dev`
- 本番相当: `docker compose up`

### 5.3 DB / Auth / Realtime

- Supabase（PostgreSQL + Auth + Realtime）
- 開発環境: `supabase local`（Docker内包）
- 将来: Supabase Cloud への移行も可能

### 5.4 ORM

- Drizzle ORM
  - 採用理由: 軽量・TypeScript型安全性高・Docker環境でのバイナリ問題なし

### 5.5 UI

- Next.js App Router + React
- Supabase Realtime で削除進捗をリアルタイム表示

---

## 6. データ設計

### 6.1 messages

```sql
messages (
  id            TEXT        PRIMARY KEY,   -- Gmail message ID
  thread_id     TEXT,
  labels        JSONB,                     -- ラベルの配列 例: ["INBOX","CATEGORY_PROMOTIONS"]
  status        TEXT        NOT NULL,      -- 'pending' | 'deleted' | 'labeled' | 'failed'
  action        TEXT,                      -- 実行した操作 例: 'batchDelete' | 'addLabel'
  error_message TEXT,                      -- 失敗時のエラー内容
  processed_at  TIMESTAMPTZ
)
```

### 6.2 sync_state

```sql
sync_state (
  key           TEXT        PRIMARY KEY,   -- 例: 'latest_history_id'
  value         TEXT        NOT NULL,
  updated_at    TIMESTAMPTZ
)
```

### 6.3 設計意図

- `messages.status` で処理状態を明示管理（処理済みフラグだけでは不十分なため）
- `messages.error_message` で失敗原因を記録・再処理判断に使う
- `labels` は JSONB で保持（クエリ・更新が容易）
- `sync_state` は差分同期用の `history_id` を key/value 形式で保持（単純・拡張しやすい）

---

## 7. レイヤ設計

### 7.1 UseCase層

責務：

- 業務ロジック
- 処理フロー制御

例：

- `DeleteOldMailsUseCase`
- `CleanupPromotionsUseCase`

---

### 7.2 Service層

責務：

- 外部API抽象化（Gmail API）

インターフェース：

```typescript
interface MailQuery {
  category?: "promotions" | "social" | "updates";
  olderThanDays?: number;
  isUnread?: boolean;
  label?: string;
}

interface MailService {
  list(query: MailQuery): Promise<string[]>;
  batchDelete(ids: string[]): Promise<void>;
}
```

`MailQuery` を構造化することで UseCase 層でのクエリ組み立て責任を明確化する。

---

### 7.3 Repository層

責務：

- DBアクセス抽象化（Drizzle ORM経由）

---

### 7.4 Adapter層

- Gmail API 実装
- Supabase クライアント実装

---

## 8. 現行の認証と運用方針（OAuth）

### 8.1 フロー

```
1. ブラウザで WebUI を開く
2. 「Googleでログイン」→ Hono の /api/auth/google が state を生成し Google OAuth を開始
3. Google 同意画面（https://mail.google.com/ と email を要求）
4. /api/auth/callback で state を検証し、googleapis で code を token に交換
5. id_token の署名を検証し、access/refresh token と期限を SQLite の sessions に保存
6. HttpOnly Cookie の session_id でセッションを識別し、GmailService に access token を渡す
7. sessionMiddleware は access token の期限切れ（または残り5分未満）を検知すると、保存された refresh token を用いて自動更新し DB を更新する。refresh token が失効した場合や未保持の場合のみセッションを削除し、再ログインを要求
```

### 8.2 必要なスコープ

```
https://mail.google.com/
email
```

`users.messages.batchDelete` による完全削除には `https://mail.google.com/` が必要です。
`gmail.modify` への縮小では現在の完全削除機能を維持できません。
`email` はメールアドレス識別用で、Console では
`https://www.googleapis.com/auth/userinfo.email` として登録します。
詳細は [Gmail API の完全削除仕様](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/batchDelete)を参照してください。

### 8.3 設定要件

- 各利用者が自分の Google Cloud プロジェクトと OAuth クライアントを用意する（BYO）。
- Google Auth Platform は **外部・テスト中** を維持し、自分をテストユーザーに登録する。
- Gmail API を有効化し、データアクセスの登録を実装の要求スコープと照合する。
- ウェブ アプリケーションのリダイレクト URI は `http://localhost:3001/api/auth/callback`。
- クライアント ID・シークレットは `server/.env.local` に置き、Git にコミットしない。
- 自分用のローカル運用とし、現時点で Production 化・第三者向けホスティングは予定しない。

### 8.4 注意点

- サーバー実装（`sessionMiddleware`）により、refresh token が有効な間は access token（通常1時間）が自動更新される。
- External + Testing の Gmail 権限付き refresh token は原則7日で失効する。
  この7日制限により、前回の認証から7日以上経過した後の初回アクセス時には再ログインが必要。
- Testing 環境下では refresh token 自体の7日制限は access token 更新を行っても延長されない（Google のプラットフォーム仕様）。
- 個人利用等の Google の審査例外は利用形態に応じて確認する。BYO だけを理由に審査不要とは判断しない。
  第三者への提供を検討する場合は restricted scope の審査・CASA の適用条件を再評価する。
- 期限と警告画面への対応、Google 公式資料は [README](../README.md#4-初回ログインと再ログイン)を参照。

### 8.5 無人運用・最小権限の設計方針（#143）

無人運用や定期自動処理が必要になった場合のセキュリティ境界と権限設計は以下の方針とする：

1. **CI へのシークレット非配置（セキュリティ境界の維持）**:
   - GitHub Actions などのクラウド CI に、Gmail 権限を持つ refresh token や client secret を保存しない。
   - CI 設定の改ざんやサプライチェーン攻撃によるトークン漏洩リスクを根本的に排除するため、トークンの維持・利用確認は月次リマインダー Issue（#181）と手動ログインを基本とする。

2. **無人運用の実行基盤**:
   - 無人での自動整理が必要な場合は、クラウド CI ではなく利用者のローカルマシン（常駐プロセス、cron、Docker コンテナ等）で実行する。
   - 7日の失効制限を解消して長期無人稼働を行う場合は、OAuth 同意画面を「本番環境（In Production / 個人利用・未検証）」に設定することで、refresh token の有効期限を延長（6か月未使用またはユーザー取消まで）する。

3. **最小権限（Least Privilege）と機能のトレードオフ**:
   - `users.messages.batchDelete`（不可逆な完全削除）には `https://mail.google.com/` が必須。
   - 万が一のトークン漏洩や誤動作時の被害を最小化するため、無人運用向けにはスコープを `https://www.googleapis.com/auth/gmail.modify` に限定し、削除方式を「ゴミ箱移動（`TRASH` ラベル付与、30日後自動消去）」とする構成を推奨する。

---

## 9. 処理フロー

### 9.1 一括削除

```
1. WebUIで検索条件を入力
2. /api/mails/search → MailQuery を構築 → Gmail APIでメールID取得
   （正規表現指定時は /api/mails/metadata で 100 件ずつメタデータを取得し、クライアントで照合）
3. 確認画面で提示した ID 群を /api/jobs に渡し、chunk分割（500件単位）
4. batchDelete 実行
5. Supabase Realtime で進捗をWebUIにpush
6. DBの messages テーブルに処理結果を記録（status: 'deleted' or 'failed'）
```

### 9.2 エラーハンドリング方針

```
- batchDelete が部分失敗した場合: 失敗IDを messages.status='failed' で記録
- quota超過 (429): exponential backoff（最大5回、上限60秒待機）
- 全失敗時: WebUIにエラー表示、DBにエラー内容保存
- 再実行時: status='failed' の ID のみ対象に絞る（冪等性担保）
```

### 9.3 差分同期（将来）

```
1. Gmail watch 登録
2. Pub/Sub 通知受信
3. history API で差分取得
4. sync_state の history_id を更新
```

※ Google Cloud の Pub/Sub 設定・ウェブフック受信サーバが必要なため、ローカルツールのスコープ外として将来検討。

---

## 10. レート制御

- chunk サイズ：500件（batchDelete 上限 1000件の半分で安全マージン）
- chunk 間インターバル：200ms
- quota 超過時：exponential backoff（初回1秒、最大60秒、最大5回）
- メタデータ取得（`messages.get`）：サーバー全体で 40 件/秒に呼び出し開始を揃える（並列上限 40。間隔は前の呼び出しの実際の開始から測る）。1 件でも失敗したら、同じバッチの残りの呼び出しと再試行を止める。
  - 2026-12 の実測：40 件/秒は 5 分（12,002 件）続けても制限なし。50・60 件/秒は約 90 秒、約 90 件/秒は約 40 秒で 403 "Quota exceeded ... Units per minute per user"。超過後は 5.3 秒以内に回復した。
  - 再試行しても超過が続いたら、サーバーは 429 と `{ error, retryAfterSeconds: 10 }`（`Retry-After` ヘッダー付き）を返す。クライアントは残り秒数を表示して待ち、同じバッチを取り直す（3 回まで）。それでも失敗したら、取得済みの結果を残したまま「続きから再開」できる。
- API の想定外の例外は 500 と `{ error }` の JSON で返す。

### 参考：GASとの処理速度比較

```
GAS実績:         700〜800件 / 5分（約150件/分）
Gmail API 公式クォータ（2026-12 確認）: ユーザー単位 6,000 units/分、batchDelete = 50 units/呼び出し、messages.get = 20 units/件
→ 同等処理を 15〜30秒 で完了見込み（約20倍高速）
→ 同期APIで十分。非同期ジョブ（BullMQ等）は現時点では不採用。
```

---

## 11. ログ設計

- 構造化ログ（JSON形式）

例：

```json
{
  "action": "batchDelete",
  "count": 500,
  "status": "success",
  "duration_ms": 1240
}
```

```json
{
  "action": "batchDelete",
  "count": 10,
  "status": "failed",
  "error": "quotaExceeded",
  "retry": 2
}
```

---

## 12. 将来拡張

- マルチアカウント対応
- スケジューラ（cron）による定期実行
- Gmail watch + Pub/Sub による差分同期
- 非同期ジョブ化（BullMQ 等）※ 処理件数増大時に検討
- Supabase Cloud へのデプロイ（SaaS化）

---

## 13. リスク / 未決事項

| 項目                        | 内容                         | 対応方針                   |
| --------------------------- | ---------------------------- | -------------------------- |
| Supabase Auth × Gmail scope | accessToken 取得方法の詳細   | PoC で確認（論点3）        |
| Gmail API quota             | 超過時の挙動                 | exponential backoff で対応 |
| watch + Pub/Sub             | ローカルツールでの導入難易度 | 将来スコープとして保留     |

---

## 14. 次アクション

| #   | アクション                                                         | 目的           |
| --- | ------------------------------------------------------------------ | -------------- |
| 1   | GitHub に `gmail-manager` リポジトリ作成・clone                    | 作業環境準備   |
| 2   | `supabase start` + Next.js プロジェクト作成                        | 環境構築確認   |
| 3   | Google Cloud Console で OAuth クライアント作成・Gmail スコープ追加 | PoC前提条件    |
| 4   | Supabase Auth で Google OAuth → Gmail accessToken 取得 PoC         | 認証フロー検証 |
| 5   | accessToken で `gmail.users.messages.list` を叩けるか確認          | PoC完了判定    |
| 6   | Drizzle ORM でスキーマ確定・マイグレーション                       | 実装着手       |

---

## 15. 補足

本設計は「ローカルツールとして開始し、段階的に拡張する」ことを前提とする。

過剰設計を避けつつ、以下を担保する：

- 境界の明確化
- 依存関係の分離
- 将来の置き換え容易性

### 廃止した選択肢と理由

| 廃止項目                     | 理由                                                  |
| ---------------------------- | ----------------------------------------------------- |
| GAS                          | Gmail API 直接利用の方が高速・柔軟                    |
| SQLite                       | Supabase採用でPostgreSQL移行コスト不要に              |
| TUIフェーズ（ink / blessed） | WebUI一本化でシンプル化。`blessed` はメンテナンス停止 |
| 非同期ジョブ（BullMQ）       | 同期APIで十分な処理速度（GAS比20倍）                  |
| Prisma                       | Drizzle ORM の方がDocker環境・軽量ツールに適合        |

---
