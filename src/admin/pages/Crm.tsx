import * as React from "react";
import { ArrowLeft, Copy, FileText, LayoutGrid, Mail, Plus, Rows3, Search, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, FormGrid, PageHeader, StatusBadge, useLeaveGuard } from "@/components/common";
import {
  api,
  addBusinessDays,
  fmtDate,
  gmailCompose,
  loadMeta,
  splitSubject,
  todayIso,
  type Contacto,
  type Meta,
} from "@/lib/api";
import { cn } from "@/lib/utils";

/* CRM: the brands, agencies and production companies Recreo writes to.
   Two views of the same list: a table to search and filter, and a board with
   one column per stage to drag companies along the pipeline. Each company
   opens on its own page (#crm/<id>); #crm/nuevo creates one. The Monday
   search adds new ones and the Captación desk sends their first emails. */

const METAS = { contactos: 100, reuniones: 10, propuestas: 5, cerrados: 2 };
const VIEW_KEY = "recreo_crm_view";

type View = "tabla" | "tablero";

const isDue = (c: Contacto) =>
  ["Contactado", "Recordatorio enviado"].includes(c.estado) && !!c.proximo_seguimiento && c.proximo_seguimiento <= todayIso();

/** Moving to a "sent" stage with no date yet suggests the next follow-up */
function withFollowUp(c: Partial<Contacto>, estado: string): Partial<Contacto> {
  const next: Partial<Contacto> = { estado };
  if (!c.proximo_seguimiento && estado === "Contactado") next.proximo_seguimiento = addBusinessDays(todayIso(), 5);
  if (!c.proximo_seguimiento && estado === "Recordatorio enviado") next.proximo_seguimiento = addBusinessDays(todayIso(), 7);
  return next;
}

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "tablero" ? "tablero" : "tabla";
  } catch {
    return "tabla";
  }
}

