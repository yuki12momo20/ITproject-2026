# docs/chat/03_design.md

## 1. 設計項目一覧（DES-CHAT-xxx と REQ-CHAT-xxx の対応）

| 設計ID | 対応要件ID | 設計領域 | 概要 |
| :--- | :--- | :--- | :--- |
| **DES-CHAT-001** | REQ-CHAT-001, REQ-CHAT-012 | 層責務・ルーティング・静的配信 | Router / Controller / Service / Model / EJS / ブラウザJS / SQL / HTTP起動の責務とマウント順、404・共通エラーハンドラーへの影響 |
| **DES-CHAT-002** | REQ-CHAT-001, REQ-CHAT-002, REQ-CHAT-003, REQ-CHAT-005 | HTTP・Socket.IO インターフェース | HTTP エンドポイント仕様、Socket イベント仕様、接続とルーム参加の分離、HTTP 履歴取得時の参加資格検証 |
| **DES-CHAT-003** | REQ-CHAT-004, REQ-CHAT-005, REQ-CHAT-015 | データベース設計（Neon PostgreSQL） | テーブル定義、列・型・制約・インデックス、パラメータ化クエリ、最新20件取得と古い順並び替え |
| **DES-CHAT-004** | REQ-CHAT-002, REQ-CHAT-003, REQ-CHAT-005, REQ-CHAT-006, REQ-CHAT-014 | リアルタイム処理・履歴統合・再入室フロー | 入室〜履歴取得〜検証〜DB保存〜配信〜切断〜再入室の一連順序、新着ID統合、リスナー多重登録防止 |
| **DES-CHAT-005** | REQ-CHAT-007, REQ-CHAT-008, REQ-CHAT-009, REQ-CHAT-010, REQ-CHAT-015 | 参加人数管理・複数インスタンス同期 | 1台/複数台の定員管理、DB同期方式、席の確保・解放・期限/更新/回収、障害時拒否、2台構成での確認方法 |
| **DES-CHAT-006** | REQ-CHAT-011, REQ-CHAT-012 | 入力検証・XSS対策・エラー処理 | 入力型/空白/文字数検証、EJS/JSエスケープ、サーバー専用環境変数、HTTP共通エラーハンドラーとSocket例外処理 |
| **DES-CHAT-007** | REQ-CHAT-013, REQ-CHAT-014, REQ-CHAT-015 | Vercel 実行環境・WebSocket 設計 | Vercel HTTPサーバーのエクスポート・ローカル起動、WebSocket限定設定、パス、環境変数、Fluid compute・`maxDuration` |
| **DES-CHAT-008** | REQ-CHAT-001〜REQ-CHAT-015 | モジュール分割・公式資料根拠 | Service / Model / ブラウザJS等の責務分割、Vercel公式資料の参照と設計判断理由 |

---

## 2. 層責務・ルーティング・静的ファイル・既存ハンドラーへの影響（DES-CHAT-001）

* **層責務（既存 `src/apps/todo/` に倣う・既存コードで要確認）:**
  * **Router（`src/apps/chat/chatRouter.ts`）:** `/chat` 画面描画ルートおよび `/api/chat/*` ルートの定義。Controller へ処理を委譲する。
  * **Controller（`src/apps/chat/chatController.ts`）:** リクエスト/レスポンスの入出力整形、入力パラメータ検証、参加資格・満席状態の判定呼び出し、Service/Model 呼び出し、HTTP ステータス返却と共通エラーハンドラーへのエラー送出。
  * **Service（`src/apps/chat/chatService.ts`、必要に応じ責務分割）:** ルーム参加/退出・定員制御、メッセージ投稿の業務フロー制御、Socket.IO 配信および DB 同期調整。
  * **Model（`src/apps/chat/chatModel.ts`、必要に応じ責務分割）:** `chat_messages` テーブルへの保存・最新20件/差分取得、共有定員/席状態（DB管理の場合）の読み書き。
  * **EJS（`views/chat/index.ejs`）:** `/chat` の画面骨格・フォーム・メッセージ表示領域・満席/エラー表示領域の描画。すべての動的ユーザー出力は `<%= ... %>` でエスケープする。
  * **ブラウザ JS（`public/chat/chat.js`、必要に応じ責務分割）:** Socket.IO クライアント接続・再接続制御、入室/送信/履歴受信/新着受信/DB同期の制御、`textContent` を用いた安全な DOM 更新、満席/通信/DBエラーの画面表示。
  * **SQL（`sql/chat/040_create_chat_messages.sql` 等・既存SQL番号要確認）:** チャット履歴および共有席管理（DB採用時）の DDL 定義。
  * **HTTP サーバー起動箇所（既存起動ファイル・アプリエントリ要確認）:** Express アプリと `http.Server` / Socket.IO の初期化・結合、ローカル起動時のポート待機（Vercel 実行時は二重待機しない構成）。
