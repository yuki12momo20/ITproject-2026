import { pool } from '../../../../db';

export interface AiConversation {
  id: number;
  title: string;
  created_at: Date;
}

export interface AiConversationTurn {
  id: number;
  conversation_id: number;
  prompt: string;
  response_text: string;
  created_at: Date;
}

/**
 * 会話一覧を取得する（作成日時の新しい順）
 */
export async function findAllConversations(): Promise<AiConversation[]> {
  const result = await pool.query<AiConversation>(
    `SELECT id, title, created_at
     FROM ai_conversations
     ORDER BY id DESC`
  );
  return result.rows;
}

/**
 * 指定IDの会話を1件取得する
 */
export async function findConversationById(id: number): Promise<AiConversation | null> {
  const result = await pool.query<AiConversation>(
    `SELECT id, title, created_at
     FROM ai_conversations
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] ?? null;
}

/**
 * 新規会話を作成する
 */
export async function createConversation(title: string): Promise<AiConversation> {
  const result = await pool.query<AiConversation>(
    `INSERT INTO ai_conversations (title)
     VALUES ($1)
     RETURNING id, title, created_at`,
    [title]
  );
  return result.rows[0];
}

/**
 * 指定会話の履歴を取得する（最新limit件をID降順で取得し、古い順に戻して返す）
 */
export async function findRecentTurns(
  conversationId: number,
  limit: number
): Promise<AiConversationTurn[]> {
  const result = await pool.query<AiConversationTurn>(
    `SELECT id, conversation_id, prompt, response_text, created_at
     FROM ai_conversation_turns
     WHERE conversation_id = $1
     ORDER BY id DESC
     LIMIT $2`,
    [conversationId, limit]
  );
  return result.rows.reverse();
}

/**
 * 1往復の質問と回答を保存する
 */
export async function createTurn(
  conversationId: number,
  prompt: string,
  responseText: string
): Promise<AiConversationTurn> {
  const result = await pool.query<AiConversationTurn>(
    `INSERT INTO ai_conversation_turns (conversation_id, prompt, response_text)
     VALUES ($1, $2, $3)
     RETURNING id, conversation_id, prompt, response_text, created_at`,
    [conversationId, prompt, responseText]
  );
  return result.rows[0];
}