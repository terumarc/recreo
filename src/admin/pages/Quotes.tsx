import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Copy, Download, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, FormGrid, PageHeader, Section, StatusBadge, useLeaveGuard } from "@/components/common";
import { DbMissing, LoadingPage } from "@/pages/Crm";
import {
  api,
  addDays,
  fmtDate,
  loadMeta,
  money,
  quoteTotals,
  todayIso,
  type Contacto,
  type Estudio,
  type Linea,
  type Presupuesto,
} from "@/lib/api";

/* Presupuestos: quotes with concepts, VAT and totals, printed to PDF in
   Recreo's look. Numbered by year: 2026-001, 2026-002… */

let estudioCache: Estudio | null = null;
async function loadEstudio(force = false) {
  if (!estudioCache || force) estudioCache = (await api<{ estudio: Estudio }>("/api/panel/estudio")).estudio || {};
  return estudioCache;
}

/* ---------- list ---------- */

export function QuotesPage() {
  const [rows, setRows] = React.useState<Presupuesto[] | null>(null);
  const [error, setError] = React.useState("");
  const [noDb, setNoDb] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        if (!m.db) return setNoDb(true);
        setRows((await api<{ presupuestos: Presupuesto[] }>("/api/panel/presupuestos")).presupuestos);
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (noDb) return <DbMissing />;
  if (!rows) return <LoadingPage title="Presupuestos" />;

  const sum = (estado: string) => rows.filter((q) => q.estado === estado).reduce((s, q) => s + quoteTotals(q).base, 0);

  return (
    <>
      <PageHeader
        title="Presupuestos"
        meta="Importes sin IVA"
        actions={
          <>
            <Button variant="outline" asChild>
              <a href="#estudio">Datos del estudio</a>
            </Button>
            <Button asChild>
              <a href="#presupuestos/nuevo">
                <Plus className="size-4" /> Nuevo presupuesto
              </a>
            </Button>
          </>
        }
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        {[
          ["Enviados, pendientes de respuesta", sum("Enviado")],
          ["Aceptados", sum("Aceptado")],
        ].map(([label, n]) => (
          <Card key={label as string} className="rounded-lg">
            <CardContent className="grid gap-1 p-4">
              <p className="text-3xl font-bold tabular-nums tracking-display">{money(n)}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {!rows.length ? (
        <Empty title="Todavía no hay presupuestos" hint="Crea uno desde aquí o desde un contacto del CRM.">
          <Button asChild>
            <a href="#presupuestos/nuevo">
              <Plus className="size-4" /> Nuevo presupuesto
            </a>
          </Button>
        </Empty>
      ) : (
        <Card className="overflow-hidden rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Presupuesto</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden sm:table-cell">Fecha</TableHead>
                <TableHead className="text-right">Base</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((q) => (
                <TableRow
                  key={q.id}
                  tabIndex={0}
                  className="cursor-pointer"
                  onClick={() => (location.hash = `#presupuestos/${q.id}`)}
                  onKeyDown={(e) => e.key === "Enter" && (location.hash = `#presupuestos/${q.id}`)}
                >
                  <TableCell>
                    <p className="font-medium">{q.titulo || "Sin título"}</p>
                    <p className="text-xs text-muted-foreground">{[q.numero, q.cliente_empresa || q.cliente_nombre].filter(Boolean).join(" · ")}</p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge estado={q.estado} />
                  </TableCell>
                  <TableCell className="hidden tabular-nums sm:table-cell">{fmtDate(q.fecha)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(quoteTotals(q).base)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}

/* ---------- editor ---------- */

const blankLine = (): Linea => ({ concepto: "", descripcion: "", cantidad: 1, precio: 0 });

export function QuoteEditorPage({ id, contactoId }: { id?: string; contactoId?: string }) {
  const { toast } = useToast();
  const [q, setQ] = React.useState<Presupuesto | null>(null);
  const [contactos, setContactos] = React.useState<Contacto[]>([]);
  const [estudio, setEstudio] = React.useState<Estudio>({});
  const [estados, setEstados] = React.useState<string[]>([]);
  const [error, setError] = React.useState("");
  const [noDb, setNoDb] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);
  useLeaveGuard(dirty);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        if (!m.db) return setNoDb(true);
        setEstados(m.estadosPresupuesto);
        const [{ contactos: cs }, est] = await Promise.all([
          api<{ contactos: Contacto[] }>("/api/panel/contactos"),
          loadEstudio(),
        ]);
        setContactos(cs);
        setEstudio(est);
        if (id) {
          setQ((await api<{ presupuesto: Presupuesto }>(`/api/panel/presupuestos/${id}`)).presupuesto);
        } else {
          const c = cs.find((x) => x.id === contactoId);
          setQ({
            estado: "Borrador",
            fecha: todayIso(),
            validez_dias: 30,
            iva: 21,
            irpf: 0,
            descuento: 0,
            titulo: "",
            lineas: [blankLine()],
            condiciones: est.condiciones || "",
            notas: "",
            contacto_id: c?.id || null,
            cliente_empresa: c?.empresa || "",
            cliente_nombre: c?.contacto || "",
            cliente_email: c?.email || "",
            cliente_nif: "",
            cliente_direccion: "",
          });
          setDirty(true);
        }
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, [id, contactoId]);

  React.useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    const title = document.title;
    document.title = `Presupuesto ${q?.numero || ""} ${q?.cliente_empresa || ""}`.trim();
    const t = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", done);
      document.title = title;
    };
  }, [printing]);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (noDb) return <DbMissing />;
  if (!q) return <LoadingPage title="Presupuesto" />;

  const t = quoteTotals(q);
  const update = (patch: Partial<Presupuesto>) => {
    setQ((p) => ({ ...(p as Presupuesto), ...patch }));
    setDirty(true);
  };
  const text = (k: keyof Presupuesto) => ({
    id: `q-${k}`,
    value: (q[k] as any) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update({ [k]: e.target.value } as any),
  });
  const num = (k: keyof Presupuesto) => ({
    id: `q-${k}`,
    type: "number",
    inputMode: "decimal" as const,
    value: String(q[k] ?? 0),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ [k]: e.target.value === "" ? 0 : Number(e.target.value) } as any),
  });
  const setLine = (i: number, patch: Partial<Linea>) => update({ lineas: q.lineas.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const moveLine = (i: number, d: number) => {
    const ls = [...q.lineas];
    const [l] = ls.splice(i, 1);
    ls.splice(i + d, 0, l);
    update({ lineas: ls });
  };

  const pickContacto = (cid: string | null) => {
    const c = contactos.find((x) => x.id === cid);
    update({
      contacto_id: cid,
      ...(c
        ? {
            cliente_empresa: q.cliente_empresa || c.empresa,
            cliente_nombre: q.cliente_nombre || c.contacto,
            cliente_email: q.cliente_email || c.email,
          }
        : {}),
    });
  };

  const save = async () => {
    setBusy(true);
    try {
      const body: any = { ...q };
      for (const k of ["id", "numero", "creado_en", "actualizado_en"]) delete body[k];
      const { presupuesto } = q.id
        ? await api<{ presupuesto: Presupuesto }>(`/api/panel/presupuestos/${q.id}`, { method: "PATCH", body })
        : await api<{ presupuesto: Presupuesto }>("/api/panel/presupuestos", { method: "POST", body });
      setQ(presupuesto);
      setDirty(false);
      if (!q.id) history.replaceState(null, "", `#presupuestos/${presupuesto.id}`);
      toast({ title: `Presupuesto ${presupuesto.numero} guardado` });
      return presupuesto;
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async () => {
    if ((dirty || !q.id) && !(await save())) return;
    setPrinting(true);
  };

  const duplicate = async () => {
    const body: any = { ...q, estado: "Borrador", fecha: todayIso(), titulo: `${q.titulo || "Sin título"} (copia)` };
    for (const k of ["id", "numero", "creado_en", "actualizado_en"]) delete body[k];
    try {
      const { presupuesto } = await api<{ presupuesto: Presupuesto }>("/api/panel/presupuestos", { method: "POST", body });
      toast({ title: `Copia creada: ${presupuesto.numero}` });
      location.hash = `#presupuestos/${presupuesto.id}`;
    } catch (err: any) {
      toast({ title: "No se ha duplicado", description: err.message, variant: "destructive" });
    }
  };

  const remove = async () => {
    if (!q.id || !window.confirm(`¿Borrar el presupuesto ${q.numero}? No se puede deshacer.`)) return;
    try {
      await api(`/api/panel/presupuestos/${q.id}`, { method: "DELETE" });
      setDirty(false);
      toast({ title: "Presupuesto borrado" });
      location.hash = "#presupuestos";
    } catch (err: any) {
      toast({ title: "No se ha borrado", description: err.message, variant: "destructive" });
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <PageHeader
        title="Presupuesto"
        eyebrow={
          <>
            <a href="#presupuestos" className="hover:text-foreground">
              ← Presupuestos
            </a>{" "}
            · {q.numero || "Nuevo"}
          </>
        }
        actions={
          <>
            <Button type="submit" disabled={busy || (!dirty && !!q.id)}>
              {!q.id ? "Crear presupuesto" : dirty ? "Guardar cambios" : "Guardado"}
            </Button>
            <Button type="button" variant="outline" onClick={downloadPdf} disabled={busy}>
              <Download className="size-4" /> Descargar PDF
            </Button>
          </>
        }
      />

      <Section title="Proyecto">
        <FormGrid>
          <Field label="Título" htmlFor="q-titulo" wide>
            <Input {...text("titulo")} placeholder="Campaña de lanzamiento primavera 2027" maxLength={300} />
          </Field>
          <Field label="Estado" htmlFor="q-estado">
            <ChoiceSelect id="q-estado" value={q.estado} onChange={(v) => update({ estado: v || "Borrador" })} options={estados} />
          </Field>
          <Field label="Fecha" htmlFor="q-fecha">
            <Input {...text("fecha")} type="date" required />
          </Field>
          <Field label="Validez (días)" htmlFor="q-validez_dias">
            <Input {...num("validez_dias")} min={0} max={365} />
          </Field>
        </FormGrid>
      </Section>

      <Section title="Cliente">
        <FormGrid>
          <Field label="Contacto del CRM" htmlFor="q-contacto" wide hint="Al elegirlo se rellenan los datos que estén vacíos">
            <ChoiceSelect
              id="q-contacto"
              value={q.contacto_id}
              onChange={pickContacto}
              options={contactos.map((c) => ({ value: c.id, label: c.empresa }))}
              empty="Sin vincular"
            />
          </Field>
          <Field label="Empresa" htmlFor="q-cliente_empresa">
            <Input {...text("cliente_empresa")} />
          </Field>
          <Field label="Persona" htmlFor="q-cliente_nombre">
            <Input {...text("cliente_nombre")} />
          </Field>
          <Field label="Email" htmlFor="q-cliente_email">
            <Input {...text("cliente_email")} type="email" />
          </Field>
          <Field label="NIF / CIF" htmlFor="q-cliente_nif">
            <Input {...text("cliente_nif")} />
          </Field>
          <Field label="Dirección" htmlFor="q-cliente_direccion" wide>
            <Input {...text("cliente_direccion")} />
          </Field>
        </FormGrid>
      </Section>

      <Section title="Conceptos">
        <div className="grid gap-3">
          <div className="hidden grid-cols-[1fr_6rem_8rem_8rem_6.5rem] gap-3 text-xs text-muted-foreground md:grid">
            <span>Concepto</span>
            <span className="text-right">Cantidad</span>
            <span className="text-right">Precio (€)</span>
            <span className="text-right">Importe</span>
            <span className="sr-only">Acciones</span>
          </div>
          {q.lineas.map((l, i) => (
            <div key={i} className="grid grid-cols-2 gap-3 rounded-lg border p-3 md:grid-cols-[1fr_6rem_8rem_8rem_6.5rem] md:border-0 md:p-0">
              <div className="col-span-2 grid gap-2 md:col-span-1">
                <Input value={l.concepto} onChange={(e) => setLine(i, { concepto: e.target.value })} placeholder="Concepto" aria-label={`Concepto ${i + 1}`} />
                <Textarea
                  value={l.descripcion}
                  onChange={(e) => setLine(i, { descripcion: e.target.value })}
                  placeholder="Descripción (opcional)"
                  rows={2}
                  className="min-h-0 text-sm"
                  aria-label={`Descripción ${i + 1}`}
                />
              </div>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={String(l.cantidad)}
                onChange={(e) => setLine(i, { cantidad: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="text-right tabular-nums"
                aria-label={`Cantidad ${i + 1}`}
              />
              <Input
                type="number"
                inputMode="decimal"
                step="any"
                value={String(l.precio)}
                onChange={(e) => setLine(i, { precio: e.target.value === "" ? 0 : Number(e.target.value) })}
                className="text-right tabular-nums"
                aria-label={`Precio ${i + 1}`}
              />
              <p className="self-start pt-2 text-right tabular-nums">{money((Number(l.cantidad) || 0) * (Number(l.precio) || 0))}</p>
              <div className="flex justify-end gap-1 self-start">
                <Button type="button" variant="ghost" size="icon" disabled={i === 0} onClick={() => moveLine(i, -1)} aria-label={`Subir concepto ${i + 1}`}>
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={i === q.lineas.length - 1}
                  onClick={() => moveLine(i, 1)}
                  aria-label={`Bajar concepto ${i + 1}`}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="hover:text-destructive"
                  onClick={() => update({ lineas: q.lineas.filter((_, j) => j !== i) })}
                  aria-label={`Quitar concepto ${i + 1}`}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          ))}
          <div>
            <Button type="button" variant="outline" onClick={() => update({ lineas: [...q.lineas, blankLine()] })}>
              <Plus className="size-4" /> Añadir concepto
            </Button>
          </div>
        </div>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_22rem]">
          <FormGrid className="sm:grid-cols-3 lg:grid-cols-3">
            <Field label="Descuento (%)" htmlFor="q-descuento">
              <Input {...num("descuento")} min={0} max={100} step="any" />
            </Field>
            <Field label="IVA (%)" htmlFor="q-iva">
              <Input {...num("iva")} min={0} max={100} step="any" />
            </Field>
            <Field label="IRPF (%)" htmlFor="q-irpf" hint="Si el cliente es empresa y facturas como autónomo (15 %)">
              <Input {...num("irpf")} min={0} max={100} step="any" />
            </Field>
          </FormGrid>
          <Card className="rounded-lg">
            <CardContent className="grid gap-2 p-5 tabular-nums">
              <Row label="Subtotal" value={money(t.subtotal)} />
              {t.descuento ? <Row label={`Descuento ${q.descuento} %`} value={`− ${money(t.descuento)}`} /> : null}
              {t.descuento ? <Row label="Base imponible" value={money(t.base)} /> : null}
              <Row label={`IVA ${q.iva || 0} %`} value={money(t.iva)} />
              {t.irpf ? <Row label={`IRPF ${q.irpf} %`} value={`− ${money(t.irpf)}`} /> : null}
              <Separator className="my-2" />
              <div className="flex items-baseline justify-between">
                <span className="font-medium">Total</span>
                <span className="text-3xl font-bold tracking-display">{money(t.total)}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section title="Texto del presupuesto">
        <FormGrid>
          <Field label="Notas para el cliente" htmlFor="q-notas" wide hint="Alcance, entregables, calendario…">
            <Textarea {...text("notas")} rows={4} />
          </Field>
          <Field label="Condiciones" htmlFor="q-condiciones" wide hint="Por defecto, las de Datos del estudio">
            <Textarea {...text("condiciones")} rows={4} />
          </Field>
        </FormGrid>
      </Section>

      {q.id ? (
        <div className="flex flex-wrap gap-2 border-t pt-5">
          <Button type="button" variant="outline" onClick={duplicate}>
            <Copy className="size-4" /> Duplicar
          </Button>
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={remove}>
            <Trash2 className="size-4" /> Borrar
          </Button>
        </div>
      ) : null}

      {printing ? createPortal(<QuoteDocument q={q} est={estudio} />, document.getElementById("print-root")!) : null}
    </form>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

/* ---------- studio details ---------- */

const ESTUDIO_FIELDS: [string, string, string?][] = [
  ["nombre", "Nombre comercial"],
  ["titular", "Titular (nombre fiscal)", "Tu nombre o el de la sociedad"],
  ["nif", "NIF / CIF"],
  ["email", "Email"],
  ["telefono", "Teléfono"],
  ["web", "Web"],
  ["direccion", "Dirección"],
  ["iban", "IBAN", "Opcional: sale en el presupuesto para el pago"],
];

export function EstudioPage() {
  const { toast } = useToast();
  const [est, setEst] = React.useState<Estudio | null>(null);
  const [error, setError] = React.useState("");
  const [noDb, setNoDb] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        if (!m.db) return setNoDb(true);
        setEst(await loadEstudio(true));
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (noDb) return <DbMissing />;
  if (!est) return <LoadingPage title="Datos del estudio" />;

  return (
    <form
      className="max-w-4xl"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          estudioCache = (await api<{ estudio: Estudio }>("/api/panel/estudio", { method: "PUT", body: est })).estudio;
          toast({ title: "Datos del estudio guardados" });
        } catch (err: any) {
          toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
        }
      }}
    >
      <PageHeader
        title="Datos del estudio"
        eyebrow={<a href="#presupuestos" className="hover:text-foreground">← Presupuestos</a>}
        meta="Salen en la cabecera y el pie de cada presupuesto"
      />
      <FormGrid>
        {ESTUDIO_FIELDS.map(([k, label, hint]) => (
          <Field key={k} label={label} htmlFor={`e-${k}`} hint={hint} wide={k === "direccion" || k === "iban"}>
            <Input id={`e-${k}`} value={est[k] || ""} onChange={(e) => setEst({ ...est, [k]: e.target.value })} />
          </Field>
        ))}
        <Field label="Condiciones por defecto" htmlFor="e-condiciones" wide hint="Se copian en cada presupuesto nuevo">
          <Textarea id="e-condiciones" rows={5} value={est.condiciones || ""} onChange={(e) => setEst({ ...est, condiciones: e.target.value })} />
        </Field>
      </FormGrid>
      <div className="mt-6 border-t pt-5">
        <Button type="submit">Guardar datos</Button>
      </div>
    </form>
  );
}

/* ---------- the quote on paper ---------- */

function QuoteDocument({ q, est }: { q: Presupuesto; est: Estudio }) {
  const t = quoteTotals(q);
  const valida = q.validez_dias ? addDays(q.fecha, q.validez_dias) : null;
  const lines = (s?: string | null) => String(s || "").split("\n").filter((x) => x.trim());
  const pct = (n: number) => String(n).replace(".", ",");
  return (
    <article className="text-[10pt] leading-[1.45] text-black">
      <header className="flex items-start justify-between gap-8 border-b-[1.5pt] border-black pb-[6mm]">
        <p className="text-[46pt] font-bold leading-[0.82] tracking-[-0.05em]">
          Recreo<sup className="ml-[0.08em] align-top text-[0.32em] tracking-normal">®</sup>
        </p>
        <div className="text-right text-[9pt]">
          <p className="text-[11pt] font-bold">Presupuesto</p>
          <p className="tabular-nums">Nº {q.numero}</p>
          <p>{fmtDate(q.fecha)}</p>
          {valida ? <p>Válido hasta el {fmtDate(valida)}</p> : null}
        </div>
      </header>
      <h1 className="mb-[7mm] mt-[8mm] text-[24pt] font-bold leading-none tracking-[-0.045em]">{q.titulo || "Presupuesto"}</h1>
      <section className="mb-[8mm] grid grid-cols-2 gap-[10mm]">
        <div>
          <p className="mb-[1.5mm] text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">Para</p>
          {q.cliente_empresa ? <p className="font-medium">{q.cliente_empresa}</p> : null}
          {q.cliente_nombre ? <p>{q.cliente_nombre}</p> : null}
          {q.cliente_nif ? <p>NIF {q.cliente_nif}</p> : null}
          {lines(q.cliente_direccion).map((s, i) => <p key={i}>{s}</p>)}
          {q.cliente_email ? <p>{q.cliente_email}</p> : null}
        </div>
        <div>
          <p className="mb-[1.5mm] text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">De</p>
          <p className="font-medium">{est.nombre || "Recreo Studios"}</p>
          {est.titular ? <p>{est.titular}</p> : null}
          {est.nif ? <p>NIF {est.nif}</p> : null}
          {lines(est.direccion).map((s, i) => <p key={i}>{s}</p>)}
          {est.email ? <p>{est.email}</p> : null}
          {est.telefono ? <p>{est.telefono}</p> : null}
        </div>
      </section>
      {q.notas ? (
        <section className="mb-[7mm] max-w-[150mm] space-y-[2mm]">
          {lines(q.notas).map((s, i) => <p key={i}>{s}</p>)}
        </section>
      ) : null}
      <table className="mb-[6mm] w-full border-collapse">
        <thead>
          <tr className="border-b-[0.75pt] border-black text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">
            <th className="w-[58%] pb-[2mm] text-left font-normal">Concepto</th>
            <th className="pb-[2mm] pl-[4mm] text-right font-normal">Cant.</th>
            <th className="pb-[2mm] pl-[4mm] text-right font-normal">Precio</th>
            <th className="pb-[2mm] pl-[4mm] text-right font-normal">Importe</th>
          </tr>
        </thead>
        <tbody>
          {q.lineas
            .filter((l) => l.concepto || l.descripcion || Number(l.precio))
            .map((l, i) => (
              <tr key={i} className="break-inside-avoid border-b-[0.5pt] border-neutral-300 align-top">
                <td className="py-[3mm] pr-[3mm]">
                  <p className="font-medium">{l.concepto || "—"}</p>
                  {lines(l.descripcion).map((s, j) => <p key={j} className="mt-[1mm] text-neutral-600">{s}</p>)}
                </td>
                <td className="py-[3mm] pl-[4mm] text-right tabular-nums">{pct(Number(l.cantidad) || 0)}</td>
                <td className="whitespace-nowrap py-[3mm] pl-[4mm] text-right tabular-nums">{money(l.precio)}</td>
                <td className="whitespace-nowrap py-[3mm] pl-[4mm] text-right tabular-nums">{money((Number(l.cantidad) || 0) * (Number(l.precio) || 0))}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <section className="mb-[10mm] flex break-inside-avoid justify-end">
        <div className="min-w-[70mm]">
          <dl className="mb-[3mm] grid grid-cols-[auto_auto] gap-x-[12mm] gap-y-[1.5mm] tabular-nums">
            <dt>Subtotal</dt>
            <dd className="text-right">{money(t.subtotal)}</dd>
            {t.descuento ? (
              <>
                <dt>Descuento {pct(q.descuento)} %</dt>
                <dd className="text-right">− {money(t.descuento)}</dd>
                <dt>Base imponible</dt>
                <dd className="text-right">{money(t.base)}</dd>
              </>
            ) : null}
            <dt>IVA {pct(q.iva || 0)} %</dt>
            <dd className="text-right">{money(t.iva)}</dd>
            {t.irpf ? (
              <>
                <dt>IRPF {pct(q.irpf)} %</dt>
                <dd className="text-right">− {money(t.irpf)}</dd>
              </>
            ) : null}
          </dl>
          <p className="flex items-baseline justify-between gap-[12mm] border-t-[1.5pt] border-black pt-[3mm]">
            <span className="text-[9pt]">Total</span>
            <strong className="text-[26pt] font-bold leading-none tracking-[-0.045em]">{money(t.total)}</strong>
          </p>
        </div>
      </section>
      <footer className="grid break-inside-avoid gap-[5mm] border-t-[0.5pt] border-neutral-300 pt-[5mm] text-[8.5pt] text-neutral-700">
        {q.condiciones ? (
          <div>
            <p className="mb-[1.5mm] text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">Condiciones</p>
            {lines(q.condiciones).map((s, i) => <p key={i}>{s}</p>)}
          </div>
        ) : null}
        {est.iban ? (
          <div>
            <p className="mb-[1.5mm] text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">Pago</p>
            <p>IBAN {est.iban}</p>
          </div>
        ) : null}
        <p className="mt-[4mm] text-neutral-500">{[est.nombre || "Recreo Studios", est.web, est.email].filter(Boolean).join(" · ")}</p>
      </footer>
    </article>
  );
}
