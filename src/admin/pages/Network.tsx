import * as React from "react";
import { AtSign, Download, ExternalLink, Mail, Phone, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ChoiceSelect, Empty, PageHeader } from "@/components/common";
import { LoadingPage } from "@/pages/Crm";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { NETWORK_ROLES } from "../../data/network.js";

/* Red: the professionals who signed up from /network. Filter by role, city
   and state, mark who you have seen or worked with, export to CSV, and
   remove someone for good when they ask to leave (GDPR). */

type Persona = {
  id: string;
  name: string;
  email: string;
  city: string;
  role: string;
  also: string[];
  experience: string | null;
  reel: string;
  instagram: string | null;
  phone: string | null;
  gear: string | null;
  travel: boolean | null;
  referral: string | null;
  note: string | null;
  source: string | null;
  estado: string;
  nota: string | null;
  createdAt: string;
  updatedAt: string;
};
type Resp = { red: Persona[]; estados: string[]; email: { activo: boolean; a: string } };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" });
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function toCsv(rows: Persona[]) {
  const cols: [string, (p: Persona) => unknown][] = [
    ["Nombre", (p) => p.name],
    ["Email", (p) => p.email],
    ["Teléfono", (p) => p.phone],
    ["Ciudad", (p) => p.city],
    ["Rol", (p) => p.role],
    ["También", (p) => p.also.join(", ")],
    ["Experiencia", (p) => p.experience],
    ["Reel", (p) => p.reel],
    ["Instagram", (p) => (p.instagram ? `@${p.instagram}` : "")],
    ["Equipo propio", (p) => p.gear],
    ["Viaja", (p) => (p.travel === true ? "Sí" : p.travel === false ? "No" : "")],
    ["Recomienda a", (p) => p.referral],
    ["Mensaje", (p) => p.note],
    ["Estado", (p) => p.estado],
    ["Nota interna", (p) => p.nota],
    ["Origen", (p) => p.source],
    ["Alta", (p) => p.createdAt.slice(0, 10)],
  ];
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    /* a leading = + - @ would run as a formula in a spreadsheet */
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [cols.map(([h]) => h).join(";"), ...rows.map((p) => cols.map(([, f]) => cell(f(p))).join(";"))];
  return "﻿" + lines.join("\n");
}

