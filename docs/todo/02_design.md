# TODOアプリ V1 設計書

## 1. 作るものとファイルの役割

本設計書は、要件定義（`docs/todo/01_requirements.md`）のREQ-01〜REQ-04を満たすための設計を定義する。

### ファイル構成（授業テキストに合わせた配置）
- **共通設定・エントリーポイント**
  - `index.ts`: アプリケーションの起動およびルーターの登録（要確認）
  - `db.ts`: データベース接続プール（要確認）
- **バックエンド（アプリ別フォルダ）**
  - `src/apps/todo/todoRouter.ts`: `/api/v1/todos` のルーティング定義
  - `src/apps/todo/todoController.ts`: リクエストの検証、エラーハンドリング、レスポンス返却
  - `src/apps/todo/todoModel.ts`: データベースとのデータ操作（CRUD）
- **データベース定義**
  - `sql/todo/020_create_todo_tasks.sql`: テーブル作成用 SQL
- **フロントエンド**
  - `views/todo/index.ejs`: TODO画面のテンプレート
  - `public/todo/todo.js`: ブラウザ用 JavaScript（`TodoApi` クラスと画面イベント処理）
- **ドキュメント**
  - `docs/todo/01_requirements.md` 〜 `04_test_results.md`

---

## 2. リクエストはどこを通るか

ユーザーがブラウザ画面（`/todo`）で操作を行った場合、以下の流れで処理が実行される。

1. **画面操作**: `public/todo/todo.js` の `TodoApi` クラスが `fetch` を用いてバックエンド API（`/api/v1/todos`）へリクエストを送信する。
2. **ルーティング**: `index.ts` に登録された `todoRouter.ts` がリクエストを受け取り、対応するメソッド・パスに応じて `todoController.ts` へ渡す。
3. **コントローラー**: `todoController.ts` がリクエストパラメータや JSON 本文の型・入力制約を検証する。
4. **モデル（DB操作）**: 検証を通過したデータに基づき、`todoModel.ts` が `db.ts`（プール）を経由して Neon PostgreSQL の `todo_tasks` テーブルを操作する。
5. **応答**: 結果を受け取ったコントローラーが、決められたステータスコードと JSON 形式（または 204 本文なし）でブラウザへ応答する。ブラウザ側で画面が更新される。

---

## 3. DBの設計

- **テーブル名**: `todo_tasks`
- **カラム一覧と制約**:
  | 列名 | 型・条件 | 目的 |
  | :--- | :--- | :--- |
  | `id` | INTEGER, 自動採番 (GENERATED ALWAYS AS IDENTITY), 主キー | 1件の TODO を一意に識別 |
  | `title` | TEXT, NOT NULL, チェック制約 (`char_length(title) BETWEEN 1 AND 100 AND char_length(btrim(title)) > 0`) | TODO 本文（前後空白除き1〜100文字） |
  | `is_completed` | BOOLEAN, NOT NULL, デフォルト `FALSE` | 完了状態 |
  | `created_at` | TIMESTAMPTZ, NOT NULL, デフォルト `NOW()` | 作成日時 |

---

## 4. APIの共通ルール

- **ベースパス**: `/api/v1/todos`
- **データ形式**: リクエスト・レスポンスともに JSON（`Content-Type: application/json`）
- **キーの命名規則**: DB列（`snake_case`：`is_completed`, `created_at`）から、APIレスポンス・フロントエンド（`camelCase`：`isCompleted`, `createdAt`）への変換を行う。
- **成功時のレスポンス**:
  - GET / POST / PATCH: `{"status": "success", "data": ...}`
  - DELETE: ステータス `204`（本文なし）
- **エラー時のレスポンス**:
  - 形式: `{"status": "error", "code": "...", "message": "...", "details": []}`
  - ステータスコード: `400` (BAD_REQUEST), `422` (VALIDATION_ERROR), `404` (NOT_FOUND), `500` (INTERNAL_ERROR), `503` (DB_UNAVAILABLE)

---

## 5. 各 API の仕様

### 5.1 REQ-01 TODO一覧を取得する
- **メソッド・URL**: `GET /api/v1/todos`
- **リクエスト本文**: なし
- **成功時**: ステータス `200` / レスポンス: `{"status": "success", "data": [...]}`（0件時は `data: []`）
- **DB処理**: `SELECT id, title, is_completed, created_at FROM todo_tasks ORDER BY id;`
- **TodoApiメソッド**: `async list()`
- **確認方法**: `GET` リクエストを送り、ステータス `200` と一覧配列（0件なら空配列）を確認する。

### 5.2 REQ-02 TODOを登録する
- **メソッド・URL**: `POST /api/v1/todos`
- **リクエスト本文**: `{"title": "文字列"}`
- **成功時**: ステータス `201` / レスポンス: `{"status": "success", "data": { id, title, isCompleted, createdAt }}`
- **DB処理**: `INSERT INTO todo_tasks (title) VALUES ($1) RETURNING id, title, is_completed, created_at;`
- **TodoApiメソッド**: `async create(title)`
- **確認方法**: 有効なタイトルを送信して `201` と作成されたオブジェクトを確認する。不正データで `400` / `422` を確認する。

### 5.3 REQ-03 完了状態を変える
- **メソッド・URL**: `PATCH /api/v1/todos/:id`
- **リクエスト本文**: `{"isCompleted": boolean}`
- **成功時**: ステータス `200` / レスポンス: `{"status": "success", "data": { id, title, isCompleted, createdAt }}`
- **DB処理**: `UPDATE todo_tasks SET is_completed = $1 WHERE id = $2 RETURNING id, title, is_completed, created_at;`
- **TodoApiメソッド**: `async update(id, isCompleted)`
- **確認方法**: 存在する ID と真偽値を送信して `200` と更新後データを確認する。存在しない ID で `404` を確認する。

### 5.4 REQ-04 TODOを削除する
- **メソッド・URL**: `DELETE /api/v1/todos/:id`
- **リクエスト本文**: なし
- **成功時**: ステータス `204`（本文なし）
- **DB処理**: `DELETE FROM todo_tasks WHERE id = $1;` （削除件数 `rowCount` が 0 の場合は 404）
- **TodoApiメソッド**: `async delete(id)` ※204のレスポンスに対して `res.json()` を呼ばない。
- **確認方法**: 存在する ID を指定して `204` と本文なしを確認する。一覧から消えていることを確かめる。

---

## 6. 画面とTodoApiの設計

- **画面配置**: `views/todo/index.ejs`（`/todo` ルートでレンダリング）
- **TodoApi クラスの骨組み**:
  ```javascript
  class TodoApi {
    constructor(baseUrl = '/api/v1/todos') {
      this.baseUrl = baseUrl;
    }
    async list() { /* GET */ }
    async create(title) { /* POST */ }
    async update(id, isCompleted) { /* PATCH */ }
    async delete(id) { /* DELETE (204のJSON解析はしない) */ }
  }