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

export type Linea = { concepto: string; descripcion: string; cantidad: number; precio: number };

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
  iva: number;
  irpf: number;
  notas: string | null;
  condiciones: string | null;
};

export type Estudio = Record<string, string>;

export type Meta = {
  db: boolean;
  estados: string[];
  tipos: string[];
  canales: string[];
  estadosPresupuesto: string[];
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

/** Totals of a quote — the same on screen and on paper */
export function quoteTotals(q: Partial<Presupuesto>) {
  const lineas = Array.isArray(q?.lineas) ? q.lineas : [];
  const subtotal = lineas.reduce((s, l) => s + (Number(l.cantidad) || 0) * (Number(l.precio) || 0), 0);
  const descuento = subtotal * ((Number(q?.descuento) || 0) / 100);
  const base = subtotal - descuento;
  const iva = base * ((Number(q?.iva) || 0) / 100);
  const irpf = base * ((Number(q?.irpf) || 0) / 100);
  const r = (n: number) => Math.round(n * 100) / 100;
  return { subtotal: r(subtotal), descuento: r(descuento), base: r(base), iva: r(iva), irpf: r(irpf), total: r(base + iva - irpf) };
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
