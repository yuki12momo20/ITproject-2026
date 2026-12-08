# TODOアプリ V1 実装手順書

本手順書は、`docs/todo/01_requirements.md`（要件定義）および `docs/todo/02_design.md`（設計書）を根拠とし、既存の Express + TypeScript サイトに TODO 機能（V1）を安全に追加するためのステップを定義する。各工程は小さな変更単位に分割し、対象ファイル、作業内容、確認コマンド、期待結果、失敗時の確認ポイントを記載する。

---

## 工程 1: データベース作成用 SQL ファイルの保存
- **対象ファイル**: `sql/todo/020_create_todo_tasks.sql`, `sql/README.md`
- **作業内容**: 
  1. `sql/todo/020_create_todo_tasks.sql` に `todo_tasks` テーブル作成用の SQL を記述・保存する（`id`, `title`, `is_completed`, `created_at` とチェック制約を含む）。
  2. 変更を Git の管理対象に追加する。
- **確認コマンド**: `git status`
- **期待結果**: 新規 SQL ファイルがトラッキング対象として表示されること。
- **失敗時に最初に見る場所**: ファイルパスのスペルミス、Git のリポジトリ状態。

## 工程 2: Neon SQL Editor でのテーブル手動作成
- **対象ファイル**: Neon PostgreSQL データベース上の `todo_tasks` テーブル
- **作業内容**: 
  1. Neon の SQL Editor にて、アプリの `DATABASE_URL` と同じブランチ・DB を選択する。
  2. `sql/todo/020_create_todo_tasks.sql` の中身を手動で実行し、テーブルを作成する。
  3. `sql/README.md` に対象ファイル名、対象ブランチ、実行日、結果を記録する。
- **確認コマンド**: `SELECT id, title, is_completed, created_at FROM todo_tasks ORDER BY id;` （Neon SQL Editor上での実行）
- **期待結果**: エラーなく実行され、初回は 0 件（空のテーブル）が確認できること。
- **失敗時に最初に見る場所**: 接続している Neon ブランチ・DB の選択ミス、SQL 文の構文エラー。

## 工程 3: TODO モデルの実装 (REQ-01〜04 の DB 操作)
- **対象ファイル**: `src/apps/todo/todoModel.ts`
- **作業内容**: 
  既存の `db.ts`（プール）をインポートし、パラメータ化クエリ（`$1, $2` 等）を用いた CRUD 操作（一覧取得、登録、部分更新、削除）の関数・クラスを実装する。
- **確認コマンド**: `npm run build`
- **期待結果**: TypeScript のコンパイルエラーが発生しないこと。
- **失敗時に最初に見る場所**: `db.ts` のエクスポート形式とインポート文の整合性、SQL のプレースホルダ。

## 工程 4: TODO コントローラーの実装 (入力検証・レスポンス)
- **対象ファイル**: `src/apps/todo/todoController.ts`
- **作業内容**: 
  要件定義および設計書に従い、リクエストの検証（`title` の文字数・空白チェック、`id` の数値判定、`isCompleted` の真偽値判定など）と、成功時・エラー時のステータスコードおよび JSON 形式（`400`, `422`, `404`, `500` 等）を処理するコントローラーを実装する。
- **確認コマンド**: `npm run build`
- **期待結果**: コンパイルエラーが起きず、型定義が正しく解決されていること。
- **失敗時に最初に見る場所**: リクエストボディ・パラメータの型定義、ステータスコードと JSON レスポンスのキー（camelCase）。

## 工程 5: TODO ルーターの実装
- **対象ファイル**: `src/apps/todo/todoRouter.ts`
- **作業内容**: 
  Express の `Router` を使ってエンドポイント（`GET /`, `POST /`, `PATCH /:id`, `DELETE /:id`）を定義し、コントローラーの各ハンドラを紐付ける。
- **確認コマンド**: `npm run build`
- **期待結果**: ルーターが正常にビルドされること。
- **失敗時に最初に見る場所**: コントローラーの関数インポート漏れやパスの誤り。

## 工程 6: `index.ts` へのルーター登録とエラーハンドラの整備
- **対象ファイル**: `index.ts`
- **作業内容**: 
  1. 既存のトップページ（`/`）および DB接続確認（`/api/db-check`）のルートをそのまま残す。
  2. `express.json()` ミドルウェアの後に `app.use('/api/v1/todos', todoRouter);` を追加する。
  3. 不正な JSON パース時などに HTML ではなく統一エラー JSON を返すエラーハンドラを確認・追加する。
- **確認コマンド**: `npm run build && npm run dev` （起動確認後、`Ctrl+C` で停止）
- **期待結果**: サーバーが正常に起動し、既存の `/` および `/api/db-check` にアクセスできること。
- **失敗時に最初に見る場所**: `index.ts` のミドルウェア登録順序、ルーターのインポートパス。

