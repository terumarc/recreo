import * as React from "react";
import { ExternalLink, FileUp, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, Field, PageHeader } from "@/components/common";
import { DbMissing, LoadingPage } from "@/pages/Crm";
import { api, dropCatalogoCache, loadCatalogo, loadMeta, money, parseNumber, type Catalogo, type Meta } from "@/lib/api";
import { cn } from "@/lib/utils";

/* Tarifas: what the audiovisual quotes are built from — crew and talent with
   their day rates, gear, locations, other items and the rental houses /
   suppliers. Everything lives in Supabase (schema recreo); personal details
   only travel between the server and this panel. Lists can be filled one by
   one or by pasting a table / uploading a CSV (a rental's price list, a crew
   spreadsheet…). #tarifas[/profesionales|material|localizaciones|partidas|proveedores] */

type Tabla = keyof Catalogo;
type Row = Record<string, any> & { id: string };

type FieldDef = {
  key: string;
  label: string;
  kind?: "text" | "money" | "number" | "select" | "proveedor" | "date" | "bool" | "textarea" | "email";
  options?: (m: Meta) => { value: string; label: string }[] | string[];
  wide?: boolean;
  hint?: string;
  required?: boolean;
  /** header names that map to this field when importing */
  aliases?: string[];
};

type TablaDef = {
  label: string;
  singular: string;
  hint: string;
  fields: FieldDef[];
  columns: { label: string; render: (r: Row, ctx: Ctx) => React.ReactNode; className?: string }[];
  search: (r: Row) => string;
  group?: (r: Row) => string;
  importable: boolean;
  example?: string;
};

type Ctx = { proveedores: Map<string, string>; meta: Meta };

const capOptions = (m: Meta) => m.capitulos.map((c) => ({ value: c.id, label: `${c.id} · ${c.nombre}` }));

