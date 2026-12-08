import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';

// --- Storage & Date Helpers ---
const STORAGE_PREFIX = 'meditation_completed_dates';
const GUEST_DATES_KEY = `${STORAGE_PREFIX}_guest`;
const ACTIVE_MEMBER_KEY = 'meditation_active_member_key';

// LEARN: [JS/Dates] Build YYYY-MM-DD from local Date getters instead of toISOString() so late-night sessions stay on the local calendar day
function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getActiveMemberKey() {
  return localStorage.getItem(ACTIVE_MEMBER_KEY) || '';
}

function setActiveMemberKey(key) {
  localStorage.setItem(ACTIVE_MEMBER_KEY, key);
}

// LEARN: [JS/State] Namespace localStorage keys by profile ID so switching members on one browser never mixes their completed dates
function getDatesStorageKey(profileKey = getActiveMemberKey()) {
  return profileKey ? `${STORAGE_PREFIX}_${profileKey}` : GUEST_DATES_KEY;
}

function loadDatesForProfile(profileKey = getActiveMemberKey()) {
  try {
    const raw = localStorage.getItem(getDatesStorageKey(profileKey));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCompletedSessionForProfile(profileKey = getActiveMemberKey()) {
  const todayKey = getLocalDateKey();
  const dates = new Set(loadDatesForProfile(profileKey));
  dates.add(todayKey);
  const sorted = [...dates].sort();
  localStorage.setItem(getDatesStorageKey(profileKey), JSON.stringify(sorted));
  return sorted;
}

function mergeDates(...dateLists) {
  const merged = new Set();
  dateLists.forEach((list) => {
    if (Array.isArray(list)) {
      list.forEach((d) => merged.add(d));
    }
  });
  return [...merged].sort();
}

function calculateStreak(datesArray) {
  if (!Array.isArray(datesArray) || datesArray.length === 0) return 0;

  const completedSet = new Set(datesArray);
  const cursor = new Date();
  const todayKey = getLocalDateKey(cursor);

  if (!completedSet.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
    if (!completedSet.has(getLocalDateKey(cursor))) {
      return 0;
    }
  }

  let streak = 0;
  while (completedSet.has(getLocalDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// --- Supabase Configuration & DOM References ---
const SUPABASE_URL = 'https://chqktsvsraqeosyktehu.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable__a_ssE3RGKfFK8w8GJHadg_9zdJjkVq';
const GROUP_PREFIX = 'circle-meditate-';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const memberSelectEl = document.getElementById('member-select');
const toggleJoinBtn = document.getElementById('toggle-join-btn');
const joinFormEl = document.getElementById('join-member-form');
const newMemberNameEl = document.getElementById('new-member-name');
const groupStreaksEl = document.getElementById('group-streaks');
const streakCountEl = document.getElementById('streak-count');
const weekDotsEl = document.getElementById('week-dots');

let groupProfiles = [];

function slugifyName(name) {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'member'
  );
}

function getEffectiveDatesForActiveMember() {
  const activeKey = getActiveMemberKey();
  if (!activeKey) {
    return loadDatesForProfile('');
  }

  const activeProfile = groupProfiles.find((p) => p.profile_key === activeKey);
  return mergeDates(activeProfile?.completed_dates ?? [], loadDatesForProfile(activeKey));
}

// LEARN: [JS/Dates] Offset from today by -6..0 days so month and year boundaries roll over accurately in local time
function renderWeekDots(datesArray = getEffectiveDatesForActiveMember()) {
  if (!weekDotsEl) return;

  const completedSet = new Set(datesArray);
  const today = new Date();
  const todayKey = getLocalDateKey(today);
  weekDotsEl.innerHTML = '';

  for (let offset = -6; offset <= 0; offset++) {
    const dayDate = new Date(today);
    dayDate.setDate(today.getDate() + offset);

    const dateKey = getLocalDateKey(dayDate);
    const isDone = completedSet.has(dateKey);
    const isToday = dateKey === todayKey;
    const weekdayShort = dayDate.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);

    const item = document.createElement('div');
    item.className = [
      'week-dot',
      isDone ? 'week-dot--done' : '',
      isToday ? 'week-dot--today' : '',
    ]
      .filter(Boolean)
      .join(' ');
    item.setAttribute('role', 'listitem');
    item.title = `${dateKey}${isDone ? ' — Completed' : ''}`;

    const circle = document.createElement('span');
    circle.className = 'week-dot__circle';
    circle.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'week-dot__label';
    label.textContent = isToday ? 'Today' : weekdayShort;

    item.append(circle, label);
    weekDotsEl.append(item);
  }
}

function renderPersonalStreak() {
  const dates = getEffectiveDatesForActiveMember();
  if (streakCountEl) {
    streakCountEl.textContent = calculateStreak(dates);
  }
  renderWeekDots(dates);
}

// LEARN: [JS/Supabase] Filtering by profile_key prefix scopes queries to this family circle
async function loadGroupProfiles() {
  const { data, error } = await supabase
    .from('streak_profiles')
    .select('profile_key, display_name, completed_dates, updated_at')
    .like('profile_key', `${GROUP_PREFIX}%`)
    .order('display_name', { ascending: true });

  if (error) {
    console.warn('Error loading group profiles:', error.message);
    renderPersonalStreak();
    return;
  }

  groupProfiles = data ?? [];
  renderMemberSelect();
  renderGroupStreaks();
  renderPersonalStreak();
}

async function upsertProfile(profileKey, displayName, datesArray) {
  const { error } = await supabase
    .from('streak_profiles')
    .upsert(
      {
        profile_key: profileKey,
        display_name: displayName,
        completed_dates: datesArray,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'profile_key' }
    );

  if (error) {
    console.warn('Error saving profile to Supabase:', error.message);
  }
}

function renderMemberSelect() {
  if (!memberSelectEl) return;
  const activeKey = getActiveMemberKey();
  memberSelectEl.innerHTML = '<option value="">Select or add member…</option>';

  groupProfiles.forEach((profile) => {
    const option = document.createElement('option');
    option.value = profile.profile_key;
    option.textContent = profile.display_name;
    option.selected = profile.profile_key === activeKey;
    memberSelectEl.append(option);
  });
}

function renderGroupStreaks() {
  if (!groupStreaksEl) return;
  const activeKey = getActiveMemberKey();
  groupStreaksEl.innerHTML = '';

  groupProfiles.forEach((profile) => {
    const dates =
      profile.profile_key === activeKey
        ? getEffectiveDatesForActiveMember()
        : (profile.completed_dates ?? []);
    const streak = calculateStreak(dates);
    const isActive = profile.profile_key === activeKey;

    const card = document.createElement('div');
    card.className = isActive
      ? 'comparison__card comparison__card--active'
      : 'comparison__card';

    const label = document.createElement('span');
    label.className = 'comparison__label';
    label.textContent = isActive ? `${profile.display_name} (You)` : profile.display_name;

    const value = document.createElement('strong');
    value.className = 'comparison__value';
    value.textContent = `${streak}d`;

    card.append(label, value);
    groupStreaksEl.append(card);
  });
}

async function onSessionCompleted() {
  const activeKey = getActiveMemberKey();
  const localDates = saveCompletedSessionForProfile(activeKey);

  if (!activeKey) {
    renderPersonalStreak();
    return;
  }

  const currentProfile = groupProfiles.find((p) => p.profile_key === activeKey);
  const displayName = currentProfile?.display_name || 'Member';
  const combinedDates = mergeDates(currentProfile?.completed_dates ?? [], localDates);

  localStorage.setItem(getDatesStorageKey(activeKey), JSON.stringify(combinedDates));
  renderPersonalStreak();
  renderGroupStreaks();

  await upsertProfile(activeKey, displayName, combinedDates);
  await loadGroupProfiles();
}

memberSelectEl?.addEventListener('change', () => {
  setActiveMemberKey(memberSelectEl.value);
  renderGroupStreaks();
  renderPersonalStreak();
});

toggleJoinBtn?.addEventListener('click', () => {
  if (!joinFormEl || !newMemberNameEl) return;
  joinFormEl.hidden = !joinFormEl.hidden;
  if (!joinFormEl.hidden) {
    newMemberNameEl.focus();
  }
});

joinFormEl?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!newMemberNameEl) return;

  const displayName = newMemberNameEl.value.trim();
  if (!displayName) return;

  const profileKey = `${GROUP_PREFIX}${slugifyName(displayName)}`;
  const existingProfile = groupProfiles.find((p) => p.profile_key === profileKey);
  const memberDates = mergeDates(
    existingProfile?.completed_dates ?? [],
    loadDatesForProfile(profileKey)
  );

  localStorage.setItem(getDatesStorageKey(profileKey), JSON.stringify(memberDates));
  setActiveMemberKey(profileKey);
  await upsertProfile(profileKey, displayName, memberDates);

  newMemberNameEl.value = '';
  joinFormEl.hidden = true;
  await loadGroupProfiles();
});

