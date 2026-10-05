import "./cms.css";
import { embedPageUrl } from "../data/youtube.js";

const TOKEN_KEY = "recreo_cms_token";

const els = {
  gate: document.querySelector('[data-view="gate"]'),
  shell: document.querySelector('[data-view="shell"]'),
  gateForm: document.querySelector("[data-gate-form]"),
  gateToken: document.querySelector("[data-gate-token]"),
  gateError: document.querySelector("[data-gate-error]"),
  list: document.querySelector("[data-list]"),
  listMeta: document.querySelector("[data-list-meta]"),
  search: document.querySelector("[data-search]"),
  editorEmpty: document.querySelector("[data-editor-empty]"),
  editorForm: document.querySelector("[data-editor-form]"),
  editorTitle: document.querySelector("[data-editor-title]"),
  editorStatus: document.querySelector("[data-editor-status]"),
  coverPreview: document.querySelector("[data-cover-preview]"),
  videoPreview: document.querySelector("[data-video-preview]"),
  progress: document.querySelector("[data-upload-progress]"),
  progressFill: document.querySelector("[data-upload-fill]"),
  progressLabel: document.querySelector("[data-upload-label]"),
  frameCoverBtn: document.querySelector('[data-action="frame-cover"]'),
  removeVideoBtn: document.querySelector('[data-action="remove-video"]'),
  cancelUploadBtn: document.querySelector('[data-action="cancel-upload"]'),
};

/**
 * Where the API lives when it is not on this same address (the deployed site:
 * pages on Vercel, API on its own host). Empty locally — Vite proxies /api.
 * File uploads use it directly, so multi-GB videos never pass through a proxy.
 */
const API_ORIGIN = String(import.meta.env.VITE_API_ORIGIN || "").replace(/\/+$/, "");

const VIDEO_EXT_RE = /\.(mp4|webm)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|gif|svg)$/i;

/** @type {XMLHttpRequest | null} */
let activeUpload = null;

/** @type {object[]} */
let works = [];
/** @type {string | number | null} */
let selectedId = null;
/** @type {"all" | "film" | "instagram"} */
let filter = "all";
let isNew = false;

function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

function setToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