* **実 URL と登録順:**
  * 画面: `GET /chat`
  * API: `/api/chat/...`（例: 履歴取得 `GET /api/chat/messages`、ステータス/ヘルス確認等）
  * 静的ファイル: `/chat/...` または `/public/chat/...`（既存静的ファイルミドルウェアの公開パス設定に合わせて確定。例: `public/` がルート公開なら `/chat/chat.js`）
  * **登録順:** 共通ミドルウェア（ボディパーサー、セッション/認証、静的配信）→ 既存ルート（TOP / TODO / AI質問）→ チャットルート（`/chat`, `/api/chat/*`）および Socket.IO 初期化 → **404 ハンドラー** → **共通エラーハンドラー（4引数 `(err, req, res, next)`）** の順とする。
* **404・共通エラーハンドラーへの影響:**
  * 既存の TOP / TODO / AI質問ルートより後に登録し、存在しないパスは既存の 404 ハンドラーへ流す。
  * HTTP ルート/API 内で発生した例外は `next(err)` により既存の共通エラーハンドラーへ委譲し、既存機能の挙動を変更しない。

---

## 3. HTTP・Socket.IO インターフェース仕様（DES-CHAT-002）

### 3.1. 「接続」と「ルーム参加」の区別
* **Socket 接続（Connection）:** クライアントとサーバー間のトランスポート確立状態。接続しただけではルーム参加・履歴閲覧・投稿権限は付与しない。
* **ルーム参加（Room Join / Membership）:** 定員枠（1ルーム最大5名）を確保し、有効な参加資格（`membershipToken` またはセッション/接続に紐づく参加状態・期限）を付与された状態。入室確定後にのみ履歴取得と投稿を許可する。

### 3.2. HTTP エンドポイント一覧（案・既存ルーティングに合わせて確定）

| メソッド | パス | 認可・参加資格検証 | 正常応答 | エラー応答 |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/chat` | 既存アプリに認証がある場合は認証状態を確認。画面骨格のみ返し、入室・履歴取得は参加確定後に実施 | `200 OK`（`views/chat/index.ejs`） | 既存エラーハンドラーへ委譲 |
| `GET` | `/api/chat/messages` | **要求元の参加資格を必須検証**（未入室・期限切れ・席未確保・共有状態確認不可の場合は拒否） | `200 OK`（`{ roomId, messages: [...], serverTime }`、最新20件を古い順） | `400`（不正パラメータ）、`403`（未参加/参加資格無効）、`503`（DB/共有状態障害）、`500`（内部エラー） |

* **HTTP 履歴取得時の参加資格検証:**
  * 要求元（Socket ID / 参加トークン / 既存セッション識別子）がアクティブな席レコード（期限内・未解放）を保持しているかをサーバー側で検証する。検証に失敗した場合は履歴を返さずエラー応答する。

### 3.3. Socket.IO イベント一覧

| イベント名 | 送信元 | 受信先 | Payload | Ack（応答） | 失敗時の挙動 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `chat:join` | Client | Server | `{ roomId, username? }` | `{ ok: true, roomId, memberId, seatExpiresAt }` または `{ ok: false, code, message }`（`FULL` / `UNAVAILABLE` / `INVALID` / `ERROR`） | 満席時は画面に満席案内を表示し、履歴閲覧・投稿を無効化。障害/エラー時はエラー表示と再試行案内 |
| `chat:leave` | Client | Server | `{ roomId, memberId }` | `{ ok: true }` または `{ ok: false, message }` | 切断（`disconnect`）時にもサーバー側で確実に席解放を行う |
| `chat:message:send` | Client | Server | `{ roomId, memberId, username, comment, clientTempId? }` | `{ ok: true, message }` または `{ ok: false, code, message }`（`NOT_MEMBER` / `VALIDATION_ERROR` / `DB_ERROR` / `UNAVAILABLE`） | 参加資格なし・入力不正・DB保存失敗時は配信せず、ack でエラーを返して画面に通知 |
| `chat:message:new` | Server | 同一 `roomId` の参加クライアント | `{ message: { id, roomId, username, comment, createdAt } }` | なし（クライアント側でID重複排除・順序整列して描画） | 配信失敗時は再同期（DB同期/再取得）で補完 |

---

## 4. データベース設計（Neon PostgreSQL）（DES-CHAT-003）

### 4.1. テーブル定義

#### `chat_messages`（チャット履歴テーブル・`sql/chat/040_create_chat_messages.sql` 想定）

| 列名 | 型 | 制約 | 説明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGSERIAL`（または `UUID` / `BIGINT`） | `PRIMARY KEY` | 投稿一意識別子。同日時投稿の順序確定および重複排除キー |
| `room_id` | `VARCHAR(64)` | `NOT NULL` | 対象ルーム識別子 |
| `username` | `VARCHAR(50)` | `NOT NULL` | 投稿者名（上限は要件確定値に合わせる） |
| `comment` | `TEXT` | `NOT NULL` | 投稿本文（上限は要件確定値に合わせる） |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 投稿作成日時（UTC/TZ付き） |

