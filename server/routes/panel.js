import { Hono } from "hono";
import { requireAdmin } from "../lib/auth.js";
import { db, dbConfigured, DbError, isUuid } from "../lib/supabase.js";
import { readJson, writeJson } from "../lib/store.js";
import { SITE_FILE, RESEND_API_KEY, CONTACT_TO, NETWORK_DIR } from "../config.js";
import { loadContactsDb } from "../lib/db.js";
import { readRecords, writeRecord, deleteRecord } from "../lib/store.js";
import { SITE_TEXTS, SITE_TEXT_MAX } from "../../src/data/site-texts.js";
import { MAX_ARCHIVO, TIPOS_ARCHIVO, borrarArchivo, guardarArchivo, leerArchivo } from "../lib/archivos-gastos.js";
import { IA_ACTIVA, leerFactura } from "../lib/ia-facturas.js";

/**
 * The private panel's own routes (/api/panel/*), behind the same password
 * as the works CMS:
 *   contactos     the outreach CRM (Supabase: recreo.contactos), also behind
 *                 the Captación desk: subject, message, follow-up, the brand
 *                 analysis and when each email was approved and sent
 *   presupuestos  audiovisual quotes (recreo.presupuestos): lines grouped
 *                 in chapters, quantity × shooting days × rate + overtime,
 *                 contingency, production fee and versions (2026-004-v2…)
 *   catalogo      what quotes are built from: crew and talent with their
 *                 rates (recreo.profesionales), gear (recreo.material),
 *                 locations, other items (recreo.partidas) and suppliers /
 *                 rental houses (recreo.proveedores). Personal data stays in
 *                 Supabase and only travels to the panel.
 *   gastos        invoices and receipts (recreo.gastos): upload the file, Claude
 *                 reads supplier, date, base, VAT, IRPF and total (when
 *                 ANTHROPIC_API_KEY is set), a person checks it; linked to a
 *                 quote and chapter (actual vs estimate) or general, and
 *                 exported for the accountant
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

/* The chapters of an audiovisual quote, as Spanish advertising budgets use
   them. Codes are stored on each line; the labels are what the PDF prints. */
export const CAPITULOS = [
  { id: "01", nombre: "Preproducción" },
  { id: "02", nombre: "Equipo técnico" },
  { id: "03", nombre: "Casting y talento" },
  { id: "04", nombre: "Material técnico" },
  { id: "05", nombre: "Localizaciones y permisos" },
  { id: "06", nombre: "Arte, vestuario y maquillaje" },
  { id: "07", nombre: "Transporte, dietas y alojamiento" },
  { id: "08", nombre: "Postproducción" },
  { id: "09", nombre: "Música y derechos" },
  { id: "10", nombre: "Seguros y varios" },
];
const CAPITULO_IDS = CAPITULOS.map((c) => c.id);
export const DEPARTAMENTOS = [
  "Producción",
  "Dirección",
  "Fotografía",
  "Eléctricos y maquinistas",
  "Sonido",
  "Arte",
  "Vestuario",
  "Maquillaje y peluquería",
  "Postproducción",
  "Talento",
];
export const CATEGORIAS_MATERIAL = [
  "Cámara",
  "Ópticas",
  "Iluminación",
  "Grip",
  "Sonido",
  "Monitorización",
  "Energía",
  "Accesorios",
  "Vehículos",
  "Otro",
];
export const TIPOS_PROVEEDOR = ["Rental", "Localizaciones", "Casting", "Postproducción", "Transporte", "Catering", "Otro"];
export const FACTURACION = ["Autónomo", "Sociedad", "Nómina", "Otro"];
export const TIPOS_LINEA = ["libre", "profesional", "material", "localizacion", "partida"];
/* Accounting categories of the expenses, with the usual account of the Spanish
   chart of accounts (PGC) as a hint for the accountant */
