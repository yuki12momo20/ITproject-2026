# AI質問機能 基本設計書 (`docs/ai/03_design.md`)

## 1. アーキテクチャ・ディレクトリ設計

既存の `src/apps/todo/` と同じレイヤー分離構造を踏襲し、AI機能関連のモジュールを `src/apps/ai/` 配下に集約する。

### 1.1. ファイル構成

```text
project-root/
├── index.ts                     # [修正] app.use('/ai', aiRouter) をマウント
├── src/
│   └── apps/
│       └── ai/
│           ├── aiRouter.ts      # [新規] エンドポイント定義・ルーティング
│           ├── aiController.ts  # [新規] バリデーション・HTTP入出力制御
│           └── aiService.ts     # [新規] @google/genai SDK連携・ビジネスロジック
├── views/
│   └── ai/
│       └── index.ejs            # [新規] AI質問画面 HTMLテンプレート
└── public/
    └── ai/
        └── ai.js                # [新規] 非同期通信・DOM操作スクリプト

```

### 1.2. レイヤー間の責務分担

* **Router (`aiRouter.ts`)**: URLパスとHTTPメソッドをControllerメソッドへマッピングする。
* **Controller (`aiController.ts`)**: リクエストパラメータの抽出・バリデーション、Service呼び出し、HTTPステータスコードとJSON/HTMLレスポンスの返却、例外の `next(err)` 委譲を行う。
* **Service (`aiService.ts`)**: 環境変数からAPIキー・モデル名を取得し、`@google/genai` SDKを用いてGemini APIへリクエストを送信する。SDK固有のレスポンス構造をアプリ標準の文字列・エラー形式へ変換する。

---

## 2. APIエンドポイント仕様

### 2.1. エンドポイント一覧

| メソッド | パス | 処理内容 | レスポンス形式 |
| --- | --- | --- | --- |
| `GET` | `/ai` | AI質問画面（EJS）の初期表示 | `text/html` |
| `POST` | `/ai/ask` | 質問テキストを受け取り、Gemini APIの回答を返却 | `application/json` |

### 2.2. `GET /ai` 詳細仕様

* **リクエストパラメータ**: なし
* **正常レスポンス (`200 OK`)**: `views/ai/index.ejs` をレンダリングしたHTMLを返却する。

### 2.3. `POST /ai/ask` 詳細仕様

#### リクエストヘッダー

```http
Content-Type: application/json

```

#### リクエストボディ（JSON）

```json
{
  "question": "TypeScriptのinterfaceとtypeの違いを簡潔に教えてください。"
}

```

| フィールド名 | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `question` | `string` | 必須 | トリム後 1〜1,000文字 | ユーザーからの質問文 |

#### 正常レスポンス (`200 OK`)

```json
{
  "success": true,
  "data": {
    "answer": "TypeScriptのinterfaceとtypeはどちらも型を定義できますが、主な違いは..."
  }
}

```

#### エラーレスポンス (`400 Bad Request` / `422` / `500` / `503` / `504`)

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "質問は1〜1,000文字以内で入力してください。"
  }
}

```

| HTTPステータス | エラーコード (`code`) | 発生条件 | メッセージ例 (`message`) |
| --- | --- | --- | --- |
| `400` | `VALIDATION_ERROR` | 空文字、型不正、1,000文字超過 | 「質問は1〜1,000文字以内で入力してください。」 |
| `422` | `CONTENT_BLOCKED` | Gemini側の安全フィルターによる生成拒否 | 「質問内容により回答を生成できませんでした。表現を変えてお試しください。」 |
| `503` | `RATE_LIMIT_EXCEEDED` | Gemini APIのレート制限超過（429） | 「アクセスが集中しています。しばらく時間を置いて再度お試しください。」 |
| `504` | `API_TIMEOUT` | 外部API応答タイムアウト（30秒超過） | 「AIからの応答がタイムアウトしました。再度お試しください。」 |
| `500` | `INTERNAL_SERVER_ERROR` | APIキー未設定、認証失敗、その他サーバー障害 | 「システムエラーが発生しました。時間をおいて再度お試しください。」 |

---

## 3. モジュール・関数設計

### 3.1. `src/apps/ai/aiRouter.ts`

```typescript
import { Router } from 'express';
import { renderAiPage, handleAskQuestion } from './aiController';

const aiRouter = Router();

aiRouter.get('/', renderAiPage);
aiRouter.post('/ask', handleAskQuestion);

export default aiRouter;