function authHeaders(json = true) {
  const headers = {
    Authorization: `Bearer ${getToken()}`,
  };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function showGate(message = "") {
  els.gate.hidden = false;
  els.shell.hidden = true;
  if (els.gateError) {
    els.gateError.hidden = !message;
    els.gateError.textContent = message;
  }
}

function showShell() {
  els.gate.hidden = true;
  els.shell.hidden = false;
}

function setStatus(text, state = "") {
  if (!els.editorStatus) return;
  els.editorStatus.textContent = text;
  els.editorStatus.hidden = !text;
  els.editorStatus.dataset.state = state;
}

function field(name) {
  return els.editorForm?.querySelector(`[data-field="${name}"]`);
}

function thumbUrl(work) {
  return work?.img || work?.images?.[0] || "";
}

function channelOf(work) {
  return work.channel || (work.source === "instagram" ? "instagram" : "film");
}

function filteredWorks() {
  const q = (els.search?.value || "").trim().toLowerCase();
  return works.filter((w) => {
    if (filter !== "all" && channelOf(w) !== filter) return false;
    if (!q) return true;
    const hay = [w.name, w.meta, w.client, w.id, w.caption]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function renderList() {
  const list = filteredWorks();
  if (!els.list) return;
  els.list.innerHTML = "";

  list.forEach((work) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cms-item";
    if (String(work.id) === String(selectedId)) btn.classList.add("is-active");

    const thumb = thumbUrl(work);
    const thumbHtml = thumb
      ? `<img class="cms-item__thumb" src="${escapeAttr(thumb)}" alt="" loading="lazy" />`
      : `<span class="cms-item__thumb cms-item__thumb--empty">—</span>`;

    btn.innerHTML = `
      ${thumbHtml}
      <span>
        <p class="cms-item__title">${escapeHtml(work.name || "Untitled")}</p>
        <p class="cms-item__meta">${escapeHtml(channelOf(work))} · ${escapeHtml(work.meta || "—")}</p>
        ${channelOf(work) === "film" && !work.video && !work.vimeo && !work.youtube ? '<span class="cms-item__flag">No video yet</span>' : ""}
      </span>
      <span class="cms-item__pub ${work.published === false ? "" : "is-on"}">
        ${work.published === false ? "Draft" : "Live"}
      </span>
    `;
    btn.addEventListener("click", () => selectWork(work.id));
    li.appendChild(btn);
    els.list.appendChild(li);
  });

  if (els.listMeta) {
    els.listMeta.textContent = `${list.length} of ${works.length} works`;
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}

function setPreview(el, url, kind) {
  if (!el) return;
  if (!url) {
    el.innerHTML = `<span class="cms-muted">No ${kind}</span>`;
    return;
  }
  if (kind === "video" || /\.(mp4|webm)(\?|$)/i.test(url)) {
    el.innerHTML = `<video src="${escapeAttr(url)}" muted playsinline controls preload="metadata"></video>`;
  } else {
    el.innerHTML = `<img src="${escapeAttr(url)}" alt="" />`;
  }
}

function fillForm(work) {
  if (!els.editorForm) return;
  els.editorEmpty.hidden = true;
  els.editorForm.hidden = false;
  els.editorTitle.textContent = work.name || (isNew ? "New work" : "Untitled");

  const map = {
    name: work.name || "",
    id: work.id ?? "",
    channel: channelOf(work),
    source: work.source === "instagram" || channelOf(work) === "instagram" ? "instagram" : "local",
    meta: work.meta || "",
    year: work.year || "",
    client: work.client || "",
    sort: work.sort ?? "",
    aspect: work.aspect ?? "",
    url: work.url || "",
    caption: work.caption || work.description || "",
    credits: work.credits || "",
    img: work.img || "",
    video: work.video || "",
    embed: embedPageUrl(work),
    images: Array.isArray(work.images) ? work.images.join(", ") : "",
  };

  for (const [key, value] of Object.entries(map)) {
    const input = field(key);
    if (!input) continue;
    input.value = value;
  }

  const pub = field("published");
  if (pub) pub.checked = work.published !== false;

  const idField = field("id");
  if (idField) idField.readOnly = !isNew;

  setPreview(els.coverPreview, map.img || thumbUrl(work), "cover");
  setPreview(els.videoPreview, map.video, "video");
  syncMediaButtons();
  setStatus("");
}

function syncMediaButtons() {
  const hasVideo = Boolean(field("video")?.value?.trim());
  if (els.frameCoverBtn) els.frameCoverBtn.disabled = !hasVideo;
  if (els.removeVideoBtn) els.removeVideoBtn.disabled = !hasVideo;
}

function readForm() {
  const imagesRaw = field("images")?.value || "";
  const images = imagesRaw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sortRaw = field("sort")?.value;
  const aspectRaw = field("aspect")?.value;
  const idRaw = field("id")?.value?.trim();

  return {
    id: idRaw || undefined,
    name: field("name")?.value?.trim() || "",
    channel: field("channel")?.value || "film",
    source: field("source")?.value || "local",
    meta: field("meta")?.value?.trim() || undefined,
    year: field("year")?.value?.trim() || undefined,
    client: field("client")?.value?.trim() || undefined,
    sort: sortRaw === "" ? undefined : Number(sortRaw),
    aspect: aspectRaw === "" ? undefined : Number(aspectRaw),
    url: field("url")?.value?.trim() || undefined,
    caption: field("caption")?.value?.trim() || undefined,
    credits: field("credits")?.value?.trim() || undefined,
    img: field("img")?.value?.trim() || undefined,
    video: field("video")?.value?.trim() || undefined,
    /* Always sent, even empty: an empty box means "streams from nowhere" */
    embed: field("embed")?.value?.trim() ?? "",
    images: images.length ? images : undefined,
    published: Boolean(field("published")?.checked),
  };
}

async function loadWorks() {
  const data = await api("/api/admin/works", { headers: authHeaders(false) });
  works = Array.isArray(data.works) ? data.works : [];
  renderList();
}

async function selectWork(id) {
  isNew = false;
  selectedId = id;
  const work = works.find((w) => String(w.id) === String(id));
  if (!work) return;
  fillForm(work);
  renderList();
}

function startNew() {
  isNew = true;
  selectedId = null;
  fillForm({
    name: "",
    channel: "film",
    source: "local",
    published: true,
    sort: works.length,
    aspect: 16 / 9,
  });
  renderList();
  field("name")?.focus();
}

async function saveWork(e) {
  e?.preventDefault();
  const payload = readForm();
  if (!payload.name) {
    setStatus("Name is required.", "error");
    return;
  }

  setStatus("Saving…", "loading");
  try {
    let message;
    if (isNew) {
      const data = await api("/api/admin/works", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      works.push(data.work);
      isNew = false;
      selectedId = data.work.id;
      message = "Created.";
    } else {
      const data = await api(`/api/admin/works/${encodeURIComponent(String(selectedId))}`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ ...payload, id: selectedId }),
      });
      const idx = works.findIndex((w) => String(w.id) === String(selectedId));
      if (idx >= 0) works[idx] = data.work;
      message = "Saved.";
    }
    await loadWorks();
    const current = works.find((w) => String(w.id) === String(selectedId));
    if (current) fillForm(current);
    /* fillForm clears the status line — confirm after the form is refreshed. */
    setStatus(message, "success");
  } catch (err) {
    const fields = Array.isArray(err.data?.fields) ? err.data.fields : [];
    setStatus(
      fields.includes("embed")
        ? "That is not a Vimeo or YouTube link. Paste the video's address, or empty the box."
        : err.message || "Save failed.",
      "error"
    );
  }
}

async function deleteWork() {
  if (isNew || selectedId == null) {
    startNew();
    return;
  }
  if (!window.confirm(`Delete “${field("name")?.value || selectedId}”?`)) return;
  try {
    await api(`/api/admin/works/${encodeURIComponent(String(selectedId))}`, {
      method: "DELETE",
      headers: authHeaders(false),
    });
    works = works.filter((w) => String(w.id) !== String(selectedId));
    selectedId = null;
    isNew = false;
    els.editorForm.hidden = true;
    els.editorEmpty.hidden = false;
    renderList();
  } catch (err) {
    setStatus(err.message || "Delete failed.", "error");
  }
}

async function duplicateWork() {
  if (selectedId == null && !isNew) return;
  const base = readForm();
  const copy = {
    ...base,
    id: undefined,
    name: `${base.name || "Untitled"} (copy)`,
    published: false,
    sort: works.length,
  };
  try {
    const data = await api("/api/admin/works", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(copy),
    });
    works.push(data.work);
    isNew = false;
    selectedId = data.work.id;
    await loadWorks();
    fillForm(data.work);
    setStatus("Duplicated.", "success");
  } catch (err) {
    setStatus(err.message || "Duplicate failed.", "error");
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function showProgress(visible) {
  if (els.progress) els.progress.hidden = !visible;
}

function setProgress(loaded, total) {
  const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
  if (els.progressFill) els.progressFill.style.transform = `scaleX(${ratio})`;
  if (els.progressLabel) {
    els.progressLabel.textContent = total
      ? `Uploading… ${Math.round(ratio * 100)}% · ${formatBytes(loaded)} of ${formatBytes(total)}`
      : "Uploading…";
  }
}

/**
 * Streams a file to the server (no size cap in the browser, real progress).
 * @param {Blob} file
 * @param {string} name
 * @param {{ onProgress?: (loaded: number, total: number) => void }} [opts]
 * @returns {Promise<{ url: string, size: number }>}
 */
function sendFile(file, name, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    activeUpload = xhr;
    xhr.open(
      "POST",
      `${API_ORIGIN}/api/admin/media/raw?name=${encodeURIComponent(name)}`
    );
    xhr.setRequestHeader("Authorization", `Bearer ${getToken()}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    const done = () => {
      if (activeUpload === xhr) activeUpload = null;
    };
    xhr.onload = () => {
      done();
      const data = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok) resolve(data);
      else if (xhr.status === 401) reject(new Error("Session expired — unlock the CMS again."));
      else reject(new Error(data?.error || `Upload failed (HTTP ${xhr.status})`));
    };
    xhr.onerror = () => {
      done();
      reject(new Error("Upload failed — is the server still running?"));
    };
    xhr.onabort = () => {
      done();
      reject(Object.assign(new Error("Upload cancelled."), { cancelled: true }));
    };
    xhr.send(file);
  });
}

/** Loads a video off-screen far enough to know its size (and optionally grab a frame). */
function probeVideo(url, { seekTo } = {}) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const timer = window.setTimeout(() => finish(new Error("Video took too long to load")), 20000);
    const finish = (err) => {
      window.clearTimeout(timer);
      video.onloadeddata = video.onseeked = video.onerror = null;
      if (err) reject(err);
      else resolve(video);
    };
    video.onerror = () => finish(new Error("This browser cannot play the file"));
    video.onloadeddata = () => {
      if (seekTo == null) return finish();
      const at = typeof seekTo === "function" ? seekTo(video.duration || 0) : seekTo;
      if (!at || !Number.isFinite(at)) return finish();
      video.onseeked = () => finish();
      video.currentTime = at;
    };
    video.src = url;
  });
}

/** Current frame of a <video> as a JPEG blob (max 1920px wide). */
function frameToBlob(video) {
  return new Promise((resolve, reject) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return reject(new Error("The video has no picture to capture yet"));
    const scale = Math.min(1, 1920 / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not capture the frame"))),
      "image/jpeg",
      0.9
    );
  });
}

function setMediaField(name, url) {
  const input = field(name);
  if (input) input.value = url || "";
  if (name === "img") setPreview(els.coverPreview, url, "cover");
  if (name === "video") setPreview(els.videoPreview, url, "video");
  syncMediaButtons();
}

/**
 * Persist only the media fields of an existing work, leaving any other
 * half-edited field in the form untouched. New (unsaved) works wait for Save.
 * @returns {Promise<boolean>} true when written to the server
 */
async function persistMedia(patch) {
  if (isNew || selectedId == null) return false;
  const data = await api(`/api/admin/works/${encodeURIComponent(String(selectedId))}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  const idx = works.findIndex((w) => String(w.id) === String(selectedId));
  if (idx >= 0) works[idx] = data.work;
  renderList();
  return true;
}

function savedNote(saved) {
  return saved ? "saved and live on the site." : "press Save to publish it.";
}

async function uploadCover(file) {
  if (!IMAGE_EXT_RE.test(file.name)) {
    setStatus("Covers must be an image (JPG, PNG, WebP or AVIF).", "error");
    return;
  }
  setStatus("Uploading cover…", "loading");
  try {
    const data = await sendFile(file, file.name);
    setMediaField("img", data.url);
    const saved = await persistMedia({ img: data.url });
    setStatus(`Cover uploaded — ${savedNote(saved)}`, "success");
  } catch (err) {
    setStatus(err.message || "Upload failed.", "error");
  }
}

async function uploadVideo(file) {
  if (!VIDEO_EXT_RE.test(file.name)) {
    setStatus(
      "That format will not play in every browser. Export the video as MP4 (H.264) or WebM and upload it again.",
      "error"
    );
    return;
  }
  if (activeUpload) {
    setStatus("Another upload is still running.", "error");
    return;
  }

  /* Remember which work this upload belongs to, in case the selection changes meanwhile. */
  const targetId = selectedId;
  const targetIsNew = isNew;
  const sameTarget = () => selectedId === targetId && isNew === targetIsNew;

  setStatus(`Uploading ${file.name} (${formatBytes(file.size)}) — keep this tab open.`, "loading");
  setProgress(0, file.size);
  showProgress(true);

  let data;
  try {
    data = await sendFile(file, file.name, { onProgress: setProgress });
  } catch (err) {
    showProgress(false);
    setStatus(err.message || "Upload failed.", err.cancelled ? "" : "error");
    return;
  }
  showProgress(false);

  const patch = { video: data.url };
  let coverNote = "";

  /* Match the tile to the video's real shape, and grab a cover if there is none. */
  try {
    const probe = await probeVideo(data.url, {
      seekTo: (duration) => Math.min(1.5, duration * 0.25),
    });
    if (probe.videoWidth && probe.videoHeight) {
      patch.aspect = Number((probe.videoWidth / probe.videoHeight).toFixed(4));
    }
    const hasCover = sameTarget() ? Boolean(field("img")?.value?.trim()) : true;
    if (!hasCover) {
      const blob = await frameToBlob(probe);
      const cover = await sendFile(blob, "cover.jpg");
      patch.img = cover.url;
      coverNote = " A cover was taken from the video.";
    }
  } catch (err) {
    coverNote = ` (${err.message || "could not read the video"} — check it plays below.)`;
  }

  if (!sameTarget()) {
    /* The editor moved on: write straight to the work the upload was started for. */
    if (!targetIsNew && targetId != null) {
      try {
        const res = await api(`/api/admin/works/${encodeURIComponent(String(targetId))}`, {
          method: "PATCH",
          headers: authHeaders(),
          body: JSON.stringify(patch),
        });
        const idx = works.findIndex((w) => String(w.id) === String(targetId));
        if (idx >= 0) works[idx] = res.work;
        renderList();
        setStatus(`Video for “${res.work.name}” uploaded and saved.`, "success");
      } catch (err) {
        setStatus(err.message || "Upload finished but could not be saved.", "error");
      }
    }
    return;
  }

  setMediaField("video", patch.video);
  if (patch.img) setMediaField("img", patch.img);
  if (patch.aspect) {
    const aspectInput = field("aspect");
    if (aspectInput) aspectInput.value = String(patch.aspect);
  }

  try {
    const saved = await persistMedia(patch);
    setStatus(`Video uploaded — ${savedNote(saved)}${coverNote}`, "success");
  } catch (err) {
    setStatus(err.message || "Upload finished but could not be saved — press Save.", "error");
  }
}

async function useFrameAsCover() {
  const video = els.videoPreview?.querySelector("video");
  if (!video) return;
  setStatus("Capturing frame…", "loading");
  try {
    if (video.readyState < 2) {
      await new Promise((resolve, reject) => {
        video.addEventListener("loadeddata", resolve, { once: true });
        video.addEventListener("error", () => reject(new Error("The video could not be loaded")), {
          once: true,
        });
        video.load();
      });
    }
    const blob = await frameToBlob(video);
    const cover = await sendFile(blob, "cover.jpg");
    setMediaField("img", cover.url);
    const saved = await persistMedia({ img: cover.url });
    setStatus(`Cover taken from the video — ${savedNote(saved)}`, "success");
  } catch (err) {
    setStatus(err.message || "Could not capture the frame.", "error");
  }
}

async function removeVideo() {
  if (!field("video")?.value) return;
  if (!window.confirm("Remove the video from this work? The cover stays.")) return;
  setMediaField("video", "");
  try {
    /* An empty string clears the field server-side. */
    const saved = await persistMedia({ video: "" });
    setStatus(`Video removed — ${savedNote(saved)}`, "success");
  } catch (err) {
    setStatus(err.message || "Could not remove the video.", "error");
  }
}

async function reseed() {
  if (
    !window.confirm(
      "Re-seed from static catalog? This overwrites server/data/works.json."
    )
  ) {
    return;
  }
  try {
    await api("/api/admin/seed?force=1", {
      method: "POST",
      headers: authHeaders(false),
    });
    selectedId = null;
    await loadWorks();
    els.editorForm.hidden = true;
    els.editorEmpty.hidden = false;
    setStatus("Re-seeded from catalog.", "success");
  } catch (err) {
    window.alert(err.message || "Seed failed");
  }
}

async function enter() {
  await api("/api/admin/me", { headers: authHeaders(false) });
  showShell();
  await loadWorks();
  if (works[0]) selectWork(works[0].id);
}

async function unlock(token) {
  setToken(token);
  try {
    await enter();
  } catch (err) {
    setToken("");
    showGate(err.status === 401 ? "Invalid token." : err.message || "Could not unlock.");
  }
}

function bind() {
  els.gateForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    unlock(els.gateToken?.value?.trim() || "");
  });

  document.querySelector('[data-action="logout"]')?.addEventListener("click", () => {
    setToken("");
    showGate();
  });

  document.querySelector('[data-action="new"]')?.addEventListener("click", startNew);
  document.querySelector('[data-action="seed"]')?.addEventListener("click", reseed);
  document.querySelector('[data-action="delete"]')?.addEventListener("click", deleteWork);
  document.querySelector('[data-action="duplicate"]')?.addEventListener("click", duplicateWork);

  els.editorForm?.addEventListener("submit", saveWork);

  els.search?.addEventListener("input", () => renderList());

  document.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filter = btn.getAttribute("data-filter") || "all";
      document.querySelectorAll("[data-filter]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderList();
    });
  });

  field("name")?.addEventListener("input", () => {
    if (els.editorTitle) els.editorTitle.textContent = field("name").value || "Untitled";
  });

  field("img")?.addEventListener("change", () => {
    setPreview(els.coverPreview, field("img").value, "cover");
  });
  field("video")?.addEventListener("change", () => {
    setPreview(els.videoPreview, field("video").value, "video");
    syncMediaButtons();
  });

  els.frameCoverBtn?.addEventListener("click", useFrameAsCover);
  els.removeVideoBtn?.addEventListener("click", removeVideo);
  els.cancelUploadBtn?.addEventListener("click", () => activeUpload?.abort());

  /* A long upload should not be lost to an accidental tab close. */
  window.addEventListener("beforeunload", (e) => {
    if (!activeUpload) return;
    e.preventDefault();
    e.returnValue = "";
  });

  field("channel")?.addEventListener("change", () => {
    const ch = field("channel").value;
    const src = field("source");
    if (!src) return;
    src.value = ch === "instagram" ? "instagram" : "local";
  });

  document.querySelectorAll("[data-upload]").forEach((input) => {
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      const target = input.getAttribute("data-upload");
      input.value = "";
      if (!file) return;
      if (target === "cover") uploadCover(file);
      else uploadVideo(file);
    });
  });
}

async function boot() {
  bind();
  const token = getToken();
  if (token) {
    await unlock(token);
    return;
  }
  /* A CMS without a password lets everyone straight in; one with a password
     answers "no" here and the gate is shown */
  const lock = document.querySelector('[data-action="logout"]');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await enter();
      if (lock) lock.hidden = true;
      return;
    } catch (err) {
      /* "No" from the server = it wants a password. Anything else is a
         hiccup on the way there: try again before giving up. */
      if (err.status === 401 || err.status === 429) {
        showGate();
        return;
      }
      if (attempt === 2) {
        showGate("Could not reach the server. Reload the page in a moment.");
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 900));
    }
  }
}

boot();
