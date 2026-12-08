import {
  AiConversationTurn,
  createTurn,
  findConversationById,
  findRecentTurns,
} from './aiV2Model';

const CONTEXT_TURNS_LIMIT = 5;
const GEMINI_TIMEOUT_MS = 20000;

export class AiV2ServiceError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'AiV2ServiceError';
    this.statusCode = statusCode;
  }
}

interface GeminiContentPart {
  text: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiContentPart[];
}

/**
 * 過去の往復履歴と今回の質問から Gemini API 用の contents 配列を組み立てる
 */
export function buildGeminiContents(
  recentTurns: AiConversationTurn[],
  currentPrompt: string
): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const turn of recentTurns) {
    contents.push({
      role: 'user',
      parts: [{ text: turn.prompt }],
    });
    contents.push({
      role: 'model',
      parts: [{ text: turn.response_text }],
    });
  }

  contents.push({
    role: 'user',
    parts: [{ text: currentPrompt }],
  });

  return contents;
}

/**
 * Gemini REST API を呼び出して回答テキストを取得する
 */
async function callGeminiWithContext(contents: GeminiContent[]): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (!apiKey) {
    throw new AiV2ServiceError(500, 'サーバー設定エラー（APIキー未設定）が発生しました。');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ contents }),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 429 || response.status === 503) {
        throw new AiV2ServiceError(
          503,
          'AIサービスが混雑しています。しばらく待ってから再度お試しください。'
        );
      }
      const errBody = await response.text();
      console.error('[AiV2Service] Gemini API error:', response.status, errBody);
      throw new AiV2ServiceError(502, 'AIからの応答取得に失敗しました。');
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new AiV2ServiceError(422, 'AIから有効な回答が返されませんでした。');
    }

    return text;
  } catch (error) {
    if (error instanceof AiV2ServiceError) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AiV2ServiceError(504, 'AIからの応答がタイムアウトしました。');
    }
    console.error('[AiV2Service] Unexpected fetch error:', error);
    throw new AiV2ServiceError(500, 'AI通信中にエラーが発生しました。');
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 質問を受け取り、同一会話の最新5往復を文脈としてGeminiへ送信し、成功時のみ保存する
 */
export async function generateAndSaveTurn(
  conversationId: number,
  prompt: string
): Promise<AiConversationTurn> {
  // 1. 会話の存在確認（存在しない場合は404を返し、Geminiは呼ばない）
  const conversation = await findConversationById(conversationId);
  if (!conversation) {
    throw new AiV2ServiceError(404, '指定された会話が見つかりません。');
  }

  // 2. 同じ会話の最新5往復を古い順で取得
  const recentTurns = await findRecentTurns(conversationId, CONTEXT_TURNS_LIMIT);

  // 3. [user, model, ..., user] の文脈を組み立て
  const contents = buildGeminiContents(recentTurns, prompt);

  // 4. Gemini API 呼び出し（空回答・エラー時は例外となり保存しない）
  const responseText = await callGeminiWithContext(contents);

  // 5. DB に 1 往復を保存
  try {
    return await createTurn(conversationId, prompt, responseText);
  } catch (dbError) {
    console.error('[AiV2Service] DB save error:', dbError);
    throw new AiV2ServiceError(500, '回答の保存に失敗しました。再度お試しください。');
  }
}