import { Pool } from 'pg';

export interface ChatMessageRecord {
  id: number;
  roomId: string;
  username: string;
  comment: string;
  createdAt: string;
}

const MAX_ROOM_MEMBERS = 5;
const SEAT_TTL_SECONDS = 75;

function mapMessageRow(row: Record<string, unknown>): ChatMessageRecord {
  return {
    id: Number(row.id),
    roomId: String(row.room_id),
    username: String(row.username),
    comment: String(row.comment),
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export async function insertChatMessage(
  pool: Pool,
  roomId: string,
  username: string,
  comment: string
): Promise<ChatMessageRecord> {
  const result = await pool.query(
    `INSERT INTO chat_messages (room_id, username, comment)
     VALUES ($1, $2, $3)
     RETURNING id, room_id, username, comment, created_at`,
    [roomId, username, comment]
  );
  return mapMessageRow(result.rows[0]);
}

export async function getLatestChatMessagesAsc(
  pool: Pool,
  roomId: string,
  limit = 20
): Promise<ChatMessageRecord[]> {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 20);
  const result = await pool.query(
    `SELECT id, room_id, username, comment, created_at
     FROM (
       SELECT id, room_id, username, comment, created_at
       FROM chat_messages
       WHERE room_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2
     ) latest
     ORDER BY created_at ASC, id ASC`,
    [roomId, safeLimit]
  );
  return result.rows.map(mapMessageRow);
}

export async function acquireRoomSeat(
  pool: Pool,
  roomId: string,
  seatId: string,
  socketId: string
): Promise<{ ok: true; expiresAt: string } | { ok: false; code: 'FULL'; message: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`chat_room:${roomId}`]);
    await client.query(`DELETE FROM chat_room_seats WHERE room_id = $1 AND expires_at <= NOW()`, [
      roomId,
    ]);

    const countResult = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM chat_room_seats
       WHERE room_id = $1 AND expires_at > NOW()`,
      [roomId]
    );
    const activeCount = Number(countResult.rows[0]?.count || 0);

    if (activeCount >= MAX_ROOM_MEMBERS) {
      await client.query('COMMIT');
      return {
        ok: false,
        code: 'FULL',
        message: 'このルームは満席（最大5名）です。空きが出るまでお待ちください。',
      };
    }

    const insertResult = await client.query<{ expires_at: Date | string }>(
      `INSERT INTO chat_room_seats (seat_id, room_id, socket_id, expires_at)
       VALUES ($1, $2, $3, NOW() + ($4 || ' seconds')::interval)
       RETURNING expires_at`,
      [seatId, roomId, socketId, SEAT_TTL_SECONDS]
    );

    await client.query('COMMIT');
    return {
      ok: true,
      expiresAt: new Date(String(insertResult.rows[0].expires_at)).toISOString(),
    };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ロールバック失敗時は元のエラーを優先
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function refreshRoomSeat(
  pool: Pool,
  roomId: string,
  seatId: string,
  socketId: string
): Promise<boolean> {
  const result = await pool.query(
    `UPDATE chat_room_seats
     SET expires_at = NOW() + ($1 || ' seconds')::interval
     WHERE seat_id = $2 AND room_id = $3 AND socket_id = $4 AND expires_at > NOW()
     RETURNING seat_id`,
    [SEAT_TTL_SECONDS, seatId, roomId, socketId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function releaseRoomSeat(
  pool: Pool,
  roomId: string,
  seatId?: string,
  socketId?: string
): Promise<void> {
  if (seatId && socketId) {
    await pool.query(
      `DELETE FROM chat_room_seats WHERE room_id = $1 AND seat_id = $2 AND socket_id = $3`,
      [roomId, seatId, socketId]
    );
    return;
  }
  if (socketId) {
    await pool.query(`DELETE FROM chat_room_seats WHERE room_id = $1 AND socket_id = $2`, [
      roomId,
      socketId,
    ]);
  }
}

export async function hasActiveRoomSeat(
  pool: Pool,
  roomId: string,
  seatId?: string,
  socketId?: string
): Promise<boolean> {
  if (!seatId && !socketId) return false;
  const result = await pool.query<{ exists_flag: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM chat_room_seats
       WHERE room_id = $1
         AND expires_at > NOW()
         AND ($2::text IS NULL OR seat_id = $2)
         AND ($3::text IS NULL OR socket_id = $3)
     ) AS exists_flag`,
    [roomId, seatId ?? null, socketId ?? null]
  );
  return Boolean(result.rows[0]?.exists_flag);
}