import 'dotenv/config';
import http from 'node:http';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { Server } from 'socket.io';
//import { pool } from './db';
// import aiRouter from './src/apps/ai/aiRouter';
// import { aiV2ApiRouter, aiV2PageRouter } from './src/apps/ai/v2/aiV2Router';
// import chatRouter, { createChatApiRouter } from './src/apps/chat/chatRouter';
// import { registerChatSocketHandlers } from './src/apps/chat/chatService';

const app = express();
const port: number = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(process.cwd(), 'public')));
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

// app.use('/ai', aiRouter);
// app.use('/ai/v2', aiV2PageRouter);
// app.use('/api/ai/v2', aiV2ApiRouter);
// app.use('/chat', chatRouter);
// app.use('/api/chat', createChatApiRouter(pool));

app.get('/', (req: Request, res: Response): void => {
  res.send('Hello World! 1208');
});

app.use((req: Request, res: Response): void => {
  res.status(404).send('Not Found');
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction): void => {
  console.error('[error]', err);
  if (res.headersSent) return;
  res.status(500).json({ message: 'サーバーエラーが発生しました。' });
});

const server = http.createServer(app);
// const io = new Server(server, {
//   transports: ['websocket'],
// });

//registerChatSocketHandlers(io, pool);

if (process.env.VERCEL !== '1') {
  server.listen(port, () => {
    console.log(`Server started: http://localhost:${port}`);
  });
}

//export { app, server, io, pool };
//export { app, server};

export default app;