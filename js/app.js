'use strict';

// ==================================================
// 土台（定数・状態管理・DOM要素）
// ==================================================
// 画像パス（ご自身のファイル名に合わせて調整してください）
const IMG_NORMAL = 'images/muscle_normal.png';
const IMG_HAPPY = 'images/muscle_happy.png';
const IMG_SUPER_HAPPY = 'images/muscle_super_happy.png';

// 通知が出たあと、次のサイクルを自動スタートするまでの待ち時間（秒）
// テスト時は 5 や 3 などにするとすぐ確認できます
const DELAY_SECONDS = 30;

// localStorage 保存キー
const STORAGE_KEY = 'muscleHydrationTimerState_v1';
const DRINK_COUNT_STORAGE_KEY = 'muscleHydrationDrinkCount_v1';

// 状態管理
let drinkCount = 0;                // 飲んだ回数
let currentCycleSeconds = 10 * 60; // 現在の1サイクル秒数（10分・15分・5秒テスト）
let remainingSeconds = 10 * 60;    // 残り秒数
let cycleEndTime = null;           // 現在の1サイクル終了予定時刻（ミリ秒）
let delayEndTime = null;           // 猶予時間終了予定時刻（ミリ秒）
let hasNotifiedInCycle = false;    // 現在のサイクルで通知済みか
let timerId = null;                // カウントダウン用 setInterval のID
let delayCountdownId = null;       // 猶予中の残り秒数を更新する setInterval のID
let remainingDelaySeconds = 0;     // 猶予時間の残り秒数
let resetTimerId = null;           // 画像を通常へ戻す setTimeout のID
let isRunning = false;             // タイマー稼働中か
let activeNotification = null;       // 現在表示中の通知オブジェクト

// DOM要素
const countdownTextEl = document.getElementById('countdownText');
const drinkCountEl = document.getElementById('drinkCount');
const muscleImgEl = document.getElementById('muscleImg');
const messageEl = document.getElementById('message');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const ackBtn = document.getElementById('ackBtn');
const resetCountBtn = document.getElementById('resetCountBtn');

// ==================================================
// 1. タイマー進行・猶予・時刻同期
// ==================================================
// 選択中の分数を取得（10 または 15）
function getSelectedMinutes() {
  const checked = document.querySelector('input[name="interval"]:checked');
  return checked ? Number(checked.value) : 10;
}

// 終了予定時刻から残り秒数を計算
function getRemainingSeconds(targetTime) {
  if (!targetTime) return 0;
  return Math.max(0, Math.ceil((targetTime - Date.now()) / 1000));
}

// カウントダウンのインターバルのみ停止
function stopIntervalOnly() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  cycleEndTime = null;
}

// 猶予カウントダウンタイマーを解除
function clearDelayTimer() {
  if (delayCountdownId !== null) {
    clearInterval(delayCountdownId);
    delayCountdownId = null;
  }
  delayEndTime = null;
  remainingDelaySeconds = 0;
}

// サイクル監視インターバルを開始
function startCycleInterval() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }

  timerId = setInterval(() => {
    if (!isRunning || cycleEndTime === null) return;

    remainingSeconds = getRemainingSeconds(cycleEndTime);
    updateDisplay();

    if (Date.now() >= cycleEndTime && !hasNotifiedInCycle) {
      hasNotifiedInCycle = true;
      saveTimerState();
      triggerTimerFinished();
    }
  }, 500);
}

// 猶予カウントダウンインターバルを開始（すでに動いていれば重複作成しない）
function startDelayCountdownInterval(forceRestart = false) {
  if (delayCountdownId !== null && !forceRestart) {
    return;
  }
  if (delayCountdownId !== null) {
    clearInterval(delayCountdownId);
    delayCountdownId = null;
  }

  delayCountdownId = setInterval(() => {
    if (!isRunning || delayEndTime === null) {
      clearDelayTimer();
      return;
    }

    remainingDelaySeconds = getRemainingSeconds(delayEndTime);

    if (Date.now() >= delayEndTime) {
      clearDelayTimer();
      startCycle(currentCycleSeconds);
      return;
    }

    updateDelayMessage();
  }, 500);
}

// 時間切れ時の処理（通知を出し、messageEl に残り秒数を表示しながら次のサイクルへ進む）
function triggerTimerFinished() {
  if (!isRunning) return;

  stopIntervalOnly();
  clearDelayTimer();

  delayEndTime = Date.now() + DELAY_SECONDS * 1000;
  remainingDelaySeconds = getRemainingSeconds(delayEndTime);
  updateDelayMessage();
  saveTimerState();

  if ('Notification' in window && Notification.permission === 'granted') {
    closeActiveNotification();

    const n = new Notification('水分補給の時間だよ！', {
      body: `ちょこっとお水を飲んでクリックしよう（現在 ${drinkCount} 回）`,
    });

    n.onclick = () => {
      window.focus();
      handleDrinkConfirmed();
    };

    activeNotification = n;
  }

  startDelayCountdownInterval(true);
}

