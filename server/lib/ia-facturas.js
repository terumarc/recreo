import Anthropic from "@anthropic-ai/sdk";

/**
 * Reads an invoice or receipt (PDF or photo) with Claude and returns its data
 * as JSON: supplier, tax id, number, date, concept, base, VAT, IRPF, total and
 * a suggested accounting category and quote chapter. Needs ANTHROPIC_API_KEY
 * on the API host; without it the panel still stores the file and the fields
 * are filled in by hand. Nothing is saved as final: the panel shows what was
 * read for a person to check (revisado).
 */

export const IA_ACTIVA = () => Boolean(process.env.ANTHROPIC_API_KEY);
const MODEL = "claude-opus-5-5";

let client = null;
const anthropic = () => (client ||= new Anthropic());

const num = { type: ["number", "null"] };
const str = { type: ["string", "null"] };

function schema(categorias, capitulos) {
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "es_factura_o_ticket",
      "tipo_doc",
      "proveedor",
      "proveedor_nif",
      "numero_factura",
      "fecha",
      "concepto",
      "base",
      "iva_pct",
      "iva",
      "irpf_pct",
      "irpf",
      "total",
      "moneda",
      "categoria",
      "capitulo",
      "dudas",
    ],
    properties: {
      es_factura_o_ticket: { type: "boolean" },
      tipo_doc: { type: "string", enum: ["Factura", "Ticket", "Otro"] },
      proveedor: str,
      proveedor_nif: str,
      numero_factura: str,
      fecha: { type: ["string", "null"], description: "AAAA-MM-DD" },
      concepto: str,
      base: num,
      iva_pct: num,
      iva: num,
      irpf_pct: num,
      irpf: num,
      total: num,
      moneda: { type: "string" },
      categoria: { type: ["string", "null"], description: `Una de: ${categorias.join(" | ")}` },
      capitulo: { type: ["string", "null"], description: `Código de dos cifras: ${capitulos.map((c) => c.id).join(" | ")}` },
      dudas: { type: ["string", "null"] },
    },
  };
}

function prompt(categorias, capitulos) {
  return `Eres el asistente contable de Recreo, una productora audiovisual de Barcelona y Madrid. Lee el documento adjunto (una factura o un ticket que ha pagado Recreo) y extrae sus datos para pasárselos a la gestoría.

Reglas:
- Copia los datos tal como aparecen; no inventes nada. Si un dato no está o no se lee, déjalo en null y explica en "dudas" qué falta o qué no está claro.
- proveedor: quien emite el documento (no Recreo). proveedor_nif: su NIF/CIF/VAT tal cual.
- Importes en números (12.5, no "12,50 €"). base = base imponible sin IVA; iva = cuota de IVA; irpf = retención de IRPF si la hay (en positivo); total = lo que se paga.
- Si hay varios tipos de IVA, suma las bases y las cuotas y pon en iva_pct el tipo principal; explícalo en "dudas".
- En un ticket sin desglose, si el IVA no aparece, deja base, iva e iva_pct en null y pon el total.
- concepto: una línea corta que describa qué se compró o qué servicio es (p. ej. «Alquiler cámara y ópticas, 2 jornadas»).
- categoria: la que mejor encaje de esta lista: ${categorias.join(", ")}.
- capitulo: el capítulo de un presupuesto de rodaje al que corresponde, o null si es un gasto general del estudio: ${capitulos.map((c) => `${c.id} ${c.nombre}`).join("; ")}.
- Si el documento no es una factura ni un ticket, pon es_factura_o_ticket en false.`;
}

/**
 * @param {Buffer} buffer
 * @param {string} contentType  application/pdf or image/*
 */
export async function leerFactura(buffer, contentType, { categorias, capitulos }) {
  const data = buffer.toString("base64");
  const doc =
    contentType === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: contentType, data } };

  const response = await anthropic().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: schema(categorias, capitulos) } },
    messages: [{ role: "user", content: [doc, { type: "text", text: prompt(categorias, capitulos) }] }],
  });

  if (response.stop_reason === "refusal") throw new Error("La IA no ha querido leer este documento");
  if (response.stop_reason === "max_tokens") throw new Error("La respuesta de la IA se ha cortado");
  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  const out = JSON.parse(text);
  return { ...out, _modelo: response.model };
}