## 工程 7: ローカル環境での API 単体テスト (REQ-01〜04)
- **対象ファイル**: なし（実行・テスト工程）
- **作業内容**: 
  `npm run dev` で起動した状態で、ブラウザ Console または `curl` を用いて一覧取得（0件含む）、登録（正常・異常系）、更新、削除の各 API を単体確認する。
- **確認コマンド**: 
  - 一覧: `curl.exe -i http://localhost:3000/api/v1/todos`
  - 登録: `curl.exe -i -X POST -H "Content-Type: application/json" -d "{\"title\":\"テストTODO\"}" http://localhost:3000/api/v1/todos`
- **期待結果**: 設計書通りのステータスコード（200, 201, 204, 400, 422, 404）および JSON が返ること。
- **失敗時に最初に見る場所**: サーバのターミナルエラーログ、`express.json()` の有無、DB の接続状態。

## 工程 8: ブラウザ用 TodoApi クラスと EJS 画面の実装
- **対象ファイル**: `public/todo/todo.js`, `views/todo/index.ejs`
- **作業内容**: 
  1. `public/todo/todo.js` に `TodoApi` クラス（`list`, `create`, `update`, `delete`）を実装する（※DELETE時の204レスポンスで `res.json()` を呼ばないように注意）。
  2. `views/todo/index.ejs` にフォーム、未完了一覧、完了切替・削除ボタン、エラー・0件表示用の画面を作成し、`TodoApi` を使って非同期で操作できるようにする。
- **確認コマンド**: `npm run build && npm run dev`
- **期待結果**: ブラウザで `http://localhost:3000/todo` を開き、リロードなしで TODO の登録・完了切替・削除ができること。
- **失敗時に最初に見る場所**: ブラウザの開発者ツール（Networkタブの URL・メソッド・レスポンス、Consoleタブのエラー）。

## 工程 9: ローカルでのビルドおよび本番起動テスト
- **対象ファイル**: なし（ビルド確認）
- **作業内容**: 
  プロダクションビルドを実行し、ローカルで本番同様の起動確認を行う。
- **確認コマンド**: `npm run build && npm start` （確認後 `Ctrl+C` で停止）
- **期待結果**: エラーなくビルドが完了し、`http://localhost:3000/todo` および既存ルートが正常に動作すること。
- **失敗時に最初に見る場所**: `tsconfig.json` のビルド設定、EJS や静的ファイルの配置パス。

## 工程 10: Git コミット・プッシュと Vercel Preview テスト
- **対象ファイル**: 変更したすべてのソースコード・文書ファイル
- **作業内容**: 
  1. `git status` および `git diff --cached --name-only` で `.env` などの機密情報が含まれていないことを確認し、変更をコミットする。
  2. `git push origin feature/todo-app` を実行し、Vercel の Preview デプロイを確認する。
  3. Preview 環境の URL にて、画面および API が正常に動作するかテストする。
- **確認コマンド**: `git status`, `git push origin feature/todo-app`
- **期待結果**: Git のプッシュが成功し、Vercel Preview で V1 の全機能が正常に動作すること。
- **失敗時に最初に見る場所**: Vercel の Build Logs / Function Logs、環境変数 `DATABASE_URL` の設定。

## 工程 11: プルリクエスト（PR）の作成とテスト結果の記録
- **対象ファイル**: `docs/todo/04_test_results.md`
- **作業内容**: 
  1. GitHub上で Pull Request を作成する。
  2. Local、Preview 環境でのテスト結果を `docs/todo/04_test_results.md` に詳細に記録し、コミット・プッシュする。
  3. PR の説明欄に検証結果や URL を記載する。
- **確認コマンド**: `git push origin feature/todo-app`
- **期待結果**: テスト結果文書がリポジトリに反映され、PR に必要な情報が揃うこと。
- **失敗時に最初に見る場所**: 記載漏れのテスト項目がないか、環境別URLや日時が正確か。

## 工程 12: PR のマージと Production 環境での最終確認
- **対象ファイル**: なし（マージ・本番確認）
- **作業内容**: 
  1. V1 の動作確認後、GitHub 上で PR を `main` にマージする。
  2. Production 環境（本番 URL）にて、トップページ、`/api/db-check`、`/todo` の動作を最終確認する。
  3. 必要に応じて `04_test_results.md` に Production の結果を追記する。
- **確認コマンド**: 本番 URL へのアクセス確認
- **期待結果**: 本番環境でも既存機能および TODO アプリ（V1）が正常に稼働していること。
- **失敗時に最初に見る場所**: Production のデプロイメント履歴、データベースのデータ状態。