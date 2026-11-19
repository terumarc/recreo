import "./cms.css";
import { embedPageUrl, splitEmbed, youtubePageUrl } from "../data/youtube.js";
import { vimeoPageUrl } from "../data/vimeo.js";
import { MAX_PIECES, normalizePieces } from "../data/pieces.js";
import { slugify } from "../data/slug.js";
import { upload as blobUpload } from "@vercel/blob/client";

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
  editorMeta: document.querySelector("[data-editor-meta]"),
  viewWork: document.querySelector("[data-view-work]"),
  editorStatus: document.querySelector("[data-editor-status]"),
  coverPreview: document.querySelector("[data-cover-preview]"),
  videoPreview: document.querySelector("[data-video-preview]"),
  progress: document.querySelector("[data-upload-progress]"),
  progressFill: document.querySelector("[data-upload-fill]"),
  progressLabel: document.querySelector("[data-upload-label]"),
  frameCoverBtn: document.querySelector('[data-action="frame-cover"]'),
  removeVideoBtn: document.querySelector('[data-action="remove-video"]'),
  cancelUploadBtn: document.querySelector('[data-action="cancel-upload"]'),
  piecesBox: document.querySelector("[data-pieces]"),
  piecesList: document.querySelector("[data-pieces-list]"),
  piecesCount: document.querySelector("[data-pieces-count]"),
  pieceLink: document.querySelector("[data-piece-link]"),
  pieceProgress: document.querySelector("[data-piece-progress]"),
  pieceFill: document.querySelector("[data-piece-fill]"),
  pieceLabel: document.querySelector("[data-piece-label]"),
};

/**
 * Where the API lives when it is not on this same address (the deployed site:
 * pages on Vercel, API on its own host). Empty locally — Vite proxies /api.
 * File uploads use it directly, so multi-GB videos never pass through a proxy.
 */
const API_ORIGIN = String(import.meta.env.VITE_API_ORIGIN || "").replace(/\/+$/, "");

const VIDEO_EXT_RE = /\.(mp4|webm)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif|gif|svg)$/i;

/** The upload in progress (anything with abort()), so it can be cancelled. */
/** @type {{ abort: () => void } | null} */
let activeUpload = null;

/** Where uploads go, as the API reports it: "disk" (its own server) or
 *  "blob" (Vercel: the browser sends files straight to Vercel Blob). */
let storageMode = "disk";
let maxVideoMB = 0;

/** @type {object[]} */
let works = [];
/** @type {string | number | null} */
let selectedId = null;
/** @type {"all" | "film" | "instagram"} */
let filter = "all";
let isNew = false;
/** The further videos and photos of the work in the editor (src/data/pieces.js). */
let pieces = [];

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
  document.querySelector("[data-boot]")?.remove();
  els.gate.hidden = false;
  els.shell.hidden = true;
  if (els.gateError) {
    els.gateError.hidden = !message;
    els.gateError.textContent = message;
  }
}

function showShell() {
  document.querySelector("[data-boot]")?.remove();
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
  if (els.editorMeta) els.editorMeta.textContent = work.meta || "";
  /* Straight to the work as visitors see it (once it exists) */
  if (els.viewWork) {
    const exists = !isNew && work.id != null && work.id !== "";
    els.viewWork.hidden = !exists;
    if (exists) els.viewWork.href = `/work/${slugify(String(work.id))}`;
  }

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
  pieces = normalizePieces(work.pieces);
  renderPieces();
  if (els.pieceLink) els.pieceLink.value = "";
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
    /* Always sent: an empty list means the work has none */
    pieces,
    published: Boolean(field("published")?.checked),
  };
}

async function loadWorks() {
  const data = await api("/api/admin/works", { headers: authHeaders(false) });
  works = Array.isArray(data.works) ? data.works : [];
  renderList();
}