export const CATEGORIAS_GASTO = [
  { id: "Alquiler de material", cuenta: "621" },
  { id: "Localizaciones", cuenta: "621" },
  { id: "Servicios profesionales", cuenta: "623" },
  { id: "Transporte y mensajería", cuenta: "624" },
  { id: "Seguros", cuenta: "625" },
  { id: "Publicidad", cuenta: "627" },
  { id: "Suministros", cuenta: "628" },
  { id: "Dietas y comidas", cuenta: "629" },
  { id: "Viajes y alojamiento", cuenta: "629" },
  { id: "Software y suscripciones", cuenta: "629" },
  { id: "Material y compras", cuenta: "602" },
  { id: "Otros", cuenta: "629" },
];
const CATEGORIA_IDS = CATEGORIAS_GASTO.map((c) => c.id);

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
  if (value.length > 400) throw new BadRequest("Máximo 400 líneas");
  return value.map((l, i) => {
    const n = i + 1;
    const capitulo = l?.capitulo ? String(l.capitulo) : "";
    if (capitulo && !CAPITULO_IDS.includes(capitulo)) throw new BadRequest(`Línea ${n}: capítulo no válido`);
    const tipo = l?.tipo && TIPOS_LINEA.includes(l.tipo) ? l.tipo : "libre";
    const ref_id = l?.ref_id && isUuid(l.ref_id) ? l.ref_id : null;
    return {
      capitulo,
      tipo,
      ref_id,
      concepto: str(l?.concepto, { max: 300, field: `Concepto ${n}` }) || "",
      descripcion: str(l?.descripcion, { max: 3000, field: `Descripción ${n}` }) || "",
      unidad: str(l?.unidad, { max: 30, field: `Unidad ${n}` }) || "",
      cantidad: num(l?.cantidad ?? 1, { min: 0, max: 1e6, field: `Cantidad ${n}` }),
      dias: num(l?.dias ?? 1, { min: 0, max: 1000, field: `Jornadas ${n}` }),
      precio: num(l?.precio ?? 0, { min: -1e8, max: 1e8, field: `Tarifa ${n}` }),
      horas_extra: num(l?.horas_extra ?? 0, { min: 0, max: 10000, field: `Horas extra ${n}` }),
      precio_hora_extra: num(l?.precio_hora_extra ?? 0, { min: 0, max: 1e6, field: `Precio hora extra ${n}` }),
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
    fee: num(body.fee, { min: 0, max: 100, field: "Fee de producción" }),
    imprevistos: num(body.imprevistos, { min: 0, max: 100, field: "Imprevistos" }),
    jornadas:
      body.jornadas === undefined
        ? undefined
        : body.jornadas === null || body.jornadas === ""
          ? null
          : num(body.jornadas, { min: 0, max: 365, int: true, field: "Jornadas de rodaje" }),
    detalle_pdf: oneOf(body.detalle_pdf, ["lineas", "capitulos"], "Detalle del PDF"),
    presupuesto_cliente:
      body.presupuesto_cliente === undefined
        ? undefined
        : body.presupuesto_cliente === null || body.presupuesto_cliente === ""
          ? null
          : num(body.presupuesto_cliente, { min: 0, max: 1e9, field: "Presupuesto del cliente" }),
    iva: num(body.iva, { min: 0, max: 100, field: "IVA" }),
    irpf: num(body.irpf, { min: 0, max: 100, field: "IRPF" }),
    notas: str(body.notas, { max: 8000, field: "Notas" }),
    condiciones: str(body.condiciones, { max: 8000, field: "Condiciones" }),
  });
  if (out.fecha === null) delete out.fecha;
  if (out.estado === null) out.estado = "Borrador";
  if (out.detalle_pdf === null) out.detalle_pdf = "lineas";
  return out;
}

/* ---------- catalogue (crew, gear, locations, items, suppliers) ---------- */

