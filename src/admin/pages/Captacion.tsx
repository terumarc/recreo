import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  AtSign,
  Mail,
  Send,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label as UiLabel } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { Empty, PageHeader, StatusBadge, useLeaveGuard } from "@/components/common";
import {
  addBusinessDays,
  api,
  fmtDate,
  gmailCompose,
  loadMeta,
  splitSubject,
  todayIso,
  wordCount,
  type Contacto,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { DbMissing, LoadingPage } from "@/pages/Crm";

/* Captación: the desk where Marc reviews each outreach email before it goes
   out. The Monday search leaves the company, why it fits, how the brand is
   and a first email; here he tweaks it, approves it, opens it ready in Gmail
   and marks it sent. The daily follow-up routine leaves the reminders here
   too. Nothing is ever sent from the panel: Gmail sends, Marc presses. */

type Queue = "revisar" | "listos" | "recordatorios" | "enviados" | "respuestas";

const QUEUES: { key: Queue; label: string; hint: string }[] = [
  { key: "revisar", label: "Por revisar", hint: "Emails nuevos de la búsqueda semanal. Léelos, ajústalos y apruébalos." },
  { key: "listos", label: "Listos", hint: "Aprobados. Ábrelos en Gmail, envíalos y márcalos como enviados." },
  { key: "recordatorios", label: "Recordatorios", hint: "Les escribiste hace unos días y no han contestado. Toca el segundo email." },
  { key: "enviados", label: "Enviados", hint: "Esperando respuesta." },
  { key: "respuestas", label: "Respuestas", hint: "Han contestado. Sigue la conversación en Gmail y mueve el estado en el CRM." },
];

const SENT = ["Contactado", "Recordatorio enviado"];
const ANSWERED = ["Respondió", "Reunión", "Propuesta enviada"];

function inQueue(c: Contacto, q: Queue) {
  const today = todayIso();
  switch (q) {
    case "revisar":
      return c.estado === "Por contactar" && !c.aprobado_en;
    case "listos":
      return c.estado === "Por contactar" && !!c.aprobado_en;
    case "recordatorios":
      return c.estado === "Contactado" && !!c.proximo_seguimiento && c.proximo_seguimiento <= today;
    case "enviados":
      return SENT.includes(c.estado) && !inQueue(c, "recordatorios");
    case "respuestas":
      return ANSWERED.includes(c.estado);
  }
}

function useQueueFromHash(): [Queue, string | undefined] {
  const read = () => {
    const [, q, id] = location.hash.replace(/^#/, "").split("/");
    return [(QUEUES.some((x) => x.key === q) ? q : "revisar") as Queue, id];
  };
  const [state, setState] = React.useState(read);
  React.useEffect(() => {
    const fn = () => setState(read());
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  return state as [Queue, string | undefined];
}

const go = (q: Queue, id?: string) => {
  location.hash = id ? `captacion/${q}/${id}` : `captacion/${q}`;
};

export function CaptacionPage() {
  const [rows, setRows] = React.useState<Contacto[] | null>(null);
  const [db, setDb] = React.useState(true);
  const [error, setError] = React.useState("");
  const [queue, openId] = useQueueFromHash();

  React.useEffect(() => {
    (async () => {
      try {
        const m = await loadMeta();
        setDb(m.db);
        if (!m.db) return;
        const { contactos } = await api<{ contactos: Contacto[] }>("/api/panel/contactos");
        /* oldest first: the queue is worked top to bottom */
        setRows([...contactos].sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en))));
      } catch (err: any) {
        setError(err.message);
      }
    })();
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!db) return <DbMissing />;
  if (!rows) return <LoadingPage title="Captación" />;

  const list = rows.filter((c) => inQueue(c, queue));
  const current = list.find((c) => c.id === openId) || list[0] || null;
  const idx = current ? list.indexOf(current) : -1;
  const info = QUEUES.find((q) => q.key === queue)!;

  const replace = (c: Contacto) => setRows((prev) => (prev || []).map((x) => (x.id === c.id ? c : x)));

  /* after an action the item usually leaves the queue: open the next one */
  const afterAction = (c: Contacto) => {
    replace(c);
    const next = list[idx + 1] || list[idx - 1];
    if (next && next.id !== c.id) go(queue, next.id);
    else go(queue);
  };

  return (
    <>
      <PageHeader
        title="Captación"
        meta="Revisa, ajusta y envía cada email. Nada sale sin que tú lo envíes desde Gmail."
      />

      <div className="-mx-1 mb-8 overflow-x-auto px-1 pb-1">
        <ToggleGroup
          type="single"
          value={queue}
          onValueChange={(v) => v && go(v as Queue)}
          aria-label="Colas"
          className="inline-flex justify-start rounded-full border p-1"
        >
          {QUEUES.map((q) => {
            const n = rows.filter((c) => inQueue(c, q.key)).length;
            return (
              <ToggleGroupItem key={q.key} value={q.key} className="group h-9 shrink-0 gap-2 px-4">
                {q.label}
                <span className="tabular-nums opacity-60">{n}</span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </div>

      {!list.length ? (
        <Empty
          title={queue === "revisar" ? "No hay emails por revisar" : `Nada en «${info.label}»`}
          hint={queue === "revisar" ? "La búsqueda de los lunes deja aquí los nuevos." : info.hint}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <p className="mb-3 text-sm text-muted-foreground">{info.hint}</p>
            <Card className="overflow-hidden">
            <ScrollArea className="h-56 lg:h-[70vh]">
            <ol className="grid gap-1 p-1.5">
              {list.map((c, i) => (
                <li key={c.id}>
                  <Button
                    asChild
                    variant="ghost"
                    className={cn(
                      "grid h-auto w-full grid-cols-[1.75rem_1fr] items-baseline justify-items-start gap-x-1 gap-y-0 rounded-2xl px-3 py-2.5 text-left font-normal",
                      c.id === current?.id && "bg-accent"
                    )}
                  >
                  <a
                    href={`#captacion/${queue}/${c.id}`}
                    aria-current={c.id === current?.id ? "true" : undefined}
                  >
                    <span className="text-xs tabular-nums text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                    <span className="w-full truncate font-medium">{c.empresa}</span>
                    <span />
                    <span className="w-full truncate text-xs text-muted-foreground">
                      {[c.tipo, c.ciudad].filter(Boolean).join(" · ")}
                      {!c.email ? " · sin email" : ""}
                    </span>
                  </a>
                  </Button>
                </li>
              ))}
            </ol>
            </ScrollArea>
            </Card>
          </aside>

          {current ? (
            <Desk
              key={`${current.id}-${queue}`}
              c={current}
              queue={queue}
              position={`${idx + 1} de ${list.length}`}
              onPrev={idx > 0 ? () => go(queue, list[idx - 1].id) : undefined}
              onNext={idx < list.length - 1 ? () => go(queue, list[idx + 1].id) : undefined}
              onSaved={replace}
              onDone={afterAction}
            />
          ) : null}
        </div>
      )}
    </>
  );
}

/** The small grey caption over each block, on shadcn's Label */
function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <UiLabel htmlFor={htmlFor} className="mb-2 block text-[0.6875rem] font-normal uppercase tracking-[0.08em] text-muted-foreground">
      {children}
    </UiLabel>
  );
}

function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s)]*)/gi);
  return (
    <>
      {parts.map((p, i) =>
        /^(https?:\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,}\/)/i.test(p) ? (
          <a key={i} href={p.startsWith("http") ? p : `https://${p}`} target="_blank" rel="noopener" className="break-all underline underline-offset-4 hover:text-foreground">
            {p.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}
            {p.length > 70 ? "…" : ""}
          </a>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  );
}

function profileUrl(perfil: string) {
  const p = perfil.trim();
  if (/^https?:\/\//.test(p)) return p;
  if (p.startsWith("@")) return `https://www.instagram.com/${p.slice(1)}`;
  return `https://${p}`;
}

function Desk({
  c,
  queue,
  position,
  onPrev,
  onNext,
  onSaved,
  onDone,
}: {
  c: Contacto;
  queue: Queue;
  position: string;
  onPrev?: () => void;
  onNext?: () => void;
  onSaved: (c: Contacto) => void;
  onDone: (c: Contacto) => void;
}) {
  const { toast } = useToast();
  const reminder = queue === "recordatorios";
  const initial = splitSubject(c);
  const [asunto, setAsunto] = React.useState(initial.asunto);
  const [cuerpo, setCuerpo] = React.useState(reminder ? c.recordatorio || "" : initial.cuerpo);
  const [busy, setBusy] = React.useState(false);
  const dirty = asunto !== initial.asunto || cuerpo !== (reminder ? c.recordatorio || "" : initial.cuerpo);
  useLeaveGuard(dirty);

  const subject = reminder ? `Re: ${asunto}` : asunto;
  /* the signature does not count */
  const words = wordCount(cuerpo.split(/\n\s*(?:Un saludo|Un abrazo|Best|Cheers),?\s*\n/i)[0]);
  const limit = reminder ? 60 : 120;

  const patch = async (body: Record<string, unknown>, title: string, done = true) => {
    setBusy(true);
    try {
      const { contacto } = await api<{ contacto: Contacto }>(`/api/panel/contactos/${c.id}`, { method: "PATCH", body });
      toast({ title });
      (done ? onDone : onSaved)(contacto);
    } catch (err: any) {
      toast({ title: "No se ha guardado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const textBody = () => (reminder ? { recordatorio: cuerpo } : { asunto, mensaje: cuerpo });
  const save = () => patch(textBody(), "Email guardado", false);
  const approve = () => patch({ ...textBody(), aprobado_en: true }, "Aprobado. Ya está en «Listos».");
  const unapprove = () => patch({ aprobado_en: null }, "Vuelve a «Por revisar»");
  const markSent = () =>
    patch(
      {
        ...textBody(),
        estado: "Contactado",
        enviado_en: true,
        proximo_seguimiento: addBusinessDays(todayIso(), 5),
        notas: [c.notas, `${todayIso()}: Primer email enviado (desde Captación).`].filter(Boolean).join("\n"),
      },
      "Marcado como enviado. Recordatorio en 5 días laborables."
    );
  const markReminderSent = () =>
    patch(
      {
        recordatorio: cuerpo,
        estado: "Recordatorio enviado",
        proximo_seguimiento: addBusinessDays(todayIso(), 7),
        notas: [c.notas, `${todayIso()}: Recordatorio enviado (desde Captación).`].filter(Boolean).join("\n"),
      },
      "Recordatorio marcado como enviado"
    );
  const discard = () => {
    if (!window.confirm(`¿Descartar ${c.empresa}? Pasa a «Descartado» en el CRM.`)) return;
    patch({ estado: "Descartado", proximo_seguimiento: null }, "Descartado");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reminder ? cuerpo : `${asunto}\n\n${cuerpo}`);
      toast({ title: "Copiado" });
    } catch {
      toast({ title: "No se pudo copiar", description: "Selecciónalo a mano.", variant: "destructive" });
    }
  };

  /* J / K move through the queue when you're not typing */
  React.useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" && onNext) onNext();
      if (e.key === "k" && onPrev) onPrev();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [onNext, onPrev]);

  const facts = [c.tipo, c.sector, c.ciudad].filter(Boolean) as string[];
  const ProfileIcon = AtSign;

  return (
    <>
      {/* Ficha + email */}
      <section className="grid content-start gap-5 lg:col-span-6">
        <Card className="grid gap-6 p-6 md:p-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="mb-3 text-sm tabular-nums text-muted-foreground">{position}</p>
              <h2 className="text-4xl font-bold leading-[0.9] tracking-display md:text-6xl">{c.empresa}</h2>
              {facts.length ? (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {facts.map((f) => (
                    <Badge key={f} variant="outline" className="px-3 py-1 font-normal text-muted-foreground">
                      {f}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
            <StatusBadge estado={c.estado} />
          </header>

          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <div>
              <Label>Para</Label>
              <p className="font-medium">{c.contacto || "Sin nombre publicado"}</p>
              {c.cargo ? <p className="text-sm text-muted-foreground">{c.cargo}</p> : null}
              {c.email ? (
                <p className="mt-1 break-all text-sm text-muted-foreground">{c.email}</p>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Sin email publicado</p>
              )}
            </div>
            <div className="text-sm">
              <Label>Enlaces</Label>
              <div className="grid gap-1">
              {c.web ? (
                <a href={c.web} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                  {c.web.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")} <ArrowUpRight className="size-3.5" />
                </a>
              ) : null}
              {c.perfil ? (
                <a href={profileUrl(c.perfil)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                  <ProfileIcon className="size-3.5" /> {c.perfil.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}
                </a>
              ) : null}
              {!c.web && !c.perfil ? <p className="text-muted-foreground">—</p> : null}
              </div>
            </div>
          </div>

          {c.analisis ? (
            <div>
              <Label>Cómo es la marca</Label>
              <p className="leading-relaxed">{c.analisis}</p>
            </div>
          ) : null}

          {c.por_que_encaja ? (
            <div>
              <Label>La novedad</Label>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <Linkify text={c.por_que_encaja} />
              </p>
            </div>
          ) : null}

          {c.proyecto ? (
            <div>
              <Label>Proyecto de Recreo que le encaja</Label>
              <a href={c.proyecto.startsWith("http") ? c.proyecto : `https://${c.proyecto}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 underline underline-offset-4">
                {c.proyecto.replace(/^https?:\/\/(www\.)?/, "")} <ArrowUpRight className="size-3.5" />
              </a>
            </div>
          ) : null}
        </Card>

        <Card className="grid gap-4 p-6 md:p-8">
          <div className="flex items-baseline justify-between gap-4">
            <Label htmlFor="desk-body">{reminder ? "Recordatorio" : "Email"}</Label>
            <p className={cn("text-xs tabular-nums", words > limit ? "text-destructive" : "text-muted-foreground")}>
              {words} / {limit} palabras
            </p>
          </div>
          {reminder ? (
            <Badge variant="outline" className="h-11 justify-start gap-1 px-4 text-sm font-normal text-muted-foreground">
              <span className="text-foreground">Re: {asunto || "(sin asunto)"}</span> · va dentro del hilo del primer email
            </Badge>
          ) : (
            <Input value={asunto} onChange={(e) => setAsunto(e.target.value)} placeholder="Asunto" aria-label="Asunto" className="h-11 font-medium" />
          )}
          <Textarea
            id="desk-body"
            value={cuerpo}
            onChange={(e) => setCuerpo(e.target.value)}
            aria-label={reminder ? "Texto del recordatorio" : "Texto del email"}
            placeholder={reminder ? "Aún no hay recordatorio. Escríbelo aquí o espera a la tarea diaria." : "Escribe el email…"}
            className="min-h-[22rem] text-[0.9375rem]"
          />
          {reminder && c.mensaje ? (
            <Collapsible className="rounded-2xl border text-sm text-muted-foreground">
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="group w-full justify-between rounded-2xl px-4 font-normal text-muted-foreground">
                  Primer email{c.enviado_en ? `, enviado el ${fmtDate(c.enviado_en)}` : ""}
                  <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <p className="whitespace-pre-line px-4 pb-4">{splitSubject(c).cuerpo}</p>
              </CollapsibleContent>
            </Collapsible>
          ) : null}
        </Card>
      </section>

      {/* Acciones */}
      <aside className="lg:col-span-3">
        <div className="grid gap-2 lg:sticky lg:top-20">
          {queue === "revisar" ? (
            <Button size="lg" onClick={approve} disabled={busy || !cuerpo.trim()}>
              <Check /> Aprobar
            </Button>
          ) : null}

          {(queue === "listos" || queue === "recordatorios") && c.email ? (
            <Button size="lg" asChild>
              <a href={gmailCompose(c.email, subject, cuerpo)} target="_blank" rel="noopener">
                <Mail /> Abrir en Gmail
              </a>
            </Button>
          ) : null}

          {queue === "listos" ? (
            <Button size="lg" variant="outline" onClick={markSent} disabled={busy}>
              <Send /> Marcar como enviado
            </Button>
          ) : null}

          {queue === "recordatorios" ? (
            <Button size="lg" variant="outline" onClick={markReminderSent} disabled={busy || !cuerpo.trim()}>
              <Send /> Marcar recordatorio enviado
            </Button>
          ) : null}

          {!c.email && c.perfil && (queue === "revisar" || queue === "listos") ? (
            <Button size="lg" variant="outline" asChild>
              <a href={profileUrl(c.perfil)} target="_blank" rel="noopener">
                <ProfileIcon /> Abrir perfil para escribir
              </a>
            </Button>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={save} disabled={busy || !dirty}>
              Guardar
            </Button>
            <Button variant="outline" onClick={copy} disabled={!cuerpo.trim()}>
              <Copy /> Copiar
            </Button>
          </div>

          {queue === "listos" ? (
            <Button variant="ghost" className="text-muted-foreground" onClick={unapprove} disabled={busy}>
              <Undo2 /> Volver a revisar
            </Button>
          ) : null}

          {queue !== "respuestas" ? (
            <Button variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={discard} disabled={busy}>
              <X /> Descartar
            </Button>
          ) : null}

          <div className="mt-4 grid grid-cols-2 gap-2 border-t pt-4">
            <Button variant="outline" onClick={onPrev} disabled={!onPrev} aria-label="Anterior (K)">
              <ArrowLeft /> Anterior
            </Button>
            <Button variant="outline" onClick={onNext} disabled={!onNext} aria-label="Siguiente (J)">
              Siguiente <ArrowRight />
            </Button>
          </div>

          <Button asChild variant="link" className="mt-1 text-muted-foreground hover:text-foreground">
            <a href={`#crm/${c.id}`}>Ver ficha completa en el CRM</a>
          </Button>
          {queue === "listos" ? (
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
              «Abrir en Gmail» abre un email nuevo ya escrito desde {"hello.recreo@gmail.com"}. Envíalo allí y vuelve para marcarlo como enviado.
            </p>
          ) : null}
        </div>
      </aside>
    </>
  );
}
