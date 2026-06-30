const STORAGE_KEY = "pulse-reminders-v1";
const SETTINGS_KEY = "pulse-reminders-settings-v1";

const form = document.getElementById("reminder-form");
const listEl = document.getElementById("reminder-list");
const emptyState = document.getElementById("empty-state");
const countPill = document.getElementById("count-pill");
const notificationBtn = document.getElementById("notification-btn");
const alarmModal = document.getElementById("alarm-modal");
const alarmTitle = document.getElementById("alarm-title");
const alarmNote = document.getElementById("alarm-note");
const stopAlarmBtn = document.getElementById("stop-alarm");

let reminders = loadReminders();
let ringingReminderId = null;
let audioCtx = null;
let alarmIntervalId = null;
let audioPrimed = false;
let settings = loadSettings();

bootstrap();

function bootstrap() {
  const now = new Date();
  document.getElementById("date").valueAsDate = now;

  form.addEventListener("submit", onAddReminder);
  listEl.addEventListener("click", onReminderAction);
  notificationBtn.addEventListener("click", requestNotificationPermission);
  stopAlarmBtn.addEventListener("click", stopAlarm);
  document.addEventListener("pointerdown", primeAudio, { once: true });

  render();
  scheduleTicker();
  updateNotificationButton();
}

function onAddReminder(event) {
  event.preventDefault();

  const fd = new FormData(form);
  const title = String(fd.get("title") || "").trim();
  const date = String(fd.get("date") || "");
  const time = String(fd.get("time") || "");
  const note = String(fd.get("note") || "").trim();

  if (!title || !date || !time) return;

  const triggerAt = new Date(`${date}T${time}`);
  if (Number.isNaN(triggerAt.getTime())) return;

  reminders.push({
    id: crypto.randomUUID(),
    title,
    note,
    triggerAt: triggerAt.toISOString(),
    done: false,
    fired: false,
  });

  saveReminders();
  render();
  form.reset();
  document.getElementById("date").valueAsDate = new Date();
}

function onReminderAction(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const id = target.getAttribute("data-id");
  const action = target.getAttribute("data-action");
  if (!id || !action) return;

  if (action === "delete") {
    reminders = reminders.filter((item) => item.id !== id);
  }

  if (action === "toggle") {
    reminders = reminders.map((item) => {
      if (item.id !== id) return item;
      return { ...item, done: !item.done };
    });
  }

  saveReminders();
  render();
}

function scheduleTicker() {
  setInterval(checkDueReminders, 1000);
}

function checkDueReminders() {
  const now = Date.now();

  for (const reminder of reminders) {
    if (reminder.done || reminder.fired) continue;

    const triggerTime = new Date(reminder.triggerAt).getTime();
    if (Number.isNaN(triggerTime)) continue;

    if (now >= triggerTime) {
      triggerReminder(reminder);
      reminder.fired = true;
      saveReminders();
      render();
    }
  }
}

function triggerReminder(reminder) {
  ringingReminderId = reminder.id;
  alarmTitle.textContent = reminder.title;
  alarmNote.textContent = reminder.note || "It's time for this reminder.";
  alarmModal.classList.remove("hidden");
  document.title = `Alarm: ${reminder.title}`;

  playAlarmLoop();
  sendBrowserNotification(reminder);
}

function stopAlarm() {
  ringingReminderId = null;
  alarmModal.classList.add("hidden");
  document.title = "Pulse Reminder";

  if (alarmIntervalId) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
}

function playAlarmLoop() {
  if (alarmIntervalId) clearInterval(alarmIntervalId);

  alarmIntervalId = setInterval(() => {
    const beepA = makeBeep(0.16, 880, "square");
    setTimeout(() => beepA(), 0);
    setTimeout(() => makeBeep(0.14, 660, "triangle")(), 180);
  }, 1000);
}

function makeBeep(durationSec, frequency, type) {
  return () => {
    if (!audioCtx) {
      const AudioContextRef = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextRef) return;
      audioCtx = new AudioContextRef();
    }

    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gainNode.gain.value = 0.0001;

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    const now = audioCtx.currentTime;
    gainNode.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.start(now);
    osc.stop(now + durationSec);
  };
}

function primeAudio() {
  if (audioPrimed) return;
  const AudioContextRef = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextRef) return;
  audioCtx = new AudioContextRef();
  audioCtx.resume().catch(() => {});
  audioPrimed = true;
}

async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    alert("Browser notifications are not supported in this browser.");
    return;
  }

  if (Notification.permission === "granted") {
    settings.notificationsEnabled = !settings.notificationsEnabled;
    saveSettings();
    updateNotificationButton();
    return;
  }

  const result = await Notification.requestPermission();
  if (result === "granted") {
    settings.notificationsEnabled = true;
    saveSettings();
    alert("Notifications enabled.");
  } else if (result === "denied") {
    settings.notificationsEnabled = false;
    saveSettings();
    alert("Notifications blocked. Browser settings se allow kar sakte ho.");
  }
  updateNotificationButton();
}

function sendBrowserNotification(reminder) {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (!settings.notificationsEnabled) return;

  const body = reminder.note || "Reminder time reached.";
  new Notification(reminder.title, { body });
}

function render() {
  const sorted = [...reminders].sort((a, b) => {
    return new Date(a.triggerAt).getTime() - new Date(b.triggerAt).getTime();
  });

  listEl.innerHTML = sorted
    .map((item) => {
      const when = formatWhen(item.triggerAt);
      return `
        <li class="reminder-item ${item.done ? "done" : ""}">
          <div class="reminder-meta">
            <div class="reminder-title">${escapeHtml(item.title)}</div>
            <div class="reminder-time">${when}</div>
            ${item.note ? `<div class="reminder-note">${escapeHtml(item.note)}</div>` : ""}
          </div>
          <div class="reminder-actions">
            <button class="icon-btn complete" data-action="toggle" data-id="${item.id}">${item.done ? "Undo" : "Done"}</button>
            <button class="icon-btn delete" data-action="delete" data-id="${item.id}">Delete</button>
          </div>
        </li>
      `;
    })
    .join("");

  const active = reminders.filter((item) => !item.done).length;
  countPill.textContent = `${active} active`;
  emptyState.classList.toggle("hidden", reminders.length > 0);
}

function formatWhen(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "Invalid date";

  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function loadReminders() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

function saveReminders() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(reminders));
}

function updateNotificationButton() {
  if (!("Notification" in window)) {
    notificationBtn.disabled = true;
    notificationBtn.textContent = "Notifications Unavailable";
    return;
  }

  if (Notification.permission === "granted") {
    notificationBtn.textContent = settings.notificationsEnabled
      ? "Disable Notifications"
      : "Enable Notifications";
    notificationBtn.disabled = false;
    return;
  }

  notificationBtn.textContent = "Enable Notifications";
  notificationBtn.disabled = false;
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { notificationsEnabled: true };
    const parsed = JSON.parse(raw);
    return {
      notificationsEnabled: parsed.notificationsEnabled !== false,
    };
  } catch {
    return { notificationsEnabled: true };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
