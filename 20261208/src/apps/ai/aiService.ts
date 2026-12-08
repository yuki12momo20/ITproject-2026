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

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const API_TIMEOUT_MS = 30000;

/**
 * Gemini REST API を直接呼び出し、質問に対する回答テキストを生成する
 */
export async function generateAnswer(question: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('[AiService] GEMINI_API_KEY is not configured.');
    throw new AiServiceError(
      500,
      'INTERNAL_SERVER_ERROR',
      '現在AI機能を利用できません。管理者にお問い合わせください。'
    );
  }

  const modelName = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: question }],
          },
        ],
      }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('[AiService] Gemini API HTTP Error:', response.status, data);
      if (response.status === 429) {
        throw new AiServiceError(
          503,
          'RATE_LIMIT_EXCEEDED',
          'アクセスが集中しています。しばらく時間を置いて再度お試しください。'
        );
      }
      throw new AiServiceError(
        500,
        'INTERNAL_SERVER_ERROR',
        'システムエラーが発生しました。時間をおいて再度お試しください。'
      );
    }

    const answerText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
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
    if (error instanceof AiServiceError) {
      throw error;
    }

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

    console.error('[AiService] Unexpected Gemini API error:', error);
    throw new AiServiceError(
      500,
      'INTERNAL_SERVER_ERROR',
      'システムエラーが発生しました。時間をおいて再度お試しください。'
    );
  }
}