* **インデックス:**
  * `CREATE INDEX idx_chat_messages_room_created_id ON chat_messages (room_id, created_at DESC, id DESC);`（ルームごとの最新20件取得を高速化）

#### `chat_room_seats`（DB 共有定員管理を採用する場合の席管理テーブル）

| 列名 | 型 | 制約 | 説明 |
| :--- | :--- | :--- | :--- |
| `seat_id` | `VARCHAR(128)` | `PRIMARY KEY` | 席・参加セッション識別子 |
| `room_id` | `VARCHAR(64)` | `NOT NULL` | ルーム識別子 |
| `socket_id` | `VARCHAR(128)` | `NOT NULL` | 紐づく Socket 接続ID（または接続識別子） |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | 席の有効期限（ハートビート更新・期限切れ回収用） |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | 入室日時 |

* **インデックス:**
  * `CREATE INDEX idx_chat_room_seats_room_expires ON chat_room_seats (room_id, expires_at);`

### 4.2. クエリ方針と最新20件の取得・古い順表示
* **パラメータ化:** すべての SQL はプレースホルダ（`$1, $2, ...`）を用いたパラメータ化クエリで実行し、文字列結合による SQL インジェクションを禁止する。
* **最新20件の取得と古い順並び替え:**
  * 内側で新しい順に20件絞り込み、外側で古い順（昇順）に並べ替える。
  * 例:
    ```sql
    SELECT id, room_id, username, comment, created_at
    FROM (
      SELECT id, room_id, username, comment, created_at
      FROM chat_messages
      WHERE room_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT 20
    ) latest
    ORDER BY created_at ASC, id ASC;
    ```

---

## 5. リアルタイム処理・履歴統合・切断/再入室フロー（DES-CHAT-004）

1. **接続（Connect）:** クライアントが Socket.IO（WebSocket 限定）で接続する。
2. **参加（Join）:** `chat:join` を送信。サーバーは共有定員を確認し、空きがあれば席を確保して参加確定を返す。5名満席時は `FULL` を返し、画面に満席案内を表示して履歴閲覧・投稿を制限する。
3. **履歴取得（History Fetch）:** 参加確定後、クライアントは履歴取得を実行する。取得中にも `chat:message:new` を受信できるよう、イベントリスナーは入室前に一度だけ登録する。
4. **履歴と新着のID統合:** 履歴取得完了後、取得済み履歴と取得中に届いた新着メッセージ（および差分同期分）を `id`（投稿ID）で突合して重複を排除し、`created_at`（昇順）、同値時は `id`（昇順）でソートして画面へ描画する。履歴取得失敗時は再取得案内を表示する。
5. **投稿検証〜DB保存〜同一ルーム配信:**
   * クライアント送信後、サーバー側で参加資格と入力値（型・空白・文字数）を検証する。
   * Neon DB へ `INSERT` し、**保存が成功した場合のみ**同一 `roomId` へ `chat:message:new` を配信する。DB 保存失敗時は配信せずエラーを返す。
6. **切断と再入室（Disconnect & Rejoin）:**
   * 切断発生時（通信断、Function 実行時間到達、タブクローズ等）は送信を停止・制限し、サーバー側で席を解放する（または期限切れ回収対象とする）。
   * 自動再接続後、再度 `chat:join` で参加枠を確保し、最新20件の履歴を再取得して既存表示と ID 突合・重複排除を行い画面を復元する。
7. **リスナー多重登録の防止:**
   * ブラウザ JS では接続/再接続ごとに無条件で `socket.on(...)` を追加せず、初期化時に登録するか、再登録前に `socket.off(...)` で解除する設計とし、切断・再接続を繰り返してもイベントハンドラーが増えないようにする。

---

