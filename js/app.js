'use strict';

// 画像パス（ご自身のファイル名に合わせて調整してください）
const IMG_NORMAL = 'images/muscle_normal.png';
const IMG_HAPPY = 'images/muscle_happy.png';
const IMG_SUPER_HAPPY = 'images/muscle_super_happy.png';

// 通知が出たあと、次のサイクルを自動スタートするまでの待ち時間（秒）
// テスト時は 5 や 3 などにするとすぐ確認できます
const DELAY_SECONDS = 30;

// 状態管理
let drinkCount = 0;                // 飲んだ回数
let currentCycleSeconds = 10 * 60; // 現在の1サイクル秒数（10分・15分・5秒テスト）
let remainingSeconds = 10 * 60;    // 残り秒数
let cycleEndTime = null;           // 現在の1サイクル終了予定時刻（ミリ秒）
let delayEndTime = null;           // 猶予時間終了予定時刻（ミリ秒）
let hasNotifiedInCycle = false;    // 現在のサイクルで通知済みか
let timerId = null;                // カウントダウン用 setInterval のID
let delayCountdownId = null;       // 猶予中の残り秒数を1秒ごとに更新するID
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
const test5sBtn = document.getElementById('test5sBtn');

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

// 秒数を MM:SS 形式に変換
function formatTime(sec) {
  const safeSec = Math.max(0, sec);
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// 画面表示を更新
function updateDisplay() {
  countdownTextEl.textContent = formatTime(remainingSeconds);
  drinkCountEl.textContent = drinkCount;
}

// 筋肉くんを通常状態に戻す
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

// 猶予中の残り秒数を messageEl に表示
function updateDelayMessage() {
  messageEl.textContent = `時間です！あと ${remainingDelaySeconds} 秒で次のタイマーが始まります。`;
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

// 時間切れ時の処理（通知を出し、messageEl に残り秒数を表示しながら次のサイクルへ進む）
function triggerTimerFinished() {
  if (!isRunning) return;

  stopIntervalOnly();
  clearDelayTimer();

  delayEndTime = Date.now() + DELAY_SECONDS * 1000;
  remainingDelaySeconds = getRemainingSeconds(delayEndTime);
  updateDelayMessage();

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

  delayCountdownId = setInterval(() => {
    if (!isRunning) {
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

// 1サイクルのカウントダウン開始（endTime基準）
function startCycle(seconds) {
  stopIntervalOnly();
  clearDelayTimer();

  currentCycleSeconds = seconds;
  cycleEndTime = Date.now() + seconds * 1000;
  hasNotifiedInCycle = false;
  remainingSeconds = getRemainingSeconds(cycleEndTime);
  updateDisplay();

  timerId = setInterval(() => {
    if (!isRunning) return;

    remainingSeconds = getRemainingSeconds(cycleEndTime);
    updateDisplay();

    if (Date.now() >= cycleEndTime && !hasNotifiedInCycle) {
      hasNotifiedInCycle = true;
      triggerTimerFinished();
    }
  }, 500);
}

// 開始ボタン
startBtn.addEventListener('click', async () => {
  await ensureNotificationPermission();

  isRunning = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  ackBtn.disabled = false;
  resetMuscleToNormal();
  setMuscleSwaying(true); // 稼働中なのでゆらゆら開始
  test5sBtn.disabled = true;

  const seconds = getSelectedMinutes() * 60;
  messageEl.textContent = `${getSelectedMinutes()}分タイマー稼働中（止めるまで繰り返します）。`;
  startCycle(seconds);
});

// 5秒テスト開始ボタン（動作確認用）
test5sBtn.addEventListener('click', async () => {
  await ensureNotificationPermission();

  isRunning = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  ackBtn.disabled = false;
  test5sBtn.disabled = true;

  messageEl.textContent = '5秒テスト稼働中…';
  startCycle(5);
});

// 止めるボタン
stopBtn.addEventListener('click', () => {
  isRunning = false;
  stopIntervalOnly();
  clearDelayTimer();
  closeActiveNotification();
  setMuscleSwaying(false); // 止めたのでゆらゆら停止
  resetMuscleToNormal();

  startBtn.disabled = false;
  stopBtn.disabled = true;
  ackBtn.disabled = true;
  test5sBtn.disabled = false;

  currentCycleSeconds = getSelectedMinutes() * 60;
  remainingSeconds = currentCycleSeconds;
  updateDisplay();
  messageEl.textContent = 'タイマーを止めました。';
});

// 画面上の「お水飲んだ！」ボタン
ackBtn.addEventListener('click', () => {
  handleDrinkConfirmed();
});

// ラジオボタン変更時に、停止中なら表示の残り時間も合わせる
document.querySelectorAll('input[name="interval"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    if (!isRunning) {
      currentCycleSeconds = getSelectedMinutes() * 60;
      remainingSeconds = currentCycleSeconds;
      updateDisplay();
    }
  });
});

// 初期表示
updateDisplay();