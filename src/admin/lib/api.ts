/* Calls to the panel's API, the password, and the shared number helpers. */

const TOKEN_KEY = "recreo_cms_token"; // same as the works CMS: one login opens both

export function getToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}
export function setToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode: asked again on reload */
  }
}

export class ApiError extends Error {
  status: number;
  /** the API's JSON answer, e.g. { fields: ["embed"] } on a validation error */
  data: any;
  constructor(status: number, message: string, data: any = null) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const unauthorized = new EventTarget();

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method || "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, "Sin conexión con el servidor. Comprueba la red y vuelve a intentarlo.");
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok || (data && data.ok === false)) {
    if (res.status === 401) unauthorized.dispatchEvent(new Event("unauthorized"));
    const msg =
      res.status === 401
        ? "Contraseña incorrecta."
        : res.status === 429
          ? "Demasiados intentos. Espera unos minutos."
          : data?.error || `Error ${res.status}`;
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}

/* ---------- types ---------- */

export type Contacto = {
  id: string;
  empresa: string;
  tipo: string | null;
  estado: string;
  contacto: string | null;
  cargo: string | null;
  canal: string | null;
  email: string | null;
  perfil: string | null;
  telefono: string | null;
  proximo_seguimiento: string | null;
  ciudad: string | null;
  sector: string | null;
  por_que_encaja: string | null;
  asunto: string | null;
  mensaje: string | null;
  recordatorio: string | null;
  analisis: string | null;
  proyecto: string | null;
  aprobado_en: string | null;
  enviado_en: string | null;
  web: string | null;
  notas: string | null;
  origen: string;
  creado_en: string;
};

export type TipoLinea = "libre" | "profesional" | "material" | "localizacion" | "partida";

/** A quote line: quantity × shooting days × rate, plus overtime. Lines saved
    before chapters existed have no capitulo / dias and count as one day. */
export type Linea = {
  concepto: string;
  descripcion: string;
  cantidad: number;
  precio: number;
  capitulo?: string;
  tipo?: TipoLinea;
  ref_id?: string | null;
  unidad?: string;
  dias?: number;
  horas_extra?: number;
  precio_hora_extra?: number;
};

export type Presupuesto = {
  id?: string;
  numero?: string;
  contacto_id: string | null;
  titulo: string;
  cliente_nombre: string | null;
  cliente_empresa: string | null;
  cliente_email: string | null;
  cliente_nif: string | null;
  cliente_direccion: string | null;
  fecha: string;
  validez_dias: number;
  estado: string;
  lineas: Linea[];
  descuento: number;
  fee?: number;
  imprevistos?: number;
  iva: number;
  irpf: number;
  version?: number;
  version_de?: string | null;
  jornadas?: number | null;
  detalle_pdf?: "lineas" | "capitulos";
  presupuesto_cliente?: number | null;
  notas: string | null;
  condiciones: string | null;
  actualizado_en?: string;
};

export type Capitulo = { id: string; nombre: string };

/** An invoice or receipt (Gastos). Amounts as read from the document. */
export type Gasto = {
  id: string;
  fecha: string | null;
  proveedor: string | null;
  proveedor_nif: string | null;
  numero_factura: string | null;
  concepto: string | null;
  tipo_doc: "Factura" | "Ticket" | "Otro";
  categoria: string | null;
  base: number | null;
  iva_pct: number | null;
  iva: number | null;
  irpf_pct: number | null;
  irpf: number | null;
  total: number | null;
  moneda: string;
  estado_pago: "Pendiente" | "Pagado";
  fecha_pago: string | null;
  presupuesto_id: string | null;
  capitulo: string | null;
  archivo_path: string | null;
  archivo_nombre: string | null;
  archivo_tipo: string | null;
  revisado: boolean;
  ia: Record<string, any> | null;
  notas: string | null;
  enviado_gestoria_en: string | null;
  creado_en: string;
};

/** What an expense costs without VAT (what counts against the estimate) */
export function gastoSinIva(g: Partial<Gasto>) {
  if (g.base !== null && g.base !== undefined && g.base !== ("" as any)) return Number(g.base) || 0;
  const total = Number(g.total) || 0;
  const iva = Number(g.iva) || 0;
  const irpf = Number(g.irpf) || 0;
  return Math.round((total - iva + irpf) * 100) / 100;
}

/** The file of an expense, fetched with the panel's password, as a local URL */
export async function gastoArchivo(id: string): Promise<Blob> {
  const res = await fetch(`/api/panel/gastos/${id}/archivo`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? "No hay archivo" : `Error ${res.status}`);
  return res.blob();
}

export type Proveedor = {
  id: string;
  nombre: string;
  tipo: string;
  web: string | null;
  email: string | null;
  telefono: string | null;
  ciudad: string | null;
  publica_tarifas: string | null;
  notas: string | null;
};
export type Profesional = {
  id: string;
  nombre: string;
  puesto: string | null;
  departamento: string | null;
  email: string | null;
  telefono: string | null;
  ciudad: string | null;
  tarifa_jornada: number;
  horas_jornada: number;
  tarifa_hora_extra: number;
  facturacion: string | null;
  activo: boolean;
  notas: string | null;
};
export type Material = {
  id: string;
  nombre: string;
  categoria: string;
  proveedor_id: string | null;
  referencia: string | null;
  tarifa_jornada: number;
  fuente: string | null;
  fecha_tarifa: string | null;
  activo: boolean;
  notas: string | null;
};
export type Localizacion = {
  id: string;
  nombre: string;
  tipo: string | null;
  ciudad: string | null;
  direccion: string | null;
  proveedor_id: string | null;
  tarifa_jornada: number;
  activo: boolean;
  notas: string | null;
};
export type Partida = {
  id: string;
  nombre: string;
  capitulo: string;
  unidad: string;
  tarifa: number;
  activo: boolean;
  notas: string | null;
};
export type Catalogo = {
  profesionales: Profesional[];
  material: Material[];
  localizaciones: Localizacion[];
  partidas: Partida[];
  proveedores: Proveedor[];
};