// 1サイクルのカウントダウン開始（endTime基準）
function startCycle(seconds) {
  stopIntervalOnly();
  clearDelayTimer();

  currentCycleSeconds = seconds;
  cycleEndTime = Date.now() + seconds * 1000;
  hasNotifiedInCycle = false;
  remainingSeconds = getRemainingSeconds(cycleEndTime);
  messageEl.textContent = getRunningMessage(currentCycleSeconds);
  updateDisplay();
  saveTimerState();
  startCycleInterval();
}

// 画面復帰時に現在時刻（Date.now()）と終了時刻を同期
function syncTimerWithClock() {
  if (!isRunning) return;
// 猶予中のタイマーのこと
  if (delayEndTime !== null) {
    remainingDelaySeconds = getRemainingSeconds(delayEndTime);
    if (Date.now() >= delayEndTime) {
      clearDelayTimer();
      saveTimerState();
      startCycle(currentCycleSeconds);
    } else {
      updateDelayMessage();
      startDelayCountdownInterval(false);
    }
    return;
  }
// 本タイマーのこと
  if (cycleEndTime !== null) {
    remainingSeconds = getRemainingSeconds(cycleEndTime);
    updateDisplay();

    if (Date.now() >= cycleEndTime && !hasNotifiedInCycle) {
      hasNotifiedInCycle = true;
      saveTimerState();
      triggerTimerFinished();
    } else {
      startCycleInterval();
    }
  }
}