export function NetworkPage() {
  const { toast } = useToast();
  const [data, setData] = React.useState<Resp | null>(null);
  const [error, setError] = React.useState("");
  const [q, setQ] = React.useState("");
  const [role, setRole] = React.useState<string | null>(null);
  const [city, setCity] = React.useState<string | null>(null);
  const [estado, setEstado] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  React.useEffect(() => {
    api<Resp>("/api/panel/red")
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  const cities = React.useMemo(() => {
    const counts = new Map<string, number>();
    data?.red.forEach((p) => counts.set(p.city, (counts.get(p.city) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
  }, [data]);

  const rows = React.useMemo(() => {
    if (!data) return [];
    const needle = norm(q);
    return data.red.filter(
      (p) =>
        (!role || p.role === role || p.also.includes(role)) &&
        (!city || p.city === city) &&
        (!estado || p.estado === estado) &&
        (!needle || norm([p.name, p.email, p.city, p.role, p.instagram, p.note, p.gear].join(" ")).includes(needle))
    );
  }, [data, q, role, city, estado]);

  async function patch(p: Persona, body: Partial<Pick<Persona, "estado" | "nota">>) {
    try {
      const { persona } = await api<{ persona: Persona }>(`/api/panel/red/${p.id}`, { method: "PATCH", body });
      setData((d) => d && { ...d, red: d.red.map((x) => (x.id === p.id ? persona : x)) });
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
    }
  }

  async function remove(p: Persona) {
    if (!window.confirm(`¿Borrar a ${p.name} de la red? Se eliminan todos sus datos y no se puede deshacer.`)) return;
    try {
      await api(`/api/panel/red/${p.id}`, { method: "DELETE" });
      setData((d) => d && { ...d, red: d.red.filter((x) => x.id !== p.id) });
      toast({ title: `${p.name} ya no está en la red` });
    } catch (err: any) {
      toast({ title: "No se ha borrado", description: err.message, variant: "destructive" });
    }
  }

  function exportCsv() {
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `red-recreo-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>No se ha podido cargar la red: {error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <LoadingPage title="Red" />;

  const total = data.red.length;
  const nuevos = data.red.filter((p) => p.estado === "Nuevo").length;
  const filtered = Boolean(q || role || city || estado);

  return (
    <>
      <PageHeader
        title="Red"
        meta={`${total} ${total === 1 ? "profesional" : "profesionales"} desde /network${nuevos ? ` · ${nuevos} sin revisar` : ""}`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <a href="/network" target="_blank" rel="noopener">
                Ver formulario <ExternalLink className="size-3.5" />
              </a>
            </Button>
            <Button size="sm" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" /> Exportar CSV{filtered ? ` (${rows.length})` : ""}
            </Button>
          </>
        }
      />

      {!data.email.activo ? (
        <Alert className="mb-6">
          <Mail className="size-4" />
          <AlertDescription>
            Las altas se guardan aquí, pero aún no avisan por email. Para activarlo, añade RESEND_API_KEY en Vercel (irán a {data.email.a}).
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="mb-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, email, equipo…" className="pl-9" aria-label="Buscar" />
        </div>
        <ChoiceSelect value={role} options={NETWORK_ROLES} onChange={setRole} empty="Todos los roles" ariaLabel="Rol" />
        <ChoiceSelect value={city} options={cities} onChange={setCity} empty="Todas las ciudades" ariaLabel="Ciudad" />
        <ChoiceSelect value={estado} options={data.estados} onChange={setEstado} empty="Todos los estados" ariaLabel="Estado" />
      </div>

      {total === 0 ? (
        <Empty title="Aún no hay nadie en la red" hint="Aparecerán aquí en cuanto alguien se apunte en /network.">
          <Button asChild variant="outline" size="sm">
            <a href="/network" target="_blank" rel="noopener">
              Abrir el formulario <ExternalLink className="size-3.5" />
            </a>
          </Button>
        </Empty>
      ) : rows.length === 0 ? (
        <Empty title="Nadie coincide con estos filtros">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setQ("");
              setRole(null);
              setCity(null);
              setEstado(null);
            }}
          >
            Quitar filtros
          </Button>
        </Empty>
      ) : (
        <Card asChild className="divide-y overflow-hidden">
        <ul>
          {rows.map((p) => {
            const expanded = open === p.id;
            return (
              <li key={p.id} className={cn("p-4 md:p-5", p.estado === "Descartado" && "opacity-60")}>
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                  <Button type="button" variant="ghost" className="-m-2 h-auto min-w-0 flex-1 flex-col items-start justify-start gap-0 whitespace-normal rounded-2xl p-2 text-left font-normal" onClick={() => setOpen(expanded ? null : p.id)} aria-expanded={expanded}>
                    <p className="text-lg font-bold leading-tight">
                      {p.name}
                      {p.estado === "Nuevo" ? (
                        <Badge className="ml-2 align-middle font-normal">Nuevo</Badge>
                      ) : null}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      <span className="text-foreground">{p.role}</span>
                      {p.also.length ? ` · ${p.also.join(" · ")}` : ""} — {p.city}
                      {p.experience ? ` · ${p.experience}` : ""}
                    </p>
                  </Button>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <a href={p.reel} target="_blank" rel="noopener noreferrer">
                        Reel <ExternalLink className="size-3.5" />
                      </a>
                    </Button>
                    <ChoiceSelect value={p.estado} options={data.estados} onChange={(v) => patch(p, { estado: v || "Nuevo" })} ariaLabel={`Estado de ${p.name}`} className="h-9 w-[12.5rem]" />
                  </div>
                </div>

                {expanded ? (
                  <div className="mt-4 grid gap-4 border-t pt-4 md:grid-cols-2">
                    <dl className="grid content-start gap-2 text-sm">
                      <Row label="Email">
                        <a className="underline-offset-4 hover:underline" href={`mailto:${p.email}`}>
                          {p.email}
                        </a>
                      </Row>
                      {p.phone ? (
                        <Row label="Teléfono">
                          <a className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={`tel:${p.phone.replace(/\s/g, "")}`}>
                            <Phone className="size-3.5" /> {p.phone}
                          </a>
                        </Row>
                      ) : null}
                      {p.instagram ? (
                        <Row label="Instagram">
                          <a className="inline-flex items-center gap-1 underline-offset-4 hover:underline" href={`https://instagram.com/${p.instagram}`} target="_blank" rel="noopener noreferrer">
                            <AtSign className="size-3.5" /> {p.instagram}
                          </a>
                        </Row>
                      ) : null}
                      {p.gear ? <Row label="Equipo propio">{p.gear}</Row> : null}
                      {p.travel !== null ? <Row label="Viaja">{p.travel ? "Sí" : "Prefiere no"}</Row> : null}
                      {p.referral ? <Row label="Recomienda a">{p.referral}</Row> : null}
                      {p.note ? <Row label="Mensaje"><span className="whitespace-pre-wrap">{p.note}</span></Row> : null}
                      <Row label="Alta">
                        {fecha.format(new Date(p.createdAt))}
                        {p.source ? ` · desde ${p.source}` : ""}
                      </Row>
                    </dl>
                    <div className="grid content-start gap-2">
                      <label className="text-sm font-medium" htmlFor={`nota-${p.id}`}>
                        Nota interna
                      </label>
                      <Textarea
                        id={`nota-${p.id}`}
                        defaultValue={p.nota || ""}
                        rows={3}
                        placeholder="Solo la ve el estudio"
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v !== (p.nota || "")) patch(p, { nota: v });
                        }}
                      />
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button asChild variant="outline" size="sm">
                          <a href={`mailto:${p.email}?subject=${encodeURIComponent("RECREO® — un proyecto")}`}>
                            <Mail className="size-4" /> Escribir
                          </a>
                        </Button>
                        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => remove(p)}>
                          <Trash2 className="size-4" /> Borrar de la red
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        </Card>
      )}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