let catalogoCache: Catalogo | null = null;
export async function loadCatalogo(force = false): Promise<Catalogo> {
  if (!catalogoCache || force) catalogoCache = await api<Catalogo>("/api/panel/catalogo");
  return catalogoCache;
}
export function dropCatalogoCache() {
  catalogoCache = null;
}

export type Estudio = Record<string, string>;

export type Meta = {
  db: boolean;
  estados: string[];
  tipos: string[];
  canales: string[];
  estadosPresupuesto: string[];
  capitulos: Capitulo[];
  departamentos: string[];
  categoriasMaterial: string[];
  tiposProveedor: string[];
  facturacion: string[];
  categoriasGasto: { id: string; cuenta: string }[];
  ia: boolean;
};

let metaCache: Meta | null = null;
export async function loadMeta(): Promise<Meta> {
  if (!metaCache) metaCache = await api<Meta>("/api/panel/estado");
  return metaCache;
}

/* ---------- helpers ---------- */

const EUR = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const money = (n: unknown) => EUR.format(Number(n) || 0);

export function fmtDate(iso?: string | null) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y}` : String(iso);
}

export function todayIso() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
}

/** Monday to Friday only: the follow-up after a first email lands on a working day */
export function addBusinessDays(iso: string, days: number) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  let left = Number(days || 0);
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

/** Older messages carry their subject as a first "Asunto: …" line */
export function splitSubject(c: Pick<Contacto, "asunto" | "mensaje">) {
  const msg = c.mensaje || "";
  const m = msg.match(/^\s*(?:Asunto|Subject):\s*(.+)\n+/i);
  if (m) return { asunto: c.asunto || m[1].trim(), cuerpo: msg.slice(m[0].length) };
  return { asunto: c.asunto || "", cuerpo: msg };
}

/** A new Gmail message from Recreo's account, already filled in */
export const GMAIL_ACCOUNT = "hello.recreo@gmail.com";
export function gmailCompose(to: string, subject: string, body: string) {
  const p = new URLSearchParams({ authuser: GMAIL_ACCOUNT, view: "cm", fs: "1", to, su: subject, body });
  return `https://mail.google.com/mail/?${p.toString()}`;
}

export function wordCount(s?: string | null) {
  return (s || "").trim().split(/\s+/).filter(Boolean).length;
}

const n0 = (v: unknown, d = 0) => (v === undefined || v === null || (v as any) === "" ? d : Number(v) || 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** One line's amount: quantity × days × rate + quantity × overtime hours × overtime rate */
export function lineTotal(l: Partial<Linea>) {
  const cant = n0(l.cantidad);
  return r2(cant * n0(l.dias, 1) * n0(l.precio) + cant * n0(l.horas_extra) * n0(l.precio_hora_extra));
}

/** Totals of a quote — the same on screen and on paper.
    costes → + imprevistos % → + fee de producción % (sobre costes e imprevistos)
    → − descuento % → base imponible → + IVA − IRPF */
export function quoteTotals(q: Partial<Presupuesto>) {
  const lineas = Array.isArray(q?.lineas) ? q.lineas : [];
  const porCapitulo: Record<string, number> = {};
  let subtotal = 0;
  for (const l of lineas) {
    const t = lineTotal(l);
    subtotal += t;
    const k = l.capitulo || "";
    porCapitulo[k] = r2((porCapitulo[k] || 0) + t);
  }
  /* every step rounded to the cent, so what the PDF prints adds up */
  subtotal = r2(subtotal);
  const imprevistos = r2(subtotal * (n0(q?.imprevistos) / 100));
  const fee = r2((subtotal + imprevistos) * (n0(q?.fee) / 100));
  const bruto = r2(subtotal + imprevistos + fee);
  const descuento = r2(bruto * (n0(q?.descuento) / 100));
  const base = r2(bruto - descuento);
  const iva = r2(base * (n0(q?.iva) / 100));
  const irpf = r2(base * (n0(q?.irpf) / 100));
  return {
    porCapitulo,
    subtotal: r2(subtotal),
    imprevistos: r2(imprevistos),
    fee: r2(fee),
    bruto: r2(bruto),
    descuento: r2(descuento),
    base: r2(base),
    iva: r2(iva),
    irpf: r2(irpf),
    total: r2(base + iva - irpf),
  };
}

/** "1.234,5" or "1,234.50" or "1234,50 €" → 1234.5 */
export function parseNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).replace(/[€\s]|EUR|\/?(d[ií]a|jornada|day)s?/gi, "").trim();
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma === -1 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // 1.250 = mil doscientos cincuenta
  else if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const ESTADO_TONE: Record<string, "hot" | "ok" | "off" | undefined> = {
  "Respondió": "hot",
  "Reunión": "hot",
  "Propuesta enviada": "hot",
  Cerrado: "ok",
  Descartado: "off",
  Enviado: "hot",
  Aceptado: "ok",
  Rechazado: "off",
};
