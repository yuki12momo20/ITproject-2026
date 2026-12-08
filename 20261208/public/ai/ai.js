document.addEventListener('DOMContentLoaded', () => {
  const MAX_LENGTH = 1000;

  const form = document.getElementById('ai-question-form');
  const input = document.getElementById('ai-question-input');
  const charCount = document.getElementById('ai-char-count');
  const submitBtn = document.getElementById('ai-submit-btn');
  const loadingBox = document.getElementById('ai-loading');
  const errorBox = document.getElementById('ai-error-box');
  const answerBox = document.getElementById('ai-answer-box');
  const answerText = document.getElementById('ai-answer-text');

  if (!form || !input || !charCount || !submitBtn || !loadingBox || !errorBox || !answerBox || !answerText) {
    return;
  }

  /**
   * エラーメッセージを表示する
   * @param {string} message
   */
  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove('hidden');
  }

  /**
   * 結果・エラー表示をリセットする
   */
  function resetMessages() {
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
    answerText.textContent = '';
    answerBox.classList.add('hidden');
  }

  /**
   * 送信中UI状態の切り替え
   * @param {boolean} isLoading
   */
  function setLoadingState(isLoading) {
    input.disabled = isLoading;
    submitBtn.disabled = isLoading;
    if (isLoading) {
      loadingBox.classList.remove('hidden');
    } else {
      loadingBox.classList.add('hidden');
    }
  }

  // 入力文字数カウンターのリアルタイム更新
  input.addEventListener('input', () => {
    const trimmedLen = input.value.trim().length;
    charCount.textContent = `現在: ${trimmedLen} / ${MAX_LENGTH} 文字`;
    if (trimmedLen > MAX_LENGTH) {
      charCount.classList.add('over');
    } else {
      charCount.classList.remove('over');
    }
  });

  // フォーム送信イベント
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    resetMessages();

    const trimmedQuestion = input.value.trim();

    // クライアント側バリデーション
    if (trimmedQuestion.length === 0 || trimmedQuestion.length > MAX_LENGTH) {
      showError(`質問は1〜${MAX_LENGTH}文字以内で入力してください。`);
      return;
    }

    setLoadingState(true);

    try {
      const response = await fetch('/ai/ask', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question: trimmedQuestion }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const errorMessage =
          result?.error?.message || '回答の取得中にエラーが発生しました。';
        showError(errorMessage);
        return;
      }

      // XSS対策のため textContent を使用して安全に描画
      answerText.textContent = result.data.answer;
      answerBox.classList.remove('hidden');
    } catch (error) {
      console.error('Fetch error:', error);
      showError('サーバーとの通信に失敗しました。ネットワーク状況をご確認ください。');
    } finally {
      setLoadingState(false);
    }
  });
});