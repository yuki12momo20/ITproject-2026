import { NextFunction, Request, Response, Router } from 'express';
import {
  getConversations,
  getConversationTurns,
  postConversation,
  postConversationTurn,
  renderAiV2Page,
} from './aiV2Controller';

/**
 * 公開停止制御ミドルウェア（DES-V2-05）
 */
function checkAiV2Enabled(req: Request, res: Response, next: NextFunction): void {
  if (process.env.AI_V2_ENABLED !== 'true') {
    res.status(503).json({ error: '現在AI V2機能は停止中です。' });
    return;
  }
  next();
}

// 画面用ルーター（/ai/v2）
export const aiV2PageRouter = Router();
aiV2PageRouter.get('/', checkAiV2Enabled, renderAiV2Page);

// API用ルーター（/api/ai/v2）
export const aiV2ApiRouter = Router();
aiV2ApiRouter.use(checkAiV2Enabled);
aiV2ApiRouter.get('/conversations', getConversations);
aiV2ApiRouter.post('/conversations', postConversation);
aiV2ApiRouter.get('/conversations/:id/turns', getConversationTurns);
aiV2ApiRouter.post('/conversations/:id/turns', postConversationTurn);