const money = (field) => (v) => num(v === "" || v === null ? 0 : v, { min: 0, max: 1e7, field });
const text = (field, max = 300) => (v) => str(v, { max, field });
const choice = (field, list) => (v) => oneOf(v, list, field);
const bool = (v) => (v === undefined ? undefined : v === true || v === "true" || v === 1 || v === "1" || v === "sí" || v === "Sí");
const uuidRef = (field) => (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (!isUuid(v)) throw new BadRequest(`${field}: no válido`);
  return v;
};

export const CATALOGO = {
  profesionales: {
    order: "departamento.asc.nullslast,nombre.asc",
    fields: {
      nombre: text("Nombre", 200),
      puesto: text("Puesto", 200),
      departamento: text("Departamento", 120),
      email: text("Email", 320),
      telefono: text("Teléfono", 60),
      ciudad: text("Ciudad", 120),
      tarifa_jornada: money("Tarifa por jornada"),
      horas_jornada: (v) => (v === undefined ? undefined : num(v === "" || v === null ? 10 : v, { min: 1, max: 24, field: "Horas de la jornada" })),
      tarifa_hora_extra: money("Hora extra"),
      facturacion: choice("Facturación", FACTURACION),
      activo: bool,
      notas: text("Notas", 4000),
    },
  },
  material: {
    order: "categoria.asc,nombre.asc",
    fields: {
      nombre: text("Nombre", 300),
      categoria: (v) => (v === undefined ? undefined : str(v, { max: 60, field: "Categoría" }) || "Otro"),
      proveedor_id: uuidRef("Proveedor"),
      referencia: text("Referencia", 120),
      tarifa_jornada: money("Tarifa por jornada"),
      fuente: text("Fuente", 500),
      fecha_tarifa: (v) => date(v, "Fecha de la tarifa"),
      activo: bool,
      notas: text("Notas", 4000),
    },
  },
  localizaciones: {
    order: "nombre.asc",
    fields: {
      nombre: text("Nombre", 300),
      tipo: text("Tipo", 120),
      ciudad: text("Ciudad", 120),
      direccion: text("Dirección", 500),
      proveedor_id: uuidRef("Proveedor"),
      tarifa_jornada: money("Tarifa por jornada"),
      activo: bool,
      notas: text("Notas", 4000),
    },
  },
  partidas: {
    order: "capitulo.asc,nombre.asc",
    fields: {
      nombre: text("Nombre", 300),
      capitulo: (v) => {
        if (v === undefined) return undefined;
        const s = String(v || "").slice(0, 2);
        if (!CAPITULO_IDS.includes(s)) throw new BadRequest("Capítulo no válido");
        return s;
      },
      unidad: (v) => (v === undefined ? undefined : str(v, { max: 30, field: "Unidad" }) || "ud"),
      tarifa: money("Tarifa"),
      activo: bool,
      notas: text("Notas", 4000),
    },
  },
  proveedores: {
    order: "nombre.asc",
    fields: {
      nombre: text("Nombre", 200),
      tipo: (v) => (v === undefined ? undefined : oneOf(v, TIPOS_PROVEEDOR, "Tipo") || "Rental"),
      web: text("Web", 500),
      email: text("Email", 320),
      telefono: text("Teléfono", 60),
      ciudad: text("Ciudad", 120),
      publica_tarifas: choice("Publica tarifas", ["Sí", "No", "Sin comprobar"]),
      notas: text("Notas", 4000),
    },
  },
};

