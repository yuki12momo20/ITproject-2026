# AI質問機能 実装手順書 (`docs/ai/04_implementation.md`)

## 1. 事前準備・環境構築

### 1.1. パッケージのインストール

Google Gemini API 公式 SDK（`@google/genai`）をインストールします。

```bash
npm install @google/genai

```

### 1.2. 環境変数の設定

プロジェクトルートの `.env` ファイルに、Gemini API キーと使用モデルを設定します（`.env.example` がある場合はそちらにも追記してください）。

```env
# Google Gemini API 設定
GEMINI_API_KEY=your_actual_gemini_api_key_here
GEMINI_MODEL=gemini-2.5-flash

```

※ `GEMINI_API_KEY` は Google AI Studio 等で取得した有効なキーを設定してください。`.env` が `.gitignore` に含まれていることを必ず確認します。

---

## 2. バックエンド実装 (`src/apps/ai/`)

`src/apps/ai/` ディレクトリを作成し、以下の3ファイルを順に実装します。

### 2.1. サービス層 (`src/apps/ai/aiService.ts`)

`@google/genai` の呼び出し、タイムアウト制御、およびエラー分類を担当します。

```typescript
import { GoogleGenAI } from '@google/genai';

/**
 * AIサービス固有のアプリケーションエラークラス
 */
export class AiServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AiServiceError';
    this.statusCode = statusCode;
    this.code = code;
    Object.setPrototypeOf(this, AiServiceError.prototype);
  }
}

const DEFAULT_MODEL = 'gemini-2.5-flash';
const API_TIMEOUT_MS = 30000;

/**
 * Gemini APIを呼び出し、質問に対する回答テキストを生成する
 * @param question バリデーション済みの質問文字列
 * @returns 生成された回答テキスト
 */
export async function generateAnswer(question: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    console.error('[AiService] GEMINI_API_KEY is not configured.');
    throw new AiServiceError(
      500,
      'INTERNAL_SERVER_ERROR',
      '現在AI機能を利用できません。管理者にお問い合わせください。'
    );
  }

  const modelName = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: question,
      config: {
        abortSignal: AbortSignal.timeout(API_TIMEOUT_MS),
      },
    });

    const answerText = response.text;
    if (!answerText || answerText.trim() === '') {
      console.warn('[AiService] Empty response or blocked by safety filters.');
      throw new AiServiceError(
        422,
        'CONTENT_BLOCKED',
        '質問内容により回答を生成できませんでした。表現を変えてお試しください。'
      );
    }

    return answerText;
  } catch (error: unknown) {
    // すでに AiServiceError として変換済みの場合はそのまま再スロー
    if (error instanceof AiServiceError) {
      throw error;
    }

    // タイムアウト判定 (AbortSignal.timeout による TimeoutError / AbortError)
    if (
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')
    ) {
      console.error('[AiService] Gemini API request timed out.');
      throw new AiServiceError(
        504,
        'API_TIMEOUT',
        'AIからの応答がタイムアウトしました。再度お試しください。'
      );
    }

    // SDK側HTTPステータス等の判定（レート制限 429 など）
    const status = (error as { status?: number })?.status;
    if (status === 429) {
      console.warn('[AiService] Gemini API rate limit exceeded (429).');
      throw new AiServiceError(
        503,
        'RATE_LIMIT_EXCEEDED',
        'アクセスが集中しています。しばらく時間を置いて再度お試しください。'
      );
    }

    // その他の外部API通信エラー（APIキー露出防止のため詳細スタックはサーバーログのみへ）
    console.error('[AiService] Unexpected Gemini API error:', error);
    throw new AiServiceError(
      500,
      'INTERNAL_SERVER_ERROR',
      'システムエラーが発生しました。時間をおいて再度お試しください。'
    );
  }
}

```

### 2.2. コントローラー層 (`src/apps/ai/aiController.ts`)

画面レンダリングおよび `POST /ai/ask` のバリデーション・JSONレスポンス制御を担当します。

