import { Hono } from "hono";
import { requireAdmin } from "../lib/auth.js";
import { db, dbConfigured, DbError, isUuid } from "../lib/supabase.js";
import { readJson, writeJson } from "../lib/store.js";
import { SITE_FILE, RESEND_API_KEY, CONTACT_TO, NETWORK_DIR } from "../config.js";
import { loadContactsDb } from "../lib/db.js";
import { readRecords, writeRecord, deleteRecord } from "../lib/store.js";
import { SITE_TEXTS, SITE_TEXT_MAX } from "../../src/data/site-texts.js";

/**
 * The private panel's own routes (/api/panel/*), behind the same password
 * as the works CMS:
 *   contactos     the outreach CRM (Supabase: recreo.contactos), also behind
 *                 the Captación desk: subject, message, follow-up, the brand
 *                 analysis and when each email was approved and sent
 *   presupuestos  quotes (recreo.presupuestos)
 *   estudio       studio details printed on every quote (recreo.ajustes)
 *   textos        general copy of the public site (data/site.json)
 *   mensajes      what people sent from the Contact postcard (contacts.json),
 *                 newest first, and whether those also go out by email
 *   red           the professionals who joined from /network: list, mark
 *                 (estado + nota) and remove for good when someone asks
 * The public site reads the texts from GET /api/site (siteRoutes below).
 */

export const ESTADOS_CONTACTO = [
  "Por contactar",
  "Contactado",
  "Recordatorio enviado",
  "Respondió",
  "Reunión",
  "Propuesta enviada",
  "Cerrado",
  "Descartado",
];
export const TIPOS_CONTACTO = ["Marca", "Agencia"];
export const CANALES = ["Email", "LinkedIn", "Instagram", "WhatsApp", "Teléfono", "Otro"];
export const ESTADOS_RED = ["Nuevo", "Revisado", "Contactado", "Ha trabajado con nosotros", "Descartado"];
export const ESTADOS_PRESUPUESTO = ["Borrador", "Enviado", "Aceptado", "Rechazado"];

class BadRequest extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/* ---------- small validators ---------- */

function str(value, { max = 2000, field } = {}) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string" && typeof value !== "number") {
    throw new BadRequest(`${field}: valor no válido`);
  }
  const s = String(value).trim();
  if (s.length > max) throw new BadRequest(`${field}: máximo ${max} caracteres`);
  return s === "" ? null : s;
}

function oneOf(value, list, field) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!list.includes(value)) throw new BadRequest(`${field}: valor no válido`);
  return value;
}

function date(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) {
    throw new BadRequest(`${field}: fecha no válida`);
  }
  return s;
}

/** A moment in time (ISO 8601), or `true` for "now" */
function moment(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === false) return null;
  if (value === true) return new Date().toISOString();
  const t = Date.parse(String(value));
  if (Number.isNaN(t)) throw new BadRequest(`${field}: fecha no válida`);
  return new Date(t).toISOString();
}

function num(value, { min = 0, max = 1e9, field, int = false } = {}) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new BadRequest(`${field}: número no válido`);
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}

function clean(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function contactoFromBody(body, { creating }) {
  const out = clean({
    empresa: str(body.empresa, { max: 200, field: "Empresa" }),
    tipo: oneOf(body.tipo, TIPOS_CONTACTO, "Tipo"),
    estado: oneOf(body.estado, ESTADOS_CONTACTO, "Estado"),
    contacto: str(body.contacto, { max: 200, field: "Contacto" }),
    cargo: str(body.cargo, { max: 200, field: "Cargo" }),
    canal: oneOf(body.canal, CANALES, "Canal"),
    email: str(body.email, { max: 320, field: "Email" }),
    perfil: str(body.perfil, { max: 500, field: "Perfil" }),
    telefono: str(body.telefono, { max: 60, field: "Teléfono" }),
    proximo_seguimiento: date(body.proximo_seguimiento, "Próximo seguimiento"),
    ciudad: str(body.ciudad, { max: 120, field: "Ciudad" }),
    sector: str(body.sector, { max: 200, field: "Sector" }),
    por_que_encaja: str(body.por_que_encaja, { max: 4000, field: "Por qué encaja" }),
    asunto: str(body.asunto, { max: 300, field: "Asunto" }),
    mensaje: str(body.mensaje, { max: 8000, field: "Mensaje" }),
    recordatorio: str(body.recordatorio, { max: 4000, field: "Recordatorio" }),
    analisis: str(body.analisis, { max: 4000, field: "Cómo es la marca" }),
    proyecto: str(body.proyecto, { max: 500, field: "Proyecto" }),
    aprobado_en: moment(body.aprobado_en, "Aprobado"),
    enviado_en: moment(body.enviado_en, "Enviado"),
    web: str(body.web, { max: 500, field: "Web" }),
    notas: str(body.notas, { max: 8000, field: "Notas" }),
  });
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) {
    throw new BadRequest("Email: dirección no válida");
  }
  if (creating && !out.empresa) throw new BadRequest("La empresa es obligatoria");
  if (!creating && "empresa" in out && !out.empresa) throw new BadRequest("La empresa es obligatoria");
  if (out.estado === null) out.estado = "Por contactar";
  return out;
}