export function CrmPage({ openId }: { openId?: string }) {
  const { toast } = useToast();
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [rows, setRows] = React.useState<Contacto[] | null>(null);
  const [error, setError] = React.useState("");
  const [estado, setEstado] = React.useState("todos");
  const [tipo, setTipo] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [view, setViewState] = React.useState<View>(readView);

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode: the default view next time */
    }
  };

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        setMeta(m);
        if (!m.db) return;
        const { contactos } = await api<{ contactos: Contacto[] }>("/api/panel/contactos");
        setRows(contactos);
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (meta && !meta.db) return <DbMissing />;
  if (!rows || !meta) return <LoadingPage title="CRM" />;

  /* ---------- one company, on its own page ---------- */
  if (openId) {
    const contacto = openId === "nuevo" ? null : rows.find((x) => x.id === openId);
    if (openId !== "nuevo" && !contacto) {
      return (
        <Empty title="Este contacto ya no existe" hint="Puede que se haya borrado.">
          <Button asChild variant="outline">
            <a href="#crm">
              <ArrowLeft /> Volver al CRM
            </a>
          </Button>
        </Empty>
      );
    }
    return (
      <ContactPage
        key={openId}
        meta={meta}
        contacto={contacto || null}
        onSaved={(c, isNew) => {
          setRows((prev) => (isNew ? [c, ...(prev || [])] : (prev || []).map((x) => (x.id === c.id ? c : x))));
          toast({ title: isNew ? "Contacto creado" : "Cambios guardados" });
          if (isNew) location.hash = `crm/${c.id}`;
        }}
        onRemoved={(id) => {
          setRows((prev) => (prev || []).filter((x) => x.id !== id));
          toast({ title: "Contacto borrado" });
          location.hash = "crm";
        }}
      />
    );
  }

  /* ---------- the list ---------- */
  const count = (list: string[]) => rows.filter((c) => list.includes(c.estado)).length;
  const contactados = rows.filter((c) => c.estado !== "Por contactar").length;
  const respuestas = count(["Respondió", "Reunión", "Propuesta enviada", "Cerrado"]);
  const kpis = [
    { n: rows.length, meta: METAS.contactos, label: "Contactos en la lista" },
    { n: contactados, label: "Contactados" },
    { n: respuestas, label: `Respuestas · ${contactados ? Math.round((respuestas / contactados) * 100) : 0} % de tasa` },
    { n: count(["Reunión", "Propuesta enviada", "Cerrado"]), meta: METAS.reuniones, label: "Reuniones" },
    { n: count(["Propuesta enviada", "Cerrado"]), meta: METAS.propuestas, label: "Propuestas enviadas" },
    { n: count(["Cerrado"]), meta: METAS.cerrados, label: "Proyectos cerrados" },
  ];
  const due = rows.filter(isDue);
  const filtered = rows.filter((c) => {
    if (tipo && c.tipo !== tipo) return false;
    if (q) {
      const hay = [c.empresa, c.contacto, c.ciudad, c.sector, c.email].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });
  const visible = view === "tabla" && estado !== "todos" ? filtered.filter((c) => c.estado === estado) : filtered;

  const move = async (c: Contacto, to: string) => {
    if (c.estado === to) return;
    const body = withFollowUp(c, to);
    const before = rows;
    setRows((prev) => (prev || []).map((x) => (x.id === c.id ? { ...x, ...body } : x)));
    try {
      const { contacto } = await api<{ contacto: Contacto }>(`/api/panel/contactos/${c.id}`, { method: "PATCH", body });
      setRows((prev) => (prev || []).map((x) => (x.id === c.id ? contacto : x)));
      toast({ title: `${c.empresa} → ${to}` });
    } catch (err: any) {
      setRows(before);
      toast({ title: "No se ha movido", description: err.message, variant: "destructive" });
    }
  };

  return (
    <>
      <PageHeader
        title="CRM"
        meta="Marcas, agencias y productoras a las que escribe Recreo"
        actions={
          <>
            <ToggleGroup
              type="single"
              value={view}
              onValueChange={(v) => v && setView(v as View)}
              aria-label="Vista"
              className="rounded-full border p-1"
            >
              <ToggleGroupItem value="tabla" className="h-8 px-3.5">
                <Rows3 /> Tabla
              </ToggleGroupItem>
              <ToggleGroupItem value="tablero" className="h-8 px-3.5">
                <LayoutGrid /> Tablero
              </ToggleGroupItem>
            </ToggleGroup>
            <Button asChild>
              <a href="#crm/nuevo">
                <Plus className="size-4" /> Nuevo contacto
              </a>
            </Button>
          </>
        }
      />

      {due.length ? (
        <Alert className="mb-6">
          <AlertDescription>
            {due.length} {due.length === 1 ? "seguimiento toca" : "seguimientos tocan"} hoy o ya han pasado:{" "}
            {due.slice(0, 4).map((c, i) => (
              <React.Fragment key={c.id}>
                {i ? ", " : ""}
                <a className="underline underline-offset-4" href={`#captacion/recordatorios/${c.id}`}>
                  {c.empresa}
                </a>
              </React.Fragment>
            ))}
            {due.length > 4 ? "…" : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="grid gap-2 p-5">
              <p className="text-4xl font-bold tabular-nums tracking-display">
                {k.n}
                {k.meta ? <span className="ml-1 text-base font-medium tracking-normal text-muted-foreground">/ {k.meta}</span> : null}
              </p>
              <p className="text-xs text-muted-foreground">{k.label}</p>
              {k.meta ? (
                <Progress
                  value={Math.min(100, (k.n / k.meta) * 100)}
                  className={cn("h-1", k.n >= k.meta && "[&>div]:bg-success")}
                  aria-label={`${k.label}: ${k.n} de ${k.meta}`}
                />
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>

      {view === "tabla" ? (
        <Tabs value={estado} onValueChange={setEstado} className="mb-4">
          <div className="overflow-x-auto pb-1">
            <TabsList className="h-auto">
              {["todos", ...meta.estados].map((e) => {
                const n = e === "todos" ? filtered.length : filtered.filter((c) => c.estado === e).length;
                return (
                  <TabsTrigger key={e} value={e} className="gap-2">
                    {e === "todos" ? "Todos" : e}
                    <span className="tabular-nums opacity-60">{n}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>
        </Tabs>
      ) : null}

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar empresa, persona, ciudad…"
            aria-label="Buscar contactos"
            className="pl-10"
          />
        </div>
        <ChoiceSelect value={tipo} onChange={setTipo} options={meta.tipos} empty="Marcas y agencias" ariaLabel="Tipo" className="w-48" />
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        {visible.length} de {rows.length} contactos
        {view === "tablero" ? " · arrastra una tarjeta para cambiarla de estado" : ""}
      </p>

      {!rows.length ? (
        <Empty title="Aún no hay contactos" hint="La búsqueda de los lunes los añade sola. También puedes crear uno a mano." />
      ) : view === "tablero" ? (
        <Board estados={meta.estados} rows={visible} onMove={move} />
      ) : !visible.length ? (
        <Empty title="Ningún contacto con estos filtros" />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Empresa</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden md:table-cell">Contacto</TableHead>
                <TableHead className="hidden lg:table-cell">Ciudad</TableHead>
                <TableHead className="hidden pr-6 sm:table-cell">Seguimiento</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((c) => (
                <TableRow
                  key={c.id}
                  tabIndex={0}
                  className={cn("cursor-pointer", isDue(c) && "shadow-[inset_2px_0_0_hsl(var(--foreground))]")}
                  onClick={() => (location.hash = `crm/${c.id}`)}
                  onKeyDown={(e) => e.key === "Enter" && (location.hash = `crm/${c.id}`)}
                >
                  <TableCell className="pl-6">
                    <p className="font-medium">{c.empresa}</p>
                    <p className="text-xs text-muted-foreground">{[c.tipo, c.sector].filter(Boolean).join(" · ")}</p>
                  </TableCell>
                  <TableCell>
                    <StatusBadge estado={c.estado} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {c.contacto || <span className="text-muted-foreground">—</span>}
                    {c.cargo ? <p className="text-xs text-muted-foreground">{c.cargo}</p> : null}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">{c.ciudad || <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="hidden pr-6 tabular-nums sm:table-cell">
                    {c.proximo_seguimiento ? fmtDate(c.proximo_seguimiento) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </>
  );
}

/* ---------- the board ---------- */

function Board({ estados, rows, onMove }: { estados: string[]; rows: Contacto[]; onMove: (c: Contacto, to: string) => void }) {
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);

  return (
    <ScrollArea className="-mx-[var(--gutter)]">
      <div className="grid auto-cols-[17rem] grid-flow-col gap-3 px-[var(--gutter)] pb-4">
        {estados.map((e) => {
          const items = rows.filter((c) => c.estado === e);
          return (
            <Card
              key={e}
              role="region"
              aria-label={e}
              onDragOver={(ev) => {
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "move";
                setOver(e);
              }}
              onDragLeave={(ev) => {
                if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setOver((o) => (o === e ? null : o));
              }}
              onDrop={(ev) => {
                ev.preventDefault();
                const id = ev.dataTransfer.getData("text/plain") || dragId;
                const c = rows.find((x) => x.id === id);
                setOver(null);
                setDragId(null);
                if (c) onMove(c, e);
              }}
              className={cn(
                "flex min-h-[24rem] flex-col bg-white/[0.02] p-2 transition-colors",
                over === e && "border-foreground/60 bg-white/[0.05]"
              )}
            >
              <CardHeader className="flex-row items-baseline justify-between space-y-0 px-3 pb-3 pt-2">
                <CardTitle className="text-sm font-medium tracking-normal">{e}</CardTitle>
                <Badge variant="outline" className="font-normal tabular-nums text-muted-foreground">
                  {items.length}
                </Badge>
              </CardHeader>
              <ol className="grid content-start gap-2">
                {items.map((c) => (
                  <li key={c.id}>
                    <Card
                      asChild
                      className={cn(
                        "block cursor-grab rounded-2xl p-4 transition-[opacity,border-color] hover:border-foreground/40 active:cursor-grabbing",
                        dragId === c.id && "opacity-40",
                        isDue(c) && "border-foreground/50"
                      )}
                    >
                    <a
                      href={`#crm/${c.id}`}
                      draggable
                      onDragStart={(ev) => {
                        ev.dataTransfer.setData("text/plain", c.id);
                        ev.dataTransfer.effectAllowed = "move";
                        setDragId(c.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOver(null);
                      }}
                    >
                      <p className="font-medium leading-tight">{c.empresa}</p>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {[c.tipo, c.ciudad].filter(Boolean).join(" · ") || "—"}
                      </p>
                      {c.contacto ? <p className="mt-3 truncate text-xs">{c.contacto}</p> : null}
                      {c.proximo_seguimiento ? (
                        <p className={cn("mt-3 text-xs tabular-nums", isDue(c) ? "text-foreground" : "text-muted-foreground")}>
                          Seguimiento {fmtDate(c.proximo_seguimiento)}
                        </p>
                      ) : null}
                    </a>
                    </Card>
                  </li>
                ))}
              </ol>
              {!items.length ? <p className="px-3 py-6 text-center text-xs text-muted-foreground/70">Suelta aquí</p> : null}
            </Card>
          );
        })}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );
}

/* ---------- one company ---------- */

function ContactPage({
  meta,
  contacto,
  onSaved,
  onRemoved,
}: {
  meta: Meta;
  contacto: Contacto | null;
  onSaved: (c: Contacto, isNew: boolean) => void;
  onRemoved: (id: string) => void;
}) {
  const { toast } = useToast();
  const isNew = !contacto;
  const start = React.useMemo<Partial<Contacto>>(() => {
    if (!contacto) return { estado: "Por contactar" };
    const { asunto, cuerpo } = splitSubject(contacto);
    return { ...contacto, asunto, mensaje: cuerpo };
  }, [contacto]);
  const [v, setV] = React.useState<Partial<Contacto>>(start);
  const [busy, setBusy] = React.useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(start);
  useLeaveGuard(dirty);

  const set = (k: keyof Contacto) => (val: any) => setV((p) => ({ ...p, [k]: val }));
  const text = (k: keyof Contacto) => ({
    id: `c-${k}`,
    value: (v[k] as string) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k)(e.target.value),
  });

  const changeEstado = (e: string | null) => setV((p) => ({ ...p, ...withFollowUp(p, e || "Por contactar") }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...v };
      for (const k of ["id", "creado_en", "actualizado_en", "origen", "aprobado_en", "enviado_en"]) delete (body as any)[k];
      const { contacto: c } = isNew
        ? await api<{ contacto: Contacto }>("/api/panel/contactos", { method: "POST", body })
        : await api<{ contacto: Contacto }>(`/api/panel/contactos/${contacto!.id}`, { method: "PATCH", body });
      onSaved(c, isNew);
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!contacto || !window.confirm(`¿Borrar ${contacto.empresa} del CRM? No se puede deshacer.`)) return;
    try {
      await api(`/api/panel/contactos/${contacto.id}`, { method: "DELETE" });
      onRemoved(contacto.id);
    } catch (err: any) {
      toast({ title: "No se ha borrado", description: err.message, variant: "destructive" });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText([v.asunto, v.mensaje].filter(Boolean).join("\n\n"));
      toast({ title: "Mensaje copiado" });
    } catch {
      toast({ title: "No se pudo copiar", description: "Selecciónalo a mano.", variant: "destructive" });
    }
  };

  const facts = [v.tipo, v.sector, v.ciudad].filter(Boolean) as string[];

  return (
    <form onSubmit={submit}>
      <Button asChild variant="outline" size="sm" className="mb-6 text-muted-foreground hover:text-foreground">
        <a href="#crm">
          <ArrowLeft /> CRM
        </a>
      </Button>

      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-3 text-sm text-muted-foreground">
            {isNew ? "Nuevo contacto" : contacto?.origen === "busqueda-semanal" ? `De la búsqueda semanal · ${fmtDate(contacto.creado_en)}` : "Contacto"}
          </p>
          <h1 className="text-5xl font-bold leading-[0.88] tracking-display md:text-7xl">{v.empresa || "Sin nombre"}</h1>
          {facts.length || !isNew ? (
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {!isNew ? <StatusBadge estado={v.estado || "Por contactar"} /> : null}
              {facts.map((f) => (
                <Badge key={f} variant="outline" className="px-3 py-1 font-normal text-muted-foreground">
                  {f}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
        {!isNew && v.estado === "Por contactar" ? (
          <Button asChild variant="outline">
            <a href={`#captacion/${contacto?.aprobado_en ? "listos" : "revisar"}/${contacto!.id}`}>
              <Send /> Abrir en Captación
            </a>
          </Button>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="grid content-start gap-5 lg:col-span-7">
          <Card className="p-6 md:p-8">
            <FormGrid className="lg:grid-cols-2">
              <Field label="Empresa" htmlFor="c-empresa" wide>
                <Input {...text("empresa")} required maxLength={200} />
              </Field>
              <Field label="Tipo" htmlFor="c-tipo">
                <ChoiceSelect id="c-tipo" value={v.tipo} onChange={set("tipo")} options={meta.tipos} empty="—" />
              </Field>
              <Field label="Estado" htmlFor="c-estado">
                <ChoiceSelect id="c-estado" value={v.estado} onChange={changeEstado} options={meta.estados} />
              </Field>
              <Field label="Persona de contacto" htmlFor="c-contacto">
                <Input {...text("contacto")} />
              </Field>
              <Field label="Cargo" htmlFor="c-cargo">
                <Input {...text("cargo")} />
              </Field>
              <Field label="Email" htmlFor="c-email">
                <Input {...text("email")} type="email" autoComplete="off" />
              </Field>
              <Field label="Canal" htmlFor="c-canal">
                <ChoiceSelect id="c-canal" value={v.canal} onChange={set("canal")} options={meta.canales} empty="—" />
              </Field>
              <Field label="Perfil (LinkedIn, Instagram…)" htmlFor="c-perfil">
                <Input {...text("perfil")} />
              </Field>
              <Field label="Teléfono" htmlFor="c-telefono">
                <Input {...text("telefono")} type="tel" />
              </Field>
              <Field label="Ciudad" htmlFor="c-ciudad">
                <Input {...text("ciudad")} />
              </Field>
              <Field label="Sector" htmlFor="c-sector">
                <Input {...text("sector")} />
              </Field>
              <Field label="Web" htmlFor="c-web">
                <Input {...text("web")} type="url" placeholder="https://" />
              </Field>
              <Field label="Próximo seguimiento" htmlFor="c-proximo_seguimiento">
                <Input {...text("proximo_seguimiento")} type="date" />
              </Field>
            </FormGrid>
          </Card>

          <Card className="p-6 md:p-8">
            <FormGrid className="lg:grid-cols-1">
              <Field label="Cómo es la marca" htmlFor="c-analisis" hint="Qué hace, para quién, su estética y su tono.">
                <Textarea {...text("analisis")} rows={3} />
              </Field>
              <Field label="Por qué encaja (la novedad y su fuente)" htmlFor="c-por_que_encaja">
                <Textarea {...text("por_que_encaja")} rows={3} />
              </Field>
              <Field label="Proyecto de Recreo que le encaja" htmlFor="c-proyecto">
                <Input {...text("proyecto")} placeholder="recreostudios.com/work/…" />
              </Field>
              <Field label="Notas" htmlFor="c-notas">
                <Textarea {...text("notas")} rows={4} />
              </Field>
            </FormGrid>
          </Card>
        </div>

        <div className="grid content-start gap-5 lg:col-span-5">
          <Card className="p-6 md:p-8">
            <FormGrid className="lg:grid-cols-1">
              <Field label="Asunto" htmlFor="c-asunto">
                <Input {...text("asunto")} />
              </Field>
              <Field label="Primer email" htmlFor="c-mensaje">
                <Textarea {...text("mensaje")} rows={14} />
              </Field>
              <Field label="Recordatorio" htmlFor="c-recordatorio" hint="El segundo email, dentro del mismo hilo.">
                <Textarea {...text("recordatorio")} rows={5} />
              </Field>
            </FormGrid>
            {!isNew ? (
              <div className="mt-5 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={copy}>
                  <Copy /> Copiar
                </Button>
                {v.email ? (
                  <Button asChild variant="outline">
                    <a href={gmailCompose(v.email, v.asunto || "", v.mensaje || "")} target="_blank" rel="noopener">
                      <Mail /> Abrir en Gmail
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      <Card className="sticky bottom-4 z-10 mt-8 flex flex-wrap items-center gap-2 rounded-full bg-background/85 p-2 backdrop-blur">
        <Button type="submit" disabled={busy || (!isNew && !dirty)}>
          {isNew ? "Crear contacto" : "Guardar cambios"}
        </Button>
        {!isNew ? (
          <>
            <Button asChild variant="ghost" className="text-muted-foreground">
              <a href={`#presupuestos/nuevo/${contacto!.id}`}>
                <FileText /> Crear presupuesto
              </a>
            </Button>
            <Button type="button" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive" onClick={remove}>
              <Trash2 /> Borrar
            </Button>
          </>
        ) : null}
        {dirty ? <span className="px-2 text-xs text-muted-foreground">Cambios sin guardar</span> : null}
      </Card>
    </form>
  );
}

export function LoadingPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="grid gap-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </>
  );
}

export function DbMissing() {
  return (
    <Empty
      title="La base de datos del panel aún no está conectada"
      hint="Falta la clave secreta de Supabase (SUPABASE_SERVICE_KEY) en las variables de Vercel. Cuando esté, vuelve a cargar esta página."
    />
  );
}
