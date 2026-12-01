import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Copy, CopyPlus, Download, GitBranch, Library, MoreHorizontal, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, FormGrid, PageHeader, Section, StatusBadge, useLeaveGuard } from "@/components/common";
import { DbMissing, LoadingPage } from "@/pages/Crm";
import { cn } from "@/lib/utils";
import { GastosProyecto } from "@/pages/Gastos";
import {
  api,
  addDays,
  fmtDate,
  lineTotal,
  loadCatalogo,
  loadMeta,
  money,
  quoteTotals,
  todayIso,
  type Capitulo,
  type Catalogo,
  type Contacto,
  type Estudio,
  type Linea,
  type Meta,
  type Presupuesto,
} from "@/lib/api";

/* Presupuestos audiovisuales. Each quote is built in chapters (the ones
   Spanish advertising budgets use: preproducción, equipo técnico, casting y
   talento, material, localizaciones…), every line is quantity × shooting days
   × rate plus overtime, and the lines come from the catalogue in Tarifas
   (crew, gear, locations, other items) or are written by hand. On top go
   contingency (imprevistos) and the production fee, then discount, VAT and
   IRPF. A quote can have versions (2026-004, 2026-004-v2…) so what the client
   saw stays as it was. Printed to PDF in Recreo's look, with the summary by
   chapter and, if wanted, every line. */

let estudioCache: Estudio | null = null;
async function loadEstudio(force = false) {
  if (!estudioCache || force) estudioCache = (await api<{ estudio: Estudio }>("/api/panel/estudio")).estudio || {};
  return estudioCache;
}

