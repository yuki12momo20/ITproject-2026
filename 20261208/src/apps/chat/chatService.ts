import crypto from 'node:crypto';
import { Pool } from 'pg';
import { Server, Socket } from 'socket.io';
import {
  acquireRoomSeat,
  ChatMessageRecord,
  getLatestChatMessagesAsc,
  hasActiveRoomSeat,
  insertChatMessage,
  refreshRoomSeat,
  releaseRoomSeat,
} from './chatModel';

const DEFAULT_ROOM_ID = 'default';
const HEARTBEAT_INTERVAL_MS = 30_000;

export interface ValidatedChatInput {
  ok: true;
  username: string;
  comment: string;
}

export interface InvalidChatInput {
  ok: false;
  message: string;
}

export function getChatPageViewModel() {
  return {
    pageTitle: 'リアルタイムチャット',
    heading: 'リアルタイムチャット',
    defaultRoomId: DEFAULT_ROOM_ID,
  };
}

export function normalizeRoomId(roomId: unknown): string {
  if (typeof roomId !== 'string') return DEFAULT_ROOM_ID;
  const trimmed = roomId.trim();
  if (!trimmed || trimmed.length > 64) return DEFAULT_ROOM_ID;
  return trimmed;
}

export function validateChatInput(
  username: unknown,
  comment: unknown
): ValidatedChatInput | InvalidChatInput {
  if (typeof username !== 'string' || typeof comment !== 'string') {
    return { ok: false, message: '入力形式が正しくありません。' };
  }
  const cleanName = username.trim();
  const cleanComment = comment.trim();
  if (!cleanName || !cleanComment) {
    return { ok: false, message: 'ユーザー名とコメントを入力してください。' };
  }
  if (cleanName.length > 30) {
    return { ok: false, message: 'ユーザー名は30文字以内で入力してください。' };
  }
  if (cleanComment.length > 500) {
    return { ok: false, message: 'コメントは500文字以内で入力してください。' };
  }
  return { ok: true, username: cleanName, comment: cleanComment };
}

export async function fetchRoomHistory(
  pool: Pool,
  roomId: string,
  memberId?: string,
  socketId?: string
): Promise<
  | { ok: true; messages: ChatMessageRecord[] }
  | { ok: false; status: number; code: string; message: string }
> {
  try {
    const allowed = await hasActiveRoomSeat(pool, roomId, memberId, socketId);
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        message: 'ルームに参加していないため履歴を取得できません。',
      };
    }
    const messages = await getLatestChatMessagesAsc(pool, roomId, 20);
    return { ok: true, messages };
  } catch (err) {
    console.error('[chat] fetchRoomHistory error:', err);
    return {
      ok: false,
      status: 503,
      code: 'DB_ERROR',
      message: 'チャット履歴の取得に失敗しました。',
    };
  }
}

export function registerChatSocketHandlers(io: Server, pool: Pool): void {
  io.on('connection', (socket: Socket) => {
    console.log('[chat] socket connected:', socket.id);

    let activeRoomId: string | null = null;
    let activeSeatId: string | null = null;
    let heartbeatTimer: NodeJS.Timeout | null = null;

    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const cleanupSeat = async (roomId: string, seatId?: string) => {
      clearHeartbeat();
      try {
        await releaseRoomSeat(pool, roomId, seatId, socket.id);
      } catch (err) {
        console.error('[chat] releaseRoomSeat error:', err);
      }
    };

    socket.on('chat:join', async (payload, ack) => {
      const respond = (body: Record<string, unknown>) => {
        if (typeof ack === 'function') ack(body);
      };

      try {
        const roomId = normalizeRoomId(payload?.roomId);
        const seatId = crypto.randomUUID();

        if (activeRoomId && activeSeatId) {
          await cleanupSeat(activeRoomId, activeSeatId);
          socket.leave(activeRoomId);
          activeRoomId = null;
          activeSeatId = null;
        }

        const acquired = await acquireRoomSeat(pool, roomId, seatId, socket.id);
        if (!acquired.ok) {
          respond({
            ok: false,
            code: acquired.code,
            message: acquired.message,
          });
          return;
        }

        await socket.join(roomId);
        activeRoomId = roomId;
        activeSeatId = seatId;

        clearHeartbeat();
        heartbeatTimer = setInterval(async () => {
          if (!activeRoomId || !activeSeatId) return;
          try {
            const alive = await refreshRoomSeat(pool, activeRoomId, activeSeatId, socket.id);
            if (!alive) {
              clearHeartbeat();
            }
          } catch (err) {
            console.error('[chat] refreshRoomSeat error:', err);
          }
        }, HEARTBEAT_INTERVAL_MS);

        respond({
          ok: true,
          roomId,
          memberId: seatId,
          seatExpiresAt: acquired.expiresAt,
        });
      } catch (err) {
        console.error('[chat] chat:join error:', err);
        respond({
          ok: false,
          code: 'UNAVAILABLE',
          message: '入室状態を確認できないため参加できません。',
        });
      }
    });

    socket.on('chat:leave', async (payload, ack) => {
      const respond = (body: Record<string, unknown>) => {
        if (typeof ack === 'function') ack(body);
      };

      try {
        const roomId = normalizeRoomId(payload?.roomId ?? activeRoomId);
        const seatId =
          typeof payload?.memberId === 'string' ? payload.memberId : activeSeatId ?? undefined;

        await cleanupSeat(roomId, seatId);
        socket.leave(roomId);
        if (activeRoomId === roomId) {
          activeRoomId = null;
          activeSeatId = null;
        }
        respond({ ok: true });
      } catch (err) {
        console.error('[chat] chat:leave error:', err);
        respond({ ok: false, message: '退出処理に失敗しました。' });
      }
    });

    socket.on('chat:message:send', async (payload, ack) => {
      const respond = (body: Record<string, unknown>) => {
        if (typeof ack === 'function') ack(body);
      };

      try {
        const roomId = normalizeRoomId(payload?.roomId ?? activeRoomId);
        const memberId =
          typeof payload?.memberId === 'string' ? payload.memberId : activeSeatId ?? undefined;

        const allowed = await hasActiveRoomSeat(pool, roomId, memberId, socket.id);
        if (!allowed) {
          respond({
            ok: false,
            code: 'NOT_MEMBER',
            message: '参加資格が確認できないため送信できません。再入室してください。',
          });
          return;
        }

        const validated = validateChatInput(payload?.username, payload?.comment);
        if (!validated.ok) {
          respond({
            ok: false,
            code: 'VALIDATION_ERROR',
            message: validated.message,
          });
          return;
        }

        const saved = await insertChatMessage(
          pool,
          roomId,
          validated.username,
          validated.comment
        );

        io.to(roomId).emit('chat:message:new', { message: saved });
        respond({ ok: true, message: saved });
      } catch (err) {
        console.error('[chat] chat:message:send error:', err);
        respond({
          ok: false,
          code: 'DB_ERROR',
          message: 'メッセージの保存に失敗しました。',
        });
      }
    });

    socket.on('disconnect', async (reason) => {
      console.log('[chat] socket disconnected:', socket.id, reason);
      if (activeRoomId) {
        await cleanupSeat(activeRoomId, activeSeatId ?? undefined);
        activeRoomId = null;
        activeSeatId = null;
      }
    });
  });
}