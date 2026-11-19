import * as React from "react";
import { Copy, Mail, Plus, Search, FileText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, FormGrid, PageHeader, StatusBadge } from "@/components/common";
import { api, addDays, fmtDate, loadMeta, todayIso, type Contacto, type Meta } from "@/lib/api";
import { cn } from "@/lib/utils";

/* CRM: the brands, agencies and production companies Recreo writes to.
   The Monday search adds new ones; everything else is edited here. */

const METAS = { contactos: 100, reuniones: 10, propuestas: 5, cerrados: 2 };

const isDue = (c: Contacto) =>
  ["Contactado", "Recordatorio enviado"].includes(c.estado) && !!c.proximo_seguimiento && c.proximo_seguimiento <= todayIso();

export function CrmPage({ openId }: { openId?: string }) {
  const { toast } = useToast();
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [rows, setRows] = React.useState<Contacto[] | null>(null);
  const [error, setError] = React.useState("");
  const [estado, setEstado] = React.useState("todos");
  const [tipo, setTipo] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<Contacto | "new" | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        setMeta(m);
        if (!m.db) return;
        const { contactos } = await api<{ contactos: Contacto[] }>("/api/panel/contactos");
        setRows(contactos);
        if (openId) {
          const c = contactos.find((x) => x.id === openId);
          if (c) setEditing(c);
        }
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, [openId]);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (meta && !meta.db) return <DbMissing />;
  if (!rows || !meta) return <LoadingPage title="CRM" />;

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
  const visible = rows.filter((c) => {
    if (estado !== "todos" && c.estado !== estado) return false;
    if (tipo && c.tipo !== tipo) return false;
    if (q) {
      const hay = [c.empresa, c.contacto, c.ciudad, c.sector, c.email].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const saved = (c: Contacto, isNew: boolean) => {
    setRows((prev) => (isNew ? [c, ...(prev || [])] : (prev || []).map((x) => (x.id === c.id ? c : x))));
    setEditing(null);
    toast({ title: isNew ? "Contacto creado" : "Cambios guardados" });
  };
  const removed = (id: string) => {
    setRows((prev) => (prev || []).filter((x) => x.id !== id));
    setEditing(null);
    toast({ title: "Contacto borrado" });
  };

  return (
    <>
      <PageHeader
        title="CRM"
        meta="Marcas, agencias y productoras a las que escribe Recreo"
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Nuevo contacto
          </Button>
        }
      />

      {due.length ? (
        <Alert className="mb-6">
          <AlertDescription>
            {due.length} {due.length === 1 ? "seguimiento toca" : "seguimientos tocan"} hoy o ya han pasado:{" "}
            {due.slice(0, 4).map((c, i) => (
              <React.Fragment key={c.id}>
                {i ? ", " : ""}
                <button className="underline underline-offset-4" onClick={() => setEditing(c)}>
                  {c.empresa}
                </button>
              </React.Fragment>
            ))}
            {due.length > 4 ? "…" : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <Card key={k.label} className="rounded-lg">
            <CardContent className="grid gap-2 p-4">
              <p className="text-3xl font-bold tabular-nums tracking-display">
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

      <Tabs value={estado} onValueChange={setEstado} className="mb-4">
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto">
            {["todos", ...meta.estados].map((e) => {
              const n = e === "todos" ? rows.length : rows.filter((c) => c.estado === e).length;
              return (
                <TabsTrigger key={e} value={e} className="gap-2">
                  {e === "todos" ? "Todos" : e}
                  <span className="tabular-nums text-muted-foreground">{n}</span>
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
      </Tabs>

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar empresa, persona, ciudad…"
            aria-label="Buscar contactos"
            className="pl-9"
          />
        </div>
        <ChoiceSelect value={tipo} onChange={setTipo} options={meta.tipos} empty="Marcas y agencias" ariaLabel="Tipo" className="w-48" />
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        {visible.length} de {rows.length} contactos
      </p>

      {!rows.length ? (
        <Empty title="Aún no hay contactos" hint="La búsqueda de los lunes los añade sola. También puedes crear uno a mano." />
      ) : !visible.length ? (
        <Empty title="Ningún contacto con estos filtros" />
      ) : (
        <Card className="overflow-hidden rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden md:table-cell">Contacto</TableHead>
                <TableHead className="hidden lg:table-cell">Ciudad</TableHead>
                <TableHead className="hidden sm:table-cell">Seguimiento</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((c) => (
                <TableRow
                  key={c.id}
                  tabIndex={0}
                  className={cn("cursor-pointer", isDue(c) && "shadow-[inset_2px_0_0_hsl(var(--foreground))]")}
                  onClick={() => setEditing(c)}
                  onKeyDown={(e) => e.key === "Enter" && setEditing(c)}
                >
                  <TableCell>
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
                  <TableCell className="hidden tabular-nums sm:table-cell">
                    {c.proximo_seguimiento ? fmtDate(c.proximo_seguimiento) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Sheet open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          {editing ? (
            <ContactEditor
              key={editing === "new" ? "new" : editing.id}
              meta={meta}
              contacto={editing === "new" ? null : editing}
              onSaved={saved}
              onRemoved={removed}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ContactEditor({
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
  const [v, setV] = React.useState<Partial<Contacto>>(contacto || { estado: "Por contactar" });
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof Contacto) => (val: any) => setV((p) => ({ ...p, [k]: val }));
  const text = (k: keyof Contacto) => ({
    id: `c-${k}`,
    value: (v[k] as string) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k)(e.target.value),
  });

  const changeEstado = (e: string | null) => {
    setV((p) => ({
      ...p,
      estado: e || "Por contactar",
      /* a first contact suggests the follow-up a week later */
      proximo_seguimiento:
        !p.proximo_seguimiento && ["Contactado", "Recordatorio enviado"].includes(e || "") ? addDays(todayIso(), 7) : p.proximo_seguimiento,
    }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...v };
      for (const k of ["id", "creado_en", "actualizado_en", "origen"]) delete (body as any)[k];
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
      await navigator.clipboard.writeText(v.mensaje || "");
      toast({ title: "Mensaje copiado" });
    } catch {
      toast({ title: "No se pudo copiar", description: "Selecciónalo a mano.", variant: "destructive" });
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-6">
      <SheetHeader className="text-left">
        <SheetDescription>
          {isNew ? "Nuevo contacto" : contacto?.origen === "busqueda-semanal" ? "De la búsqueda semanal" : "Contacto"}
        </SheetDescription>
        <SheetTitle className="text-4xl font-bold leading-none tracking-display">{v.empresa || "Sin nombre"}</SheetTitle>
      </SheetHeader>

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
        <Field label="Canal" htmlFor="c-canal">
          <ChoiceSelect id="c-canal" value={v.canal} onChange={set("canal")} options={meta.canales} empty="—" />
        </Field>
        <Field label="Email" htmlFor="c-email">
          <Input {...text("email")} type="email" autoComplete="off" />
        </Field>
        <Field label="Perfil (LinkedIn, Instagram…)" htmlFor="c-perfil">
          <Input {...text("perfil")} />
        </Field>
        <Field label="Teléfono" htmlFor="c-telefono">
          <Input {...text("telefono")} type="tel" />
        </Field>
        <Field label="Próximo seguimiento" htmlFor="c-proximo_seguimiento">
          <Input {...text("proximo_seguimiento")} type="date" />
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
        <Field label="Por qué encaja" htmlFor="c-por_que_encaja" wide>
          <Textarea {...text("por_que_encaja")} rows={3} />
        </Field>
        <Field label="Mensaje" htmlFor="c-mensaje" wide hint="El primer email. Cópialo o ábrelo en tu correo.">
          <Textarea {...text("mensaje")} rows={10} />
        </Field>
        <Field label="Notas" htmlFor="c-notas" wide>
          <Textarea {...text("notas")} rows={3} />
        </Field>
      </FormGrid>

      <div className="flex flex-wrap gap-2 border-t pt-5">
        <Button type="submit" disabled={busy}>
          {isNew ? "Crear contacto" : "Guardar cambios"}
        </Button>
        {!isNew ? (
          <>
            <Button type="button" variant="outline" onClick={copy}>
              <Copy className="size-4" /> Copiar mensaje
            </Button>
            {v.email ? (
              <Button asChild variant="outline">
                <a href={`mailto:${encodeURIComponent(v.email)}?body=${encodeURIComponent(v.mensaje || "")}`}>
                  <Mail className="size-4" /> Abrir en el correo
                </a>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <a href={`#presupuestos/nuevo/${contacto!.id}`}>
                <FileText className="size-4" /> Crear presupuesto
              </a>
            </Button>
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={remove}>
              <Trash2 className="size-4" /> Borrar
            </Button>
          </>
        ) : null}
      </div>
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