// Subscribe to live changes so family members see updates without refreshing
supabase
  .channel('streak-profiles-live')
  .on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'streak_profiles' },
    () => {
      loadGroupProfiles();
    }
  )
  .subscribe();

// --- Timer DOM References ---
const timeDisplay = document.getElementById('timeDisplay');
const statusText = document.getElementById('statusText');
const startPauseBtn = document.getElementById('startPauseBtn');
const resetBtn = document.getElementById('resetBtn');
// LEARN: [JS/DOM] Scope preset buttons to [data-minutes] so + Join / Save buttons sharing .preset-btn never reset duration to NaN
const presetButtons = document.querySelectorAll('.preset-btn[data-minutes]');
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

// --- Timer Rendering ---
function formatTime(totalSeconds) {
  const safeSeconds = Number.isFinite(totalSeconds) && totalSeconds > 0
    ? Math.floor(totalSeconds)
    : 0;
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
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

  onSessionCompleted();
}

// --- Timer Event Listeners ---
startPauseBtn.addEventListener('click', () => {
  isRunning ? pauseTimer() : startTimer();
});

resetBtn.addEventListener('click', resetTimer);

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const minutes = Number(btn.dataset.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) return;

    presetButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    selectedDurationSec = minutes * 60;
    resetTimer();
  });
});

// --- Initial Render ---
updateUI();
renderPersonalStreak();
loadGroupProfiles();