## 6. 参加人数管理と複数インスタンス同期（DES-CHAT-005）

### 6.1. 1台（単一プロセス）での参加人数管理
* 1プロセスで動かす場合でも、サーバー側で入室判定と席確保を同一の同期/アトミック処理で行い、間に非同期 I/O（DB待ち等）を挟まない設計とする。切断時や入室処理失敗時は確実に席を解放する。

### 6.2. 複数インスタンス方式の選定（DB 同期を採用）
* 本設計では、追加インフラ（Redis）の依存を抑えつつ Neon PostgreSQL（既存 DB）で永続・共有状態を統一管理するため、複数インスタンス間のメッセージ同期は **DB 同期（定期再取得＋投稿ID重複排除）** を採用する。
* **取りこぼし・重複防止と同期間隔:**
  * 参加中クライアントは一定間隔（例: 2〜3秒間隔の定期ポーリング、および再接続/再入室時）で最新履歴/差分を取得する。
  * 取得したメッセージは `id` をキーとしたマップ/セットで重複排除し、`created_at` と `id` で整列するため、WebSocket 配信と定期取得が重なっても重複や順序逆転を防ぐ。

### 6.3. 共有状態での席の確保・解放・期限/更新・回収・障害時扱い
* **席の確保:** PostgreSQL トランザクション内で当該ルームの有効席（`expires_at > NOW()`）をロック/カウントし、5件未満の場合のみ `chat_room_seats` に席レコードを挿入してコミットする。5件以上の場合は確保せず満席を返す。
* **席の解放:** 明示的な退出（`chat:leave`）または切断（`disconnect`）時に、該当 `seat_id` / `socket_id` の行を削除する。
* **期限・更新・回収:** 参加中の接続は一定間隔（例: 30秒ごと）で席の有効期限（例: 期限 60〜90秒）を更新する。プロセス異常終了等で `disconnect` が走らなかった席は、`expires_at <= NOW()` の期限切れとして次回入室/回収処理時に無効・削除して席を回収する。
* **共有状態を確認できない場合の扱い:** DB 接続エラーやロック/クエリ失敗等で共有定員状態を確認できない場合は、**安全側（フェイルクローズ）** に倒し、入室および参加資格を要する操作（履歴取得・投稿）を拒否し、画面にエラー通知を表示する。

### 6.4. 接続先が別の 2 台を使う確認方法
* 同一の検証用 Neon DB を参照させたサーバープロセスを別ポート（例: `PORT=3001` と `PORT=3002`）で2起動する。
* ブラウザ/クライアントをポート 3001 側とポート 3002 側に接続し、一方から投稿したメッセージが他方へ同期されること、および2台合計で4接続ある状態から両台へ同時に入室要求を送った際に5席目のみ確保され6席目以降が拒否されることを確認する。

---

## 7. 入力検証・XSS対策・環境変数・エラーハンドリング（DES-CHAT-006）

* **入力検証:**
  * `username` と `comment` は文字列型であることを確認する。
  * 前後空白の扱い（空白のみを拒否、`trim()` 後の空文字をエラーとする）と文字数上限をサーバー側（および UX 補助としてクライアント側）で検証する。
* **画面のエスケープ（XSS 対策）:**
  * `views/chat/index.ejs` ではユーザー入力由来の値を必ず `<%= ... %>` で出力する。
  * `public/chat/chat.js` ではメッセージやエラー文言を `document.createElement` と `textContent` で描画する。
* **サーバー専用環境変数:**
  * `DATABASE_URL` / `DATABASE_URL_POOLED` 等の DB 接続文字列はサーバー側でのみ読み込み、EJS やブラウザ JS、クライアント向けレスポンスへ出力しない。
* **エラーハンドリング:**
  * **HTTP:** ルート/コントローラーの非同期処理は `try / catch` で捕捉して共通エラーハンドラーへ渡し、予期しない例外でプロセスが落ちないようにする。
  * **Socket.IO:** 各イベントハンドラー（`chat:join`, `chat:leave`, `chat:message:send` 等）全体を `try / catch` で囲み、例外発生時はサーバーログへ記録したうえで、ack 経由でユーザー向けエラーメッセージを返し、サーバープロセスは継続稼働させる。

---

## 8. Vercel 実行環境・WebSocket・共有状態設計（DES-CHAT-007）