export const TABLAS: Record<Tabla, TablaDef> = {
  profesionales: {
    label: "Equipo",
    singular: "profesional",
    hint: "Equipo técnico y artístico con su tarifa por jornada y hora extra",
    importable: true,
    example: "nombre\tpuesto\tdepartamento\ttarifa\thora extra\temail\nNombre Apellido\tDirector de fotografía\tFotografía\t650\t95\tnombre@correo.com",
    fields: [
      { key: "nombre", label: "Nombre", required: true, aliases: ["nombre", "name", "persona"] },
      { key: "puesto", label: "Puesto", aliases: ["puesto", "rol", "cargo", "role", "position"] },
      { key: "departamento", label: "Departamento", kind: "select", options: (m) => m.departamentos, aliases: ["departamento", "dpto", "department"] },
      { key: "tarifa_jornada", label: "Tarifa por jornada (€)", kind: "money", aliases: ["tarifa", "jornada", "tarifa jornada", "precio", "rate", "day rate"] },
      { key: "horas_jornada", label: "Horas de la jornada", kind: "number", hint: "En publicidad, 10 h", aliases: ["horas", "horas jornada"] },
      { key: "tarifa_hora_extra", label: "Hora extra (€)", kind: "money", aliases: ["hora extra", "horas extra", "extra", "overtime", "he"] },
      { key: "facturacion", label: "Factura como", kind: "select", options: (m) => m.facturacion, aliases: ["facturacion", "facturación"] },
      { key: "email", label: "Email", kind: "email", aliases: ["email", "correo", "mail"] },
      { key: "telefono", label: "Teléfono", aliases: ["telefono", "teléfono", "movil", "móvil", "phone"] },
      { key: "ciudad", label: "Ciudad", aliases: ["ciudad", "city"] },
      { key: "notas", label: "Notas", kind: "textarea", wide: true, aliases: ["notas", "notes"] },
      { key: "activo", label: "Disponible para presupuestos", kind: "bool", wide: true },
    ],
    columns: [
      {
        label: "Profesional",
        render: (r) => (
          <>
            <p className="font-medium">{r.nombre}</p>
            <p className="text-xs text-muted-foreground">{[r.puesto, r.ciudad].filter(Boolean).join(" · ")}</p>
          </>
        ),
      },
      { label: "Jornada", className: "text-right tabular-nums", render: (r) => `${money(r.tarifa_jornada)}` },
      { label: "Hora extra", className: "hidden text-right tabular-nums md:table-cell", render: (r) => (Number(r.tarifa_hora_extra) ? money(r.tarifa_hora_extra) : "—") },
      { label: "Contacto", className: "hidden lg:table-cell text-muted-foreground", render: (r) => [r.email, r.telefono].filter(Boolean).join(" · ") || "—" },
    ],
    search: (r) => [r.nombre, r.puesto, r.departamento, r.ciudad, r.email].join(" "),
    group: (r) => r.departamento || "Sin departamento",
  },
  material: {
    label: "Material",
    singular: "material",
    hint: "Cámaras, ópticas, luz, grip, sonido… con la tarifa por jornada del rental",
    importable: true,
    example: "nombre\tcategoría\ttarifa\treferencia\nCámara de cine (modelo)\tCámara\t450\tREF-001\nJuego de ópticas prime\tÓpticas\t300\t",
    fields: [
      { key: "nombre", label: "Nombre", required: true, wide: true, aliases: ["nombre", "producto", "equipo", "artículo", "articulo", "descripcion", "descripción", "item", "name", "product"] },
      { key: "categoria", label: "Categoría", kind: "select", options: (m) => m.categoriasMaterial, aliases: ["categoria", "categoría", "familia", "category", "tipo"] },
      { key: "proveedor_id", label: "Rental", kind: "proveedor" },
      { key: "tarifa_jornada", label: "Tarifa por jornada (€)", kind: "money", hint: "Sin IVA", aliases: ["tarifa", "precio", "jornada", "día", "dia", "precio jornada", "price", "rate", "day"] },
      { key: "referencia", label: "Referencia", aliases: ["referencia", "ref", "sku", "código", "codigo"] },
      { key: "fuente", label: "Fuente de la tarifa", hint: "Enlace a la tarifa del rental o «presupuesto por email»", wide: true, aliases: ["fuente", "url", "enlace", "link"] },
      { key: "fecha_tarifa", label: "Fecha de la tarifa", kind: "date" },
      { key: "notas", label: "Notas", kind: "textarea", wide: true, aliases: ["notas", "notes"] },
      { key: "activo", label: "Disponible para presupuestos", kind: "bool", wide: true },
    ],
    columns: [
      {
        label: "Material",
        render: (r, ctx) => (
          <>
            <p className="font-medium">{r.nombre}</p>
            <p className="text-xs text-muted-foreground">{[r.referencia, ctx.proveedores.get(r.proveedor_id)].filter(Boolean).join(" · ")}</p>
          </>
        ),
      },
      { label: "Jornada", className: "text-right tabular-nums", render: (r) => money(r.tarifa_jornada) },
      { label: "Tarifa del", className: "hidden md:table-cell tabular-nums text-muted-foreground", render: (r) => (r.fecha_tarifa ? r.fecha_tarifa.split("-").reverse().join("/") : "—") },
    ],
    search: (r) => [r.nombre, r.categoria, r.referencia, r.notas].join(" "),
    group: (r) => r.categoria || "Otro",
  },
  localizaciones: {
    label: "Localizaciones",
    singular: "localización",
    hint: "Platós, casas, exteriores y permisos, con su precio por jornada",
    importable: true,
    example: "nombre\ttipo\tciudad\ttarifa\nPlató ciclorama\tPlató\tBarcelona\t900",
    fields: [
      { key: "nombre", label: "Nombre", required: true, wide: true, aliases: ["nombre", "localizacion", "localización", "name"] },
      { key: "tipo", label: "Tipo", hint: "Plató, casa, exterior, local…", aliases: ["tipo", "type"] },
      { key: "ciudad", label: "Ciudad", aliases: ["ciudad", "city"] },
      { key: "tarifa_jornada", label: "Tarifa por jornada (€)", kind: "money", aliases: ["tarifa", "precio", "jornada", "price"] },
      { key: "proveedor_id", label: "Gestiona", kind: "proveedor" },
      { key: "direccion", label: "Dirección", wide: true, aliases: ["direccion", "dirección", "address"] },
      { key: "notas", label: "Notas", kind: "textarea", wide: true, aliases: ["notas", "notes"] },
      { key: "activo", label: "Disponible para presupuestos", kind: "bool", wide: true },
    ],
    columns: [
      {
        label: "Localización",
        render: (r) => (
          <>
            <p className="font-medium">{r.nombre}</p>
            <p className="text-xs text-muted-foreground">{[r.tipo, r.ciudad].filter(Boolean).join(" · ")}</p>
          </>
        ),
      },
      { label: "Jornada", className: "text-right tabular-nums", render: (r) => money(r.tarifa_jornada) },
    ],
    search: (r) => [r.nombre, r.tipo, r.ciudad, r.direccion].join(" "),
  },
  partidas: {
    label: "Partidas",
    singular: "partida",
    hint: "El resto: dietas, furgonetas, seguros, etalonaje, música… con su capítulo y unidad",
    importable: true,
    example: "nombre\tcapítulo\tunidad\ttarifa\nDieta de rodaje\t07\tpersona/día\t25",
    fields: [
      { key: "nombre", label: "Nombre", required: true, wide: true, aliases: ["nombre", "concepto", "partida", "name"] },
      { key: "capitulo", label: "Capítulo", kind: "select", options: capOptions, aliases: ["capitulo", "capítulo", "chapter"] },
      { key: "unidad", label: "Unidad", hint: "ud, persona/día, km, hora, jornada…", aliases: ["unidad", "unit"] },
      { key: "tarifa", label: "Tarifa (€)", kind: "money", aliases: ["tarifa", "precio", "importe", "price"] },
      { key: "notas", label: "Notas", kind: "textarea", wide: true, aliases: ["notas", "notes"] },
      { key: "activo", label: "Disponible para presupuestos", kind: "bool", wide: true },
    ],
    columns: [
      { label: "Partida", render: (r) => <p className="font-medium">{r.nombre}</p> },
      { label: "Tarifa", className: "text-right tabular-nums", render: (r) => `${money(r.tarifa)} / ${r.unidad || "ud"}` },
    ],
    search: (r) => [r.nombre, r.unidad, r.notas].join(" "),
    group: (r) => r.capitulo,
  },
  proveedores: {
    label: "Proveedores",
    singular: "proveedor",
    hint: "Rentals y demás empresas. «Publica tarifas» indica si su web enseña precios",
    importable: true,
    example: "nombre\ttipo\tweb\tciudad\nRental de ejemplo\tRental\thttps://ejemplo.com\tBarcelona",
    fields: [
      { key: "nombre", label: "Nombre", required: true, aliases: ["nombre", "empresa", "name"] },
      { key: "tipo", label: "Tipo", kind: "select", options: (m) => m.tiposProveedor, aliases: ["tipo", "type"] },
      { key: "web", label: "Web", aliases: ["web", "url", "website"] },
      { key: "ciudad", label: "Ciudad", aliases: ["ciudad", "city"] },
      { key: "email", label: "Email", kind: "email", aliases: ["email", "correo", "mail"] },
      { key: "telefono", label: "Teléfono", aliases: ["telefono", "teléfono", "phone"] },
      { key: "publica_tarifas", label: "Publica tarifas", kind: "select", options: () => ["Sí", "No", "Sin comprobar"] },
      { key: "notas", label: "Notas", kind: "textarea", wide: true, aliases: ["notas", "notes"] },
    ],
    columns: [
      {
        label: "Proveedor",
        render: (r) => (
          <>
            <p className="font-medium">{r.nombre}</p>
            <p className="text-xs text-muted-foreground">{[r.tipo, r.ciudad].filter(Boolean).join(" · ")}</p>
          </>
        ),
      },
      {
        label: "Tarifas",
        className: "hidden sm:table-cell",
        render: (r) => (
          <Badge variant={r.publica_tarifas === "Sí" ? "default" : "outline"} className={cn("rounded-full font-normal", r.publica_tarifas !== "Sí" && "text-muted-foreground")}>
            {r.publica_tarifas === "Sí" ? "Publica tarifas" : r.publica_tarifas === "No" ? "A presupuesto" : "Sin comprobar"}
          </Badge>
        ),
      },
      {
        label: "Web",
        className: "hidden md:table-cell",
        render: (r) =>
          r.web ? (
            <a href={r.web} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              {r.web.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")} <ExternalLink className="size-3" />
            </a>
          ) : (
            "—"
          ),
      },
    ],
    search: (r) => [r.nombre, r.tipo, r.ciudad, r.web, r.notas].join(" "),
  },
};

const ORDER: Tabla[] = ["profesionales", "material", "localizaciones", "partidas", "proveedores"];

export function TarifasPage({ tab }: { tab?: string }) {
  const [cat, setCat] = React.useState<Catalogo | null>(null);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [error, setError] = React.useState("");
  const [noDb, setNoDb] = React.useState(false);
  const tabla: Tabla = (ORDER as string[]).includes(tab || "") ? (tab as Tabla) : "profesionales";

  const reload = React.useCallback(async () => {
    dropCatalogoCache();
    setCat(await loadCatalogo(true));
  }, []);

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        if (!m.db) return setNoDb(true);
        setMeta(m);
        setCat(await loadCatalogo(true));
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (noDb) return <DbMissing />;
  if (!cat || !meta) return <LoadingPage title="Tarifas" />;

  return (
    <>
      <PageHeader
        title="Tarifas"
        eyebrow={<a href="#presupuestos" className="hover:text-foreground">← Presupuestos</a>}
        meta="Con lo que se montan los presupuestos. Importes sin IVA."
      />
      <Tabs value={tabla} onValueChange={(v) => (location.hash = `#tarifas/${v}`)} className="mb-6">
        <div className="overflow-x-auto pb-1">
          <TabsList className="h-auto">
            {ORDER.map((t) => (
              <TabsTrigger key={t} value={t} className="gap-2">
                {TABLAS[t].label}
                <span className="tabular-nums opacity-60">{cat[t].length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      <CatalogTable key={tabla} tabla={tabla} cat={cat} meta={meta} onChange={reload} />
    </>
  );
}

function CatalogTable({ tabla, cat, meta, onChange }: { tabla: Tabla; cat: Catalogo; meta: Meta; onChange: () => Promise<void> }) {
  const def = TABLAS[tabla];
  const rows = cat[tabla] as unknown as Row[];
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<Row | "nuevo" | null>(null);
  const [importing, setImporting] = React.useState(false);
  const ctx: Ctx = { proveedores: new Map(cat.proveedores.map((p) => [p.id, p.nombre])), meta };

  const needle = q.trim().toLowerCase();
  const filtered = needle ? rows.filter((r) => def.search(r).toLowerCase().includes(needle)) : rows;
  const groups: [string, Row[]][] = [];
  if (def.group) {
    const m = new Map<string, Row[]>();
    for (const r of filtered) {
      const g = def.group(r);
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(r);
    }
    groups.push(...m.entries());
  } else groups.push(["", filtered]);
  const groupLabel = (g: string) => (tabla === "partidas" ? `${g} · ${meta.capitulos.find((c) => c.id === g)?.nombre || ""}` : g);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar ${def.label.toLowerCase()}…`} className="pl-10" aria-label="Buscar" />
        </div>
        {def.importable ? (
          <Button variant="outline" onClick={() => setImporting(true)}>
            <FileUp className="size-4" /> Importar tabla o CSV
          </Button>
        ) : null}
        <Button onClick={() => setEditing("nuevo")}>
          <Plus className="size-4" /> Añadir {def.singular}
        </Button>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{def.hint}</p>

      {!rows.length ? (
        <Empty title={`Todavía no hay ${def.label.toLowerCase()}`} hint="Añádelos uno a uno o pega una tabla desde una hoja de cálculo." />
      ) : !filtered.length ? (
        <Empty title="Nada coincide con la búsqueda" />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {def.columns.map((c, i) => (
                  <TableHead key={i} className={c.className}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map(([g, list]) => (
                <React.Fragment key={g || "todo"}>
                  {g ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={def.columns.length} className="pb-2 pt-5 text-xs text-muted-foreground">
                        {groupLabel(g)} <span className="ml-1 tabular-nums opacity-60">{list.length}</span>
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {list.map((r) => (
                    <TableRow
                      key={r.id}
                      tabIndex={0}
                      className={cn("cursor-pointer", r.activo === false && "opacity-50")}
                      onClick={() => setEditing(r)}
                      onKeyDown={(e) => e.key === "Enter" && setEditing(r)}
                    >
                      {def.columns.map((c, i) => (
                        <TableCell key={i} className={c.className}>
                          {c.render(r, ctx)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {editing ? (
            <RowEditor
              key={editing === "nuevo" ? "nuevo" : editing.id}
              tabla={tabla}
              row={editing === "nuevo" ? null : editing}
              cat={cat}
              meta={meta}
              onDone={async () => {
                setEditing(null);
                await onChange();
              }}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={importing} onOpenChange={setImporting}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {importing ? (
            <ImportDialog
              tabla={tabla}
              cat={cat}
              meta={meta}
              onDone={async () => {
                setImporting(false);
                await onChange();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RowEditor({ tabla, row, cat, meta, onDone }: { tabla: Tabla; row: Row | null; cat: Catalogo; meta: Meta; onDone: () => Promise<void> }) {
  const def = TABLAS[tabla];
  const { toast } = useToast();
  const [v, setV] = React.useState<Record<string, any>>(() => row || { activo: true, horas_jornada: 10, unidad: "ud", tipo: "Rental", capitulo: "10" });
  const [busy, setBusy] = React.useState(false);
  const set = (k: string, val: any) => setV((p) => ({ ...p, [k]: val }));

  const save = async () => {
    setBusy(true);
    try {
      const body: Record<string, any> = {};
      for (const f of def.fields) body[f.key] = v[f.key] ?? null;
      if (row) await api(`/api/panel/catalogo/${tabla}/${row.id}`, { method: "PATCH", body });
      else await api(`/api/panel/catalogo/${tabla}`, { method: "POST", body });
      toast({ title: row ? "Guardado" : `${def.singular[0].toUpperCase()}${def.singular.slice(1)} añadido` });
      await onDone();
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!row || !window.confirm(`¿Borrar «${row.nombre}»? Los presupuestos ya hechos no cambian.`)) return;
    try {
      await api(`/api/panel/catalogo/${tabla}/${row.id}`, { method: "DELETE" });
      toast({ title: "Borrado" });
      await onDone();
    } catch (err: any) {
      toast({ title: "No se ha borrado", description: err.message, variant: "destructive" });
    }
  };

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <SheetHeader>
        <SheetTitle className="text-3xl font-bold tracking-display">{row ? row.nombre : `Nuevo ${def.singular}`}</SheetTitle>
        <SheetDescription>{def.label}</SheetDescription>
      </SheetHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        {def.fields.map((f) => (
          <div key={f.key} className={cn((f.wide || f.kind === "textarea" || f.kind === "bool") && "sm:col-span-2")}>
            {f.kind === "bool" ? (
              <label className="flex items-center justify-between gap-4 rounded-3xl border px-4 py-3 text-sm">
                {f.label}
                <Switch checked={v[f.key] !== false} onCheckedChange={(c) => set(f.key, c)} />
              </label>
            ) : (
              <Field label={f.label} htmlFor={`c-${f.key}`} hint={f.hint}>
                <FieldInput f={f} value={v[f.key]} onChange={(val) => set(f.key, val)} cat={cat} meta={meta} />
              </Field>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-t pt-5">
        <Button type="submit" disabled={busy}>
          {row ? "Guardar" : "Añadir"}
        </Button>
        {row ? (
          <Button type="button" variant="ghost" className="ml-auto text-destructive hover:text-destructive" onClick={remove}>
            <Trash2 className="size-4" /> Borrar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function FieldInput({ f, value, onChange, cat, meta }: { f: FieldDef; value: any; onChange: (v: any) => void; cat: Catalogo; meta: Meta }) {
  const id = `c-${f.key}`;
  if (f.kind === "select")
    return <ChoiceSelect id={id} value={value ? String(value) : null} options={f.options!(meta)} onChange={onChange} empty="—" />;
  if (f.kind === "proveedor")
    return (
      <ChoiceSelect
        id={id}
        value={value}
        options={cat.proveedores.map((p) => ({ value: p.id, label: p.nombre }))}
        onChange={onChange}
        empty="Sin proveedor"
      />
    );
  if (f.kind === "textarea") return <Textarea id={id} rows={3} value={value || ""} onChange={(e) => onChange(e.target.value)} />;
  if (f.kind === "money" || f.kind === "number")
    return (
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        className="tabular-nums"
        value={value === null || value === undefined ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      />
    );
  return (
    <Input
      id={id}
      type={f.kind === "date" ? "date" : f.kind === "email" ? "email" : "text"}
      required={f.required}
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/* ---------- import: paste a table or upload a CSV ---------- */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Tab-separated (pasted from a spreadsheet), or CSV with ; or , — quotes respected */
export function parseTable(text: string): string[][] {
  const src = text.replace(/\r\n?/g, "\n").replace(/^﻿/, "");
  const first = src.split("\n").find((l) => l.trim()) || "";
  const sep = first.includes("\t") ? "\t" : (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

const SKIP = "__skip";

function ImportDialog({ tabla, cat, meta, onDone }: { tabla: Tabla; cat: Catalogo; meta: Meta; onDone: () => Promise<void> }) {
  const def = TABLAS[tabla];
  const { toast } = useToast();
  const [text, setText] = React.useState("");
  const [hasHeader, setHasHeader] = React.useState(true);
  const [map, setMap] = React.useState<string[]>([]);
  const [proveedor, setProveedor] = React.useState<string | null>(null);
  const [fuente, setFuente] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const table = React.useMemo(() => (text.trim() ? parseTable(text) : []), [text]);
  const header = hasHeader ? table[0] || [] : [];
  const body = hasHeader ? table.slice(1) : table;
  const width = Math.max(0, ...table.map((r) => r.length));
  const importFields = def.fields.filter((f) => f.kind !== "bool" && f.kind !== "proveedor");

  /* guess the mapping from the header names (or the column contents) */
  React.useEffect(() => {
    const guess: string[] = [];
    const used = new Set<string>();
    for (let i = 0; i < width; i++) {
      const h = norm(header[i] || "");
      let f = importFields.find((x) => !used.has(x.key) && (x.aliases || []).some((a) => norm(a) === h));
      if (!f && h) f = importFields.find((x) => !used.has(x.key) && (x.aliases || []).some((a) => h.includes(norm(a))));
      if (!f && !hasHeader) {
        const sample = body.slice(0, 5).map((r) => r[i] || "");
        const numeric = sample.every((s) => !s || parseNumber(s) !== null);
        const moneyField = importFields.find((x) => x.kind === "money" && !used.has(x.key));
        f = numeric && moneyField ? moneyField : importFields.find((x) => x.key === "nombre" && !used.has(x.key));
      }
      if (f) used.add(f.key);
      guess.push(f ? f.key : SKIP);
    }
    setMap(guess);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, hasHeader, width]);

  const fieldOf = (k: string) => def.fields.find((f) => f.key === k);
  const toRow = (r: string[]) => {
    const out: Record<string, any> = {};
    map.forEach((k, i) => {
      if (k === SKIP) return;
      const f = fieldOf(k)!;
      const raw = (r[i] || "").trim();
      if (!raw) return;
      if (f.kind === "money" || f.kind === "number") {
        const n = parseNumber(raw);
        if (n !== null) out[k] = n;
      } else if (k === "capitulo") {
        const m = raw.match(/^\d{1,2}/);
        const byName = meta.capitulos.find((c) => norm(c.nombre).startsWith(norm(raw)));
        out[k] = m ? m[0].padStart(2, "0") : byName?.id || "10";
      } else if (f.kind === "select" && f.options) {
        const opts = (f.options(meta) as any[]).map((o) => (typeof o === "string" ? o : o.value));
        out[k] = opts.find((o) => norm(o) === norm(raw)) || (k === "categoria" ? guessCategoria(raw, opts) : null);
      } else out[k] = raw;
    });
    if (tabla === "material") {
      if (proveedor) out.proveedor_id = proveedor;
      if (fuente && !out.fuente) out.fuente = fuente;
      if (!out.categoria && out.nombre) out.categoria = guessCategoria(out.nombre, meta.categoriasMaterial);
      out.fecha_tarifa = out.fecha_tarifa || new Date().toISOString().slice(0, 10);
    }
    return out;
  };
  const rows = body.map(toRow).filter((r) => r.nombre);

  const run = async () => {
    setBusy(true);
    try {
      const { n } = await api<{ n: number }>(`/api/panel/catalogo/${tabla}/importar`, { method: "POST", body: { filas: rows } });
      toast({ title: `${n} ${n === 1 ? "fila importada" : "filas importadas"}` });
      await onDone();
    } catch (err: any) {
      toast({ title: "No se ha importado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-w-0 gap-5">
      <DialogHeader>
        <DialogTitle className="text-3xl font-bold tracking-display">Importar {def.label.toLowerCase()}</DialogTitle>
        <DialogDescription>
          Copia las filas de una hoja de cálculo o de la tarifa de un rental y pégalas aquí, o sube un CSV. Revisa las columnas antes de importar.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={def.example}
          className="font-mono text-xs"
          aria-label="Tabla para importar"
        />
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
              e.target.value = "";
            }}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <FileUp className="size-4" /> Subir CSV
          </Button>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={hasHeader} onCheckedChange={setHasHeader} /> La primera fila son los títulos
          </label>
        </div>
      </div>

      {tabla === "material" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rental de esta tarifa" htmlFor="imp-prov">
            <ChoiceSelect id="imp-prov" value={proveedor} onChange={setProveedor} options={cat.proveedores.map((p) => ({ value: p.id, label: p.nombre }))} empty="Sin proveedor" />
          </Field>
          <Field label="Fuente" htmlFor="imp-fuente" hint="Enlace a la página o al PDF de donde salen los precios">
            <Input id="imp-fuente" value={fuente} onChange={(e) => setFuente(e.target.value)} placeholder="https://…" />
          </Field>
        </div>
      ) : null}

      {width ? (
        <div className="grid min-w-0 gap-3">
          <p className="text-sm text-muted-foreground">
            {rows.length} de {body.length} filas se importarán{body.length > rows.length ? " (las que no tienen nombre se saltan)" : ""}. Elige a qué campo va cada columna:
          </p>
          <div className="overflow-x-auto rounded-3xl border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {Array.from({ length: width }).map((_, i) => (
                    <th key={i} className="min-w-[10rem] p-2 text-left font-normal">
                      <ChoiceSelect
                        ariaLabel={`Columna ${i + 1}`}
                        value={map[i] || SKIP}
                        onChange={(val) => setMap((m) => m.map((x, j) => (j === i ? val || SKIP : x)))}
                        options={[{ value: SKIP, label: "No importar" }, ...importFields.map((f) => ({ value: f.key, label: f.label }))]}
                        className="h-9"
                      />
                      {hasHeader ? <p className="mt-1 truncate px-3 text-xs text-muted-foreground">{header[i]}</p> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.slice(0, 6).map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {Array.from({ length: width }).map((_, j) => (
                      <td key={j} className={cn("max-w-[16rem] truncate px-5 py-2", map[j] === SKIP && "text-muted-foreground/50")}>
                        {r[j]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {body.length > 6 ? <p className="text-xs text-muted-foreground">… y {body.length - 6} filas más</p> : null}
        </div>
      ) : null}

      <div className="flex justify-end gap-2 border-t pt-5">
        <Button onClick={run} disabled={busy || !rows.length}>
          Importar {rows.length || ""} {rows.length === 1 ? "fila" : "filas"}
        </Button>
      </div>
    </div>
  );
}

const CATEGORY_HINTS: [string, RegExp][] = [
  ["Ópticas", /optic|óptic|lente|lens|prime|zoom|anamorf|cooke|zeiss|sigma|angenieux|mm\b/i],
  ["Cámara", /c[aá]mara|camera|alexa|venice|red |komodo|fx\d|fx ?3|fx ?6|burano|ursa|blackmagic|bmpcc|canon c\d/i],
  ["Iluminación", /luz|led|hmi|fresnel|aputure|skypanel|astera|nanlite|kino|tubo|softbox|panel|foco|dimmer/i],
  ["Grip", /grip|tr[ií]pode|tripod|dolly|slider|gr[uú]a|crane|c-?stand|bandera|flag|butterfly|rail|steadicam|gimbal|ronin|easyrig/i],
  ["Sonido", /sonido|audio|micro|mic\b|sennheiser|zoom f|sound devices|pertiga|pértiga|boom|lavalier|petaca/i],
  ["Monitorización", /monitor|smallhd|atomos|teradek|transmisor|wireless video|video assist/i],
  ["Energía", /bater[ií]a|battery|v-?lock|generador|generator|cargador/i],
  ["Vehículos", /furgoneta|cami[oó]n|van\b|veh[ií]culo/i],
];
function guessCategoria(text: string, opts: string[]) {
  for (const [cat, re] of CATEGORY_HINTS) if (re.test(text) && opts.includes(cat)) return cat;
  return opts.includes("Otro") ? "Otro" : opts[0];
}
