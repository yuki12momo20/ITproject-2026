CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  room_id VARCHAR(64) NOT NULL,
  username VARCHAR(30) NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_room_created_id
  ON chat_messages (room_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS chat_room_seats (
  seat_id VARCHAR(128) PRIMARY KEY,
  room_id VARCHAR(64) NOT NULL,
  socket_id VARCHAR(128) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_room_seats_room_expires
  ON chat_room_seats (room_id, expires_at);
  