// --- DOM References ---
const timeDisplay = document.getElementById('timeDisplay');
const statusText = document.getElementById('statusText');
const startPauseBtn = document.getElementById('startPauseBtn');
const resetBtn = document.getElementById('resetBtn');
const presetButtons = document.querySelectorAll('.preset-btn');
const progressCircle = document.querySelector('.progress-ring__fill');

// --- SVG Ring Geometry ---
const RADIUS = 100;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
progressCircle.style.strokeDasharray = `${CIRCUMFERENCE} ${CIRCUMFERENCE}`;
progressCircle.style.strokeDashoffset = 0;

// --- Timer State ---
let selectedDurationSec = 5 * 60;
let remainingSec = selectedDurationSec;
let endTime = null;
let timerInterval = null;
let isRunning = false;

// --- Web Audio API Singing Bowl Synthesizer ---
let audioCtx = null;

function playChime() {
  // Lazy-initialize AudioContext on user gesture to satisfy browser autoplay rules
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const now = audioCtx.currentTime;
  const partials = [
    { freq: 396, gain: 0.25, decay: 3.5 },
    { freq: 792, gain: 0.08, decay: 2.2 },
    { freq: 1188, gain: 0.03, decay: 1.4 }
  ];

  partials.forEach(({ freq, gain, decay }) => {
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(gain, now + 0.04);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + decay);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + decay);
  });
}

// --- Rendering ---
function formatTime(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function updateUI() {
  timeDisplay.textContent = formatTime(remainingSec);
  document.title = isRunning ? `${formatTime(remainingSec)} · Meditation` : 'Meditation Timer';

  const fractionRemaining = selectedDurationSec > 0 ? remainingSec / selectedDurationSec : 0;
  const offset = CIRCUMFERENCE * (1 - fractionRemaining);
  progressCircle.style.strokeDashoffset = offset;
}

// --- Timer Controls ---
function startTimer() {
  if (isRunning) return;
  if (remainingSec <= 0) {
    remainingSec = selectedDurationSec;
  }

  if (remainingSec === selectedDurationSec) {
    playChime();
  }

  isRunning = true;
  startPauseBtn.textContent = 'Pause';
  statusText.textContent = 'Breathe...';

  endTime = Date.now() + remainingSec * 1000;

  timerInterval = setInterval(() => {
    const msLeft = endTime - Date.now();
    remainingSec = Math.max(0, Math.ceil(msLeft / 1000));
    updateUI();

    if (remainingSec === 0) {
      completeSession();
    }
  }, 250);
}

function pauseTimer() {
  if (!isRunning) return;
  isRunning = false;
  clearInterval(timerInterval);
  startPauseBtn.textContent = 'Resume';
  statusText.textContent = 'Paused';
}

function resetTimer() {
  isRunning = false;
  clearInterval(timerInterval);
  remainingSec = selectedDurationSec;
  startPauseBtn.textContent = 'Start';
  statusText.textContent = 'Ready';
  updateUI();
}

function completeSession() {
  isRunning = false;
  clearInterval(timerInterval);
  playChime();
  startPauseBtn.textContent = 'Start';
  statusText.textContent = 'Session complete';

  // Step 2 hook: logCompletedSession(selectedDurationSec)
}

// --- Event Listeners ---
startPauseBtn.addEventListener('click', () => {
  isRunning ? pauseTimer() : startTimer();
});

resetBtn.addEventListener('click', resetTimer);

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    presetButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    selectedDurationSec = Number(btn.dataset.minutes) * 60;
    resetTimer();
  });
});

// Initial render
updateUI();
