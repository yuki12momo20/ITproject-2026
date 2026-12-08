(() => {
  const createConvForm = document.getElementById('create-conv-form');
  const convTitleInput = document.getElementById('conv-title-input');
  const createConvBtn = document.getElementById('create-conv-btn');
  const convListEl = document.getElementById('conv-list');

  const currentConvTitleEl = document.getElementById('current-conv-title');
  const statusMessageEl = document.getElementById('status-message');
  const historyContainerEl = document.getElementById('history-container');

  const askForm = document.getElementById('ask-form');
  const promptInput = document.getElementById('prompt-input');
  const askSubmitBtn = document.getElementById('ask-submit-btn');

  let conversations = [];
  let selectedConversationId = null;
  let isBusy = false;

  function setStatus(message, isInfo = false) {
    statusMessageEl.textContent = message || '';
    statusMessageEl.className = isInfo ? 'status-bar info' : 'status-bar';
  }

  function setBusy(busy) {
    isBusy = busy;
    createConvBtn.disabled = busy;
    convTitleInput.disabled = busy;
    const hasSelection = selectedConversationId !== null;
    promptInput.disabled = busy || !hasSelection;
    askSubmitBtn.disabled = busy || !hasSelection;
  }

  function renderConversationList() {
    convListEl.innerHTML = '';

    if (conversations.length === 0) {
      const li = document.createElement('li');
      li.textContent = '会話はまだありません';
      li.style.color = '#64748b';
      li.style.fontSize = '0.85rem';
      convListEl.appendChild(li);
      return;
    }

    for (const conv of conversations) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'conv-item-btn' + (conv.id === selectedConversationId ? ' active' : '');
      btn.textContent = conv.title;
      btn.addEventListener('click', () => {
        if (!isBusy) {
          selectConversation(conv.id);
        }
      });
      li.appendChild(btn);
      convListEl.appendChild(li);
    }
  }

  function createTurnElement(turn) {
    const turnDiv = document.createElement('div');
    turnDiv.className = 'turn';

    const userBubble = document.createElement('div');
    userBubble.className = 'bubble user';
    const userLabel = document.createElement('div');
    userLabel.className = 'bubble-label';
    userLabel.textContent = 'あなた';
    const userText = document.createElement('div');
    userText.textContent = turn.prompt;
    userBubble.appendChild(userLabel);
    userBubble.appendChild(userText);

    const modelBubble = document.createElement('div');
    modelBubble.className = 'bubble model';
    const modelLabel = document.createElement('div');
    modelLabel.className = 'bubble-label';
    modelLabel.textContent = 'AI';
    const modelText = document.createElement('div');
    modelText.textContent = turn.response_text;
    modelBubble.appendChild(modelLabel);
    modelBubble.appendChild(modelText);

    turnDiv.appendChild(userBubble);
    turnDiv.appendChild(modelBubble);
    return turnDiv;
  }

  function renderTurns(turns) {
    historyContainerEl.innerHTML = '';

    if (turns.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-msg';
      p.textContent = 'まだ履歴はありません。下の入力欄から最初の質問を送ってみましょう。';
      historyContainerEl.appendChild(p);
      return;
    }

    for (const turn of turns) {
      historyContainerEl.appendChild(createTurnElement(turn));
    }
    historyContainerEl.scrollTop = historyContainerEl.scrollHeight;
  }

  async function selectConversation(conversationId) {
    const target = conversations.find((c) => c.id === conversationId);
    if (!target) return;

    selectedConversationId = conversationId;
    currentConvTitleEl.textContent = target.title;
    renderConversationList();
    setStatus('履歴を読み込み中...', true);
    setBusy(true);

    try {
      const res = await fetch(`/api/ai/v2/conversations/${conversationId}/turns`);
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.error || '履歴の取得に失敗しました。');
        return;
      }
      renderTurns(data.items || []);
      setStatus('');
    } catch (err) {
      setStatus('通信エラーが発生しました。履歴を取得できませんでした。');
    } finally {
      setBusy(false);
    }
  }

  async function loadConversations(autoSelectId = null) {
    setBusy(true);
    try {
      const res = await fetch('/api/ai/v2/conversations');
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.error || '会話一覧の取得に失敗しました。');
        return;
      }

      conversations = data.items || [];
      renderConversationList();

      if (autoSelectId !== null) {
        await selectConversation(autoSelectId);
      } else if (conversations.length > 0 && selectedConversationId === null) {
        await selectConversation(conversations[0].id);
      }
    } catch (err) {
      setStatus('通信エラーが発生しました。会話一覧を取得できませんでした。');
    } finally {
      setBusy(false);
    }
  }

  // 新規会話作成
  createConvForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isBusy) return;

    const title = convTitleInput.value.trim();
    if (!title) {
      setStatus('会話名を入力してください。');
      return;
    }

    setStatus('会話を作成中...', true);
    setBusy(true);

    try {
      const res = await fetch('/api/ai/v2/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const data = await res.json();

      if (!res.ok) {
        setStatus(data.error || '会話の作成に失敗しました。');
        return;
      }

      convTitleInput.value = '';
      setStatus('');
      await loadConversations(data.item.id);
    } catch (err) {
      setStatus('通信エラーが発生しました。会話を作成できませんでした。');
    } finally {
      setBusy(false);
    }
  });

  // 質問送信
  askForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isBusy || selectedConversationId === null) return;

    const prompt = promptInput.value.trim();
    if (!prompt) {
      setStatus('質問を入力してください。');
      return;
    }

    setStatus('AIが回答を作成中です...', true);
    setBusy(true);

    try {
      const res = await fetch(`/api/ai/v2/conversations/${selectedConversationId}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();

      if (!res.ok) {
        // 失敗時は入力欄の内容を保持したままエラーを表示する
        setStatus(data.error || '回答の取得に失敗しました。');
        return;
      }

      // 成功時のみ入力欄をクリアし、画面に1往復を追加する
      promptInput.value = '';
      setStatus('');

      const emptyMsg = historyContainerEl.querySelector('.empty-msg');
      if (emptyMsg) {
        emptyMsg.remove();
      }
      historyContainerEl.appendChild(createTurnElement(data.item));
      historyContainerEl.scrollTop = historyContainerEl.scrollHeight;
    } catch (err) {
      // 通信失敗時も入力欄は保持する
      setStatus('通信エラーが発生しました。入力内容は保持されています。');
    } finally {
      setBusy(false);
    }
  });

  // 初期読み込み（再読み込み後も会話一覧を取り直して復元する）
  loadConversations();
})();