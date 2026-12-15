# docs/chat/04_implementation.md

## 0. 実装前の確認・準備ルール

* **参照ドキュメント:** `01_request.md`、`docs/chat/02_requirements.md`、`docs/chat/03_design.md`
* **機密情報・環境変数:** `DATABASE_URL`、`DATABASE_URL_POOLED` 等の接続文字列や秘密情報はサーバー側（環境変数・`.env`）のみで読み込み、コード直書き・クライアント公開・実値出力を行わない。
* **画面出力（XSS 対策）:** EJS テンプレートでは `<%= ... %>` を使用し、ブラウザ JS では `textContent` を使用する。
* **ポート二重待機の回避:** ローカル起動処理と Vercel 向けエクスポート（サーバーレス実行対象）を分離し、同一ポートで二重に `listen()` しない構成にする。
* **既存情報の調べ方（未確認箇所がある場合）:**
  * スクリプト・依存関係: プロジェクトルートで `package.json` の `scripts` と `dependencies` を確認する。
  * ファイル構成・TODO実装例・DB接続・エラー処理: リポジトリ内の `src/`、`views/`、`public/`、`sql/` 配下を確認する（例: フォルダ一覧やエディタ検索）。
  * Vercel 設定: `vercel.json` の有無を確認し、Vercel ダッシュボードでプロジェクトのプラン、Fluid compute 有効化状態、関数タイムアウト（`maxDuration`）、環境変数名を確認する。
  * 参照公式資料（確認日: 2026年12月8日）:
    * Vercel WebSockets: `https://vercel.com/docs/functions/websockets`
    * Vercel Functions WebSocket サポート: `https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections`

---

## 工程 A: 既存アプリの動作確認、ブランチ作成、socket.ioの追加、/chat とWebSocket接続ログの確認、Vercel向けの起動構成を整え、早期デプロイで接続確認

* **目的:** 既存アプリ（TOP・TODO・AI質問・404・共通エラーハンドラー）の正常動作を確認したうえで作業ブランチを作成し、`socket.io` を導入して `/chat` 表示・WebSocket 限定接続・Vercel 向け起動構成（二重待機なし・Fluid compute / `maxDuration` 考慮）と早期デプロイでの疎通を確認する。
* **対応する REQ / DES:** REQ-CHAT-001, REQ-CHAT-012, REQ-CHAT-013, REQ-CHAT-014, REQ-CHAT-015 / DES-CHAT-001, DES-CHAT-002, DES-CHAT-007, DES-CHAT-008
* **変更ファイル:**
  * `package.json`（`socket.io` 追加）
  * サーバー起動・エントリファイル（既存 `index.ts` / `local.ts` 等を確認して調整。ローカル起動と Vercel 用エクスポートを分離）
  * `src/apps/chat/chatRouter.ts`、`src/apps/chat/chatController.ts`、`src/apps/chat/chatService.ts`
  * `views/chat/index.ejs`、`public/chat/chat.js`（公開パスは既存静的ミドルウェアに合わせて確認）
  * `vercel.json`（必要に応じて `maxDuration` 等を設定・確認）
* **追加・変更する処理:**
  * 既存ルーター登録順（TOP / TODO / AI質問 → `/chat` → 404 → 共通エラーハンドラー）を維持したまま `/chat` ルートを追加する。
  * HTTP サーバーに Socket.IO を結び付け、クライアント・サーバー双方で WebSocket 限定（`transports: ['websocket']`）設定を行う。
  * ローカル実行時のみ `server.listen(port)` を呼び、Vercel 実行対象側では `listen()` を行わない。
* **コマンドと実行場所:**
  * 実行場所: プロジェクトルート
  * ブランチ作成・パッケージ追加:
    ```bash
    git status
    git checkout -b feat/chat-feature
    npm install socket.io
    ```
  * 起動・型チェック（`package.json` の既存 `scripts` を確認して実行）:
    ```bash
    # 例: package.json の scripts に合わせて実行
    npm run dev
    ```
  * Vercel 早期デプロイ・ログ確認（Vercel CLI 利用時、または Git 連携デプロイ）:
    ```bash
    vercel
    vercel logs
    ```
* **確認操作と期待結果:**
  * 既存アプリ起動後、TOP・TODO・AI質問・存在しないパス（404）が従来どおり動作すること。
  * ブラウザで `/chat` を開き、EJS 画面が表示されること。
  * ブラウザ開発者ツールの Network（WS 欄）とサーバー接続ログで WebSocket 接続が確立し、接続ログが出力されること。
  * Vercel 早期デプロイの公開 URL で `/chat` 表示と WebSocket 接続・ログが確認できること。
* **つまずいたときの切り分け:**
  * `/chat` が 404 の場合: 起動ファイル、ルーターマウント箇所・順序、404 ハンドラーより前に登録されているかを確認する。
  * 画面は出るが接続できない場合: 静的 JS の取得パス、Socket.IO パス、HTTP サーバーへのアタッチ先、WebSocket トランスポート設定、Vercel 側の Fluid compute 設定を確認する。
  * ポート競合（`EADDRINUSE`）が出る場合: 既存起動処理と Socket.IO 用 HTTP サーバーが二重に同じポートで `listen()` していないか確認する。
* **最小コード例:**
  ```ts
  // Socket.IO 初期化とローカル起動分離の例（既存起動ファイルに合わせて調整）
  import http from 'node:http';
  import express from 'express';
  import { Server } from 'socket.io';

  export function createChatServer(app: express.Express) {
    const server = http.createServer(app);
    const io = new Server(server, {
      transports: ['websocket'],
    });

    io.on('connection', (socket) => {
      console.log('[chat] socket connected:', socket.id);
      socket.on('disconnect', (reason) => {
        console.log('[chat] socket disconnected:', socket.id, reason);
      });
    });

    return { server, io };
  }