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

async function resend(body, tag) {
  if (!RESEND_API_KEY) return { sent: false, skipped: true };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: CONTACT_FROM, ...body }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`[${tag}] Resend failed:`, res.status, detail);
      return { sent: false, error: `Resend ${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.warn(`[${tag}] Resend error:`, err?.message || err);
    return { sent: false, error: String(err?.message || err) };
  }
}

/**
 * A new sign-up on /network, to the studio's inbox. Replying answers the
 * person directly. Never throws.
 * @param {Record<string, any>} p the stored sign-up
 */
export async function sendNetworkAlert(p) {
  const lines = [
    `${p.name} — ${p.role}${p.also?.length ? ` (también ${p.also.join(", ")})` : ""}`,
    `${p.city}${p.travel === true ? " · viaja" : p.travel === false ? " · no viaja" : ""}`,
    p.experience ? `Experiencia: ${p.experience}` : "",
    "",
    `Reel: ${p.reel}`,
    p.instagram ? `Instagram: https://instagram.com/${p.instagram}` : "",
    `Email: ${p.email}`,
    p.phone ? `Teléfono: ${p.phone}` : "",
    p.gear ? `Equipo propio: ${p.gear}` : "",
    p.referral ? `Recomienda a: ${p.referral}` : "",
    p.note ? `\n${p.note}` : "",
    "",
    "—",
    "Toda la red en /admin → Red",
  ].filter((l, i, all) => l !== "" || all[i - 1] !== "");
  return resend(
    {
      to: [CONTACT_TO],
      reply_to: p.email,
      subject: `Red Recreo — ${p.name}, ${p.role} (${p.city})`,
      text: lines.join("\n"),
    },
    "network"
  );
}

/**
 * A short thank-you to the person who signed up. Resend's shared test sender
 * (onboarding@resend.dev) can only write to the account's own address, so
 * this only goes out once CONTACT_FROM is an address on a verified domain.
 * @param {Record<string, any>} p
 */
export async function sendNetworkWelcome(p) {
  if (/resend\.dev/i.test(CONTACT_FROM)) return { sent: false, skipped: true };
  const first = String(p.name).split(" ")[0];
  return resend(
    {
      to: [p.email],
      reply_to: CONTACT_TO,
      subject: "You're in the RECREO® network",
      text: [
        `Hi ${first},`,
        "",
        "Thanks for joining the RECREO® network. We've got your details and we'll go through your work properly.",
        "When we have a project that fits what you do, we'll get in touch.",
        "",
        "If you want to change anything or be removed, just reply to this email and we'll sort it.",
        "",
        "We like to work. But seriously.",
        "RECREO® · Barcelona & Madrid",
        "recreostudios.com",
      ].join("\n"),
    },
    "network"
  );
}
