import express, { Request, Response } from 'express';
import path from 'path';
import todoRouter from './src/apps/todo/todoRouter';

const app = express();
const port: number = 3000; // ローカルで使用するポート番号

// ----------------------------------------------------
// Expressの基本設定
// ----------------------------------------------------
app.use(express.urlencoded({ extended: true })); // フォームから送信されたデータを受け取れるようにする
app.use(express.json()); // JSON形式のリクエストボディを解析できるようにする
app.use(express.static(path.join(process.cwd(), 'public'))); // CSSや画像などの静的ファイルを公開する
app.set('view engine', 'ejs'); // テンプレートエンジンにEJSを設定
app.set('views', path.join(process.cwd(), 'views')); // EJSファイルを保存するフォルダーを指定

// ----------------------------------------------------
// ルーティング
// ----------------------------------------------------
// TODO画面およびAPIルーターを登録
app.use('/todo', todoRouter);

// 「/」にアクセスされたときの処理
app.get('/', (req: Request, res: Response): void => {
    res.send('Hello World!');
});

// サーバーの起動
app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});