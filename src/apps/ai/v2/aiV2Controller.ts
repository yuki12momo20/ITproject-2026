import { Request, Response } from 'express';
import {
  createConversation,
  findAllConversations,
  findConversationById,
  findRecentTurns,
} from './aiV2Model';
import { AiV2ServiceError, generateAndSaveTurn } from './aiV2Service';

const MAX_TITLE_LENGTH = 100;
const MAX_PROMPT_LENGTH = 1000;
const DISPLAY_TURNS_LIMIT = 20;

/**
 * パスパラメータ :id を正の整数として検証する
 */
function parsePositiveInt(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const num = Number(value);
  return Number.isSafeInteger(num) ? num : null;
}

/**
 * GET /ai/v2/
 * V2 画面の表示
 */
export function renderAiV2Page(req: Request, res: Response): void {
  res.render('ai/v2/index');
}

/**
 * GET /api/ai/v2/conversations
 * 会話一覧の取得
 */
export async function getConversations(req: Request, res: Response): Promise<void> {
  try {
    const items = await findAllConversations();
    res.status(200).json({ items });
  } catch (error) {
    console.error('[AiV2Controller] getConversations error:', error);
    res.status(500).json({ error: '会話一覧の取得に失敗しました。' });
  }
}

/**
 * POST /api/ai/v2/conversations
 * 新規会話の作成
 */
export async function postConversation(req: Request, res: Response): Promise<void> {
  const rawTitle = req.body?.title;
  if (typeof rawTitle !== 'string') {
    res.status(400).json({ error: '会話名は1〜100文字以内で入力してください。' });
    return;
  }

  const title = rawTitle.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    res.status(400).json({ error: '会話名は1〜100文字以内で入力してください。' });
    return;
  }

  try {
    const item = await createConversation(title);
    res.status(201).json({ item });
  } catch (error) {
    console.error('[AiV2Controller] postConversation error:', error);
    res.status(500).json({ error: '会話の作成に失敗しました。' });
  }
}

/**
 * GET /api/ai/v2/conversations/:id/turns
 * 指定会話の最新20往復を古い順で取得
 */
export async function getConversationTurns(req: Request, res: Response): Promise<void> {
  const conversationId = parsePositiveInt(req.params.id);
  if (conversationId === null) {
    res.status(400).json({ error: '不正な会話IDです。' });
    return;
  }

  try {
    const conversation = await findConversationById(conversationId);
    if (!conversation) {
      res.status(404).json({ error: '指定された会話が見つかりません。' });
      return;
    }

    const items = await findRecentTurns(conversationId, DISPLAY_TURNS_LIMIT);
    res.status(200).json({ items });
  } catch (error) {
    console.error('[AiV2Controller] getConversationTurns error:', error);
    res.status(500).json({ error: '会話履歴の取得に失敗しました。' });
  }
}

/**
 * POST /api/ai/v2/conversations/:id/turns
 * 質問の検証・文脈付きGemini呼び出し・1往復保存
 */
export async function postConversationTurn(req: Request, res: Response): Promise<void> {
  const conversationId = parsePositiveInt(req.params.id);
  if (conversationId === null) {
    res.status(400).json({ error: '不正な会話IDです。' });
    return;
  }

  const rawPrompt = req.body?.prompt;
  if (typeof rawPrompt !== 'string') {
    res.status(400).json({ error: '質問文は1〜1,000文字以内で入力してください。' });
    return;
  }

  const prompt = rawPrompt.trim();
  if (prompt.length === 0 || prompt.length > MAX_PROMPT_LENGTH) {
    res.status(400).json({ error: '質問文は1〜1,000文字以内で入力してください。' });
    return;
  }

  try {
    const item = await generateAndSaveTurn(conversationId, prompt);
    res.status(201).json({ item });
  } catch (error) {
    if (error instanceof AiV2ServiceError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    console.error('[AiV2Controller] postConversationTurn error:', error);
    res.status(500).json({ error: '質問の処理中に予期しないエラーが発生しました。' });
  }
}