```

### 3.2. `src/apps/ai/aiController.ts`

* **`renderAiPage(req: Request, res: Response, next: NextFunction): void`**
* `res.render('ai/index', { title: 'AI質問アシスタント' })` を実行する。


* **`handleAskQuestion(req: Request, res: Response, next: NextFunction): Promise<void>`**
1. `req.body?.question` を取得する。
2. 型チェック（`typeof question === 'string'`）および `question.trim()` の長さチェック（`1 <= length && length <= 1000`）を実施する。不正な場合は `400` レスポンスを返却して終了する。
3. `aiService.generateAnswer(trimmedQuestion)` を呼び出す。
4. 取得した回答文字列を `200` JSON形式で返却する。
5. `catch` ブロックにてエラー種別（カスタムエラークラス `AiServiceError` 等）を判定し、対応するステータスコード・エラーJSONを返却する。未知の例外は `next(err)` へ渡す。



### 3.3. `src/apps/ai/aiService.ts`

* **カスタムエラークラス: `AiServiceError**`
* `statusCode: number`、`code: string`、`message: string` を保持する `Error` サブクラス。


* **`generateAnswer(question: string): Promise<string>`**
1. `process.env.GEMINI_API_KEY` の存在を確認する。未設定の場合は `AiServiceError(500, 'INTERNAL_SERVER_ERROR', ...)` をスローする。
2. `const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });` でクライアントを初期化する。
3. モデル名（`process.env.GEMINI_MODEL || 'gemini-2.5-flash'`）を指定し、`AbortSignal.timeout(30000)` を付与して `ai.models.generateContent(...)` を呼び出す。
4. レスポンスから `response.text` を抽出する。安全フィルター等でテキストが空の場合は `AiServiceError(422, 'CONTENT_BLOCKED', ...)` をスローする。
5. SDK例外を捕捉し、HTTPステータス `429` は `503`、`TimeoutError` / `AbortError` は `504`、その他は `500` の `AiServiceError` に変換してスローする。



---

## 4. UI画面レイアウト・フロントエンド設計

### 4.1. 画面ワイヤーフレーム (`views/ai/index.ejs`)

```text
+-----------------------------------------------------------------------+
|  [← TODO一覧へ戻る (/todo)]                     AI質問アシスタント      |
+-----------------------------------------------------------------------+
|                                                                       |
|  質問を入力してください（最大1,000文字）                                  |
|  +-----------------------------------------------------------------+  |
|  | ここに質問を入力...                                               |  |
|  |                                                                 |  |
|  +-----------------------------------------------------------------+  |
|  現在: 0 / 1000 文字                              [ 質問を送信する ]   |
|                                                                       |
|  [ローディング表示エリア (初期非表示)]                                  |
|  ⏳ AIが回答を生成しています...                                         |
|                                                                       |
|  [エラー表示エリア (初期非表示)]                                        |
|  ⚠️ エラーメッセージがここに赤枠で表示されます                            |
|                                                                       |
|  [回答表示エリア (初期非表示)]                                          |
|  +-----------------------------------------------------------------+  |
|  | AIの回答:                                                        |  |
|  |                                                                 |  |
|  | (ここに回答テキストが white-space: pre-wrap で安全に描画される)     |  |
|  +-----------------------------------------------------------------+  |
|                                                                       |
+-----------------------------------------------------------------------+

```

### 4.2. フロントエンド制御設計 (`public/ai/ai.js`)

DOM要素の参照とイベント制御を以下の通り設計する。

* **対象DOM要素（ID設計）**:
* `#ai-question-form`: フォーム要素
* `#ai-question-input`: 質問入力 `<textarea>`
* `#ai-char-count`: リアルタイム文字数表示 `<span>`
* `#ai-submit-btn`: 送信 `<button>`
* `#ai-loading`: ローディングインジケーター領域
* `#ai-error-box`: エラーメッセージ表示領域
* `#ai-answer-box` / `#ai-answer-text`: 回答表示コンテナおよびテキスト描画領域


* **クライアント側イベント処理**:
1. `input` イベント: 入力文字数（`.trim().length`）をカウントし、`#ai-char-count` を更新する。
2. `submit` イベント:
* `e.preventDefault()` でデフォルトのフォーム送信を抑止する。
* フロントエンド側でも空文字・1,000文字超過チェックを行い、不正時は即座に `#ai-error-box` へ表示して中断する。
* UIを「送信中状態」へ切り替え（`#ai-submit-btn` と `#ai-question-input` を `disabled = true` にし、`#ai-loading` を表示、前回のエラー・回答を非表示化）。
* `fetch('/ai/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question }) })` を実行する。
* レスポンスJSONの `success === true` の場合、`#ai-answer-text.textContent = result.data.answer` でXSS安全に描画し、`#ai-answer-box` を表示する。
* `success === false` またはネットワーク例外時は、`#ai-error-box.textContent` にエラー文言を設定して表示する。
* `finally` ブロックにて `disabled = false` に戻し、`#ai-loading` を非表示にする。





---

## 5. 処理・例外フロー設計

### 5.1. 正常系・異常系シーケンス

1. **ユーザー操作・クライアント検証**: ユーザーが質問を入力して送信ボタンを押下。`ai.js` がフロントエンド側の文字数バリデーションを実行し、UIをローディング状態（二重送信防止）へ切り替える。
2. **APIリクエスト送信**: `ai.js` が `POST /ai/ask` へJSONペイロードを非同期送信する。
3. **サーバー側入力検証 (Controller)**: `aiController.ts` がリクエストボディの型・空文字・上限文字数（1,000文字）を検証する。不正な場合は `400 Bad Request` JSONを即時返却する。
4. **Gemini API呼び出し (Service)**: `aiService.ts` が `@google/genai` を通じて Gemini API へタイムアウト（30秒）付きでリクエストを送信する。
5. **異常系ハンドリング分岐**: タイムアウト（504）、レート制限（503）、安全フィルター（422）、APIキー不備（500）が発生した場合、`AiServiceError` として捕捉し、統一フォーマットのエラーJSONを返却する。
6. **結果描画・UI復帰**: `ai.js` がレスポンスを受信し、正常時は `textContent` で回答を安全に描画、エラー時は赤枠メッセージを表示する。最後にローディングを解除し再入力可能にする。

### 5.2. 既存アプリ統合仕様 (`index.ts`)

既存のルーティング定義（`/todo` 等）の直後、かつ404ハンドラー・グローバルエラーハンドラーの直前にルーターを登録する。

```typescript
import aiRouter from './src/apps/ai/aiRouter';

// 既存ルーター（例: app.use('/todo', todoRouter);）の後に配置
app.use('/ai', aiRouter);

// 既存の404ハンドラー・グローバルエラーハンドラーは変更しない

```