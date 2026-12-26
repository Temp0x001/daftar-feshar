"use strict";

const storageKey = "daftar-feshar/readings/v1";
const selectionKey = "daftar-feshar/active-profile";
const originalProfileId = "original";
const element = (id) => document.getElementById(id);
const form = element("reading-form");
const timeInput = element("measured-at");
const upperInput = element("upper");
const lowerInput = element("lower");
const noteInput = element("note");
const fileInput = element("backup-file");
const chart = element("chart");
const profileSelect = element("profile-select");
const profileForm = element("profile-form");
const profileName = element("profile-name");
const numbers = new Intl.NumberFormat("fa-IR");
// Keep the clock time recorded on the original device, even after transfer.
const dates = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeZone: "UTC" });
const times = new Intl.DateTimeFormat("fa-IR", { timeStyle: "short", timeZone: "UTC" });
let readings = [];
let editingId = null;
let profiles = [];
let activeProfileId = originalProfileId;
let renamingProfileId = null;
let backupTargetId = null;

function localMinute() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function pressureNumber(value) {
  const latin = value.trim().replace(/[۰-۹٠-٩]/g, (digit) => digit.charCodeAt(0) & 15);
  return /^[0-9]{1,3}$/.test(latin) ? Number(latin) : NaN;
}

function validPressure(value) {
  return Number.isInteger(value) && value >= 1 && value <= 999;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const date = new Date(value + "Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value;
}

function validateBackup(data) {
  if (data?.version !== 1 || !Array.isArray(data.readings)) throw new Error("invalid backup");
  const ids = new Set();
  return data.readings.map((reading) => {
    if (!reading) throw new Error("invalid reading");
    const { id, measuredAt, upper, lower, note } = reading;
    if (typeof id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(id) || ids.has(id) ||
        !validDate(measuredAt) || !validPressure(upper) || !validPressure(lower) ||
        typeof note !== "string" || note.length > 1000) throw new Error("invalid reading");
    ids.add(id);
    return { id, measuredAt, upper, lower, note };
  });
}

function readStorage() {
  const raw = localStorage.getItem(storageKey);
  const data = raw === null ? { version: 1, readings: [] } : JSON.parse(raw);
  if (data?.version === 1) {
    return [{ id: originalProfileId, name: "دفتر اصلی", readings: validateBackup(data) }];
  }
  if (data?.version !== 2 || !Array.isArray(data.profiles) || !data.profiles.length) {
    throw new Error("invalid profiles");
  }
  const ids = new Set();
  return data.profiles.map((profile) => {
    if (!profile || typeof profile.id !== "string" || ids.has(profile.id) ||
        typeof profile.name !== "string" || !profile.name.trim() || profile.name.length > 60) {
      throw new Error("invalid profile");
    }
    ids.add(profile.id);
    return { id: profile.id, name: profile.name, readings: validateBackup({ version: 1, readings: profile.readings }) };
  });
}

async function updateProfiles(change) {
  const update = () => {
    const next = change(readStorage());
    localStorage.setItem(storageKey, JSON.stringify({ version: 2, profiles: next }));
    applyProfiles(next);
  };
  if (navigator.locks) await navigator.locks.request(storageKey, update);
  else update();
}

function updateStorage(profileId, change) {
  return updateProfiles((current) => {
    if (!current.some(({ id }) => id === profileId)) throw new Error("missing profile");
    return current.map((profile) => profile.id === profileId
      ? { ...profile, readings: change(profile.readings) }
      : profile);
  });
}

function applyProfiles(next) {
  profiles = next;
  const active = profiles.find(({ id }) => id === activeProfileId) ?? profiles[0];
  if (active && active.id !== activeProfileId) {
    activeProfileId = active.id;
    resetForm();
    closeProfileForm();
  }
  readings = active?.readings ?? [];
  profileSelect.replaceChildren(...profiles.map(({ id, name }) => new Option(name, id)));
  profileSelect.value = activeProfileId;
  element("print-profile").textContent = active?.name ?? "";
  render();
}

function selectProfile(id) {
  activeProfileId = id;
  resetForm();
  closeProfileForm();
  applyProfiles(profiles);
  try {
    localStorage.setItem(selectionKey, id);
  } catch {
    // The selection still works for the open tab.
  }
}

function openProfileForm(profile) {
  renamingProfileId = profile?.id ?? null;
  profileName.value = profile?.name ?? "";
  element("profile-name-label").textContent = profile ? "نام جدید پروفایل" : "نام پروفایل";
  element("add-profile").setAttribute("aria-expanded", String(!profile));
  element("rename-profile").setAttribute("aria-expanded", String(Boolean(profile)));
  profileForm.hidden = false;
  profileName.focus();
}

function closeProfileForm() {
  profileForm.hidden = true;
  renamingProfileId = null;
  element("add-profile").setAttribute("aria-expanded", "false");
  element("rename-profile").setAttribute("aria-expanded", "false");
}

function announce(message, error = false) {
  const status = element("status");
  status.classList.toggle("error", error);
  status.textContent = message;
}

function resetForm() {
  editingId = null;
  form.reset();
  timeInput.value = localMinute();
  element("entry-title").textContent = "ثبت اندازه‌گیری";
  element("save-reading").textContent = "ذخیره اندازه‌گیری";
  element("cancel-edit").hidden = true;
}

function editReading(reading) {
  editingId = reading.id;
  timeInput.value = reading.measuredAt;
  upperInput.value = reading.upper;
  lowerInput.value = reading.lower;
  noteInput.value = reading.note;
  element("entry-title").textContent = "ویرایش اندازه‌گیری";
  element("save-reading").textContent = "ذخیره تغییرات";
  element("cancel-edit").hidden = false;
  timeInput.focus();
}

function pressureText(upper, lower) {
  return numbers.format(upper) + " / " + numbers.format(lower);
}

function dateText(value) {
  const date = new Date(value + "Z");
  return dates.format(date) + "، " + times.format(date);
}

function dataCell(label, value, direction) {
  const cell = document.createElement("td");
  const caption = document.createElement("span");
  caption.className = "mobile-label";
  caption.setAttribute("aria-hidden", "true");
  caption.textContent = label;
  const content = document.createElement("bdi");
  if (direction) content.dir = direction;
  content.textContent = value;
  cell.append(caption, content);
  return cell;
}

function rowFor(reading) {
  const row = document.createElement("tr");
  const actionsCell = document.createElement("td");
  actionsCell.className = "row-actions";
  const actions = document.createElement("div");
  actions.className = "actions";
  for (const [label, action] of [["ویرایش", "edit"], ["حذف", "delete"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = label;
    button.dataset.id = reading.id;
    button.dataset.action = action;
    button.setAttribute("aria-label", label + " اندازه‌گیری " + dateText(reading.measuredAt));
    actions.append(button);
  }
  actionsCell.append(actions);
  row.append(
    dataCell("زمان", dateText(reading.measuredAt)),
    dataCell("فشار", pressureText(reading.upper, reading.lower), "ltr"),
    dataCell("یادداشت", reading.note || "—"),
    actionsCell
  );
  return row;
}

function drawChart() {
  if (readings.length < 2) return;
  const recent = [...readings].sort(byNewest).slice(0, 30).reverse();
  const timestamps = recent.map((reading) => Date.parse(reading.measuredAt + "Z"));
  const first = timestamps[0];
  const duration = timestamps.at(-1) - first;
  const startLabel = dates.format(first);
  const endLabel = dates.format(timestamps.at(-1));
  element("chart-range").textContent = startLabel === endLabel ? startLabel : startLabel + " تا " + endLabel;
  if (readings.length > recent.length) element("chart-range").textContent += " · ۳۰ ثبت آخر";

  const { width, height } = chart.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  const context = chart.getContext("2d");
  if (!context || width < 70) return;
  context.scale(scale, scale);
  const left = 43;
  const right = width - 9;
  const top = 14;
  const bottom = height - 14;
  const values = recent.flatMap(({ upper, lower }) => [upper, lower]);
  const minimum = Math.max(0, Math.floor((Math.min(...values) - 5) / 20) * 20);
  const maximum = Math.ceil((Math.max(...values) + 5) / 20) * 20;
  const step = Math.ceil((maximum - minimum) / 100) * 20;
  const y = (value) => bottom - ((value - minimum) / (maximum - minimum)) * (bottom - top);
  const x = (index) => left + (duration ? (timestamps[index] - first) / duration : index / (recent.length - 1)) * (right - left);
  context.font = "12px Vazirmatn, Tahoma, sans-serif";
  context.textAlign = "right";
  context.textBaseline = "middle";
  for (let value = minimum; value <= maximum; value += step) {
    context.strokeStyle = "#d4e2de";
    context.fillStyle = "#4a6360";
    context.fillText(numbers.format(value), left - 7, y(value));
    context.beginPath();
    context.moveTo(left, y(value));
    context.lineTo(right, y(value));
    context.stroke();
  }
  for (const [key, color, dash] of [["upper", "#145d53", []], ["lower", "#355789", [5, 4]]]) {
    context.strokeStyle = context.fillStyle = color;
    context.lineWidth = 2;
    context.setLineDash(dash);
    context.beginPath();
    recent.forEach((reading, index) => {
      if (index === 0) context.moveTo(x(index), y(reading[key]));
      else context.lineTo(x(index), y(reading[key]));
    });
    context.stroke();
    recent.forEach((reading, index) => {
      context.beginPath();
      context.arc(x(index), y(reading[key]), 3, 0, Math.PI * 2);
      context.fill();
    });
  }
}

function byNewest(first, second) {
  return second.measuredAt.localeCompare(first.measuredAt);
}

function render() {
  const sorted = [...readings].sort(byNewest);
  const latest = sorted[0];
  const count = sorted.length;
  const totals = sorted.reduce(({ upper, lower }, reading) => ({
    upper: upper + reading.upper,
    lower: lower + reading.lower
  }), { upper: 0, lower: 0 });
  element("latest").textContent = latest ? pressureText(latest.upper, latest.lower) : "—";
  element("average").textContent = count ? pressureText(Math.round(totals.upper / count), Math.round(totals.lower / count)) : "—";
  element("count").textContent = numbers.format(count);
  element("trend").hidden = count < 2;
  element("trend-empty").hidden = count >= 2;
  element("history-empty").hidden = count > 0;
  element("readings").hidden = count === 0;
  element("print").disabled = element("export").disabled = count === 0;
  element("reading-rows").replaceChildren(...sorted.map(rowFor));
  drawChart();
}

profileSelect.addEventListener("change", () => {
  selectProfile(profileSelect.value);
  announce("");
});
element("add-profile").addEventListener("click", () => openProfileForm());
element("rename-profile").addEventListener("click", () => {
  const active = profiles.find(({ id }) => id === activeProfileId);
  if (active) openProfileForm(active);
});
element("cancel-profile").addEventListener("click", () => {
  const trigger = renamingProfileId ? "rename-profile" : "add-profile";
  closeProfileForm();
  element(trigger).focus();
});
profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = profileName.value.trim().normalize("NFC");
  if (!name) {
    announce("برای پروفایل یک نام وارد کنید.", true);
    profileName.focus();
    return;
  }
  const existingId = renamingProfileId;
  const button = element("save-profile");
  button.disabled = true;
  let duplicate = false;
  try {
    const id = existingId || crypto.randomUUID();
    await updateProfiles((current) => {
      duplicate = current.some((profile) => profile.id !== existingId && profile.name.normalize("NFC") === name);
      if (duplicate) throw new Error("duplicate name");
      if (!existingId) return [...current, { id, name, readings: [] }];
      if (!current.some((profile) => profile.id === existingId)) throw new Error("missing profile");
      return current.map((profile) => profile.id === existingId ? { ...profile, name } : profile);
    });
    if (!existingId) selectProfile(id);
    closeProfileForm();
    profileSelect.focus();
    announce(existingId ? "نام پروفایل تغییر کرد." : "پروفایل ساخته شد.");
  } catch {
    announce(duplicate ? "پروفایلی با این نام وجود دارد." : "ذخیره پروفایل ممکن نشد.", true);
    profileName.focus();
  } finally {
    button.disabled = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const upper = pressureNumber(upperInput.value);
  const lower = pressureNumber(lowerInput.value);
  if (!validDate(timeInput.value) || !validPressure(upper) || !validPressure(lower)) {
    announce("تاریخ و ساعت را بررسی کنید و برای هر فشار یک عدد صحیح از ۱ تا ۹۹۹ وارد کنید.", true);
    if (!validDate(timeInput.value)) timeInput.focus();
    else (validPressure(upper) ? lowerInput : upperInput).focus();
    return;
  }
  const existingId = editingId;
  const profileId = activeProfileId;
  const reading = {
    id: existingId || crypto.randomUUID(),
    measuredAt: timeInput.value,
    upper,
    lower,
    note: noteInput.value.trim()
  };
  const saveButton = element("save-reading");
  saveButton.disabled = true;
  try {
    await updateStorage(profileId, (current) => {
      if (!existingId) return [...current, reading];
      if (!current.some(({ id }) => id === existingId)) throw new Error("missing reading");
      return current.map((item) => item.id === existingId ? reading : item);
    });
    if (profileId === activeProfileId) resetForm();
    announce("اندازه‌گیری ذخیره شد.");
  } catch {
    announce("ذخیره ممکن نشد. دسترسی مرورگر به ذخیره‌سازی محلی و وجود این ثبت در سوابق را بررسی کنید.", true);
  } finally {
    saveButton.disabled = false;
  }
});

element("reading-rows").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const reading = readings.find(({ id }) => id === button.dataset.id);
  const profileId = activeProfileId;
  if (!reading) return;
  if (button.dataset.action === "edit") {
    editReading(reading);
    return;
  }
  if (!window.confirm("اندازه‌گیری " + dateText(reading.measuredAt) + " حذف شود؟")) return;
  try {
    await updateStorage(profileId, (current) => current.filter(({ id }) => id !== reading.id));
    if (profileId === activeProfileId && editingId === reading.id) resetForm();
    announce("اندازه‌گیری حذف شد.");
    (element("reading-rows").querySelector("button") || timeInput).focus();
  } catch {
    announce("حذف اندازه‌گیری ممکن نشد.", true);
  }
});