function lineasFromBody(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new BadRequest("Conceptos: formato no válido");
  if (value.length > 100) throw new BadRequest("Máximo 100 conceptos");
  return value.map((l, i) => {
    const n = i + 1;
    return {
      concepto: str(l?.concepto, { max: 300, field: `Concepto ${n}` }) || "",
      descripcion: str(l?.descripcion, { max: 3000, field: `Descripción ${n}` }) || "",
      cantidad: num(l?.cantidad ?? 1, { min: 0, max: 1e6, field: `Cantidad ${n}` }),
      precio: num(l?.precio ?? 0, { min: -1e8, max: 1e8, field: `Precio ${n}` }),
    };
  });
}

function presupuestoFromBody(body) {
  const out = clean({
    contacto_id:
      body.contacto_id === undefined
        ? undefined
        : body.contacto_id === null || body.contacto_id === ""
          ? null
          : isUuid(body.contacto_id)
            ? body.contacto_id
            : (() => {
                throw new BadRequest("Contacto no válido");
              })(),
    titulo: body.titulo === undefined ? undefined : str(body.titulo, { max: 300, field: "Título" }) || "",
    cliente_nombre: str(body.cliente_nombre, { max: 200, field: "Nombre del cliente" }),
    cliente_empresa: str(body.cliente_empresa, { max: 200, field: "Empresa del cliente" }),
    cliente_email: str(body.cliente_email, { max: 320, field: "Email del cliente" }),
    cliente_nif: str(body.cliente_nif, { max: 40, field: "NIF del cliente" }),
    cliente_direccion: str(body.cliente_direccion, { max: 500, field: "Dirección del cliente" }),
    fecha: date(body.fecha, "Fecha"),
    validez_dias: num(body.validez_dias, { min: 0, max: 365, int: true, field: "Validez" }),
    estado: oneOf(body.estado, ESTADOS_PRESUPUESTO, "Estado"),
    lineas: lineasFromBody(body.lineas),
    descuento: num(body.descuento, { min: 0, max: 100, field: "Descuento" }),
    iva: num(body.iva, { min: 0, max: 100, field: "IVA" }),
    irpf: num(body.irpf, { min: 0, max: 100, field: "IRPF" }),
    notas: str(body.notas, { max: 8000, field: "Notas" }),
    condiciones: str(body.condiciones, { max: 8000, field: "Condiciones" }),
  });
  if (out.fecha === null) delete out.fecha;
  if (out.estado === null) out.estado = "Borrador";
  return out;
}

const ESTUDIO_FIELDS = ["nombre", "titular", "nif", "direccion", "email", "telefono", "web", "iban", "condiciones"];

async function nextNumero() {
  const year = new Date().getFullYear();
  const rows = await db(
    `presupuestos?select=numero&numero=like.${year}-*&order=numero.desc&limit=1`
  );
  const last = rows?.[0]?.numero;
  const n = last ? Number(String(last).split("-")[1]) + 1 : 1;
  return `${year}-${String(Number.isFinite(n) ? n : 1).padStart(3, "0")}`;
}

/* ---------- routes ---------- */

export const panelRoutes = new Hono();

panelRoutes.use("*", async (c, next) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  await next();
});