// ==================================================
// 2. 画面表示・筋肉ちゃん演出・通知
// ==================================================
// 秒数を MM:SS 形式に変換
function formatTime(sec) {
  const safeSec = Math.max(0, sec);
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// サイクル秒数に応じた稼働中メッセージを返す
function getRunningMessage(seconds) {
  const label = seconds === 15 * 60 ? '15分' : '10分';
  return `${label}タイマー稼働中（止めるまで繰り返します）。`;
}

// 画面表示を更新
function updateDisplay() {
  countdownTextEl.textContent = formatTime(remainingSeconds);
  drinkCountEl.textContent = drinkCount;
}

// 猶予中の残り秒数を messageEl に表示
function updateDelayMessage() {
  messageEl.textContent = `時間です！あと ${remainingDelaySeconds} 秒で次のタイマーが始まります。`;
}

// ボタンの有効／無効状態を現在の稼働状態に合わせる
function syncButtonStates() {
  if (startBtn) startBtn.disabled = isRunning;
  if (stopBtn) stopBtn.disabled = !isRunning;
  if (ackBtn) ackBtn.disabled = !isRunning;
}

// 筋肉ちゃんを通常状態に戻す
function resetMuscleToNormal() {
  if (resetTimerId !== null) {
    clearTimeout(resetTimerId);
    resetTimerId = null;
  }
  muscleImgEl.src = IMG_NORMAL;
  muscleImgEl.classList.remove('happy', 'super-happy');
}

// 表示中の通知を安全に閉じる
function closeActiveNotification() {
  if (!activeNotification) return;

  try {
    activeNotification.close();
  } catch (err) {
    // すでに閉じられている場合は無視
  }
  activeNotification = null;
}

// 通知許可をリクエスト（未許可なら確認）
async function ensureNotificationPermission() {
  if (!('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'granted') {
    return true;
  }
  if (Notification.permission !== 'denied') {
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  }
  return false;
}

// ゆらゆら開始／停止のヘルパー関数
function setMuscleSwaying(shouldSway) {
  if (shouldSway) {
    muscleImgEl.classList.add('is-swaying');
  } else {
    muscleImgEl.classList.remove('is-swaying');
  }
}

// 通知クリック、または画面の「お水飲んだ！」ボタンを押したときの処理
function handleDrinkConfirmed() {
  if (!isRunning) return;

  clearDelayTimer();
  closeActiveNotification();

  drinkCount += 1;
  updateDisplay();
  saveTimerState();

  const isMilestone = drinkCount % 10 === 0;
  resetMuscleToNormal();
  setMuscleSwaying(false); // 喜ぶ動きの間はゆらゆらを止める

  if (isMilestone) {
    muscleImgEl.src = IMG_SUPER_HAPPY;
    muscleImgEl.classList.add('super-happy');
    messageEl.textContent = `${drinkCount}回目達成！大喜び筋肉ちゃん！（累計 ${drinkCount}回）`;
  } else {
    muscleImgEl.src = IMG_HAPPY;
    muscleImgEl.classList.add('happy');
    messageEl.textContent = `ナイスちょこちょこ飲み！（累計 ${drinkCount}回）`;
  }

  // 10回目（isMilestone）なら 3.5秒（3500ミリ秒）、それ以外は 1.8秒（1800ミリ秒）
  const displayDuration = isMilestone ? 3500 : 1800;

  resetTimerId = setTimeout(() => {
    resetTimerId = null;
    if (!isRunning) return;
    resetMuscleToNormal();
    startCycle(currentCycleSeconds);
    setMuscleSwaying(true); // タイマー稼働中ならゆらゆら再開
  }, displayDuration);
}

// ==================================================
// 3. 保存・復元（localStorage）
// ==================================================
// 飲んだ回数を専用キーへ保存
function saveDrinkCount() {
  try {
    localStorage.setItem(DRINK_COUNT_STORAGE_KEY, String(Math.max(0, drinkCount)));
  } catch (err) {
    // 保存できない環境でも動作は継続
  }
}

// 飲んだ回数を専用キーから読み込み（数値として妥当なときのみ返す）
function loadSavedDrinkCount() {
  try {
    const raw = localStorage.getItem(DRINK_COUNT_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
  } catch (err) {
    return null;
  }
}

// 現在の状態を localStorage に保存
function saveTimerState() {
  saveDrinkCount();
  try {
    const state = {
      drinkCount,
      currentCycleSeconds,
      cycleEndTime,
      delayEndTime,
      hasNotifiedInCycle,
      isRunning,
      savedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    // 保存できない環境でもタイマー動作は継続
  }
}

// 保存された状態を読み込んで復元
function restoreTimerState() {
  const savedCount = loadSavedDrinkCount();

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      if (savedCount !== null) {
        drinkCount = savedCount;
        updateDisplay();
      }
      return false;
    }

    const state = JSON.parse(raw);
    const stateCount = Number.isFinite(Number(state.drinkCount)) ? Math.max(0, Math.floor(Number(state.drinkCount))) : 0;
    drinkCount = savedCount !== null ? Math.max(savedCount, stateCount) : stateCount;
    saveDrinkCount();

    currentCycleSeconds = Number(state.currentCycleSeconds) || getSelectedMinutes() * 60;
    isRunning = Boolean(state.isRunning);
    hasNotifiedInCycle = Boolean(state.hasNotifiedInCycle);
    cycleEndTime = typeof state.cycleEndTime === 'number' ? state.cycleEndTime : null;
    delayEndTime = typeof state.delayEndTime === 'number' ? state.delayEndTime : null;

    syncButtonStates();

    if (!isRunning) {
      remainingSeconds = currentCycleSeconds;
      setMuscleSwaying(false);
      updateDisplay();
      return true;
    }

    setMuscleSwaying(true);
    messageEl.textContent = getRunningMessage(currentCycleSeconds);
    syncTimerWithClock();
    return true;
  } catch (err) {
    if (savedCount !== null) {
      drinkCount = savedCount;
      updateDisplay();
    }
    return false;
  }
}

// ==================================================
// 4. イベント登録（ボタン・画面復帰など）
// ==================================================
// 開始ボタン
startBtn.addEventListener('click', async () => {
  await ensureNotificationPermission();

  isRunning = true;
  syncButtonStates();
  resetMuscleToNormal();
  setMuscleSwaying(true); // 稼働中なのでゆらゆら開始

  const seconds = getSelectedMinutes() * 60;
  startCycle(seconds);
});

// 止めるボタン
stopBtn.addEventListener('click', () => {
  isRunning = false;
  stopIntervalOnly();
  clearDelayTimer();
  closeActiveNotification();
  setMuscleSwaying(false); // 止めたのでゆらゆら停止
  resetMuscleToNormal();
  syncButtonStates();

  currentCycleSeconds = getSelectedMinutes() * 60;
  remainingSeconds = currentCycleSeconds;
  updateDisplay();
  saveTimerState();
  messageEl.textContent = 'タイマーを止めました。';
});

// 画面上の「お水飲んだ！」ボタン
ackBtn.addEventListener('click', () => {
  handleDrinkConfirmed();
});

// 飲んだ回数リセットボタン
if (resetCountBtn) {
  resetCountBtn.addEventListener('click', () => {
    drinkCount = 0;
    updateDisplay();
    saveDrinkCount();
    saveTimerState();
    messageEl.textContent = '飲んだ回数を 0 回にリセットしました。';
  });
}

// ラジオボタン変更時に、停止中なら表示の残り時間も合わせる
document.querySelectorAll('input[name="interval"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    if (!isRunning) {
      currentCycleSeconds = getSelectedMinutes() * 60;
      remainingSeconds = currentCycleSeconds;
      updateDisplay();
      saveTimerState();
    }
  });
});

// 別タブや別アプリから画面へ戻ったときに再同期
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    syncTimerWithClock();
  }
});

// 初期表示と保存状態の復元
updateDisplay();
syncButtonStates();
restoreTimerState();