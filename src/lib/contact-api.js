/**
 * Shared contact form → POST /api/contact helper.
 */

/**
 * @param {HTMLFormElement} form
 * @param {{ statusEl?: HTMLElement | null, submitBtn?: HTMLElement | null }} [opts]
 * @returns {Promise<boolean>}
 */
export async function submitContactForm(form, { statusEl, submitBtn } = {}) {
  const data = new FormData(form);
  const name = String(data.get("name") || "").trim();
  const email = String(data.get("email") || "").trim();
  const message = String(data.get("message") || "").trim();
  const website = String(data.get("website") || "").trim();
  const company = String(data.get("company") || "").trim();

  /* Same rules as the server (server/lib/validate.js), told at each field */
  const local = checkFields({ name, email, message });
  showFieldErrors(form, local);
  if (Object.keys(local).length) {
    setStatus(statusEl, "Check the marked lines.", "error");
    form.querySelector('[aria-invalid="true"]')?.focus();
    return false;
  }

  const btn = submitBtn || form.querySelector('[type="submit"]');
  const prevLabel = btn?.innerHTML;
  setBusy(btn, true);
  setStatus(statusEl, "Sending…", "loading");

  try {
    const res = await fetch("/api/contact", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ name, email, message, website, company }),
    });

    let payload = null;
    try {
      payload = await res.json();
    } catch {
      /* ignore */
    }

    if (res.status === 429) {
      setStatus(statusEl, "Too many messages — try again shortly.", "error");
      return false;
    }

    if (!res.ok || !payload?.ok) {
      const server = Array.isArray(payload?.fields) ? fromServer(payload.fields) : {};
      if (Object.keys(server).length) {
        showFieldErrors(form, server);
        setStatus(statusEl, "Check the marked lines.", "error");
        return false;
      }
      const msg =
        payload?.error === "Validation failed"
          ? "Please check your details and try again."
          : "Could not send. Try again or email hello.recreo@gmail.com.";
      setStatus(statusEl, msg, "error");
      return false;
    }

    form.reset();
    setStatus(statusEl, "Sent. We will write back soon.", "success");
    return true;
  } catch {
    setStatus(
      statusEl,
      "Network error. Try again or email hello.recreo@gmail.com.",
      "error"
    );
    return false;
  } finally {
    setBusy(btn, false, prevLabel);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MESSAGES = {
  name: "Add your name",
  email: "Add an email we can reply to",
  emailShape: "That email looks incomplete",
  message: "Tell us a little more",
  name_too_long: "A shorter name, please",
  email_too_long: "That email is too long",
  message_too_long: "Keep it under 5,000 characters",
};

/** @returns {Record<string, string>} field name → what to fix */
function checkFields({ name, email, message }) {
  const out = {};
  if (name.length < 2) out.name = MESSAGES.name;
  else if (name.length > 120) out.name = MESSAGES.name_too_long;
  if (!email) out.email = MESSAGES.email;
  else if (!EMAIL_RE.test(email)) out.email = MESSAGES.emailShape;
  else if (email.length > 200) out.email = MESSAGES.email_too_long;
  if (message.length < 4) out.message = MESSAGES.message;
  else if (message.length > 5000) out.message = MESSAGES.message_too_long;
  return out;
}

/** The server's codes ("name", "email_too_long"…) → field name → what to fix */
function fromServer(codes) {
  const out = {};
  for (const code of codes) {
    const field = String(code).split("_")[0];
    if (!["name", "email", "message"].includes(field) || out[field]) continue;
    out[field] = MESSAGES[code] || (field === "email" ? MESSAGES.emailShape : MESSAGES[field]);
  }
  return out;
}

/**
 * Mark each field that needs fixing and say why under it; clear the rest.
 * The note goes away as soon as that field is written in again.
 * @param {HTMLFormElement} form
 * @param {Record<string, string>} errors
 */
export function showFieldErrors(form, errors) {
  for (const field of ["name", "email", "message"]) {
    const input = form.elements.namedItem(field);
    if (!(input instanceof HTMLElement)) continue;
    const id = `${input.id || `contact-${field}`}-error`;
    let note = form.querySelector(`#${CSS.escape(id)}`);
    const text = errors[field] || "";
    if (!note && text) {
      note = document.createElement("span");
      note.id = id;
      note.className = "postcard__error";
      input.insertAdjacentElement("afterend", note);
      input.addEventListener("input", () => {
        input.removeAttribute("aria-invalid");
        note.textContent = "";
        note.hidden = true;
      });
    }
    if (text) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", id);
    } else {
      input.removeAttribute("aria-invalid");
    }
    if (note) {
      note.textContent = text;
      note.hidden = !text;
    }
  }
}

/**
 * @param {HTMLElement | null | undefined} el
 * @param {string} text
 * @param {"loading" | "success" | "error" | ""} [kind]
 */
function setStatus(el, text, kind = "") {
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
  el.dataset.state = kind || "";
}

/**
 * @param {HTMLElement | null | undefined} btn
 * @param {boolean} busy
 * @param {string} [label]
 */
function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.toggleAttribute("disabled", busy);
  btn.setAttribute("aria-busy", busy ? "true" : "false");
  if (busy) btn.textContent = "Sending…";
  else if (label != null) btn.innerHTML = label;
}