panelRoutes.onError((err, c) => {
  if (err instanceof BadRequest || err instanceof DbError) {
    return c.json({ ok: false, error: err.message }, err.status);
  }
  if (err?.name === "SyntaxError") {
    return c.json({ ok: false, error: "Petición no válida" }, 400);
  }
  console.error("[panel]", err);
  return c.json({ ok: false, error: "Error interno" }, 500);
});

panelRoutes.get("/estado", (c) =>
  c.json({ ok: true, db: dbConfigured(), estados: ESTADOS_CONTACTO, tipos: TIPOS_CONTACTO, canales: CANALES, estadosPresupuesto: ESTADOS_PRESUPUESTO })
);

/* Messages from the Contact postcard */
panelRoutes.get("/mensajes", async (c) => {
  const store = await loadContactsDb();
  const mensajes = [...(store.submissions || [])]
    .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))
    .map(({ id, name, email, message, createdAt }) => ({ id, name, email, message, createdAt }));
  return c.json({ ok: true, mensajes, email: { activo: Boolean(RESEND_API_KEY), a: CONTACT_TO } });
});

/* Red: sign-ups from /network */
panelRoutes.get("/red", async (c) => {
  const red = (await readRecords(NETWORK_DIR)).sort((x, y) =>
    String(y.createdAt).localeCompare(String(x.createdAt))
  );
  return c.json({ ok: true, red, estados: ESTADOS_RED, email: { activo: Boolean(RESEND_API_KEY), a: CONTACT_TO } });
});

panelRoutes.patch("/red/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Persona no válida");
  const body = await c.req.json();
  const estado = oneOf(body.estado, ESTADOS_RED, "Estado");
  const nota = str(body.nota, { max: 2000, field: "Nota" });
  const current = (await readRecords(NETWORK_DIR)).find((r) => r.id === id);
  if (!current) return c.json({ ok: false, error: "No existe esa persona" }, 404);
  const next = { ...current };
  if (estado !== undefined) next.estado = estado || "Nuevo";
  if (nota !== undefined) next.nota = nota;
  await writeRecord(NETWORK_DIR, id, next);
  return c.json({ ok: true, persona: next });
});

panelRoutes.delete("/red/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Persona no válida");
  await deleteRecord(NETWORK_DIR, id);
  return c.json({ ok: true });
});

/* CRM */
panelRoutes.get("/contactos", async (c) => {
  const rows = await db("contactos?select=*&order=creado_en.desc,empresa.asc&limit=5000");
  return c.json({ ok: true, contactos: rows });
});

panelRoutes.post("/contactos", async (c) => {
  const body = contactoFromBody(await c.req.json(), { creating: true });
  const [row] = await db("contactos", { method: "POST", body: { ...body, origen: "manual" }, prefer: "return=representation" });
  return c.json({ ok: true, contacto: row }, 201);
});

panelRoutes.patch("/contactos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Contacto no válido");
  const body = contactoFromBody(await c.req.json(), { creating: false });
  if (!Object.keys(body).length) throw new BadRequest("Nada que guardar");
  const rows = await db(`contactos?id=eq.${id}`, { method: "PATCH", body, prefer: "return=representation" });
  if (!rows?.length) return c.json({ ok: false, error: "No existe ese contacto" }, 404);
  return c.json({ ok: true, contacto: rows[0] });
});

panelRoutes.delete("/contactos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Contacto no válido");
  await db(`contactos?id=eq.${id}`, { method: "DELETE" });
  return c.json({ ok: true });
});

/* Quotes */
const PRESUPUESTO_LIST =
  "id,numero,titulo,estado,fecha,validez_dias,cliente_nombre,cliente_empresa,contacto_id,lineas,descuento,iva,irpf,actualizado_en";

panelRoutes.get("/presupuestos", async (c) => {
  const rows = await db(`presupuestos?select=${PRESUPUESTO_LIST}&order=fecha.desc,numero.desc&limit=2000`);
  return c.json({ ok: true, presupuestos: rows });
});

panelRoutes.get("/presupuestos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Presupuesto no válido");
  const rows = await db(`presupuestos?select=*&id=eq.${id}`);
  if (!rows?.length) return c.json({ ok: false, error: "No existe ese presupuesto" }, 404);
  return c.json({ ok: true, presupuesto: rows[0] });
});