const SIN_CAPITULO = "";
const capLabel = (caps: Capitulo[], id: string) => (id ? `${id} · ${caps.find((c) => c.id === id)?.nombre || ""}` : "Conceptos");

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
  /* versions go right under the quote they come from */
  const roots = rows.filter((q) => !q.version_de || !rows.some((r) => r.id === q.version_de));
  const ordered = roots.flatMap((r) => [r, ...rows.filter((q) => q.version_de === r.id).sort((a, b) => (a.version || 1) - (b.version || 1))]);
  const versionsOf = (id?: string) => rows.filter((q) => q.version_de === id).length;

  return (
    <>
      <PageHeader
        title="Presupuestos"
        meta="Importes sin IVA"
        actions={
          <>
            <Button variant="outline" asChild>
              <a href="#tarifas">
                <Library className="size-4" /> Tarifas
              </a>
            </Button>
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
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Enviados, pendientes de respuesta", sum("Enviado")],
          ["Aceptados", sum("Aceptado")],
          ["En borrador", sum("Borrador")],
          ["Presupuestos", rows.length],
        ].map(([label, n], i) => (
          <Card key={label as string}>
            <CardContent className="grid gap-1 p-4">
              <p className="text-3xl font-bold tabular-nums tracking-display">{i === 3 ? n : money(n)}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {!rows.length ? (
        <Empty title="Todavía no hay presupuestos" hint="Crea uno desde aquí o desde un contacto del CRM. Antes, rellena Tarifas con tu equipo y material.">
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" asChild>
              <a href="#tarifas">Abrir Tarifas</a>
            </Button>
            <Button asChild>
              <a href="#presupuestos/nuevo">
                <Plus className="size-4" /> Nuevo presupuesto
              </a>
            </Button>
          </div>
        </Empty>
      ) : (
        <Card className="overflow-hidden">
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
              {ordered.map((q) => {
                const isVersion = !!q.version_de && rows.some((r) => r.id === q.version_de);
                const nv = versionsOf(q.id);
                return (
                  <TableRow
                    key={q.id}
                    tabIndex={0}
                    className="cursor-pointer"
                    onClick={() => (location.hash = `#presupuestos/${q.id}`)}
                    onKeyDown={(e) => e.key === "Enter" && (location.hash = `#presupuestos/${q.id}`)}
                  >
                    <TableCell className={cn(isVersion && "pl-10")}>
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {isVersion ? <GitBranch className="size-3.5 text-muted-foreground" /> : null}
                        {q.titulo || "Sin título"}
                        {(q.version || 1) > 1 ? (
                          <Badge variant="outline" className="rounded-full font-normal text-muted-foreground">
                            v{q.version}
                          </Badge>
                        ) : null}
                        {nv ? <span className="text-xs font-normal text-muted-foreground">{nv + 1} versiones</span> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{[q.numero, q.cliente_empresa || q.cliente_nombre].filter(Boolean).join(" · ")}</p>
                    </TableCell>
                    <TableCell>
                      <StatusBadge estado={q.estado} />
                    </TableCell>
                    <TableCell className="hidden tabular-nums sm:table-cell">{fmtDate(q.fecha)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(quoteTotals(q).base)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}

/* ---------- editor ---------- */

const blankLine = (capitulo: string, dias = 1): Linea => ({
  capitulo,
  tipo: "libre",
  ref_id: null,
  concepto: "",
  descripcion: "",
  unidad: "",
  cantidad: 1,
  dias,
  precio: 0,
  horas_extra: 0,
  precio_hora_extra: 0,
});

const DIARIO = (l: Linea) => l.tipo === "profesional" || l.tipo === "material" || l.tipo === "localizacion" || /d[ií]a|jornada/i.test(l.unidad || "");

export function QuoteEditorPage({ id, contactoId }: { id?: string; contactoId?: string }) {
  const { toast } = useToast();
  const [q, setQ] = React.useState<Presupuesto | null>(null);
  const [contactos, setContactos] = React.useState<Contacto[]>([]);
  const [familia, setFamilia] = React.useState<Presupuesto[]>([]);
  const [catalogo, setCatalogo] = React.useState<Catalogo | null>(null);
  const [capitulos, setCapitulos] = React.useState<Capitulo[]>([]);
  const [abiertos, setAbiertos] = React.useState<string[]>([]);
  const [estudio, setEstudio] = React.useState<Estudio>({});
  const [estados, setEstados] = React.useState<string[]>([]);
  const [picker, setPicker] = React.useState<string | null>(null);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [vista, setVista] = React.useState<"presupuesto" | "gastos">(() => (location.hash.endsWith("/gastos") ? "gastos" : "presupuesto"));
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
        setCapitulos(m.capitulos);
        setMeta(m);
        const [{ contactos: cs }, est, cat, { presupuestos: all }] = await Promise.all([
          api<{ contactos: Contacto[] }>("/api/panel/contactos"),
          loadEstudio(),
          loadCatalogo(true).catch(() => null),
          api<{ presupuestos: Presupuesto[] }>("/api/panel/presupuestos"),
        ]);
        setContactos(cs);
        setEstudio(est);
        setCatalogo(cat);
        if (id) {
          const p = (await api<{ presupuesto: Presupuesto }>(`/api/panel/presupuestos/${id}`)).presupuesto;
          setQ(p);
          const root = p.version_de || p.id;
          setFamilia(all.filter((x) => x.id === root || x.version_de === root).sort((a, b) => (a.version || 1) - (b.version || 1)));
          const used = [...new Set(p.lineas.map((l) => l.capitulo || SIN_CAPITULO))];
          setAbiertos(used.length ? used : m.capitulos.map((c) => c.id));
        } else {
          const c = cs.find((x) => x.id === contactoId);
          setQ({
            estado: "Borrador",
            fecha: todayIso(),
            validez_dias: 30,
            iva: 21,
            irpf: 0,
            descuento: 0,
            fee: 15,
            imprevistos: 5,
            jornadas: 1,
            detalle_pdf: "lineas",
            titulo: "",
            lineas: [],
            condiciones: est.condiciones || "",
            notas: "",
            contacto_id: c?.id || null,
            cliente_empresa: c?.empresa || "",
            cliente_nombre: c?.contacto || "",
            cliente_email: c?.email || "",
            cliente_nif: "",
            cliente_direccion: "",
          });
          setAbiertos(m.capitulos.map((x) => x.id));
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
  const jornadas = Number(q.jornadas) || 1;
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
    value: q[k] === null || q[k] === undefined ? "" : String(q[k]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => update({ [k]: e.target.value === "" ? 0 : Number(e.target.value) } as any),
  });
  const setLine = (i: number, patch: Partial<Linea>) => update({ lineas: q.lineas.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const addLines = (ls: Linea[]) => update({ lineas: [...q.lineas, ...ls] });
  /* move within its chapter: swap with the previous / next line of the same chapter */
  const moveLine = (i: number, d: number) => {
    const cap = q.lineas[i].capitulo || SIN_CAPITULO;
    let j = i + d;
    while (j >= 0 && j < q.lineas.length && (q.lineas[j].capitulo || SIN_CAPITULO) !== cap) j += d;
    if (j < 0 || j >= q.lineas.length) return;
    const ls = [...q.lineas];
    [ls[i], ls[j]] = [ls[j], ls[i]];
    update({ lineas: ls });
  };
  const openCap = (c: string) => setAbiertos((a) => (a.includes(c) ? a : [...a, c].sort()));

  const refName = (l: Linea) => {
    if (!catalogo || !l.ref_id) return "";
    if (l.tipo === "profesional") return catalogo.profesionales.find((p) => p.id === l.ref_id)?.nombre || "";
    if (l.tipo === "material") {
      const m = catalogo.material.find((p) => p.id === l.ref_id);
      return m ? catalogo.proveedores.find((p) => p.id === m.proveedor_id)?.nombre || "" : "";
    }
    if (l.tipo === "localizacion") return catalogo.localizaciones.find((p) => p.id === l.ref_id)?.ciudad || "";
    return "";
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

  const cleanBody = (p: Presupuesto) => {
    const body: any = { ...p };
    for (const k of ["id", "numero", "creado_en", "actualizado_en", "version", "version_de"]) delete body[k];
    return body;
  };

  const save = async () => {
    setBusy(true);
    try {
      const body = cleanBody(q);
      const { presupuesto } = q.id
        ? await api<{ presupuesto: Presupuesto }>(`/api/panel/presupuestos/${q.id}`, { method: "PATCH", body })
        : await api<{ presupuesto: Presupuesto }>("/api/panel/presupuestos", { method: "POST", body });
      setQ(presupuesto);
      setDirty(false);
      if (!q.id) {
        history.replaceState(null, "", `#presupuestos/${presupuesto.id}`);
        setFamilia([presupuesto]);
      }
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

  const newVersion = async () => {
    if ((dirty || !q.id) && !(await save())) return;
    const cur = q.id ? q : null;
    if (!cur?.id) return;
    try {
      const { presupuesto } = await api<{ presupuesto: Presupuesto }>(`/api/panel/presupuestos/${cur.id}/version`, { method: "POST" });
      toast({ title: `Versión ${presupuesto.version} creada: ${presupuesto.numero}` });
      setDirty(false);
      location.hash = `#presupuestos/${presupuesto.id}`;
    } catch (err: any) {
      toast({ title: "No se ha creado la versión", description: err.message, variant: "destructive" });
    }
  };

  const duplicate = async () => {
    const body = { ...cleanBody(q), estado: "Borrador", fecha: todayIso(), titulo: `${q.titulo || "Sin título"} (copia)` };
    try {
      const { presupuesto } = await api<{ presupuesto: Presupuesto }>("/api/panel/presupuestos", { method: "POST", body });
      toast({ title: `Copia creada: ${presupuesto.numero}` });
      setDirty(false);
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

  const capsShown = [
    ...(q.lineas.some((l) => !l.capitulo) ? [SIN_CAPITULO] : []),
    ...capitulos.map((c) => c.id).filter((c) => abiertos.includes(c) || q.lineas.some((l) => l.capitulo === c)),
  ];
  const capsHidden = capitulos.filter((c) => !capsShown.includes(c.id));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <PageHeader
        title={q.titulo || "Presupuesto"}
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
              <Download className="size-4" /> PDF
            </Button>
            <Button type="button" variant="outline" onClick={newVersion} disabled={busy}>
              <GitBranch className="size-4" /> Nueva versión
            </Button>
            {q.id ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="icon" aria-label="Más acciones">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={duplicate}>
                    <Copy /> Duplicar como presupuesto nuevo
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={remove} className="text-destructive focus:text-destructive">
                    <Trash2 /> Borrar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      {familia.length > 1 ? (
        <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Versiones</span>
          {familia.map((v) => (
            <Button
              key={v.id}
              asChild
              size="sm"
              variant={v.id === q.id ? "default" : "outline"}
              className="h-8 gap-2"
            >
              <a href={`#presupuestos/${v.id}`} aria-current={v.id === q.id ? "page" : undefined}>
                v{v.version || 1}
                <span className="tabular-nums opacity-70">{money(quoteTotals(v).base)}</span>
              </a>
            </Button>
          ))}
        </div>
      ) : null}

      <Tabs value={vista} onValueChange={(v) => setVista(v as any)} className="mb-2">
        <TabsList>
          <TabsTrigger value="presupuesto">Presupuesto</TabsTrigger>
          <TabsTrigger value="gastos">Gastos reales</TabsTrigger>
        </TabsList>
      </Tabs>

      {vista === "gastos" && meta ? (
        <div className="border-t pt-6">
          <GastosProyecto q={q} capitulos={capitulos} meta={meta} />
        </div>
      ) : null}

      <div className={cn("grid items-start gap-x-10 xl:grid-cols-[minmax(0,1fr)_24rem]", vista === "gastos" && "hidden")}>
        <div className="min-w-0">
          <Section title="Proyecto">
            <FormGrid className="lg:grid-cols-4">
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
              <Field label="Jornadas de rodaje" htmlFor="q-jornadas" hint="Las líneas nuevas de equipo y material salen con estas jornadas">
                <div className="flex gap-2">
                  <Input {...num("jornadas")} min={0} max={365} step={1} className="tabular-nums" />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0"
                    disabled={!q.lineas.some((l) => DIARIO(l) && Number(l.dias) !== jornadas)}
                    onClick={() => update({ lineas: q.lineas.map((l) => (DIARIO(l) ? { ...l, dias: jornadas } : l)) })}
                    title="Pone estas jornadas en las líneas de equipo, material y localizaciones"
                  >
                    Aplicar
                  </Button>
                </div>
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

          <section className="border-t py-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-xl font-bold tracking-tight">Presupuesto</h2>
              <p className="text-xs text-muted-foreground">Importe = cantidad × jornadas × tarifa + cantidad × horas extra × €/h</p>
            </div>
            <div className="grid gap-4">
              {capsShown.map((cap) => (
                <ChapterBlock
                  key={cap || "sin"}
                  cap={cap}
                  label={capLabel(capitulos, cap)}
                  capitulos={capitulos}
                  lineas={q.lineas}
                  total={t.porCapitulo[cap] || 0}
                  refName={refName}
                  onLine={setLine}
                  onMove={moveLine}
                  onRemove={(i) => update({ lineas: q.lineas.filter((_, j) => j !== i) })}
                  onDuplicate={(i) => {
                    const ls = [...q.lineas];
                    ls.splice(i + 1, 0, { ...q.lineas[i] });
                    update({ lineas: ls });
                  }}
                  onMoveTo={(i, c) => {
                    openCap(c);
                    setLine(i, { capitulo: c });
                  }}
                  onAdd={() => addLines([blankLine(cap, 1)])}
                  onPick={() => setPicker(cap)}
                  onClose={() => setAbiertos((a) => a.filter((x) => x !== cap))}
                />
              ))}
              {capsHidden.length ? (
                <div className="flex flex-wrap gap-2">
                  {capsHidden.map((c) => (
                    <Button key={c.id} type="button" variant="outline" size="sm" className="text-muted-foreground" onClick={() => openCap(c.id)}>
                      <Plus className="size-3.5" /> {c.id} · {c.nombre}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          </section>

          <Section title="Texto del presupuesto">
            <FormGrid>
              <Field label="Notas para el cliente" htmlFor="q-notas" wide hint="Alcance, entregables, calendario, jornadas…">
                <Textarea {...text("notas")} rows={4} />
              </Field>
              <Field label="Condiciones" htmlFor="q-condiciones" wide hint="Por defecto, las de Datos del estudio">
                <Textarea {...text("condiciones")} rows={4} />
              </Field>
            </FormGrid>
          </Section>
        </div>

        <aside className="xl:sticky xl:top-20 xl:pt-6">
          <Card>
            <CardContent className="grid gap-4 p-5">
              <div className="grid gap-1.5 text-sm">
                <p className="mb-1 text-xs text-muted-foreground">Resumen por capítulos</p>
                {Object.keys(t.porCapitulo).length ? (
                  [...new Set([SIN_CAPITULO, ...capitulos.map((c) => c.id)])]
                    .filter((c) => t.porCapitulo[c] !== undefined)
                    .map((c) => <Row key={c || "sin"} label={capLabel(capitulos, c)} value={money(t.porCapitulo[c])} />)
                ) : (
                  <p className="text-muted-foreground">Todavía no hay líneas</p>
                )}
              </div>
              <Separator />
              <div className="grid gap-2 text-sm tabular-nums">
                <Row label="Costes" value={money(t.subtotal)} strong />
                <PctRow label="Imprevistos" input={num("imprevistos")} value={money(t.imprevistos)} />
                <PctRow label="Fee de producción" input={num("fee")} value={money(t.fee)} />
                <PctRow label="Descuento" input={num("descuento")} value={t.descuento ? `− ${money(t.descuento)}` : money(0)} />
                <Row label="Base imponible" value={money(t.base)} strong />
                <PctRow label="IVA" input={num("iva")} value={money(t.iva)} />
                <PctRow label="IRPF" input={num("irpf")} value={t.irpf ? `− ${money(t.irpf)}` : money(0)} hint="15 % si facturas como autónomo a una empresa" />
              </div>
              <Separator />
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium">Total</span>
                <span className="text-3xl font-bold tabular-nums tracking-display">{money(t.total)}</span>
              </div>
              <Separator />
              <ClientBudget
                value={q.presupuesto_cliente ?? null}
                base={t.base}
                onChange={(v) => update({ presupuesto_cliente: v })}
              />
              <Separator />
              <div className="grid gap-2">
                <p className="text-xs text-muted-foreground">En el PDF</p>
                <ToggleGroup
                  type="single"
                  value={q.detalle_pdf || "lineas"}
                  onValueChange={(v) => v && update({ detalle_pdf: v as any })}
                  className="justify-start rounded-full border p-1"
                  aria-label="Detalle del PDF"
                >
                  <ToggleGroupItem value="lineas" className="h-8 flex-1 px-3.5">
                    Todas las líneas
                  </ToggleGroupItem>
                  <ToggleGroupItem value="capitulos" className="h-8 flex-1 px-3.5">
                    Solo capítulos
                  </ToggleGroupItem>
                </ToggleGroup>
                <p className="text-xs text-muted-foreground/80">Imprevistos y fee salen como líneas propias; las tarifas internas del catálogo no salen.</p>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      <Dialog open={picker !== null} onOpenChange={(o) => !o && setPicker(null)}>
        <DialogContent className="max-h-[88vh] max-w-2xl grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden">
          {picker !== null ? (
            <CatalogPicker
              cap={picker}
              label={capLabel(capitulos, picker)}
              catalogo={catalogo}
              jornadas={jornadas}
              onAdd={(l) => {
                addLines([l]);
                toast({ title: `Añadido: ${l.concepto}` });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {printing ? createPortal(<QuoteDocument q={q} est={estudio} capitulos={capitulos} />, document.getElementById("print-root")!) : null}
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-6">
      <span className={cn("min-w-0 truncate", strong ? "font-medium" : "text-muted-foreground")}>{label}</span>
      <span className={cn("tabular-nums", strong && "font-medium")}>{value}</span>
    </div>
  );
}

/* What the client said they can spend, against this quote's base (as the
   reference tool does: margin left, or how far over) */
function ClientBudget({ value, base, onChange }: { value: number | null; base: number; onChange: (v: number | null) => void }) {
  const diff = value ? value - base : 0;
  const used = value ? Math.min(100, (base / value) * 100) : 0;
  return (
    <div className="grid gap-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="q-presupuesto_cliente" className="text-muted-foreground">
          Presupuesto del cliente
        </label>
        <Input
          id="q-presupuesto_cliente"
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          placeholder="—"
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          className="h-8 w-[8.5rem] text-right tabular-nums"
        />
      </div>
      {value ? (
        <>
          <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={cn("h-full rounded-full", diff < 0 ? "bg-destructive" : "bg-success")} style={{ width: `${used}%` }} />
          </div>
          <p className={cn("text-xs", diff < 0 ? "text-destructive" : "text-muted-foreground")}>
            {diff < 0 ? `Te pasas ${money(-diff)} de lo que quiere gastar` : `Quedan ${money(diff)} hasta su presupuesto`} (base sin IVA)
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground/80">Lo que el cliente dice que puede gastar, para ver el margen</p>
      )}
    </div>
  );
}

function PctRow({ label, input, value, hint }: { label: string; input: React.InputHTMLAttributes<HTMLInputElement>; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3" title={hint}>
      <label htmlFor={input.id} className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
        <span className="truncate">{label}</span>
      </label>
      <div className="relative w-[4.75rem] shrink-0">
        <Input {...input} min={0} max={100} step="any" className="h-8 pr-6 text-right tabular-nums" aria-label={`${label} (%)`} />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
      </div>
      <span className="w-[6.5rem] shrink-0 text-right tabular-nums">{value}</span>
    </div>
  );
}

/* One chapter: its lines and what it adds up to */
const GRID = "md:grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_6.5rem_4.25rem_5.5rem_6.5rem_2.25rem]";

function ChapterBlock({
  cap,
  label,
  capitulos,
  lineas,
  total,
  refName,
  onLine,
  onMove,
  onRemove,
  onDuplicate,
  onMoveTo,
  onAdd,
  onPick,
  onClose,
}: {
  cap: string;
  label: string;
  capitulos: Capitulo[];
  lineas: Linea[];
  total: number;
  refName: (l: Linea) => string;
  onLine: (i: number, patch: Partial<Linea>) => void;
  onMove: (i: number, d: number) => void;
  onRemove: (i: number) => void;
  onDuplicate: (i: number) => void;
  onMoveTo: (i: number, cap: string) => void;
  onAdd: () => void;
  onPick: () => void;
  onClose: () => void;
}) {
  const items = lineas.map((l, i) => ({ l, i })).filter(({ l }) => (l.capitulo || SIN_CAPITULO) === cap);
  /* the client-facing detail only shows when it has text or is asked for */
  const [detalle, setDetalle] = React.useState<number[]>([]);
  const numInput = (i: number, k: keyof Linea, value: unknown, aria: string, extra: string = "") => (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      value={value === undefined || value === null ? "" : String(value)}
      onChange={(e) => onLine(i, { [k]: e.target.value === "" ? 0 : Number(e.target.value) } as any)}
      className={cn("h-9 px-3 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", extra)}
      aria-label={aria}
    />
  );
  return (
    <Card>
      <CardContent className="p-4 md:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="text-lg font-bold tracking-tight">{label}</h3>
          <span className="tabular-nums text-muted-foreground">{money(total)}</span>
          <div className="ml-auto flex gap-2">
            {cap ? (
              <Button type="button" size="sm" variant="outline" onClick={onPick}>
                <Library className="size-4" /> Del catálogo
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={onAdd}>
              <Plus className="size-4" /> Línea
            </Button>
            {!items.length && cap ? (
              <Button type="button" size="icon" variant="ghost" className="size-9" onClick={onClose} aria-label={`Ocultar ${label}`}>
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
        {items.length ? (
          <div className="grid gap-2">
            <div className={cn("hidden gap-2 px-1 text-xs text-muted-foreground md:grid", GRID)}>
              <span>Concepto</span>
              <span className="text-right">Cant.</span>
              <span className="text-right">Jorn.</span>
              <span className="text-right">Tarifa €</span>
              <span className="text-right">H. extra</span>
              <span className="text-right">€ / h</span>
              <span className="text-right">Importe</span>
              <span className="sr-only">Acciones</span>
            </div>
            {items.map(({ l, i }, k) => {
              const who = refName(l);
              return (
                <div key={i} className={cn("grid grid-cols-3 gap-2 rounded-3xl border p-3 md:rounded-none md:border-0 md:border-t md:p-0 md:pt-2 first:md:border-t-0 first:md:pt-0", GRID)}>
                  <div className="col-span-3 grid gap-1 md:col-span-1">
                    <Input
                      value={l.concepto}
                      onChange={(e) => onLine(i, { concepto: e.target.value })}
                      placeholder="Concepto"
                      className="h-9 px-3"
                      aria-label={`Concepto ${k + 1}`}
                    />
                    {l.descripcion || detalle.includes(i) ? (
                      <Textarea
                        value={l.descripcion}
                        onChange={(e) => onLine(i, { descripcion: e.target.value })}
                        placeholder="Detalle para el cliente"
                        rows={1}
                        autoFocus={!l.descripcion}
                        className="min-h-0 rounded-2xl px-3 py-1.5 text-xs"
                        aria-label={`Detalle ${k + 1}`}
                      />
                    ) : null}
                    {who || l.tipo !== "libre" ? (
                      <p className="px-3 text-xs text-muted-foreground/80">
                        {[TIPO_LABEL[l.tipo || "libre"], who, l.unidad && l.unidad !== "jornada" ? `por ${l.unidad}` : ""].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <label className="grid gap-1 text-xs text-muted-foreground md:block">
                    <span className="md:sr-only">Cantidad</span>
                    {numInput(i, "cantidad", l.cantidad, `Cantidad ${k + 1}`)}
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground md:block">
                    <span className="md:sr-only">Jornadas</span>
                    {numInput(i, "dias", l.dias ?? 1, `Jornadas ${k + 1}`)}
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground md:block">
                    <span className="md:sr-only">Tarifa €</span>
                    {numInput(i, "precio", l.precio, `Tarifa ${k + 1}`)}
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground md:block">
                    <span className="md:sr-only">Horas extra</span>
                    {numInput(i, "horas_extra", l.horas_extra ?? 0, `Horas extra ${k + 1}`, !Number(l.horas_extra) ? "text-muted-foreground" : "")}
                  </label>
                  <label className="grid gap-1 text-xs text-muted-foreground md:block">
                    <span className="md:sr-only">€ / hora extra</span>
                    {numInput(i, "precio_hora_extra", l.precio_hora_extra ?? 0, `Precio hora extra ${k + 1}`, !Number(l.precio_hora_extra) ? "text-muted-foreground" : "")}
                  </label>
                  <p className="col-span-2 self-start pt-2 text-right font-medium tabular-nums md:col-span-1">{money(lineTotal(l))}</p>
                  <div className="flex justify-end self-start">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Acciones de la línea ${k + 1}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={k === 0} onSelect={() => onMove(i, -1)}>
                          <ArrowUp /> Subir
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={k === items.length - 1} onSelect={() => onMove(i, 1)}>
                          <ArrowDown /> Bajar
                        </DropdownMenuItem>
                        {!l.descripcion && !detalle.includes(i) ? (
                          <DropdownMenuItem onSelect={() => setDetalle((d) => [...d, i])}>
                            <Plus /> Añadir detalle para el cliente
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onSelect={() => onDuplicate(i)}>
                          <CopyPlus /> Duplicar
                        </DropdownMenuItem>
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>Mover a capítulo</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Capítulo</DropdownMenuLabel>
                            {capitulos
                              .filter((c) => c.id !== cap)
                              .map((c) => (
                                <DropdownMenuItem key={c.id} onSelect={() => onMoveTo(i, c.id)}>
                                  {c.id} · {c.nombre}
                                </DropdownMenuItem>
                              ))}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => onRemove(i)} className="text-destructive focus:text-destructive">
                          <Trash2 /> Quitar
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Sin líneas. Añádelas del catálogo o escribe una a mano.</p>
        )}
      </CardContent>
    </Card>
  );
}

const TIPO_LABEL: Record<string, string> = { libre: "", profesional: "Equipo", material: "Material", localizacion: "Localización", partida: "Partida" };

/* ---------- picking from the catalogue ---------- */

type PickTab = "profesionales" | "material" | "localizaciones" | "partidas";
const defaultTab = (cap: string): PickTab =>
  cap === "02" || cap === "03" || cap === "01" || cap === "08" ? "profesionales" : cap === "04" ? "material" : cap === "05" ? "localizaciones" : "partidas";

function CatalogPicker({ cap, label, catalogo, jornadas, onAdd }: { cap: string; label: string; catalogo: Catalogo | null; jornadas: number; onAdd: (l: Linea) => void }) {
  const [tab, setTab] = React.useState<PickTab>(defaultTab(cap));
  const [q, setQ] = React.useState("");
  if (!catalogo)
    return (
      <DialogHeader>
        <DialogTitle>No se ha podido cargar el catálogo</DialogTitle>
        <DialogDescription>Vuelve a abrir el presupuesto o revisa Tarifas.</DialogDescription>
      </DialogHeader>
    );
  const prov = new Map(catalogo.proveedores.map((p) => [p.id, p.nombre]));
  const needle = q.trim().toLowerCase();
  const match = (...s: (string | null | undefined)[]) => !needle || s.join(" ").toLowerCase().includes(needle);

  type Item = { id: string; title: string; sub: string; price: string; line: () => Linea };
  let items: Item[] = [];
  if (tab === "profesionales")
    items = catalogo.profesionales
      .filter((p) => p.activo && match(p.nombre, p.puesto, p.departamento))
      .map((p) => ({
        id: p.id,
        title: p.puesto || p.nombre,
        sub: [p.nombre, p.departamento].filter(Boolean).join(" · "),
        price: `${money(p.tarifa_jornada)} / jornada`,
        line: () => ({
          ...blankLine(cap, jornadas),
          tipo: "profesional",
          ref_id: p.id,
          concepto: p.puesto || p.nombre,
          unidad: "jornada",
          precio: Number(p.tarifa_jornada) || 0,
          precio_hora_extra:
            Number(p.tarifa_hora_extra) || Math.round(((Number(p.tarifa_jornada) || 0) / (Number(p.horas_jornada) || 10)) * 100) / 100,
        }),
      }));
  else if (tab === "material")
    items = catalogo.material
      .filter((m) => m.activo && match(m.nombre, m.categoria, m.referencia, prov.get(m.proveedor_id || "")))
      .map((m) => ({
        id: m.id,
        title: m.nombre,
        sub: [m.categoria, prov.get(m.proveedor_id || "")].filter(Boolean).join(" · "),
        price: `${money(m.tarifa_jornada)} / jornada`,
        line: () => ({ ...blankLine(cap, jornadas), tipo: "material", ref_id: m.id, concepto: m.nombre, unidad: "jornada", precio: Number(m.tarifa_jornada) || 0 }),
      }));
  else if (tab === "localizaciones")
    items = catalogo.localizaciones
      .filter((m) => m.activo && match(m.nombre, m.tipo, m.ciudad))
      .map((m) => ({
        id: m.id,
        title: m.nombre,
        sub: [m.tipo, m.ciudad].filter(Boolean).join(" · "),
        price: `${money(m.tarifa_jornada)} / jornada`,
        line: () => ({ ...blankLine(cap, jornadas), tipo: "localizacion", ref_id: m.id, concepto: m.nombre, unidad: "jornada", precio: Number(m.tarifa_jornada) || 0 }),
      }));
  else
    items = catalogo.partidas
      .filter((m) => m.activo && match(m.nombre, m.unidad))
      .sort((a, b) => Number(b.capitulo === cap) - Number(a.capitulo === cap))
      .map((m) => ({
        id: m.id,
        title: m.nombre,
        sub: m.capitulo === cap ? "De este capítulo" : `Capítulo ${m.capitulo}`,
        price: `${money(m.tarifa)} / ${m.unidad}`,
        line: () => ({
          ...blankLine(cap, /d[ií]a|jornada/i.test(m.unidad) ? jornadas : 1),
          tipo: "partida",
          ref_id: m.id,
          concepto: m.nombre,
          unidad: m.unidad,
          precio: Number(m.tarifa) || 0,
        }),
      }));

  const TABS: [PickTab, string][] = [
    ["profesionales", "Equipo"],
    ["material", "Material"],
    ["localizaciones", "Localizaciones"],
    ["partidas", "Partidas"],
  ];

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-3xl font-bold tracking-display">Añadir a {label}</DialogTitle>
        <DialogDescription>
          Cada clic añade una línea con {jornadas} {jornadas === 1 ? "jornada" : "jornadas"}. Las tarifas se editan en{" "}
          <a href="#tarifas" className="underline underline-offset-4">
            Tarifas
          </a>
          .
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as PickTab)}>
          <div className="overflow-x-auto">
            <TabsList className="h-auto">
              {TABS.map(([k, l]) => (
                <TabsTrigger key={k} value={k}>
                  {l}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" className="pl-10" autoFocus aria-label="Buscar en el catálogo" />
        </div>
      </div>
      <div className="-mx-2 min-h-0 overflow-y-auto px-2">
        {items.length ? (
          <ul className="grid gap-1">
            {items.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={() => onAdd(it.line())}
                  className="flex w-full items-center gap-4 rounded-3xl px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{it.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{it.sub}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{it.price}</span>
                  <Plus className="size-4 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            Nada por aquí.{" "}
            <a href={`#tarifas/${tab}`} className="underline underline-offset-4">
              Añádelo en Tarifas
            </a>
            .
          </p>
        )}
      </div>
    </>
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
      className="w-full"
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

function QuoteDocument({ q, est, capitulos }: { q: Presupuesto; est: Estudio; capitulos: Capitulo[] }) {
  const t = quoteTotals(q);
  const valida = q.validez_dias ? addDays(q.fecha, q.validez_dias) : null;
  const lines = (s?: string | null) => String(s || "").split("\n").filter((x) => x.trim());
  const nfmt = (n: number) => String(Math.round((Number(n) || 0) * 100) / 100).replace(".", ",");
  const caps = [SIN_CAPITULO, ...capitulos.map((c) => c.id)].filter((c) => t.porCapitulo[c] !== undefined);
  const capName = (c: string) => (c ? capitulos.find((x) => x.id === c)?.nombre || c : "Conceptos");
  const visible = (l: Linea) => l.concepto || l.descripcion || Number(l.precio);
  const label = "mb-[1.5mm] text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500";
  const conJornadas = q.lineas.some((l) => Number(l.dias ?? 1) !== 1);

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
          <p className={label}>Para</p>
          {q.cliente_empresa ? <p className="font-medium">{q.cliente_empresa}</p> : null}
          {q.cliente_nombre ? <p>{q.cliente_nombre}</p> : null}
          {q.cliente_nif ? <p>NIF {q.cliente_nif}</p> : null}
          {lines(q.cliente_direccion).map((s, i) => <p key={i}>{s}</p>)}
          {q.cliente_email ? <p>{q.cliente_email}</p> : null}
        </div>
        <div>
          <p className={label}>De</p>
          <p className="font-medium">{est.nombre || "Recreo Studios"}</p>
          {est.titular ? <p>{est.titular}</p> : null}
          {est.nif ? <p>NIF {est.nif}</p> : null}
          {lines(est.direccion).map((s, i) => <p key={i}>{s}</p>)}
          {est.email ? <p>{est.email}</p> : null}
          {est.telefono ? <p>{est.telefono}</p> : null}
        </div>
      </section>
      {q.notas || q.jornadas ? (
        <section className="mb-[7mm] max-w-[150mm] space-y-[2mm]">
          {q.jornadas ? <p className="text-neutral-600">{q.jornadas} {Number(q.jornadas) === 1 ? "jornada" : "jornadas"} de rodaje</p> : null}
          {lines(q.notas).map((s, i) => <p key={i}>{s}</p>)}
        </section>
      ) : null}

      {/* summary by chapter (the "top sheet") */}
      <section className="mb-[8mm] break-inside-avoid">
        <p className={label}>Resumen</p>
        <table className="w-full border-collapse">
          <tbody>
            {caps.map((c) => (
              <tr key={c || "sin"} className="border-b-[0.5pt] border-neutral-300">
                <td className="w-[12mm] py-[2mm] tabular-nums text-neutral-500">{c}</td>
                <td className="py-[2mm]">{capName(c)}</td>
                <td className="py-[2mm] text-right tabular-nums">{money(t.porCapitulo[c])}</td>
              </tr>
            ))}
            {t.imprevistos ? (
              <tr className="border-b-[0.5pt] border-neutral-300">
                <td />
                <td className="py-[2mm]">Imprevistos {nfmt(q.imprevistos || 0)} %</td>
                <td className="py-[2mm] text-right tabular-nums">{money(t.imprevistos)}</td>
              </tr>
            ) : null}
            {t.fee ? (
              <tr className="border-b-[0.5pt] border-neutral-300">
                <td />
                <td className="py-[2mm]">Producción y gestión {nfmt(q.fee || 0)} %</td>
                <td className="py-[2mm] text-right tabular-nums">{money(t.fee)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      {q.detalle_pdf !== "capitulos"
        ? caps.map((c) => (
            <section key={c || "sin"} className="mb-[6mm]">
              <h2 className="mb-[2mm] flex items-baseline justify-between border-b-[0.75pt] border-black pb-[1.5mm] text-[11pt] font-bold tracking-[-0.02em]">
                <span>
                  {c ? <span className="mr-[3mm] tabular-nums text-neutral-500">{c}</span> : null}
                  {capName(c)}
                </span>
                <span className="tabular-nums">{money(t.porCapitulo[c])}</span>
              </h2>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-[7.5pt] uppercase tracking-[0.08em] text-neutral-500">
                    <th className="w-[55%] pb-[1.5mm] text-left font-normal">Concepto</th>
                    <th className="pb-[1.5mm] pl-[3mm] text-right font-normal">Cant.</th>
                    {conJornadas ? <th className="pb-[1.5mm] pl-[3mm] text-right font-normal">Jorn.</th> : null}
                    <th className="pb-[1.5mm] pl-[3mm] text-right font-normal">Tarifa</th>
                    <th className="pb-[1.5mm] pl-[3mm] text-right font-normal">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {q.lineas
                    .filter((l) => (l.capitulo || SIN_CAPITULO) === c && visible(l))
                    .map((l, i) => (
                      <tr key={i} className="break-inside-avoid border-b-[0.5pt] border-neutral-200 align-top">
                        <td className="py-[2mm] pr-[3mm]">
                          <p className="font-medium">{l.concepto || "—"}</p>
                          {lines(l.descripcion).map((s, j) => <p key={j} className="mt-[0.5mm] text-neutral-600">{s}</p>)}
                          {Number(l.horas_extra) ? (
                            <p className="mt-[0.5mm] text-neutral-600">
                              Horas extra: {nfmt(l.horas_extra!)} h × {money(l.precio_hora_extra)}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-[2mm] pl-[3mm] text-right tabular-nums">{nfmt(l.cantidad)}</td>
                        {conJornadas ? <td className="py-[2mm] pl-[3mm] text-right tabular-nums">{nfmt(l.dias ?? 1)}</td> : null}
                        <td className="whitespace-nowrap py-[2mm] pl-[3mm] text-right tabular-nums">
                          {money(l.precio)}
                          {l.unidad && l.unidad !== "jornada" ? <span className="text-neutral-500"> /{l.unidad}</span> : null}
                        </td>
                        <td className="whitespace-nowrap py-[2mm] pl-[3mm] text-right tabular-nums">{money(lineTotal(l))}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          ))
        : null}

      <section className="mb-[10mm] mt-[8mm] flex break-inside-avoid justify-end">
        <div className="min-w-[78mm]">
          <dl className="mb-[3mm] grid grid-cols-[auto_auto] gap-x-[12mm] gap-y-[1.5mm] tabular-nums">
            <dt>Costes de producción</dt>
            <dd className="text-right">{money(t.subtotal)}</dd>
            {t.imprevistos ? (
              <>
                <dt>Imprevistos {nfmt(q.imprevistos || 0)} %</dt>
                <dd className="text-right">{money(t.imprevistos)}</dd>
              </>
            ) : null}
            {t.fee ? (
              <>
                <dt>Producción y gestión {nfmt(q.fee || 0)} %</dt>
                <dd className="text-right">{money(t.fee)}</dd>
              </>
            ) : null}
            {t.descuento ? (
              <>
                <dt>Descuento {nfmt(q.descuento)} %</dt>
                <dd className="text-right">− {money(t.descuento)}</dd>
              </>
            ) : null}
            <dt className="font-medium">Base imponible</dt>
            <dd className="text-right font-medium">{money(t.base)}</dd>
            <dt>IVA {nfmt(q.iva || 0)} %</dt>
            <dd className="text-right">{money(t.iva)}</dd>
            {t.irpf ? (
              <>
                <dt>IRPF {nfmt(q.irpf)} %</dt>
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
            <p className={label}>Condiciones</p>
            {lines(q.condiciones).map((s, i) => <p key={i}>{s}</p>)}
          </div>
        ) : null}
        {est.iban ? (
          <div>
            <p className={label}>Pago</p>
            <p>IBAN {est.iban}</p>
          </div>
        ) : null}
        <p className="mt-[4mm] text-neutral-500">{[est.nombre || "Recreo Studios", est.web, est.email].filter(Boolean).join(" · ")}</p>
      </footer>
    </article>
  );
}
