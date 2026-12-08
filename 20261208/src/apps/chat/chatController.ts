import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { fetchRoomHistory, getChatPageViewModel, normalizeRoomId } from './chatService';

export function renderChatPage(req: Request, res: Response, next: NextFunction): void {
  try {
    const viewModel = getChatPageViewModel();
    res.render('chat/index', viewModel);
  } catch (err) {
    next(err);
  }
}

export function createGetMessagesHandler(pool: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const roomId = normalizeRoomId(req.query.roomId);
      const memberId =
        typeof req.query.memberId === 'string' ? req.query.memberId : undefined;
      const socketId =
        typeof req.query.socketId === 'string' ? req.query.socketId : undefined;

      const result = await fetchRoomHistory(pool, roomId, memberId, socketId);
      if (!result.ok) {
        res.status(result.status).json({
          ok: false,
          code: result.code,
          message: result.message,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        roomId,
        messages: result.messages,
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  };
}