function catalogoFromBody(tabla, body, { creating }) {
  const def = CATALOGO[tabla];
  const out = {};
  for (const [k, fn] of Object.entries(def.fields)) {
    const v = fn(body?.[k]);
    if (v !== undefined) out[k] = v;
  }
  if ((creating || "nombre" in out) && !out.nombre) throw new BadRequest("El nombre es obligatorio");
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new BadRequest("Email: dirección no válida");
  if (out.web && !/^https?:\/\//i.test(out.web)) out.web = `https://${out.web}`;
  return out;
}

function tablaParam(c) {
  const t = c.req.param("tabla");
  if (!Object.hasOwn(CATALOGO, t)) throw new BadRequest("Tabla no válida");
  return t;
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
  c.json({
    ok: true,
    db: dbConfigured(),
    estados: ESTADOS_CONTACTO,
    tipos: TIPOS_CONTACTO,
    canales: CANALES,
    estadosPresupuesto: ESTADOS_PRESUPUESTO,
    capitulos: CAPITULOS,
    departamentos: DEPARTAMENTOS,
    categoriasMaterial: CATEGORIAS_MATERIAL,
    tiposProveedor: TIPOS_PROVEEDOR,
    facturacion: FACTURACION,
    categoriasGasto: CATEGORIAS_GASTO,
    ia: IA_ACTIVA(),
  })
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
  "id,numero,titulo,estado,fecha,validez_dias,cliente_nombre,cliente_empresa,contacto_id,lineas,descuento,fee,imprevistos,iva,irpf,version,version_de,presupuesto_cliente,actualizado_en";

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

/* A new version: a copy numbered after the first one (2026-004-v2, -v3…),
   so the client's earlier versions stay as they were sent */
panelRoutes.post("/presupuestos/:id/version", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Presupuesto no válido");
  const [q] = (await db(`presupuestos?select=*&id=eq.${id}`)) || [];
  if (!q) return c.json({ ok: false, error: "No existe ese presupuesto" }, 404);
  const rootId = q.version_de || q.id;
  const [root] = (await db(`presupuestos?select=id,numero&id=eq.${rootId}`)) || [q];
  const family = await db(`presupuestos?select=version&or=(id.eq.${rootId},version_de.eq.${rootId})&order=version.desc&limit=1`);
  const version = (Number(family?.[0]?.version) || 1) + 1;
  const baseNumero = String(root.numero || q.numero).replace(/-v\d+$/, "");
  const body = { ...q };
  for (const k of ["id", "creado_en", "actualizado_en"]) delete body[k];
  const [row] = await db("presupuestos", {
    method: "POST",
    body: { ...body, numero: `${baseNumero}-v${version}`, version, version_de: rootId, estado: "Borrador" },
    prefer: "return=representation",
  });
  return c.json({ ok: true, presupuesto: row }, 201);
});

panelRoutes.delete("/presupuestos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Presupuesto no válido");
  await db(`presupuestos?id=eq.${id}`, { method: "DELETE" });
  return c.json({ ok: true });
});

/* Catalogue: everything in one go (a studio's lists are small) */
panelRoutes.get("/catalogo", async (c) => {
  const entries = await Promise.all(
    Object.entries(CATALOGO).map(async ([t, def]) => [t, await db(`${t}?select=*&order=${def.order}&limit=5000`)])
  );
  return c.json({ ok: true, ...Object.fromEntries(entries) });
});

panelRoutes.post("/catalogo/:tabla", async (c) => {
  const tabla = tablaParam(c);
  const body = catalogoFromBody(tabla, await c.req.json(), { creating: true });
  const [row] = await db(tabla, { method: "POST", body, prefer: "return=representation" });
  return c.json({ ok: true, fila: row }, 201);
});

/* Bulk import from a pasted table or a CSV (already mapped to fields in the panel) */
panelRoutes.post("/catalogo/:tabla/importar", async (c) => {
  const tabla = tablaParam(c);
  const { filas } = await c.req.json();
  if (!Array.isArray(filas) || !filas.length) throw new BadRequest("No hay filas que importar");
  if (filas.length > 2000) throw new BadRequest("Máximo 2000 filas por importación");
  const rows = filas.map((f, i) => {
    try {
      return catalogoFromBody(tabla, f, { creating: true });
    } catch (err) {
      throw new BadRequest(`Fila ${i + 1}: ${err.message}`);
    }
  });
  /* PostgREST bulk insert needs the same keys on every row */
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const body = rows.map((r) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null])));
  for (const r of body) {
    for (const k of ["tarifa_jornada", "tarifa", "tarifa_hora_extra"]) if (k in r && r[k] === null) r[k] = 0;
    if ("horas_jornada" in r && r.horas_jornada === null) r.horas_jornada = 10;
    if ("activo" in r && r.activo === null) r.activo = true;
    if ("categoria" in r && r.categoria === null) r.categoria = "Otro";
    if ("unidad" in r && r.unidad === null) r.unidad = "ud";
    if ("tipo" in r && r.tipo === null && tabla === "proveedores") r.tipo = "Rental";
    if ("capitulo" in r && r.capitulo === null) r.capitulo = "10";
  }
  const inserted = await db(tabla, { method: "POST", body, prefer: "return=representation" });
  return c.json({ ok: true, filas: inserted, n: inserted?.length || 0 }, 201);
});