element("cancel-edit").addEventListener("click", () => {
  resetForm();
  timeInput.focus();
});
element("print").addEventListener("click", () => window.print());
element("export").addEventListener("click", () => {
  const profile = profiles.find(({ id }) => id === activeProfileId);
  const file = new Blob([JSON.stringify({ version: 1, profileName: profile?.name, readings }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  const fileName = profile?.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-") || "backup";
  link.download = "daftar-feshar-" + fileName + "-" + localMinute().slice(0, 10) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});
element("import").addEventListener("click", () => {
  backupTargetId = activeProfileId;
  fileInput.click();
});
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  const profileId = backupTargetId ?? activeProfileId;
  backupTargetId = null;
  fileInput.value = "";
  if (!file) return;
  let backup;
  let backupName;
  try {
    const data = JSON.parse(await file.text());
    backup = validateBackup(data);
    backupName = typeof data.profileName === "string" ? data.profileName.slice(0, 60) : "";
  } catch {
    announce("این فایل، پشتیبان معتبر دفتر فشار خون نیست. سوابق تغییری نکرد.", true);
    return;
  }
  const targetName = profiles.find(({ id }) => id === profileId)?.name;
  if (backupName && targetName && backupName !== targetName &&
      !window.confirm("پشتیبان «" + backupName + "» در پروفایل «" + targetName + "» بازیابی شود؟")) return;
  try {
    let restored = 0;
    await updateStorage(profileId, (current) => {
      const currentIds = new Set(current.map(({ id }) => id));
      const additional = backup.filter(({ id }) => !currentIds.has(id));
      restored = additional.length;
      return [...current, ...additional];
    });
    const message = restored ? numbers.format(restored) + " اندازه‌گیری به سوابق اضافه شد." : "این فایل ثبت تازه‌ای برای افزودن ندارد.";
    announce(message);
  } catch {
    announce("بازیابی ممکن نشد. دسترسی مرورگر به ذخیره‌سازی محلی را بررسی کنید.", true);
  }
});

function load() {
  try {
    applyProfiles(readStorage());
  } catch {
    announce("خواندن سوابق ممکن نشد. دسترسی مرورگر به داده‌های این صفحه را بررسی کنید.", true);
  }
}

window.addEventListener("storage", (event) => {
  if (event.key === storageKey || event.key === null) load();
});
window.addEventListener("resize", drawChart);
document.fonts.ready.then(drawChart);
resetForm();
try {
  activeProfileId = localStorage.getItem(selectionKey) || originalProfileId;
} catch {
  // Loading the readings below reports browser storage errors.
}
load();
