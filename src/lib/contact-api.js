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

  if (!name || !email || !message) {
    setStatus(statusEl, "Please fill in all fields.", "error");
    return false;
  }

  const btn = submitBtn || form.querySelector('[type="submit"]');
  const prevLabel = btn?.textContent;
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
      const msg =
        payload?.error === "Validation failed"
          ? "Please check your details and try again."
          : "Could not send. Try again or email hello.recreo@gmail.com.";
      setStatus(statusEl, msg, "error");
      return false;
    }

    form.reset();
    setStatus(statusEl, "Message sent — thank you.", "success");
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
  else if (label != null) btn.textContent = label;
}