panelRoutes.patch("/catalogo/:tabla/:id", async (c) => {
  const tabla = tablaParam(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Registro no válido");
  const body = catalogoFromBody(tabla, await c.req.json(), { creating: false });
  if (!Object.keys(body).length) throw new BadRequest("Nada que guardar");
  const rows = await db(`${tabla}?id=eq.${id}`, { method: "PATCH", body, prefer: "return=representation" });
  if (!rows?.length) return c.json({ ok: false, error: "No existe ese registro" }, 404);
  return c.json({ ok: true, fila: rows[0] });
});

panelRoutes.delete("/catalogo/:tabla/:id", async (c) => {
  const tabla = tablaParam(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Registro no válido");
  await db(`${tabla}?id=eq.${id}`, { method: "DELETE" });
  return c.json({ ok: true });
});

/* ---------- Gastos: invoices and receipts ---------- */

const signedMoney = (field) => (v) =>
  v === undefined ? undefined : v === null || v === "" ? null : num(v, { min: -1e8, max: 1e8, field });
const pct = (field) => (v) => (v === undefined ? undefined : v === null || v === "" ? null : num(v, { min: 0, max: 100, field }));

function gastoFromBody(body) {
  const capitulo = body.capitulo === undefined ? undefined : body.capitulo ? String(body.capitulo) : null;
  if (capitulo && !CAPITULO_IDS.includes(capitulo)) throw new BadRequest("Capítulo no válido");
  return clean({
    fecha: date(body.fecha, "Fecha"),
    proveedor: str(body.proveedor, { max: 300, field: "Proveedor" }),
    proveedor_nif: str(body.proveedor_nif, { max: 40, field: "NIF del proveedor" }),
    numero_factura: str(body.numero_factura, { max: 120, field: "Nº de factura" }),
    concepto: str(body.concepto, { max: 1000, field: "Concepto" }),
    tipo_doc: body.tipo_doc === undefined ? undefined : oneOf(body.tipo_doc, ["Factura", "Ticket", "Otro"], "Tipo") || "Factura",
    categoria: oneOf(body.categoria, CATEGORIA_IDS, "Categoría"),
    base: signedMoney("Base imponible")(body.base),
    iva_pct: pct("IVA %")(body.iva_pct),
    iva: signedMoney("IVA")(body.iva),
    irpf_pct: pct("IRPF %")(body.irpf_pct),
    irpf: signedMoney("IRPF")(body.irpf),
    total: signedMoney("Total")(body.total),
    moneda: body.moneda === undefined ? undefined : (str(body.moneda, { max: 3, field: "Moneda" }) || "EUR").toUpperCase(),
    estado_pago: body.estado_pago === undefined ? undefined : oneOf(body.estado_pago, ["Pendiente", "Pagado"], "Pago") || "Pendiente",
    fecha_pago: date(body.fecha_pago, "Fecha de pago"),
    presupuesto_id:
      body.presupuesto_id === undefined
        ? undefined
        : body.presupuesto_id === null || body.presupuesto_id === ""
          ? null
          : isUuid(body.presupuesto_id)
            ? body.presupuesto_id
            : (() => {
                throw new BadRequest("Presupuesto no válido");
              })(),
    capitulo,
    revisado: body.revisado === undefined ? undefined : Boolean(body.revisado),
    notas: str(body.notas, { max: 4000, field: "Notas" }),
    enviado_gestoria_en: moment(body.enviado_gestoria_en, "Enviado a gestoría"),
  });
}

/* What Claude read, turned into columns (nothing it did not see) */
function gastoFromIa(ia) {
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
  const d = typeof ia.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ia.fecha) ? ia.fecha : null;
  return {
    tipo_doc: ["Factura", "Ticket", "Otro"].includes(ia.tipo_doc) ? ia.tipo_doc : "Factura",
    proveedor: ia.proveedor ? String(ia.proveedor).slice(0, 300) : null,
    proveedor_nif: ia.proveedor_nif ? String(ia.proveedor_nif).slice(0, 40) : null,
    numero_factura: ia.numero_factura ? String(ia.numero_factura).slice(0, 120) : null,
    fecha: d,
    concepto: ia.concepto ? String(ia.concepto).slice(0, 1000) : null,
    base: n(ia.base),
    iva_pct: n(ia.iva_pct),
    iva: n(ia.iva),
    irpf_pct: n(ia.irpf_pct),
    irpf: n(ia.irpf),
    total: n(ia.total),
    moneda: typeof ia.moneda === "string" && /^[A-Za-z]{3}$/.test(ia.moneda) ? ia.moneda.toUpperCase() : "EUR",
    categoria: CATEGORIA_IDS.includes(ia.categoria) ? ia.categoria : null,
  };
}

async function leerConIa(buffer, contentType) {
  if (!IA_ACTIVA()) return { ia: null, iaError: null };
  try {
    const ia = await leerFactura(buffer, contentType, { categorias: CATEGORIA_IDS, capitulos: CAPITULOS });
    return { ia, iaError: null };
  } catch (err) {
    console.error("[gastos] IA", err?.status || "", err?.message);
    return { ia: null, iaError: "La IA no ha podido leer el documento; rellénalo a mano." };
  }
}

panelRoutes.get("/gastos", async (c) => {
  const q = new URLSearchParams({ select: "*", order: "fecha.desc.nullsfirst,creado_en.desc", limit: "5000" });
  const desde = date(c.req.query("desde") || undefined, "Desde");
  const hasta = date(c.req.query("hasta") || undefined, "Hasta");
  const presupuesto = c.req.query("presupuesto_id");
  let path = `gastos?${q.toString()}`;
  if (desde) path += `&fecha=gte.${desde}`;
  if (hasta) path += `&fecha=lte.${hasta}`;
  if (presupuesto) {
    if (!isUuid(presupuesto)) throw new BadRequest("Presupuesto no válido");
    path += `&presupuesto_id=eq.${presupuesto}`;
  }
  return c.json({ ok: true, gastos: await db(path), ia: IA_ACTIVA() });
});

/* Upload a file (base64 in JSON — small enough for a serverless function:
   the panel shrinks photos first), read it with Claude and create the expense */
panelRoutes.post("/gastos/subir", async (c) => {
  const body = await c.req.json();
  const tipo = String(body?.tipo || "");
  if (!TIPOS_ARCHIVO[tipo]) throw new BadRequest("Solo PDF, JPG, PNG o WebP");
  const raw = String(body?.data || "").replace(/^data:[^,]*,/, "");
  const buffer = Buffer.from(raw, "base64");
  if (!buffer.length) throw new BadRequest("El archivo está vacío");
  if (buffer.length > MAX_ARCHIVO) throw new BadRequest("El archivo pasa de 3 MB: comprímelo o haz una foto más pequeña");
  const extra = gastoFromBody({ presupuesto_id: body.presupuesto_id, capitulo: body.capitulo });
  const archivo_path = await guardarArchivo(buffer, tipo);
  const { ia, iaError } = await leerConIa(buffer, tipo);
  const fromIa = ia ? gastoFromIa(ia) : {};
  if (!extra.capitulo && ia?.capitulo && extra.presupuesto_id && CAPITULO_IDS.includes(ia.capitulo)) extra.capitulo = ia.capitulo;
  const [row] = await db("gastos", {
    method: "POST",
    body: {
      ...fromIa,
      ...extra,
      archivo_path,
      archivo_nombre: str(body.nombre, { max: 300, field: "Nombre del archivo" }),
      archivo_tipo: tipo,
      ia: ia || null,
      revisado: false,
    },
    prefer: "return=representation",
  });
  return c.json({ ok: true, gasto: row, iaError, ia: IA_ACTIVA() }, 201);
});

panelRoutes.post("/gastos", async (c) => {
  const body = gastoFromBody(await c.req.json());
  const [row] = await db("gastos", { method: "POST", body, prefer: "return=representation" });
  return c.json({ ok: true, gasto: row }, 201);
});

panelRoutes.post("/gastos/marcar-enviados", async (c) => {
  const { ids, enviado = true } = await c.req.json();
  if (!Array.isArray(ids) || !ids.length || ids.length > 2000 || !ids.every(isUuid)) throw new BadRequest("Gastos no válidos");
  const rows = await db(`gastos?id=in.(${ids.join(",")})`, {
    method: "PATCH",
    body: { enviado_gestoria_en: enviado ? new Date().toISOString() : null },
    prefer: "return=representation",
  });
  return c.json({ ok: true, gastos: rows });
});

panelRoutes.post("/gastos/:id/leer", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Gasto no válido");
  if (!IA_ACTIVA()) throw new BadRequest("La lectura con IA no está activada: falta ANTHROPIC_API_KEY en el servidor");
  const [g] = (await db(`gastos?select=*&id=eq.${id}`)) || [];
  if (!g) return c.json({ ok: false, error: "No existe ese gasto" }, 404);
  const buffer = g.archivo_path ? await leerArchivo(g.archivo_path) : null;
  if (!buffer) throw new BadRequest("Este gasto no tiene archivo");
  const { ia, iaError } = await leerConIa(buffer, g.archivo_tipo);
  if (!ia) throw new BadRequest(iaError || "No se ha podido leer");
  const rows = await db(`gastos?id=eq.${id}`, {
    method: "PATCH",
    body: { ...gastoFromIa(ia), ia, revisado: false },
    prefer: "return=representation",
  });
  return c.json({ ok: true, gasto: rows[0] });
});