panelRoutes.post("/presupuestos", async (c) => {
  const body = presupuestoFromBody(await c.req.json());
  if (!body.condiciones) {
    const ajustes = await db("ajustes?select=valor&clave=eq.estudio");
    const cond = ajustes?.[0]?.valor?.condiciones;
    if (cond) body.condiciones = cond;
  }
  /* The number is the year plus a counter; a clash (two at once) retries */
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const numero = await nextNumero();
      const [row] = await db("presupuestos", {
        method: "POST",
        body: { ...body, numero },
        prefer: "return=representation",
      });
      return c.json({ ok: true, presupuesto: row }, 201);
    } catch (err) {
      if (!(err instanceof DbError) || err.status !== 409 || attempt === 2) throw err;
    }
  }
  return c.json({ ok: false, error: "No se pudo numerar el presupuesto" }, 500);
});

panelRoutes.patch("/presupuestos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Presupuesto no válido");
  const body = presupuestoFromBody(await c.req.json());
  if (!Object.keys(body).length) throw new BadRequest("Nada que guardar");
  const rows = await db(`presupuestos?id=eq.${id}`, { method: "PATCH", body, prefer: "return=representation" });
  if (!rows?.length) return c.json({ ok: false, error: "No existe ese presupuesto" }, 404);
  return c.json({ ok: true, presupuesto: rows[0] });
});

panelRoutes.delete("/presupuestos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Presupuesto no válido");
  await db(`presupuestos?id=eq.${id}`, { method: "DELETE" });
  return c.json({ ok: true });
});

/* Studio details for the quotes */
panelRoutes.get("/estudio", async (c) => {
  const rows = await db("ajustes?select=valor&clave=eq.estudio");
  return c.json({ ok: true, estudio: rows?.[0]?.valor || {} });
});

panelRoutes.put("/estudio", async (c) => {
  const body = await c.req.json();
  const valor = {};
  for (const f of ESTUDIO_FIELDS) {
    valor[f] = str(body?.[f], { max: f === "condiciones" ? 8000 : 500, field: f }) || "";
  }
  await db("ajustes?on_conflict=clave", {
    method: "POST",
    body: { clave: "estudio", valor },
    prefer: "resolution=merge-duplicates,return=minimal",
  });
  return c.json({ ok: true, estudio: valor });
});

/* General texts of the site */
async function loadSite() {
  const site = await readJson(SITE_FILE, () => ({ values: {}, updatedAt: null }));
  return site && typeof site.values === "object" && site.values ? site : { values: {}, updatedAt: null };
}

panelRoutes.get("/textos", async (c) => {
  const site = await loadSite();
  return c.json({ ok: true, values: site.values, updatedAt: site.updatedAt });
});

panelRoutes.put("/textos", async (c) => {
  const body = await c.req.json();
  const incoming = body?.values;
  if (!incoming || typeof incoming !== "object") throw new BadRequest("Faltan los textos");
  const values = {};
  for (const [key, raw] of Object.entries(incoming)) {
    const def = SITE_TEXTS.get(key);
    if (!def) continue;
    if (typeof raw !== "string") throw new BadRequest(`${def.label}: valor no válido`);
    const value = raw.replace(/\r\n/g, "\n").trim();
    if (value.length > SITE_TEXT_MAX) throw new BadRequest(`${def.label}: demasiado largo`);
    if (def.type === "image" && value && !/^(\/|https:\/\/)/.test(value)) {
      throw new BadRequest(`${def.label}: dirección de imagen no válida`);
    }
    if (def.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new BadRequest(`${def.label}: email no válido`);
    }
    /* Only what differs from index.html is kept */
    if (value !== def.default.trim()) values[key] = value;
  }
  const site = { values, updatedAt: new Date().toISOString() };
  await writeJson(SITE_FILE, site);
  return c.json({ ok: true, values, updatedAt: site.updatedAt });
});

/* Public: the texts the site shows */
export const siteRoutes = new Hono();
siteRoutes.get("/", async (c) => {
  const site = await loadSite();
  c.header("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=604800");
  return c.json({ ok: true, values: site.values, updatedAt: site.updatedAt });
});