/** Another work in the editor starts at its top, not where the last one was left. */
function editorToTop() {
  const panel = document.querySelector('[data-panel="editor"]');
  if (!panel) return;
  /* Wide screens: the editor scrolls on its own. Narrow ones: it sits under
     the list, so the page goes to it. */
  if (panel.scrollHeight > panel.clientHeight + 1) panel.scrollTop = 0;
  else panel.scrollIntoView({ block: "start" });
}

async function selectWork(id, { stay = false } = {}) {
  const changed = String(id) !== String(selectedId) || isNew;
  isNew = false;
  selectedId = id;
  const work = works.find((w) => String(w.id) === String(id));
  if (!work) return;
  fillForm(work);
  renderList();
  if (changed && !stay) editorToTop();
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
  editorToTop();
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
        : fields.includes("pieces")
          ? "One of the extra videos or photos could not be read. Remove it and add it again."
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

/** The two progress bars: the main video's, and the one for a work's further pieces. */
const BARS = {
  main: () => ({ box: els.progress, fill: els.progressFill, label: els.progressLabel }),
  piece: () => ({ box: els.pieceProgress, fill: els.pieceFill, label: els.pieceLabel }),
};

function showProgress(visible, which = "main") {
  const { box } = BARS[which]();
  if (box) box.hidden = !visible;
}

function setProgress(loaded, total, which = "main", prefix = "Uploading…") {
  const { fill, label } = BARS[which]();
  const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
  if (fill) fill.style.transform = `scaleX(${ratio})`;
  if (label) {
    label.textContent = total
      ? `${prefix} ${Math.round(ratio * 100)}% · ${formatBytes(loaded)} of ${formatBytes(total)}`
      : prefix;
  }
}

/**
 * Streams a file to the server (no size cap in the browser, real progress).
 * @param {Blob} file
 * @param {string} name
 * @param {{ onProgress?: (loaded: number, total: number) => void }} [opts]
 * @returns {Promise<{ url: string, size: number }>}
 */
function sendFile(file, name, opts = {}) {
  return storageMode === "blob" ? sendToBlob(file, name, opts) : sendToServer(file, name, opts);
}

/** Vercel: straight from the browser to Vercel Blob, the API only signs it off. */
async function sendToBlob(file, name, { onProgress } = {}) {
  const video = VIDEO_EXT_RE.test(name);
  if (video && maxVideoMB && file.size > maxVideoMB * 1024 * 1024) {
    throw new Error(
      `Videos can be up to ${maxVideoMB} MB here (this one is ${formatBytes(file.size)}). Put it on Vimeo and paste its link instead.`
    );
  }
  const clean = String(name || "file").replace(/\\/g, "/").split("/").pop();
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot).toLowerCase() : "";
  const stem = slugify(dot > 0 ? clean.slice(0, dot) : clean).slice(0, 60) || "file";
  const controller = new AbortController();
  activeUpload = controller;
  try {
    const blob = await blobUpload(`uploads/${stem}${ext}`, file, {
      access: "public",
      handleUploadUrl: "/api/admin/blob-upload",
      headers: { Authorization: `Bearer ${getToken()}` },
      multipart: file.size > 8 * 1024 * 1024,
      abortSignal: controller.signal,
      onUploadProgress: ({ loaded, total }) => onProgress?.(loaded, total || file.size),
    });
    return { ok: true, url: blob.url, size: file.size };
  } catch (err) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error("Upload cancelled."), { cancelled: true });
    }
    const msg = String(err?.message || "");
    if (/401|unauthori/i.test(msg)) throw new Error("Session expired — unlock the CMS again.");
    throw new Error(msg.replace(/^Vercel Blob:\s*/i, "") || "Upload failed.");
  } finally {
    if (activeUpload === controller) activeUpload = null;
  }
}

