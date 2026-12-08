# AI質問アプリ V2 設計書

## 1. 設計項目一覧

### DES-V2-01（対応: REQ-V2-01・REQ-V2-02・REQ-V2-05）：画面・フロントエンド設計
- **画面URL**: `/ai/v2/`（テンプレート: `views/ai/v2/index.ejs`、クライアントJS: `public/ai/v2/ai.js`）
- **画面要素**: 会話一覧エリア、新規会話作成欄（`title` 入力＋作成ボタン）、履歴表示エリア、質問入力欄（`prompt` 入力＋送信ボタン）を配置する。
- **再読み込み時の復元**: 初期表示および再読み込み後は `GET /api/ai/v2/conversations` で会話一覧を取り直し、選択した会話の `GET /api/ai/v2/conversations/:id/turns` を呼び出して履歴を描画する。
- **通信中の重複抑止と復帰**: 通信中は作成ボタン・送信ボタンを無効化（`disabled`）して重複送信を抑止し、処理完了後（成功・失敗問わず）に操作状態を復帰させる。
- **XSS対策とエラー時の入力保持**: ユーザー入力およびAI応答の文字列描画には `innerHTML` を使わず `textContent` を用いる。送信失敗時は入力欄の内容をクリアせず保持する。

### DES-V2-02（対応: REQ-V2-01・REQ-V2-02・REQ-V2-05）：API 設計
V2 の画面入口は `/ai/v2/`、API の入口は `/api/ai/v2/conversations` とする。

| メソッド | URL | 入力 | 正常応答 | 異常応答 |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/ai/v2/` | なし | `200`（HTML画面） | 公開停止時 `503` |
| `GET` | `/api/ai/v2/conversations` | なし | `200` `{ "items": [...] }` | 公開停止時 `503` |
| `POST` | `/api/ai/v2/conversations` | `{ "title": "会話名" }` | `201` `{ "item": {...} }` | 不正入力 `400` / 停止時 `503` |
| `GET` | `/api/ai/v2/conversations/:id/turns` | パス `:id` | `200` `{ "items": [...] }`（0件時は `items: []`） | 不正ID `400` / 未存在 `404` / 停止時 `503` |
| `POST` | `/api/ai/v2/conversations/:id/turns` | パス `:id`、`{ "prompt": "質問文" }` | `201` `{ "item": {...} }`（保存後） | 不正ID・本文 `400` / 未存在 `404` / 停止時 `503` / API・DB失敗 `500`〜`504` |

- **バリデーション順序**: ID形式・入力本文・会話の存在確認を先に行い、不正なID・本文は `400`、存在しない会話は `404` を返して **Gemini API は呼び出さない**。

### DES-V2-03（対応: REQ-V2-02〜REQ-V2-05）：データベース設計
V1 と分離した V2 専用テーブルを `sql/ai/040_create_ai_conversations.sql`（ファイル番号は既存 `sql/` と合わせて要確認）に定義する。

1. **会話テーブル（`ai_conversations`）**
   - `id`: `SERIAL PRIMARY KEY`
   - `title`: `VARCHAR(100) NOT NULL`
   - `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
2. **会話往復テーブル（`ai_conversation_turns`）**
   - `id`: `SERIAL PRIMARY KEY`（往復IDはDBで自動採番）
   - `conversation_id`: `INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE`（外部キー）
   - `prompt`: `TEXT NOT NULL`（ユーザーの質問）
   - `response_text`: `TEXT NOT NULL`（AIの回答）
   - `created_at`: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
- **取得・並び順仕様**:
  - パラメータ化したSQL（`$1`）で `conversation_id` を絞り込み、`ORDER BY id DESC LIMIT 20`（表示用最新20往復）または `ORDER BY id DESC LIMIT 5`（Gemini文脈用最新5往復）で取得したのち、アプリケーション側で配列を逆順にして **古い順（昇順）** に戻す。

### DES-V2-04（対応: REQ-V2-03〜REQ-V2-05）：文脈組み立て・Gemini呼び出し・保存設計
質問送信（`POST /api/ai/v2/conversations/:id/turns`）は以下の順序で処理する。

1. **入力検証と会話の存在確認**: `:id`（正の整数）および `prompt`（1〜1,000文字）を検証し、`ai_conversations` に該当IDが存在することを確認する。
2. **同じ会話の履歴取得**: `ai_conversation_turns` から該当 `conversation_id` の保存済み最新5往復を取得し、古い順に並べ直す。
3. **文脈（`contents`）組み立て**:
   - 過去の各往復を `{ role: "user", parts: [{ text: turn.prompt }] }` → `{ role: "model", parts: [{ text: turn.response_text }] }` の順に展開する。
   - 末尾に今回の質問 `{ role: "user", parts: [{ text: prompt }] }` を追加する（新規会話の初回送信時は `user` 1件のみ）。
4. **Gemini API 呼び出し**: 既存の `GEMINI_API_KEY`・`GEMINI_MODEL` 設定を用いて Gemini REST API を呼び出す。
5. **1往復の保存と応答**:
   - Gemini の回答が空または失敗した場合は **保存しない**。
   - 空でない回答が得られた場合のみ `ai_conversation_turns` に1往復を `INSERT` する。保存失敗時は `201` を返さず既存の例外処理で固定のエラー案内に変換する。
   - 保存完了後に `201` と `{ "item": 保存した往復 }` を返す。

### DES-V2-05（対応: REQ-V2-06）：V1分離・既存接続流用・公開停止制御
- **ファイル配置（V1のファイル構成に準拠）**:
  - `src/apps/ai/v2/aiV2Router.ts`（画面ルート `/ai/v2` と API ルート `/api/ai/v2` の定義・停止制御）
  - `src/apps/ai/v2/aiV2Controller.ts`（入力検証・ステータスコード制御）
  - `src/apps/ai/v2/aiV2Service.ts`（履歴取得・`contents` 組み立て・Gemini呼び出し・保存）
  - `src/apps/ai/v2/aiV2Model.ts`（`db.ts` の `pool` を用いたSQL実行）
  - `views/ai/v2/index.ejs`、`public/ai/v2/ai.js`、`sql/ai/040_create_ai_conversations.sql`
  - 追記先: `index.ts`（V1の `app.use('/ai', aiRouter)` と `GET /` は変更せず V2 ルートを追加。`/todo` の接続状態は要確認）
- **公開停止制御**: V2 の全 API（`/api/ai/v2/*`）に停止制御ミドルウェアを適用し、環境変数（例: `AI_V2_ENABLED=false` または未有効時）で停止状態の場合は `503 Service Unavailable` を返す。