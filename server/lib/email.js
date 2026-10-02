import { CONTACT_FROM, CONTACT_TO, RESEND_API_KEY } from "../config.js";

/**
 * Optionally send via Resend. Never throws — failures are logged.
 * @param {{ name: string, email: string, message: string }} payload
 * @returns {Promise<{ sent: boolean, skipped?: boolean, error?: string }>}
 */
export async function sendContactEmail(payload) {
  if (!RESEND_API_KEY) {
    console.log(
      "[contact] RESEND_API_KEY not set — email skipped (persisted only)"
    );
    console.log(
      `[contact] from=${payload.name} <${payload.email}>\n${payload.message}`
    );
    return { sent: false, skipped: true };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: CONTACT_FROM,
        to: [CONTACT_TO],
        reply_to: payload.email,
        subject: `Recreo — ${payload.name}`,
        text: `${payload.message}\n\n—\n${payload.name}\n${payload.email}`,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn("[contact] Resend failed:", res.status, detail);
      return { sent: false, error: `Resend ${res.status}` };
    }

    return { sent: true };
  } catch (err) {
    console.warn("[contact] Resend error:", err?.message || err);
    return { sent: false, error: String(err?.message || err) };
  }
}
