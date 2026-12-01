import * as React from "react";
import { Check, Download, FileArchive, FileText, Loader2, Plus, RotateCw, Search, Sparkles, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, PageHeader } from "@/components/common";
import { DbMissing, LoadingPage } from "@/pages/Crm";
import { cn } from "@/lib/utils";
import {
  api,
  fmtDate,
  gastoArchivo,
  gastoSinIva,
  loadMeta,
  money,
  quoteTotals,
  type Capitulo,
  type Gasto,
  type Meta,
  type Presupuesto,
} from "@/lib/api";

/* Gastos: every invoice and receipt the studio pays, from a shoot or not.
   Drop a PDF or a photo and Claude reads supplier, tax id, number, date,
   concept, base, VAT, IRPF and total (when the server has ANTHROPIC_API_KEY);
   a person checks it (Revisado) and it is ready for the accountant: a CSV in
   Spanish Excel format, or a ZIP with the CSV and every file renamed by date,
   supplier and amount. Linked to a quote and chapter, the same expenses are
   the actuals of that quote (QuoteEditor → Gastos reales).  #gastos */

/* ---------- uploading ---------- */

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";
const MAX_PDF = 3 * 1024 * 1024;

/** Photos are shrunk to 2200 px JPEG: enough to read a receipt, small enough to send */
async function prepareFile(file: File): Promise<{ data: string; tipo: string; nombre: string }> {
  const toBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
      r.onerror = () => reject(new Error("No se ha podido leer el archivo"));
      r.readAsDataURL(blob);
    });
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_PDF) throw new Error(`${file.name}: el PDF pasa de 3 MB`);
    return { data: await toBase64(file), tipo: "application/pdf", nombre: file.name };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name}: este navegador no puede abrir la imagen (prueba con JPG o PDF)`);
  }
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se ha podido preparar la imagen"))), "image/jpeg", 0.85)
  );
  return { data: await toBase64(blob), tipo: "image/jpeg", nombre: file.name.replace(/\.[^.]+$/, "") + ".jpg" };
}

export function SubirGastos({
  presupuestoId,
  capitulo,
  ia,
  onUploaded,
  compact,
}: {
  presupuestoId?: string | null;
  capitulo?: string | null;
  ia: boolean;
  onUploaded: (g: Gasto) => void;
  compact?: boolean;
}) {
  const { toast } = useToast();
  const [queue, setQueue] = React.useState<{ name: string; state: "subiendo" | "ok" | "error"; msg?: string }[]>([]);
  const [over, setOver] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  const busy = queue.some((q) => q.state === "subiendo");

  const run = async (files: File[]) => {
    if (!files.length) return;
    const start = queue.length;
    setQueue((q) => [...q, ...files.map((f) => ({ name: f.name, state: "subiendo" as const }))]);
    for (let k = 0; k < files.length; k++) {
      const set = (patch: any) => setQueue((q) => q.map((x, j) => (j === start + k ? { ...x, ...patch } : x)));
      try {
        const prepared = await prepareFile(files[k]);
        const res = await api<{ gasto: Gasto; iaError: string | null }>("/api/panel/gastos/subir", {
          method: "POST",
          body: { ...prepared, presupuesto_id: presupuestoId || null, capitulo: capitulo || null },
        });
        onUploaded(res.gasto);
        set({ state: res.iaError ? "error" : "ok", msg: res.iaError || undefined });
      } catch (err: any) {
        set({ state: "error", msg: err.message });
        toast({ title: `No se ha subido ${files[k].name}`, description: err.message, variant: "destructive" });
      }
    }
  };

  return (
    <div className="grid gap-3">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          run(Array.from(e.dataTransfer.files));
        }}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-2 rounded-3xl border border-dashed text-center transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          compact ? "px-4 py-5" : "px-6 py-10",
          over && "border-foreground bg-accent"
        )}
      >
        {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
        <span className="font-medium">{busy ? "Subiendo y leyendo…" : "Sube facturas o tickets"}</span>
        <span className="text-xs text-muted-foreground">
          PDF o fotos, varios a la vez. {ia ? "La IA rellena proveedor, fecha, base, IVA y total; tú lo revisas." : "La lectura con IA no está activada: rellenarás los datos a mano."}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        capture={undefined}
        className="hidden"
        onChange={(e) => {
          run(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      {queue.length ? (
        <ul className="grid gap-1 text-sm">
          {queue.slice(-6).map((q, i) => (
            <li key={i} className="flex items-center gap-2">
              {q.state === "subiendo" ? (
                <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
              ) : q.state === "ok" ? (
                <Check className="size-3.5 text-success" />
              ) : (
                <span className="size-3.5 rounded-full bg-destructive" />
              )}
              <span className="truncate">{q.name}</span>
              {q.msg ? <span className="truncate text-xs text-muted-foreground">· {q.msg}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* ---------- one expense ---------- */

export function GastoSheet({
  gasto,
  onClose,
  onSaved,
  onDeleted,
  meta,
  presupuestos,
}: {
  gasto: Gasto | null;
  onClose: () => void;
  onSaved: (g: Gasto) => void;
  onDeleted: (id: string) => void;
  meta: Meta;
  presupuestos: Presupuesto[];
}) {
  return (
    <Sheet open={!!gasto} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {gasto ? <GastoEditor key={gasto.id} gasto={gasto} meta={meta} presupuestos={presupuestos} onSaved={onSaved} onDeleted={onDeleted} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function GastoEditor({
  gasto,
  meta,
  presupuestos,
  onSaved,
  onDeleted,
}: {
  gasto: Gasto;
  meta: Meta;
  presupuestos: Presupuesto[];
  onSaved: (g: Gasto) => void;
  onDeleted: (id: string) => void;
}) {
  const { toast } = useToast();
  const [g, setG] = React.useState<Gasto>(gasto);
  const [file, setFile] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const set = (patch: Partial<Gasto>) => setG((p) => ({ ...p, ...patch }));

  React.useEffect(() => {
    let url: string | null = null;
    if (gasto.archivo_path)
      gastoArchivo(gasto.id)
        .then((b) => {
          url = URL.createObjectURL(b);
          setFile(url);
        })
        .catch(() => setFile(null));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [gasto.id, gasto.archivo_path]);

  const save = async (extra: Partial<Gasto> = {}) => {
    setBusy(true);
    try {
      const body: any = { ...g, ...extra };
      for (const k of ["id", "archivo_path", "archivo_nombre", "archivo_tipo", "ia", "creado_en", "actualizado_en"]) delete body[k];
      const { gasto: saved } = await api<{ gasto: Gasto }>(`/api/panel/gastos/${g.id}`, { method: "PATCH", body });
      setG(saved);
      onSaved(saved);
      toast({ title: "Gasto guardado" });
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const reread = async () => {
    setBusy(true);
    try {
      const { gasto: saved } = await api<{ gasto: Gasto }>(`/api/panel/gastos/${g.id}/leer`, { method: "POST" });
      setG(saved);
      onSaved(saved);
      toast({ title: "Leído otra vez con IA" });
    } catch (err: any) {
      toast({ title: "No se ha podido leer", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("¿Borrar este gasto y su archivo? No se puede deshacer.")) return;
    try {
      await api(`/api/panel/gastos/${g.id}`, { method: "DELETE" });
      onDeleted(g.id);
      toast({ title: "Gasto borrado" });
    } catch (err: any) {
      toast({ title: "No se ha borrado", description: err.message, variant: "destructive" });
    }
  };

  const txt = (k: keyof Gasto) => ({
    id: `g-${k}`,
    value: (g[k] as any) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [k]: e.target.value || null } as any),
  });
  const numf = (k: keyof Gasto) => ({
    id: `g-${k}`,
    type: "number",
    inputMode: "decimal" as const,
    step: "any",
    className: "tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none",
    value: g[k] === null || g[k] === undefined ? "" : String(g[k]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: e.target.value === "" ? null : Number(e.target.value) } as any),
  });
  /* base + VAT − IRPF should match the total; say so when it does not */
  const cuadra =
    g.base !== null && g.total !== null
      ? Math.abs((Number(g.base) || 0) + (Number(g.iva) || 0) - (Number(g.irpf) || 0) - (Number(g.total) || 0)) < 0.05
      : null;
  const dudas = g.ia?.dudas as string | undefined;
  const pres = presupuestos.find((p) => p.id === g.presupuesto_id);

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <SheetHeader>
        <SheetTitle className="text-3xl font-bold tracking-display">{g.proveedor || "Gasto sin proveedor"}</SheetTitle>
        <SheetDescription>
          {[g.tipo_doc, g.numero_factura, fmtDate(g.fecha)].filter(Boolean).join(" · ") || "Rellena los datos del documento"}
        </SheetDescription>
      </SheetHeader>

      {g.ia && !g.revisado ? (
        <Alert>
          <Sparkles className="size-4" />
          <AlertDescription>
            Leído con IA: revisa los datos con el documento antes de marcarlo como revisado.{dudas ? ` Dudas: ${dudas}` : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Field label="Proveedor" htmlFor="g-proveedor">
            <Input {...txt("proveedor")} />
          </Field>
          <Field label="NIF / CIF" htmlFor="g-proveedor_nif">
            <Input {...txt("proveedor_nif")} />
          </Field>
          <Field label="Nº de factura" htmlFor="g-numero_factura">
            <Input {...txt("numero_factura")} />
          </Field>
          <Field label="Fecha" htmlFor="g-fecha">
            <Input {...txt("fecha")} type="date" />
          </Field>
          <Field label="Concepto" htmlFor="g-concepto" wide>
            <Input {...txt("concepto")} />
          </Field>
          <Field label="Tipo" htmlFor="g-tipo">
            <ChoiceSelect id="g-tipo" value={g.tipo_doc} onChange={(v) => set({ tipo_doc: (v as any) || "Factura" })} options={["Factura", "Ticket", "Otro"]} />
          </Field>
          <Field label="Categoría" htmlFor="g-categoria" hint={meta.categoriasGasto.find((c) => c.id === g.categoria) ? `Cuenta ${meta.categoriasGasto.find((c) => c.id === g.categoria)!.cuenta}` : undefined}>
            <ChoiceSelect id="g-categoria" value={g.categoria} onChange={(v) => set({ categoria: v })} options={meta.categoriasGasto.map((c) => c.id)} empty="Sin categoría" />
          </Field>
          <Field label="Base imponible (€)" htmlFor="g-base">
            <Input {...numf("base")} />
          </Field>
          <Field label="IVA %" htmlFor="g-iva_pct">
            <Input {...numf("iva_pct")} />
          </Field>
          <Field label="Cuota IVA (€)" htmlFor="g-iva">
            <Input {...numf("iva")} />
          </Field>
          <Field label="IRPF retenido (€)" htmlFor="g-irpf" hint={g.irpf_pct ? `${g.irpf_pct} %` : undefined}>
            <Input {...numf("irpf")} />
          </Field>
          <Field
            label="Total (€)"
            htmlFor="g-total"
            hint={cuadra === false ? "Base + IVA − IRPF no da el total: revísalo" : cuadra ? "Base + IVA − IRPF = total ✓" : undefined}
          >
            <Input {...numf("total")} className={cn("tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none", cuadra === false && "border-destructive")} />
          </Field>
          <Field label="Pago" htmlFor="g-pago">
            <ChoiceSelect
              id="g-pago"
              value={g.estado_pago}
              onChange={(v) => set({ estado_pago: (v as any) || "Pendiente", fecha_pago: v === "Pagado" && !g.fecha_pago ? new Date().toISOString().slice(0, 10) : g.fecha_pago })}
              options={["Pendiente", "Pagado"]}
            />
          </Field>
          <Field label="Proyecto" htmlFor="g-presupuesto" wide hint="Si es de un rodaje, cuenta como gasto real de ese presupuesto">
            <ChoiceSelect
              id="g-presupuesto"
              value={g.presupuesto_id}
              onChange={(v) => set({ presupuesto_id: v, capitulo: v ? g.capitulo : null })}
              options={presupuestos.map((p) => ({ value: p.id!, label: `${p.numero} · ${p.titulo || "Sin título"}` }))}
              empty="Gasto general del estudio"
            />
          </Field>
          {pres ? (
            <Field label="Capítulo" htmlFor="g-capitulo" wide>
              <ChoiceSelect
                id="g-capitulo"
                value={g.capitulo}
                onChange={(v) => set({ capitulo: v })}
                options={meta.capitulos.map((c) => ({ value: c.id, label: `${c.id} · ${c.nombre}` }))}
                empty="Sin capítulo"
              />
            </Field>
          ) : null}
          <Field label="Notas" htmlFor="g-notas" wide>
            <Textarea {...txt("notas")} rows={2} />
          </Field>
          <label className="col-span-full flex items-center justify-between gap-4 rounded-3xl border px-4 py-3 text-sm">
            Revisado: los datos coinciden con el documento
            <Switch checked={g.revisado} onCheckedChange={(c) => set({ revisado: c })} />
          </label>
        </div>

        <div className="grid content-start gap-2">
          {g.archivo_path ? (
            file ? (
              g.archivo_tipo === "application/pdf" ? (
                <object data={file} type="application/pdf" className="h-[70vh] w-full rounded-3xl border bg-white" aria-label="Factura">
                  <a href={file} target="_blank" rel="noopener" className="underline">
                    Abrir el PDF
                  </a>
                </object>
              ) : (
                <a href={file} target="_blank" rel="noopener">
                  <img src={file} alt="Ticket o factura" className="w-full rounded-3xl border bg-white object-contain" />
                </a>
              )
            ) : (
              <div className="grid h-60 place-items-center rounded-3xl border text-sm text-muted-foreground">Cargando el documento…</div>
            )
          ) : (
            <div className="grid h-60 place-items-center rounded-3xl border border-dashed text-sm text-muted-foreground">Sin archivo</div>
          )}
          {g.archivo_nombre ? <p className="truncate px-2 text-xs text-muted-foreground">{g.archivo_nombre}</p> : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t pt-5">
        <Button type="submit" disabled={busy}>
          Guardar
        </Button>
        {!g.revisado ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => save({ revisado: true })}>
            <Check className="size-4" /> Guardar y marcar revisado
          </Button>
        ) : null}
        {meta.ia && g.archivo_path ? (
          <Button type="button" variant="outline" disabled={busy} onClick={reread}>
            <RotateCw className="size-4" /> Leer otra vez con IA
          </Button>
        ) : null}
        <Button type="button" variant="ghost" className="ml-auto text-destructive hover:text-destructive" onClick={remove}>
          <Trash2 className="size-4" /> Borrar
        </Button>
      </div>
    </form>
  );
}

/* ---------- export for the accountant ---------- */

const n2 = (v: unknown) => (v === null || v === undefined || v === "" ? "" : (Math.round(Number(v) * 100) / 100).toFixed(2).replace(".", ","));
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const safe = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "proveedor";

export function fileNameFor(g: Gasto) {
  const ext = g.archivo_tipo === "application/pdf" ? "pdf" : g.archivo_tipo === "image/png" ? "png" : g.archivo_tipo === "image/webp" ? "webp" : "jpg";
  return `${g.fecha || "sin-fecha"}_${safe(g.proveedor || "")}_${n2(g.total) || "0"}_${g.id.slice(0, 6)}.${ext}`;
}

/** Spanish Excel: semicolons, comma decimals, BOM so accents open right */
export function gastosCsv(rows: Gasto[], meta: Meta, presupuestos: Presupuesto[], withFiles = false) {
  const cuenta = (c: string | null) => meta.categoriasGasto.find((x) => x.id === c)?.cuenta || "";
  const pres = (id: string | null) => presupuestos.find((p) => p.id === id);
  const head = [
    "Fecha",
    "Tipo",
    "Nº factura",
    "Proveedor",
    "NIF proveedor",
    "Concepto",
    "Categoría",
    "Cuenta",
    "Base imponible",
    "IVA %",
    "Cuota IVA",
    "IRPF %",
    "Retención IRPF",
    "Total",
    "Moneda",
    "Pago",
    "Fecha de pago",
    "Proyecto",
    "Capítulo",
    "Revisado",
    "Archivo",
    "Notas",
  ];
  const lines = rows.map((g) =>
    [
      g.fecha || "",
      g.tipo_doc,
      g.numero_factura,
      g.proveedor,
      g.proveedor_nif,
      g.concepto,
      g.categoria,
      cuenta(g.categoria),
      n2(g.base),
      n2(g.iva_pct),
      n2(g.iva),
      n2(g.irpf_pct),
      n2(g.irpf),
      n2(g.total),
      g.moneda,
      g.estado_pago,
      g.fecha_pago || "",
      pres(g.presupuesto_id) ? `${pres(g.presupuesto_id)!.numero} ${pres(g.presupuesto_id)!.titulo || ""}`.trim() : "Estudio",
      g.capitulo || "",
      g.revisado ? "Sí" : "No",
      g.archivo_path ? (withFiles ? `facturas/${fileNameFor(g)}` : g.archivo_nombre || "sí") : "",
      g.notas,
    ]
      .map(csvCell)
      .join(";")
  );
  return "﻿" + [head.join(";"), ...lines].join("\r\n");
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- the Gastos page ---------- */

type Filtro = "todos" | "revisar" | "listos" | "enviados";

function quarterOf(iso: string | null) {
  if (!iso) return "";
  const [y, m] = iso.split("-");
  return `${y}-T${Math.floor((Number(m) - 1) / 3) + 1}`;
}

export function GastosPage() {
  const { toast } = useToast();
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [rows, setRows] = React.useState<Gasto[] | null>(null);
  const [presupuestos, setPresupuestos] = React.useState<Presupuesto[]>([]);
  const [error, setError] = React.useState("");
  const [noDb, setNoDb] = React.useState(false);
  const [periodo, setPeriodo] = React.useState<string>(() => quarterOf(new Date().toISOString().slice(0, 10)));
  const [filtro, setFiltro] = React.useState<Filtro>("todos");
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<Gasto | null>(null);
  const [zipping, setZipping] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        if (!m.db) return setNoDb(true);
        setMeta(m);
        const [{ gastos }, { presupuestos: ps }] = await Promise.all([
          api<{ gastos: Gasto[] }>("/api/panel/gastos"),
          api<{ presupuestos: Presupuesto[] }>("/api/panel/presupuestos"),
        ]);
        setRows(gastos);
        setPresupuestos(ps);
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (noDb) return <DbMissing />;
  if (!rows || !meta) return <LoadingPage title="Gastos" />;

  const periodos = [...new Set([quarterOf(new Date().toISOString().slice(0, 10)), ...rows.map((g) => quarterOf(g.fecha)).filter(Boolean)])].sort().reverse();
  const enPeriodo = rows.filter((g) => periodo === "todo" || (periodo === "sin-fecha" ? !g.fecha : quarterOf(g.fecha) === periodo));
  const needle = q.trim().toLowerCase();
  const pres = (id: string | null) => presupuestos.find((p) => p.id === id);
  const matches = (g: Gasto) =>
    !needle || [g.proveedor, g.concepto, g.numero_factura, g.proveedor_nif, g.categoria, pres(g.presupuesto_id)?.titulo].join(" ").toLowerCase().includes(needle);
  const byFiltro = (g: Gasto, f: Filtro) =>
    f === "todos" ? true : f === "revisar" ? !g.revisado : f === "listos" ? g.revisado && !g.enviado_gestoria_en : !!g.enviado_gestoria_en;
  const visible = enPeriodo.filter((g) => byFiltro(g, filtro) && matches(g));
  const sum = (k: "base" | "iva" | "irpf" | "total") => visible.reduce((s, g) => s + (k === "base" ? gastoSinIva(g) : Number(g[k]) || 0), 0);
  const periodLabel = periodo === "todo" ? "todo" : periodo === "sin-fecha" ? "sin-fecha" : periodo;

  const upsert = (g: Gasto) => setRows((rs) => (rs!.some((x) => x.id === g.id) ? rs!.map((x) => (x.id === g.id ? g : x)) : [g, ...rs!]));

  const exportCsv = () => download(`gastos-${periodLabel}.csv`, gastosCsv(visible, meta, presupuestos), "text/csv;charset=utf-8");

  const exportZip = async () => {
    setZipping(true);
    try {
      const { zipSync, strToU8 } = await import("fflate");
      const files: Record<string, Uint8Array> = { "gastos.csv": strToU8(gastosCsv(visible, meta, presupuestos, true)) };
      for (const g of visible) {
        if (!g.archivo_path) continue;
        const blob = await gastoArchivo(g.id);
        files[`facturas/${fileNameFor(g)}`] = new Uint8Array(await blob.arrayBuffer());
      }
      download(`gastos-recreo-${periodLabel}.zip`, zipSync(files, { level: 0 }), "application/zip");
      toast({ title: "ZIP para la gestoría descargado", description: `${visible.length} gastos` });
    } catch (err: any) {
      toast({ title: "No se ha podido preparar el ZIP", description: err.message, variant: "destructive" });
    } finally {
      setZipping(false);
    }
  };

  const markSent = async (enviado: boolean) => {
    const ids = visible.filter((g) => (enviado ? g.revisado && !g.enviado_gestoria_en : !!g.enviado_gestoria_en)).map((g) => g.id);
    if (!ids.length) return;
    try {
      const { gastos } = await api<{ gastos: Gasto[] }>("/api/panel/gastos/marcar-enviados", { method: "POST", body: { ids, enviado } });
      gastos.forEach(upsert);
      toast({ title: enviado ? `${ids.length} gastos marcados como enviados a la gestoría` : "Marcados como no enviados" });
    } catch (err: any) {
      toast({ title: "No se ha podido marcar", description: err.message, variant: "destructive" });
    }
  };

  const nuevoManual = async () => {
    try {
      const { gasto } = await api<{ gasto: Gasto }>("/api/panel/gastos", { method: "POST", body: { fecha: new Date().toISOString().slice(0, 10) } });
      upsert(gasto);
      setOpen(gasto);
    } catch (err: any) {
      toast({ title: "No se ha creado", description: err.message, variant: "destructive" });
    }
  };

  const counts: Record<Filtro, number> = {
    todos: enPeriodo.length,
    revisar: enPeriodo.filter((g) => byFiltro(g, "revisar")).length,
    listos: enPeriodo.filter((g) => byFiltro(g, "listos")).length,
    enviados: enPeriodo.filter((g) => byFiltro(g, "enviados")).length,
  };

  return (
    <>
      <PageHeader
        title="Gastos"
        meta={meta.ia ? "Facturas y tickets leídos con IA, revisados y listos para la gestoría" : "Facturas y tickets, revisados y listos para la gestoría"}
        actions={
          <>
            <Button variant="outline" onClick={exportCsv} disabled={!visible.length}>
              <Download className="size-4" /> CSV
            </Button>
            <Button onClick={exportZip} disabled={!visible.length || zipping}>
              {zipping ? <Loader2 className="size-4 animate-spin" /> : <FileArchive className="size-4" />} Para la gestoría (ZIP)
            </Button>
          </>
        }
      />

      {!meta.ia ? (
        <Alert className="mb-6">
          <Sparkles className="size-4" />
          <AlertDescription>
            La lectura automática con IA se activa al añadir <code>ANTHROPIC_API_KEY</code> en las variables de Vercel. Mientras tanto, los archivos se guardan y los datos se escriben a mano.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-6 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <SubirGastos ia={meta.ia} onUploaded={(g) => upsert(g)} />
        <div className="grid grid-cols-2 gap-3">
          {[
            ["Base imponible", sum("base")],
            ["IVA soportado", sum("iva")],
            ["IRPF retenido", sum("irpf")],
            ["Total", sum("total")],
          ].map(([label, n]) => (
            <Card key={label as string}>
              <CardContent className="grid gap-1 p-4">
                <p className="text-2xl font-bold tabular-nums tracking-display sm:text-3xl">{money(n)}</p>
                <p className="text-xs text-muted-foreground">
                  {label} · {periodo === "todo" ? "todo" : periodo === "sin-fecha" ? "sin fecha" : periodo.replace("-", " ")}
                  {filtro !== "todos" ? " · filtrado" : ""}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ChoiceSelect
          ariaLabel="Periodo"
          value={periodo}
          onChange={(v) => setPeriodo(v || "todo")}
          options={[
            ...periodos.map((p) => ({ value: p, label: p.replace("-", " · ") })),
            { value: "sin-fecha", label: "Sin fecha" },
            { value: "todo", label: "Todo" },
          ]}
          className="w-40"
        />
        <Tabs value={filtro} onValueChange={(v) => setFiltro(v as Filtro)} className="min-w-0 max-w-full">
          <div className="overflow-x-auto">
            <TabsList className="h-auto">
              {(
                [
                  ["todos", "Todos"],
                  ["revisar", "Por revisar"],
                  ["listos", "Listos para enviar"],
                  ["enviados", "Enviados"],
                ] as [Filtro, string][]
              ).map(([k, l]) => (
                <TabsTrigger key={k} value={k} className="gap-2">
                  {l} <span className="tabular-nums opacity-60">{counts[k]}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar proveedor, concepto, proyecto…" className="pl-10" aria-label="Buscar" />
        </div>
        <Button variant="outline" onClick={nuevoManual}>
          <Plus className="size-4" /> A mano
        </Button>
      </div>

      {filtro === "listos" && counts.listos ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-3xl border p-4 text-sm">
          <span className="text-muted-foreground">Descarga el ZIP y, cuando lo hayas mandado, márcalos para no enviarlos dos veces.</span>
          <Button size="sm" className="ml-auto" onClick={() => markSent(true)}>
            <Check className="size-4" /> Marcar {counts.listos} como enviados
          </Button>
        </div>
      ) : null}
      {filtro === "enviados" && counts.enviados ? (
        <div className="mb-4 flex justify-end">
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => markSent(false)}>
            Desmarcar enviados de este periodo
          </Button>
        </div>
      ) : null}

      {!visible.length ? (
        <Empty
          title={rows.length ? "No hay gastos con estos filtros" : "Todavía no hay gastos"}
          hint={rows.length ? "Cambia el periodo o el filtro." : "Sube la primera factura o ticket arriba."}
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Gasto</TableHead>
                <TableHead className="hidden md:table-cell">Fecha</TableHead>
                <TableHead className="hidden lg:table-cell">Proyecto</TableHead>
                <TableHead className="hidden sm:table-cell">Estado</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Base</TableHead>
                <TableHead className="hidden text-right xl:table-cell">IVA</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((g) => {
                const p = pres(g.presupuesto_id);
                return (
                  <TableRow key={g.id} tabIndex={0} className="cursor-pointer" onClick={() => setOpen(g)} onKeyDown={(e) => e.key === "Enter" && setOpen(g)}>
                    <TableCell className="max-w-[58vw] md:max-w-[26rem]">
                      <p className="flex items-center gap-2 font-medium">
                        {g.archivo_path ? <FileText className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                        <span className="truncate">{g.proveedor || "Sin proveedor"}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{[g.concepto, g.categoria].filter(Boolean).join(" · ") || "—"}</p>
                    </TableCell>
                    <TableCell className="hidden tabular-nums md:table-cell">{fmtDate(g.fecha) || "—"}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{p ? `${p.numero}${g.capitulo ? ` · ${g.capitulo}` : ""}` : "Estudio"}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <EstadoGasto g={g} />
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{money(gastoSinIva(g))}</TableCell>
                    <TableCell className="hidden text-right tabular-nums xl:table-cell">{g.iva !== null ? money(g.iva) : "—"}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{g.total !== null ? money(g.total) : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <GastoSheet
        gasto={open}
        meta={meta}
        presupuestos={presupuestos}
        onClose={() => setOpen(null)}
        onSaved={(g) => upsert(g)}
        onDeleted={(id) => {
          setRows((rs) => rs!.filter((x) => x.id !== id));
          setOpen(null);
        }}
      />
    </>
  );
}

export function EstadoGasto({ g }: { g: Gasto }) {
  return (
    <div className="flex flex-wrap gap-1">
      {g.enviado_gestoria_en ? (
        <Badge variant="outline" className="rounded-full font-normal text-muted-foreground">
          Enviado
        </Badge>
      ) : g.revisado ? (
        <Badge variant="outline" className="rounded-full border-success font-normal text-success">
          Revisado
        </Badge>
      ) : (
        <Badge className="rounded-full font-normal">{g.ia ? "Leído con IA · revisar" : "Por revisar"}</Badge>
      )}
      <Badge variant="outline" className={cn("rounded-full font-normal", g.estado_pago === "Pendiente" && "text-muted-foreground")}>
        {g.estado_pago === "Pagado" ? "Pagado" : "Pendiente de pago"}
      </Badge>
    </div>
  );
}

/* ---------- actuals of one quote (QuoteEditor → Gastos reales) ---------- */

export function GastosProyecto({ q, capitulos, meta }: { q: Presupuesto; capitulos: Capitulo[]; meta: Meta }) {
  const [rows, setRows] = React.useState<Gasto[] | null>(null);
  const [open, setOpen] = React.useState<Gasto | null>(null);
  const [error, setError] = React.useState("");
  const [allPres, setAllPres] = React.useState<Presupuesto[]>([q]);

  React.useEffect(() => {
    if (!q.id) return;
    Promise.all([
      api<{ gastos: Gasto[] }>(`/api/panel/gastos?presupuesto_id=${q.id}`),
      api<{ presupuestos: Presupuesto[] }>("/api/panel/presupuestos"),
    ])
      .then(([{ gastos }, { presupuestos }]) => {
        setRows(gastos);
        setAllPres(presupuestos);
      })
      .catch((e) => setError(e.message));
  }, [q.id]);

  if (!q.id) return <Empty title="Guarda el presupuesto primero" hint="Después podrás subir sus facturas y tickets." />;
  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!rows) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando gastos…</p>;

  const t = quoteTotals(q);
  const real = rows.reduce((s, g) => s + gastoSinIva(g), 0);
  const pagado = rows.filter((g) => g.estado_pago === "Pagado").reduce((s, g) => s + (Number(g.total) || 0), 0);
  const pendiente = rows.filter((g) => g.estado_pago !== "Pagado").reduce((s, g) => s + (Number(g.total) || 0), 0);
  const upsert = (g: Gasto) =>
    setRows((rs) => {
      const mine = g.presupuesto_id === q.id;
      const rest = rs!.filter((x) => x.id !== g.id);
      return mine ? [g, ...rest] : rest;
    });
  const caps = [...capitulos.map((c) => c.id), ""].filter((c) => t.porCapitulo[c] !== undefined || rows.some((g) => (g.capitulo || "") === c));
  const realCap = (c: string) => rows.filter((g) => (g.capitulo || "") === c).reduce((s, g) => s + gastoSinIva(g), 0);
  const capName = (c: string) => (c ? `${c} · ${capitulos.find((x) => x.id === c)?.nombre || ""}` : "Sin capítulo");

  return (
    <div className="grid min-w-0 gap-6 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          ["Costes presupuestados", money(t.subtotal), ""],
          ["Gastado (sin IVA)", money(real), real > t.subtotal ? "over" : ""],
          ["Pagado", money(pagado), ""],
          ["Pendiente de pago", money(pendiente), ""],
        ].map(([l, v, tone]) => (
          <Card key={l}>
            <CardContent className="grid gap-1 p-4">
              <p className={cn("text-2xl font-bold tabular-nums tracking-display sm:text-3xl", tone === "over" && "text-destructive")}>{v}</p>
              <p className="text-xs text-muted-foreground">{l}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <SubirGastos presupuestoId={q.id} ia={meta.ia} onUploaded={upsert} compact />

      <div className="grid gap-4 [&>*]:min-w-0">
        {caps.map((c) => {
          const est = t.porCapitulo[c] || 0;
          const r = realCap(c);
          const list = rows.filter((g) => (g.capitulo || "") === c);
          const pctUsed = est ? Math.min(100, (r / est) * 100) : r ? 100 : 0;
          return (
            <Card key={c || "sin"}>
              <CardContent className="grid gap-3 p-4 md:p-5 [&>*]:min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <h3 className="text-lg font-bold tracking-tight">{capName(c)}</h3>
                  <span className="ml-auto text-sm tabular-nums">
                    <span className={cn(r > est && "text-destructive")}>{money(r)}</span>
                    <span className="text-muted-foreground"> de {money(est)}</span>
                  </span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className={cn("h-full rounded-full bg-foreground", r > est && "bg-destructive")} style={{ width: `${pctUsed}%` }} />
                </div>
                {list.length ? (
                  <ul className="grid min-w-0 [&>li]:min-w-0">
                    {list.map((g) => (
                      <li key={g.id}>
                        <button
                          type="button"
                          onClick={() => setOpen(g)}
                          className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{g.proveedor || "Sin proveedor"}</span>
                            <span className="block truncate text-xs text-muted-foreground">{[fmtDate(g.fecha), g.concepto].filter(Boolean).join(" · ")}</span>
                          </span>
                          <span className="hidden sm:block">
                            <EstadoGasto g={g} />
                          </span>
                          <span className="w-24 text-right tabular-nums">{money(gastoSinIva(g))}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Sin gastos todavía.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <GastoSheet
        gasto={open}
        meta={meta}
        presupuestos={allPres}
        onClose={() => setOpen(null)}
        onSaved={upsert}
        onDeleted={(id) => {
          setRows((rs) => rs!.filter((x) => x.id !== id));
          setOpen(null);
        }}
      />
    </div>
  );
}
