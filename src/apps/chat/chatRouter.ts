import { Router } from 'express';
import { Pool } from 'pg';
import { createGetMessagesHandler, renderChatPage } from './chatController';

const chatRouter = Router();

chatRouter.get('/', renderChatPage);

export function createChatApiRouter(pool: Pool): Router {
  const apiRouter = Router();
  apiRouter.get('/messages', createGetMessagesHandler(pool));
  return apiRouter;
}

export default chatRouter;