/** Own server: streams a file to it (no size cap in the browser, real progress). */
function sendToServer(file, name, { onProgress } = {}) {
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

/* ---------- A work's further videos and photos ---------- */

/** Long side (px) and weight above which a photo is made lighter before upload. */
const PHOTO_MAX_SIDE = 2560;
const PHOTO_LIGHT_BYTES = 1.2 * 1024 * 1024;

function pieceLabel(piece) {
  if (piece.image) {
    const kind = /\.gif(\?|$)/i.test(piece.image) ? "GIF" : "Photo";
    return { kind, href: piece.image, text: piece.image.split("/").pop() };
  }
  if (piece.video) return { kind: "Video", href: piece.video, text: piece.video.split("/").pop() };
  if (piece.youtube) {
    return { kind: "YouTube", href: youtubePageUrl(piece.youtube), text: piece.youtube };
  }
  return { kind: "Vimeo", href: vimeoPageUrl(piece.vimeo), text: piece.vimeo };
}

function renderPieces() {
  const list = els.piecesList;
  if (!list) return;
  list.innerHTML = "";
  const countText = pieces.length ? `(${pieces.length})` : "";
  if (els.piecesCount) els.piecesCount.textContent = countText;
  const topCount = document.querySelector("[data-pieces-count-top]");
  if (topCount) topCount.textContent = countText;

  /* The main film first, so the order reads whole (it is set in the form above) */
  if (pieces.length) {
    const cover = field("img")?.value?.trim() || "";
    const main = document.createElement("li");
    main.className = "cms-piece cms-piece--main";
    main.innerHTML = `
      <span></span>
      <span class="cms-piece__thumb">${
        cover ? `<img src="${escapeAttr(cover)}" alt="" loading="lazy" />` : "Main"
      }</span>
      <span class="cms-piece__body">
        <p class="cms-piece__what">Main film — always first. Set above (Video file / Vimeo or YouTube).</p>
      </span>`;
    list.appendChild(main);
  }

  pieces.forEach((piece, index) => {
    const { kind, href, text } = pieceLabel(piece);
    const thumb = piece.image || piece.poster || "";
    const li = document.createElement("li");
    li.className = "cms-piece";
    li.dataset.pieceIndex = String(index);
    li.innerHTML = `
      <span class="cms-piece__grip" title="Drag to reorder" aria-hidden="true">⋮⋮</span>
      <span class="cms-piece__thumb">${
        thumb
          ? `<img src="${escapeAttr(thumb)}" alt="" loading="lazy" draggable="false" />`
          : piece.video
            ? `<video src="${escapeAttr(piece.video)}#t=0.5" muted playsinline preload="metadata"></video>`
            : escapeHtml(kind)
      }</span>
      <span class="cms-piece__body">
        <p class="cms-piece__what">${index + 1}. ${escapeHtml(kind)} ·
          <a href="${escapeAttr(href)}" target="_blank" rel="noopener" draggable="false">${escapeHtml(text)}</a></p>
        <input class="cms-input cms-piece__caption" value="${escapeAttr(piece.caption || "")}"
          placeholder="Caption (optional)" maxlength="300" aria-label="Caption of material ${index + 1}" />
      </span>
      <span class="cms-piece__tools">
        <button type="button" class="cms-btn" data-piece-move="-1" aria-label="Move up" ${index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="cms-btn" data-piece-move="1" aria-label="Move down" ${index === pieces.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="cms-btn cms-btn--danger" data-piece-remove aria-label="Remove">✕</button>
      </span>`;
    li.querySelector("[data-piece-move='-1']").addEventListener("click", () => movePiece(index, index - 1));
    li.querySelector("[data-piece-move='1']").addEventListener("click", () => movePiece(index, index + 1));
    li.querySelector("[data-piece-remove]").addEventListener("click", () => removePiece(index));
    li.querySelector(".cms-piece__caption").addEventListener("change", (e) => {
      captionPiece(index, e.target.value);
    });

    /* Dragged by its handle only: the row itself must stay a normal place to
       type a caption and select text */
    const grip = li.querySelector(".cms-piece__grip");
    grip.addEventListener("pointerdown", () => {
      li.draggable = true;
    });
    grip.addEventListener("pointerup", () => {
      li.draggable = false;
    });
    li.addEventListener("dragstart", (e) => {
      dragFrom = index;
      li.classList.add("is-dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(index));
    });
    li.addEventListener("dragend", () => {
      li.draggable = false;
      dragFrom = null;
      clearDropMarks();
      li.classList.remove("is-dragging");
    });
    list.appendChild(li);
  });
}

/* ---- Reordering by drag: which row, and which side of it, the pointer is on ---- */

/** Index of the row being dragged (null when none is). */
let dragFrom = null;

function clearDropMarks() {
  els.piecesList
    ?.querySelectorAll(".is-before, .is-after")
    .forEach((el) => el.classList.remove("is-before", "is-after"));
}

/** Where a dragged row would land: the gap it is over, as an index 0…n. */
function dropGapAt(clientY) {
  const rows = [...(els.piecesList?.querySelectorAll("[data-piece-index]") || [])];
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    if (clientY < box.top + box.height / 2) return { gap: Number(row.dataset.pieceIndex), row, side: "before" };
  }
  const last = rows[rows.length - 1];
  return { gap: rows.length, row: last, side: "after" };
}

function bindPieceDrag() {
  const list = els.piecesList;
  if (!list) return;
  list.addEventListener("dragover", (e) => {
    if (dragFrom == null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const { row, side } = dropGapAt(e.clientY);
    clearDropMarks();
    row?.classList.add(side === "before" ? "is-before" : "is-after");
  });
  list.addEventListener("drop", (e) => {
    if (dragFrom == null) return;
    e.preventDefault();
    const from = dragFrom;
    const { gap } = dropGapAt(e.clientY);
    dragFrom = null;
    clearDropMarks();
    /* Taking the row out shifts the gaps after it by one */
    movePiece(from, gap > from ? gap - 1 : gap);
  });
}

/** Write the list as it is now (existing works save at once, like cover and video). */
async function savePieces(what) {
  try {
    const saved = await persistMedia({ pieces });
    setStatus(`${what} — ${savedNote(saved)}`, "success");
  } catch (err) {
    setStatus(err.message || "Could not save — press Save.", "error");
  }
}

/** Move a material to another place in the list. */
function movePiece(from, to) {
  if (to < 0 || to >= pieces.length || to === from) return;
  const next = pieces.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  pieces = next;
  renderPieces();
  savePieces("Order changed");
}

function removePiece(index) {
  const { kind } = pieceLabel(pieces[index]);
  if (!window.confirm(`Remove this ${kind.toLowerCase()} from the work?`)) return;
  pieces = pieces.filter((_, i) => i !== index);
  renderPieces();
  savePieces(`${kind} removed`);
}

function captionPiece(index, value) {
  const caption = String(value || "").trim();
  pieces = pieces.map((piece, i) => {
    if (i !== index) return piece;
    const next = { ...piece };
    if (caption) next.caption = caption;
    else delete next.caption;
    return next;
  });
  savePieces("Caption changed");
}

/**
 * Adds pieces to the work an upload was started for — the one in the editor,
 * or, when the editor has moved on meanwhile, straight to that work.
 */
async function addPieces(target, added, what) {
  if (!added.length) return;
  if (selectedId === target.id && isNew === target.isNew) {
    pieces = [...pieces, ...added].slice(0, MAX_PIECES);
    renderPieces();
    await savePieces(what);
    return;
  }
  if (target.isNew || target.id == null) return;
  try {
    const work = works.find((w) => String(w.id) === String(target.id));
    const next = [...normalizePieces(work?.pieces), ...added].slice(0, MAX_PIECES);
    const res = await api(`/api/admin/works/${encodeURIComponent(String(target.id))}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ pieces: next }),
    });
    const idx = works.findIndex((w) => String(w.id) === String(target.id));
    if (idx >= 0) works[idx] = res.work;
    renderList();
    setStatus(`${what} for “${res.work.name}” — saved.`, "success");
  } catch (err) {
    setStatus(err.message || "Upload finished but could not be saved.", "error");
  }
}

function roomForPieces(count = 1) {
  if (pieces.length + count <= MAX_PIECES) return true;
  setStatus(`A work can have up to ${MAX_PIECES} extra videos and photos.`, "error");
  return false;
}

/** A photo's size, and a lighter copy of it when it is a heavy JPEG. */
async function preparePhoto(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { blob: file, name: file.name, aspect: undefined };
  }
  const { width, height } = bitmap;
  const aspect = width && height ? Number((width / height).toFixed(4)) : undefined;
  const side = Math.max(width, height);
  const isJpeg = /\.jpe?g$/i.test(file.name);
  if (!isJpeg || (side <= PHOTO_MAX_SIDE && file.size <= PHOTO_LIGHT_BYTES)) {
    bitmap.close?.();
    return { blob: file, name: file.name, aspect };
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / side);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  /* Only if it really came out lighter */
  if (!blob || blob.size >= file.size) return { blob: file, name: file.name, aspect };
  return { blob, name: file.name, aspect };
}

/** A run of uploads is going (also between two files, when nothing is being sent). */
let piecesBusy = false;

/**
 * Upload several materials at once — photos, GIFs and videos mixed — and add
 * them to the work in the order they were given. What was uploaded before an
 * error or a cancel is kept.
 */
async function uploadPieces(files) {
  const isVideo = (f) => VIDEO_EXT_RE.test(f.name);
  const usable = files.filter((f) => IMAGE_EXT_RE.test(f.name) || isVideo(f));
  const skipped = files.length - usable.length;
  if (!usable.length) {
    setStatus(
      "Nothing to add: pictures must be JPG, PNG, WebP, AVIF or GIF, and videos MP4 (H.264) or WebM.",
      "error"
    );
    return;
  }
  if (!roomForPieces(usable.length)) return;
  if (activeUpload || piecesBusy) {
    setStatus("Another upload is still running.", "error");
    return;
  }

  const target = { id: selectedId, isNew };
  const added = [];
  let stopped = "";
  piecesBusy = true;
  setStatus(
    `Uploading ${usable.length} file${usable.length === 1 ? "" : "s"} — keep this tab open.`,
    "loading"
  );
  showProgress(true, "piece");

  for (let i = 0; i < usable.length; i += 1) {
    const file = usable[i];
    const prefix = `${i + 1} of ${usable.length} · ${file.name} ·`;
    const onProgress = (loaded, total) => setProgress(loaded, total, "piece", prefix);
    setProgress(0, 0, "piece", prefix);
    try {
      if (isVideo(file)) {
        const data = await sendFile(file, file.name, { onProgress });
        const piece = { video: data.url };
        /* Its shape, and a frame to show before it is played */
        try {
          const probe = await probeVideo(data.url, {
            seekTo: (duration) => Math.min(1.5, duration * 0.25),
          });
          if (probe.videoWidth && probe.videoHeight) {
            piece.aspect = Number((probe.videoWidth / probe.videoHeight).toFixed(4));
          }
          const cover = await sendFile(await frameToBlob(probe), "piece-cover.jpg");
          piece.poster = cover.url;
        } catch {
          /* It still plays: it just has no still of its own */
        }
        added.push(piece);
      } else {
        const { blob, name, aspect } = await preparePhoto(file);
        const data = await sendFile(blob, name, { onProgress });
        added.push(aspect ? { image: data.url, aspect } : { image: data.url });
      }
    } catch (err) {
      stopped = err.cancelled ? "cancelled" : err.message || "the upload failed";
      break;
    }
  }

  showProgress(false, "piece");
  piecesBusy = false;

  const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const videos = added.filter((p) => p.video).length;
  const parts = [];
  if (added.length - videos) parts.push(count(added.length - videos, "picture"));
  if (videos) parts.push(count(videos, "video"));
  const notes = [];
  if (skipped) notes.push(`${count(skipped, "file")} skipped (not a picture or MP4 / WebM)`);
  if (stopped) notes.push(`stopped at file ${added.length + 1}: ${stopped}`);
  const note = notes.length ? ` (${notes.join("; ")})` : "";

  if (!added.length) {
    setStatus(`Nothing was added${note}.`, stopped === "cancelled" ? "" : "error");
    return;
  }
  await addPieces(target, added, `${parts.join(" and ")} added${note}`);
}

async function addPieceLink() {
  const value = els.pieceLink?.value?.trim() || "";
  if (!value) {
    els.pieceLink?.focus();
    return;
  }
  const { vimeo, youtube } = splitEmbed(value);
  if (!vimeo && !youtube) {
    setStatus("That is not a Vimeo or YouTube link. Paste the video's address.", "error");
    return;
  }
  if (!roomForPieces()) return;
  els.pieceLink.value = "";
  await addPieces(
    { id: selectedId, isNew },
    [youtube ? { youtube } : { vimeo }],
    `${youtube ? "YouTube" : "Vimeo"} video added`
  );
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
      "Replace every work with the starter catalogue? What you changed here — texts, order, materials — is lost, and it cannot be undone."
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
    setStatus("Catalogue reset.", "success");
  } catch (err) {
    window.alert(err.message || "Seed failed");
  }
}

async function enter() {
  const me = await api("/api/admin/me", { headers: authHeaders(false) });
  storageMode = me?.storage === "blob" ? "blob" : "disk";
  maxVideoMB = Number(me?.maxVideoMB) || 0;
  showShell();
  await loadWorks();
  if (works[0]) selectWork(works[0].id, { stay: true });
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
  field("meta")?.addEventListener("input", () => {
    if (els.editorMeta) els.editorMeta.textContent = field("meta").value;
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
  document
    .querySelector('[data-action="cancel-piece-upload"]')
    ?.addEventListener("click", () => activeUpload?.abort());

  document.querySelectorAll("[data-piece-upload]").forEach((input) => {
    input.addEventListener("change", () => {
      const files = [...(input.files || [])];
      input.value = "";
      if (files.length) uploadPieces(files);
    });
  });

  /* Files dropped anywhere on the Materials block are uploaded too */
  const box = els.piecesBox;
  if (box) {
    const carriesFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
    let depth = 0;
    box.addEventListener("dragenter", (e) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth += 1;
      box.classList.add("is-drop");
    });
    box.addEventListener("dragover", (e) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    box.addEventListener("dragleave", (e) => {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) box.classList.remove("is-drop");
    });
    box.addEventListener("drop", (e) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0;
      box.classList.remove("is-drop");
      const files = [...(e.dataTransfer.files || [])];
      if (files.length) uploadPieces(files);
    });
    /* A file dropped just outside must not make the browser leave the CMS for it */
    window.addEventListener("dragover", (e) => {
      if (carriesFiles(e)) e.preventDefault();
    });
    window.addEventListener("drop", (e) => {
      if (carriesFiles(e)) e.preventDefault();
    });
  }
  bindPieceDrag();

  /* The head stays on screen while the form scrolls: each part stops just
     under it, however tall it is on this screen */
  const head = document.querySelector(".cms-editor__head");
  if (head && typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      els.editorForm?.style.setProperty("--head-h", `${Math.ceil(head.offsetHeight)}px`);
    }).observe(head);
  }

  /* The tabs under the title go straight to each part of the work */
  document.querySelectorAll("[data-goto]").forEach((tab) => {
    tab.addEventListener("click", () => {
      document
        .querySelector(`[data-section="${tab.getAttribute("data-goto")}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  document.querySelector('[data-action="piece-link"]')?.addEventListener("click", addPieceLink);
  els.pieceLink?.addEventListener("keydown", (e) => {
    /* Enter adds the link; it must not submit (save) the whole form */
    if (e.key !== "Enter") return;
    e.preventDefault();
    addPieceLink();
  });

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