* **Vercel 用 HTTP サーバーの実行対象・エクスポートとローカル起動:**
  * Vercel 環境では Express アプリおよび `http.Server` / Socket.IO を初期化したエントリ（例: `api/index.ts` または Vercel 向け起動ファイル・既存 `index.ts` 構成に適合）をエクスポートし、サーバーレス関数として実行する。
  * ローカル開発起動（`local.ts` や `npm run dev` / `npm start` 等）では `server.listen(port)` で待機し、Vercel 用エクスポート側と二重で同一ポートを `listen()` しないよう責務を分ける。
* **WebSocket 限定接続:**
  * クライアント・サーバー双方でトランスポートを WebSocket 限定（`transports: ['websocket']` 等）に設定し、HTTP long-polling による複数インスタンス間の不整合や不要なポーリングリクエストを抑止する。
* **静的ファイルと Socket.IO のパス:**
  * 静的ファイルは既存公開パス配下（例: `/chat/...`）から配信し、Socket.IO は標準パス（`/socket.io/`）または明示指定パスで一貫させる。
* **環境変数・Fluid compute・`maxDuration`:**
  * 環境変数は Vercel プロジェクト設定（Preview / Production）およびローカル `.env`（Git 管理外）で管理する。
  * Vercel プロジェクトで **Fluid compute** を有効化し、WebSocket 接続の実行時間制限に合わせて関数タイムアウト（`maxDuration`、Vercel 設定/プラン上限の範囲内）を設計する。実行時間到達による切断は前提とし、クライアントの自動再接続・再入室・履歴復元で継続性を担保する。
* **共有状態・席の期限/更新/回収・DB同期:**
  * 共有状態を確認できない場合は入室および参加資格を確認できない操作を拒否する。
  * 席は有効期限（`expires_at`）を持ち、接続中の定期更新（ハートビート）と期限切れ回収・切断時削除で管理する。
  * DB 同期は定期再取得（例: 2〜3秒間隔）＋投稿ID（`id`）による重複排除と `created_at, id` 順ソートで取りこぼしと重複を防ぐ。

---

## 9. モジュール分割と Vercel 公式資料・判断理由（DES-CHAT-008）

* **責務に応じたモジュール分割:**
  * **Service 層:** 参加/退出/定員制御（`seatService` 相当）とメッセージ投稿/同期制御（`messageService` / `chatService`）を分離しやすく構成する。
  * **Model 層:** メッセージ保存・取得（履歴クエリ）と席管理クエリを明確に分離する。
  * **ブラウザ JS:** 接続・再接続/リスナー管理、状態（参加状態・既知メッセージID集合）管理、DOM 描画（`textContent`）を関数/モジュール単位で分離する。
* **Vercel 公式資料の参照と設計判断理由:**
  * 参照日: 2026年12月8日
  * Vercel Functions WebSockets ドキュメント: `https://vercel.com/docs/functions/websockets`
  * Vercel ナレッジベース（WebSocket サポート）: `https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections`
  * **判断理由:** Vercel Functions で WebSocket 接続を利用するには Fluid compute が必要であり、インスタンスは永続共有メモリを持たないうえ実行時間制限により接続が切れ得るため、外部 DB（Neon PostgreSQL）による履歴永続化・共有席管理・DB 同期と、再接続時の再入室・履歴 ID 統合を組み合わせる設計とした。

---

## 未確定事項・前提

### 未確定事項（既存コード・運用設定の確認待ち）
1. **既存プロジェクト構成:** ファイルツリー、起動スクリプト（`package.json`）、既存ルーター（TOP / TODO / AI質問 / 404 / 共通エラーハンドラー）、既存 DB 接続処理（`DATABASE_URL` / `DATABASE_URL_POOLED`）、既存 SQL ファイルの連番。
2. **Vercel プロジェクト設定:** `vercel.json` の有無・内容、Vercel 利用プラン、Fluid compute 有効化状態、`maxDuration` の設定値、公開 URL。
3. **チャット仕様の詳細:** ユーザー名・コメントの文字数上限と前後空白の扱い、参加人数の数え方（接続単位か同一ユーザー複数タブの扱い）、ルーム数（単一固定か複数か）、満席時の再試行 UI/操作仕様、DB 同期のポーリング間隔および席の有効期限・更新間隔の最終数値。

### 前提
* 既存アプリは Express / TypeScript / EJS / PostgreSQL（Neon）で構成されており、既存機能（TOP / TODO / AI質問 / 404 / 共通エラーハンドラー）の挙動を維持する。
* 秘密情報（DB接続文字列等）はサーバー側環境変数のみで扱い、クライアントコードやリポジトリへ露出させない。
* すべてのユーザー入力は画面描画時にエスケープ（EJS `<%= ... %>`、JS `textContent`）し、XSS を防ぐ。