```typescript
import { Request, Response, NextFunction } from 'express';
import { generateAnswer, AiServiceError } from './aiService';

const MAX_QUESTION_LENGTH = 1000;

/**
 * GET /ai
 * AI質問画面を表示する
 */
export function renderAiPage(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  try {
    res.render('ai/index', {
      title: 'AI質問アシスタント',
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /ai/ask
 * 質問を受け取り、AIの回答をJSONで返却する
 */
export async function handleAskQuestion(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawQuestion = req.body?.question;

    // 1. 型チェック
    if (typeof rawQuestion !== 'string') {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: '不正なリクエスト形式です。',
        },
      });
      return;
    }

    // 2. トリム後の必須・文字数チェック
    const trimmedQuestion = rawQuestion.trim();
    if (
      trimmedQuestion.length === 0 ||
      trimmedQuestion.length > MAX_QUESTION_LENGTH
    ) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: `質問は1〜${MAX_QUESTION_LENGTH}文字以内で入力してください。`,
        },
      });
      return;
    }

    // 3. AIサービス呼び出し
    const answer = await generateAnswer(trimmedQuestion);

    // 4. 正常レスポンス返却
    res.status(200).json({
      success: true,
      data: {
        answer,
      },
    });
  } catch (error) {
    // 予期されたビジネス・外部APIエラーはJSONで返却
    if (error instanceof AiServiceError) {
      res.status(error.statusCode).json({
        success: false,
        error: {
          code: error.code,
          message: error.message,
        },
      });
      return;
    }

    // 想定外の例外はExpressのグローバルエラーハンドラーへ委譲
    next(error);
  }
}

```

### 2.3. ルーティング層 (`src/apps/ai/aiRouter.ts`)

```typescript
import { Router } from 'express';
import { renderAiPage, handleAskQuestion } from './aiController';

const aiRouter = Router();

aiRouter.get('/', renderAiPage);
aiRouter.post('/ask', handleAskQuestion);

export default aiRouter;

```

---

## 3. フロントエンド実装 (`views/ai/`・`public/ai/`)

### 3.1. HTMLテンプレート (`views/ai/index.ejs`)

`views/ai/` ディレクトリを作成し、テンプレートを配置します。既存の共通レイアウトやCSSがある場合は適宜クラス名等を合わせてください。

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title><%= title %></title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 800px;
      margin: 2rem auto;
      padding: 0 1rem;
      line-height: 1.6;
      color: #333;
    }
    .header-nav {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #ddd;
      padding-bottom: 0.75rem;
      margin-bottom: 1.5rem;
    }
    .header-nav a {
      text-decoration: none;
      color: #0066cc;
    }
    .form-group {
      margin-bottom: 1rem;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.75rem;
      font-size: 1rem;
      border: 1px solid #ccc;
      border-radius: 6px;
      resize: vertical;
    }
    textarea:disabled {
      background-color: #f5f5f5;
      cursor: not-allowed;
    }
    .form-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .char-count {
      font-size: 0.875rem;
      color: #666;
    }
    .char-count.over {
      color: #d93025;
      font-weight: bold;
    }
    button[type="submit"] {
      background-color: #0066cc;
      color: #fff;
      border: none;
      padding: 0.6rem 1.25rem;
      font-size: 1rem;
      border-radius: 6px;
      cursor: pointer;
    }
    button[type="submit"]:disabled {
      background-color: #99c2ff;
      cursor: not-allowed;
    }
    .hidden {
      display: none !important;
    }
    .loading-box {
      margin-top: 1.5rem;
      padding: 1rem;
      background-color: #f0f7ff;
      border-left: 4px solid #0066cc;
      border-radius: 4px;
    }
    .error-box {
      margin-top: 1.5rem;
      padding: 1rem;
      background-color: #fdecea;
      border: 1px solid #f5c2c7;
      color: #842029;
      border-radius: 6px;
    }
    .answer-box {
      margin-top: 1.5rem;
      padding: 1.25rem;
      background-color: #f8f9fa;
      border: 1px solid #dee2e6;
      border-radius: 6px;
    }
    .answer-title {
      font-weight: bold;
      margin-bottom: 0.5rem;
      color: #111;
    }
    .answer-text {
      white-space: pre-wrap;
      word-break: break-word;
      margin: 0;
    }
  </style>
</head>
<body>
  <header class="header-nav">
    <h1><%= title %></h1>
    <a href="/todo">← TODO一覧へ戻る</a>
  </header>

  <main>
    <form id="ai-question-form" novalidate>
      <div class="form-group">
        <label for="ai-question-input"><strong>質問を入力してください（最大1,000文字）</strong></label>
        <textarea
          id="ai-question-input"
          name="question"
          rows="5"
          placeholder="例: TypeScriptのinterfaceとtypeの使い分けを教えてください。"
          required
        ></textarea>
      </div>

      <div class="form-footer">
        <span id="ai-char-count" class="char-count">現在: 0 / 1000 文字</span>
        <button type="submit" id="ai-submit-btn">質問を送信する</button>
      </div>
    </form>

    <div id="ai-loading" class="loading-box hidden" role="status" aria-live="polite">
      AIが回答を生成しています。しばらくお待ちください...
    </div>

    <div id="ai-error-box" class="error-box hidden" role="alert"></div>

    <section id="ai-answer-box" class="answer-box hidden" aria-live="polite">
      <div class="answer-title">AIの回答:</div>
      <p id="ai-answer-text" class="answer-text"></p>
    </section>
  </main>

  <script src="/ai/ai.js" defer></script>
</body>
</html>