panelRoutes.get("/gastos/:id/archivo", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Gasto no válido");
  const [g] = (await db(`gastos?select=archivo_path,archivo_tipo,archivo_nombre&id=eq.${id}`)) || [];
  const buffer = g?.archivo_path ? await leerArchivo(g.archivo_path) : null;
  if (!buffer) return c.json({ ok: false, error: "No hay archivo" }, 404);
  return new Response(buffer, {
    headers: {
      "Content-Type": g.archivo_tipo || "application/octet-stream",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${encodeURIComponent(g.archivo_nombre || "factura")}"`,
    },
  });
});

panelRoutes.patch("/gastos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Gasto no válido");
  const body = gastoFromBody(await c.req.json());
  if (!Object.keys(body).length) throw new BadRequest("Nada que guardar");
  const rows = await db(`gastos?id=eq.${id}`, { method: "PATCH", body, prefer: "return=representation" });
  if (!rows?.length) return c.json({ ok: false, error: "No existe ese gasto" }, 404);
  return c.json({ ok: true, gasto: rows[0] });
});

panelRoutes.delete("/gastos/:id", async (c) => {
  const id = c.req.param("id");
  if (!isUuid(id)) throw new BadRequest("Gasto no válido");
  const [g] = (await db(`gastos?select=archivo_path&id=eq.${id}`)) || [];
  await db(`gastos?id=eq.${id}`, { method: "DELETE" });
  if (g?.archivo_path) await borrarArchivo(g.archivo_path);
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
