import { Router } from 'express';
import { renderAiPage, handleAskQuestion } from './aiController';

const aiRouter = Router();

aiRouter.get('/', renderAiPage);
aiRouter.post('/ask', handleAskQuestion);

export default aiRouter;