```

### 3.2. クライアントスクリプト (`public/ai/ai.js`)

`public/ai/` ディレクトリを作成し、非同期通信およびXSS安全なDOM描画ロジックを実装します。

```javascript
document.addEventListener('DOMContentLoaded', () => {
  const MAX_LENGTH = 1000;

  const form = document.getElementById('ai-question-form');
  const input = document.getElementById('ai-question-input');
  const charCount = document.getElementById('ai-char-count');
  const submitBtn = document.getElementById('ai-submit-btn');
  const loadingBox = document.getElementById('ai-loading');
  const errorBox = document.getElementById('ai-error-box');
  const answerBox = document.getElementById('ai-answer-box');
  const answerText = document.getElementById('ai-answer-text');

  if (!form || !input || !charCount || !submitBtn || !loadingBox || !errorBox || !answerBox || !answerText) {
    return;
  }

  /**
   * エラーメッセージを表示する
   * @param {string} message
   */
  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  /**
   * 結果・エラー表示をリセットする
   */
  function resetMessages() {
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
    answerText.textContent = '';
    answerBox.classList.add('hidden');
  }

  /**
   * 送信中UI状態の切り替え
   * @param {boolean} isLoading
   */
  function setLoadingState(isLoading) {
    input.disabled = isLoading;
    submitBtn.disabled = isLoading;
    if (isLoading) {
      loadingBox.classList.remove('hidden');
    } else {
      loadingBox.classList.add('hidden');
    }
  }

  // 入力文字数カウンターのリアルタイム更新
  input.addEventListener('input', () => {
    const trimmedLen = input.value.trim().length;
    charCount.textContent = `現在: ${trimmedLen} / ${MAX_LENGTH} 文字`;
    if (trimmedLen > MAX_LENGTH) {
      charCount.classList.add('over');
    } else {
      charCount.classList.remove('over');
    }
  });

  // フォーム送信イベント
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    resetMessages();

    const trimmedQuestion = input.value.trim();

    // クライアント側バリデーション
    if (trimmedQuestion.length === 0 || trimmedQuestion.length > MAX_LENGTH) {
      showError(`質問は1〜${MAX_LENGTH}文字以内で入力してください。`);
      return;
    }

    setLoadingState(true);

    try {
      const response = await fetch('/ai/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: trimmedQuestion }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const errorMessage =
          result?.error?.message || '回答の取得中にエラーが発生しました。';
        showError(errorMessage);
        return;
      }

      // XSS対策のため textContent を使用して安全に描画
      answerText.textContent = result.data.answer;
      answerBox.classList.remove('hidden');
    } catch (error) {
      console.error('Fetch error:', error);
      showError('サーバーとの通信に失敗しました。ネットワーク状況をご確認ください。');
    } finally {
      setLoadingState(false);
    }
  });
});

```

---

## 4. 既存サーバーへの組み込み (`index.ts`)

### 4.1. 組み込み前提の確認事項

既存の `index.ts` に以下のミドルウェアが設定されていることを確認してください（通常のExpress構成であれば既に設定済みです）。

* `express.json()`（`POST /ai/ask` のJSONボディ解析に必須）
* `express.static('public')`（`/ai/ai.js` の配信に必須）
* `app.set('view engine', 'ejs')`（`views/ai/index.ejs` の描画に必須）

### 4.2. ルーターのマウント手順

`index.ts` の既存ルーター定義（`/todo` 等）の直後、かつ404ハンドラー・グローバルエラーハンドラーの直前にルーターを登録します。

```typescript
// --- 既存のimport群 ---
import express from 'express';
import dotenv from 'dotenv';
import todoRouter from './src/apps/todo/todoRouter'; // 既存ルーター例
import aiRouter from './src/apps/ai/aiRouter';       // [追加] AIルーター

dotenv.config();

const app = express();

// --- 既存のミドルウェア設定 ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.set('view engine', 'ejs');

// --- 既存のルーティング ---
app.use('/todo', todoRouter);

// --- [追加] AI質問機能ルーティング ---
app.use('/ai', aiRouter);

// --- 既存の404ハンドラー・グローバルエラーハンドラー（変更なし） ---

```

*(任意)* 既存のTOP画面やTODO画面（`views/todo/index.ejs` 等）から移動しやすいよう、ナビゲーションに `<a href="/ai">AIに質問する</a>` のリンクを1箇所追加すると導線がスムーズになります。

---

## 5. ビルド・起動確認チェックリスト

1. **TypeScript コンパイル確認**
```bash
npx tsc --noEmit

```


型エラーが出力されないことを確認します。
2. **開発サーバー起動**
```bash
npm run dev

```


3. **初期表示確認**
ブラウザで `http://localhost:<ポート番号>/ai` にアクセスし、画面崩れやコンソールエラーがないことを確認します。