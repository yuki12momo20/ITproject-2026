(() => {
  const DEFAULT_ROOM_ID = document.body?.dataset?.roomId || 'default';
  const SYNC_INTERVAL_MS = 2500;

  const renderedIds = new Set();
  const messagesById = new Map();

  let currentRoomId = DEFAULT_ROOM_ID;
  let currentMemberId = null;
  let isJoined = false;
  let isFull = false;
  let syncTimer = null;

  const messagesEl = document.getElementById('messages');
  const formEl = document.getElementById('chatForm');
  const usernameEl = document.getElementById('usernameInput');
  const commentEl = document.getElementById('commentInput');
  const submitBtnEl = formEl ? formEl.querySelector('button[type="submit"]') : null;
  const statusEl = document.getElementById('statusText');
  const errorEl = document.getElementById('errorText');

  function setStatus(text) {
    if (statusEl) {
      statusEl.textContent = text;
    }
  }

  function setError(text) {
    if (errorEl) {
      errorEl.textContent = text || '';
    }
  }

  function setFormEnabled(enabled) {
    if (usernameEl) usernameEl.disabled = !enabled;
    if (commentEl) commentEl.disabled = !enabled;
    if (submitBtnEl) submitBtnEl.disabled = !enabled;
  }

  function stopSyncTimer() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
  }

  function createMessageElement(msg) {
    const item = document.createElement('li');
    item.dataset.messageId = String(msg.id);

    const author = document.createElement('strong');
    author.textContent = String(msg.username ?? '');

    const body = document.createElement('span');
    body.textContent = ` : ${String(msg.comment ?? '')}`;

    item.append(author, body);
    return item;
  }

  function sortMessages(a, b) {
    const timeA = Date.parse(a.createdAt || '') || 0;
    const timeB = Date.parse(b.createdAt || '') || 0;
    if (timeA !== timeB) return timeA - timeB;
    return Number(a.id) - Number(b.id);
  }

  function syncAndRenderMessages(incomingList) {
    if (!Array.isArray(incomingList)) return;

    for (const msg of incomingList) {
      if (!msg || typeof msg.id === 'undefined' || msg.id === null) continue;
      messagesById.set(String(msg.id), msg);
    }

    const sorted = Array.from(messagesById.values()).sort(sortMessages);
    if (!messagesEl) return;

    renderedIds.clear();
    messagesEl.replaceChildren();

    for (const msg of sorted) {
      const key = String(msg.id);
      if (renderedIds.has(key)) continue;
      renderedIds.add(key);
      messagesEl.appendChild(createMessageElement(msg));
    }
  }

  function appendMessageSafe(msg) {
    if (!msg || typeof msg.id === 'undefined' || msg.id === null) return;
    syncAndRenderMessages([msg]);
  }

  if (typeof io !== 'function') {
    setStatus('接続準備エラー');
    setError('Socket.IO クライアントが読み込まれていません。');
    setFormEnabled(false);
    return;
  }

  const socket = io({
    transports: ['websocket'],
  });

  async function fetchHistory(roomId) {
    const params = new URLSearchParams({
      roomId,
      memberId: currentMemberId || '',
      socketId: socket.id || '',
    });
    const res = await fetch(`/api/chat/messages?${params.toString()}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error(`履歴の取得に失敗しました（${res.status}）`);
    }
    const data = await res.json();
    if (Array.isArray(data.messages)) {
      syncAndRenderMessages(data.messages);
    }
  }

  function startSyncTimer() {
    stopSyncTimer();
    syncTimer = setInterval(async () => {
      if (!isJoined || isFull || !socket.connected) return;
      try {
        await fetchHistory(currentRoomId);
      } catch {
        // 定期同期の一時的な失敗は次回再試行で補完
      }
    }, SYNC_INTERVAL_MS);
  }

  function joinAndLoadHistory() {
    stopSyncTimer();
    setError('');
    setStatus('ルームへ入室中...');
    setFormEnabled(false);

    const preferredName = usernameEl ? usernameEl.value.trim() : '';

    socket.emit(
      'chat:join',
      { roomId: currentRoomId, username: preferredName || undefined },
      async (ack) => {
        if (!ack || !ack.ok) {
          isJoined = false;
          currentMemberId = null;
          setFormEnabled(false);

          if (ack && ack.code === 'FULL') {
            isFull = true;
            setStatus('満席（最大5名）');
            setError(ack.message || '現在満席のため入室・閲覧・投稿ができません。');
            if (messagesEl) {
              messagesEl.replaceChildren();
            }
            return;
          }

          setStatus('入室できませんでした');
          setError((ack && ack.message) || 'ルームへの入室に失敗しました。');
          return;
        }

        isFull = false;
        isJoined = true;
        currentRoomId = ack.roomId || DEFAULT_ROOM_ID;
        currentMemberId = ack.memberId || null;
        setStatus(`接続中（ルーム: ${currentRoomId}）`);
        setFormEnabled(true);

        try {
          await fetchHistory(currentRoomId);
          startSyncTimer();
        } catch (err) {
          setError(err instanceof Error ? err.message : '履歴の取得に失敗しました。');
        }
      }
    );
  }

  function bindSocketEventsOnce() {
    socket.off('connect');
    socket.off('disconnect');
    socket.off('connect_error');
    socket.off('chat:message:new');

    socket.on('connect', () => {
      joinAndLoadHistory();
    });

    socket.on('disconnect', () => {
      isJoined = false;
      stopSyncTimer();
      setFormEnabled(false);
      if (!isFull) {
        setStatus('切断されました（再接続中）');
        setError('通信が切断されました。再接続を待機しています。');
      }
    });

    socket.on('connect_error', () => {
      isJoined = false;
      stopSyncTimer();
      setFormEnabled(false);
      setStatus('接続エラー');
      setError('WebSocket 接続に失敗しました。');
    });

    socket.on('chat:message:new', (payload) => {
      if (!isJoined || isFull) return;
      const msg = payload && payload.message ? payload.message : payload;
      appendMessageSafe(msg);
    });
  }

  bindSocketEventsOnce();

  if (formEl) {
    formEl.addEventListener('submit', (event) => {
      event.preventDefault();
      setError('');

      if (!isJoined || isFull || !socket.connected) {
        setError('現在メッセージを送信できない状態です。');
        return;
      }

      const username = usernameEl ? usernameEl.value : '';
      const comment = commentEl ? commentEl.value : '';

      if (!username.trim() || !comment.trim()) {
        setError('ユーザー名とコメントを入力してください。');
        return;
      }

      if (submitBtnEl) submitBtnEl.disabled = true;

      socket.emit(
        'chat:message:send',
        {
          roomId: currentRoomId,
          memberId: currentMemberId,
          username,
          comment,
        },
        (ack) => {
          if (submitBtnEl && isJoined && !isFull) {
            submitBtnEl.disabled = false;
          }

          if (!ack || !ack.ok) {
            setError((ack && ack.message) || 'メッセージの送信に失敗しました。');
            return;
          }

          if (ack.message) {
            appendMessageSafe(ack.message);
          }
          if (usernameEl) {
            usernameEl.value = '';
          }
          if (commentEl) {
            commentEl.value = '';
            commentEl.focus();
          }
        }
      );
    });
  }
})();