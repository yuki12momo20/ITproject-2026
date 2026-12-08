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