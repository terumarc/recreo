import * as React from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  ExternalLink,
  Film,
  GripVertical,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ChoiceSelect, Empty, Field, PageHeader } from "@/components/common";
import { useConfirm } from "@/components/confirm";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  IMAGE_EXT_RE,
  VIDEO_EXT_RE,
  cancelUpload,
  formatBytes,
  frameToBlob,
  isUploading,
  preparePhoto,
  probeVideo,
  sendFile,
  storage,
} from "@/lib/upload";
import { LoadingPage } from "@/pages/Crm";
// @ts-ignore — shared plain-JS helpers, also used by the public site and the API
import { embedPageUrl, splitEmbed, youtubePageUrl } from "../../data/youtube.js";
// @ts-ignore
import { vimeoPageUrl } from "../../data/vimeo.js";
// @ts-ignore
import { MAX_PIECES, normalizePieces } from "../../data/pieces.js";
// @ts-ignore
import { slugify } from "../../data/slug.js";

/* Trabajos (#trabajos[/<id>|/nuevo]): the works on the site — list, create,
   edit, order, upload films / covers / materials, save, delete. Same API as
   the old /cms (server/routes/admin.js): /api/admin/works, /me, /media/raw,
   /blob-upload and /seed. Cover, film and materials of a saved work are
   written as soon as they are uploaded (PATCH); the rest waits for Guardar. */

type Piece = {
  image?: string;
  video?: string;
  poster?: string;
  vimeo?: string;
  youtube?: string;
  aspect?: number;
  caption?: string;
};

export type Work = {
  id: string | number;
  name?: string;
  meta?: string;
  client?: string;
  year?: string;
  sort?: number;
  aspect?: number;
  url?: string;
  caption?: string;
  description?: string;
  credits?: string;
  services?: string;
  img?: string;
  video?: string;
  vimeo?: string;
  youtube?: string;
  images?: string[];
  pieces?: Piece[];
  channel?: string;
  source?: string;
  published?: boolean;
};

type Filter = "all" | "film" | "instagram";
type Target = { id: string | number | null; isNew: boolean };
type Bar = { ratio: number; label: string };
type Bars = { main?: Bar; piece?: Bar };

const enc = (id: string | number) => encodeURIComponent(String(id));
const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b);
const channelOf = (w: Partial<Work>) => w.channel || (w.source === "instagram" ? "instagram" : "film");
const thumbOf = (w: Partial<Work>) => w.img || w.images?.[0] || "";
const hasFilm = (w: Partial<Work>) => Boolean(w.video || w.vimeo || w.youtube);
const savedNote = (saved: boolean) => (saved ? "guardado y ya en la web." : "pulsa Guardar para publicarlo.");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const CHANNEL_LABEL: Record<string, string> = { film: "Film", instagram: "Instagram" };

/** A long run of material uploads is going (also between two files). */
let piecesBusy = false;

/* ---------------------------------------------------------------- page */

export function WorksPage({ openId }: { openId?: string }) {
  const { toast } = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [works, setWorks] = React.useState<Work[] | null>(null);
  const [error, setError] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("all");
  const [bars, setBars] = React.useState<Bars>({});

  const sel: Target | null = openId === "nuevo" ? { id: null, isNew: true } : openId ? { id: openId, isNew: false } : null;
  /* Which work the editor shows now — an upload started for another one is
     written straight to that one when it ends */
  const selRef = React.useRef<Target>({ id: null, isNew: false });
  selRef.current = sel || { id: null, isNew: false };
  const worksRef = React.useRef<Work[]>([]);
  worksRef.current = works || [];
  const dirtyRef = React.useRef(false);

  const reload = React.useCallback(async () => {
    const d = await api<{ works: Work[] }>("/api/admin/works");
    const list = Array.isArray(d.works) ? d.works : [];
    setWorks(list);
    return list;
  }, []);

  React.useEffect(() => {
    api<{ storage?: string; maxVideoMB?: number }>("/api/admin/me")
      .then((me) => {
        storage.mode = me?.storage === "blob" ? "blob" : "disk";
        storage.maxVideoMB = Number(me?.maxVideoMB) || 0;
      })
      .catch(() => {});
    reload().catch((err) => setError(err.message));
  }, [reload]);

  /* A long upload or unsaved edits are not lost to an accidental tab close,
     and a file dropped just outside the drop zone does not open in the tab */
  React.useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (!isUploading() && !piecesBusy && !dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const files = (e: DragEvent) => {
      if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    window.addEventListener("dragover", files);
    window.addEventListener("drop", files);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("dragover", files);
      window.removeEventListener("drop", files);
    };
  }, []);

  const go = React.useCallback(
    async (hash: string) => {
      if (
        dirtyRef.current &&
        !(await confirm({
          title: "¿Salir sin guardar?",
          description: "Los cambios de este trabajo que no has guardado se perderán.",
          action: "Salir sin guardar",
          destructive: true,
        }))
      ) {
        return;
      }
      dirtyRef.current = false;
      location.hash = hash;
    },
    [confirm]
  );

  const upsert = React.useCallback((work: Work) => {
    setWorks((list) => {
      const prev = list || [];
      const i = prev.findIndex((w) => sameId(w.id, work.id));
      if (i < 0) return [...prev, work];
      const next = prev.slice();
      next[i] = work;
      return next;
    });
  }, []);

  const reseed = async () => {
    const ok = await confirm({
      title: "¿Restablecer el catálogo?",
      description:
        "Todos los trabajos se sustituyen por el catálogo inicial. Lo que hayas cambiado aquí —textos, orden, materiales— se pierde, y no se puede deshacer.",
      action: "Restablecer",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api("/api/admin/seed?force=1", { method: "POST" });
      dirtyRef.current = false;
      await reload();
      location.hash = "trabajos";
      toast({ title: "Catálogo restablecido" });
    } catch (err: any) {
      toast({ title: "No se ha podido restablecer", description: err.message, variant: "destructive" });
    }
  };

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!works) return <LoadingPage title="Trabajos" />;

  const q = query.trim().toLowerCase();
  const shown = works.filter((w) => {
    if (filter !== "all" && channelOf(w) !== filter) return false;
    if (!q) return true;
    return [w.name, w.meta, w.client, w.id, w.caption].filter(Boolean).join(" ").toLowerCase().includes(q);
  });
  const drafts = works.filter((w) => w.published === false).length;
  const current = sel && !sel.isNew ? works.find((w) => sameId(w.id, sel.id)) : null;

  const ctx: EditorCtx = { selRef, worksRef, dirtyRef, reload, upsert, setBars, confirm, go, count: works.length };

  return (
    <>
      <div className={cn(sel && "hidden lg:block")}>
        <PageHeader
          title="Trabajos"
          meta={`${plural(works.length, "trabajo", "trabajos")} en el catálogo${drafts ? ` · ${plural(drafts, "borrador", "borradores")}` : ""}`}
          actions={
            <Button onClick={() => go("trabajos/nuevo")}>
              <Plus /> Nuevo trabajo
            </Button>
          }
        />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-8 2xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)] 2xl:gap-12">
        {/* ---- the collection ---- */}
        <aside
          aria-label="Lista de trabajos"
          className={cn(
            "flex-col rounded-3xl border bg-card p-3 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6rem)]",
            sel ? "hidden" : "flex"
          )}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar trabajos"
              aria-label="Buscar trabajos"
              className="pl-10"
            />
          </div>
          <div role="group" aria-label="Canal" className="mt-3 flex w-fit gap-0.5 rounded-full border bg-white/[0.035] p-1">
            {(["all", "film", "instagram"] as Filter[]).map((f) => (
              <Button
                key={f}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "h-7 text-muted-foreground",
                  filter === f && "bg-foreground text-background hover:bg-foreground hover:text-background"
                )}
              >
                {f === "all" ? "Todos" : CHANNEL_LABEL[f]}
              </Button>
            ))}
          </div>

          <ul className="-mx-1 mt-3 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
            {shown.map((w) => (
              <li key={String(w.id)}>
                <WorkItem work={w} active={!!current && sameId(current.id, w.id)} onClick={() => go(`trabajos/${enc(w.id)}`)} />
              </li>
            ))}
            {!shown.length ? <li className="px-2 py-8 text-center text-sm text-muted-foreground">Ningún trabajo coincide.</li> : null}
          </ul>

          <div className="mt-2 flex items-center justify-between gap-2 border-t px-1 pt-3">
            <p className="text-xs text-muted-foreground">
              {shown.length} de {works.length}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              title="Sustituye todos los trabajos por el catálogo inicial"
              onClick={reseed}
            >
              Restablecer catálogo…
            </Button>
          </div>
        </aside>

        {/* ---- the editor ---- */}
        <section aria-label="Editor" className={cn("min-w-0", !sel && "hidden lg:block")}>
          {sel ? (
            <Button variant="ghost" size="sm" className="-ml-2 mb-3 text-muted-foreground lg:hidden" onClick={() => go("trabajos")}>
              <ArrowLeft /> Trabajos
            </Button>
          ) : null}
          {sel?.isNew ? (
            <WorkEditor
              key="nuevo"
              isNew
              work={{ id: "", name: "", channel: "film", source: "local", published: true, sort: works.length, aspect: 16 / 9 }}
              ctx={ctx}
              bars={bars}
            />
          ) : current ? (
            <WorkEditor key={String(current.id)} work={current} ctx={ctx} bars={bars} />
          ) : sel ? (
            <Empty title="Este trabajo ya no existe" hint="Puede que se haya borrado o que haya cambiado su dirección.">
              <Button variant="outline" onClick={() => go("trabajos")}>
                <ArrowLeft /> Volver a la lista
              </Button>
            </Empty>
          ) : (
            <Empty title="Elige un trabajo" hint="Escoge uno de la lista para editarlo, o empieza uno nuevo.">
              <Button variant="outline" onClick={() => go("trabajos/nuevo")}>
                <Plus /> Nuevo trabajo
              </Button>
            </Empty>
          )}
        </section>
      </div>
      {confirmDialog}
    </>
  );
}

function WorkItem({ work, active, onClick }: { work: Work; active: boolean; onClick: () => void }) {
  const thumb = thumbOf(work);
  const live = work.published !== false;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        active && "bg-accent"
      )}
    >
      {thumb ? (
        <img src={thumb} alt="" loading="lazy" className="h-12 w-[76px] shrink-0 rounded-xl bg-muted object-cover" />
      ) : (
        <span className="grid h-12 w-[76px] shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">—</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{work.name || "Sin título"}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {CHANNEL_LABEL[channelOf(work)] || channelOf(work)} · {work.meta || "—"}
        </span>
        {channelOf(work) === "film" && !hasFilm(work) ? <span className="block text-xs text-destructive">Sin vídeo todavía</span> : null}
      </span>
      {live ? (
        <span title="En la web" aria-label="En la web" className="mr-2 size-2 shrink-0 rounded-full bg-success" />
      ) : (
        <Badge variant="outline" className="shrink-0 rounded-full font-normal text-muted-foreground">
          Borrador
        </Badge>
      )}
    </button>
  );
}

/* -------------------------------------------------------------- editor */

type EditorCtx = {
  selRef: React.MutableRefObject<Target>;
  worksRef: React.MutableRefObject<Work[]>;
  dirtyRef: React.MutableRefObject<boolean>;
  reload: () => Promise<Work[]>;
  upsert: (w: Work) => void;
  setBars: React.Dispatch<React.SetStateAction<Bars>>;
  confirm: ReturnType<typeof useConfirm>[0];
  go: (hash: string) => Promise<void>;
  count: number;
};

type Form = Record<
  "name" | "id" | "channel" | "source" | "meta" | "year" | "client" | "sort" | "aspect" | "url" | "caption" | "credits" | "services" | "img" | "video" | "embed" | "images",
  string
>;

function toForm(work: Work): Form {
  return {
    name: work.name || "",
    id: work.id == null ? "" : String(work.id),
    channel: channelOf(work),
    source: work.source === "instagram" || channelOf(work) === "instagram" ? "instagram" : "local",
    meta: work.meta || "",
    year: work.year || "",
    client: work.client || "",
    sort: work.sort == null ? "" : String(work.sort),
    aspect: work.aspect == null ? "" : String(work.aspect),
    url: work.url || "",
    caption: work.caption || work.description || "",
    credits: work.credits || "",
    services: work.services || "",
    img: work.img || "",
    video: work.video || "",
    embed: embedPageUrl(work) || "",
    images: Array.isArray(work.images) ? work.images.join(", ") : "",
  };
}

const SECTIONS = [
  { id: "titulo", label: "Título" },
  { id: "pelicula", label: "Película" },
  { id: "texto", label: "Texto" },
  { id: "materiales", label: "Materiales" },
  { id: "ajustes", label: "Ajustes" },
];

function WorkEditor({ work, isNew = false, ctx, bars }: { work: Work; isNew?: boolean; ctx: EditorCtx; bars: Bars }) {
  const { toast } = useToast();
  const [form, setForm] = React.useState<Form>(() => toForm(work));
  const [published, setPublished] = React.useState(work.published !== false);
  const [pieces, setPiecesState] = React.useState<Piece[]>(() => normalizePieces(work.pieces));
  const piecesRef = React.useRef(pieces);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [link, setLink] = React.useState("");
  const [isDrop, setIsDrop] = React.useState(false);
  const dropDepth = React.useRef(0);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const headRef = React.useRef<HTMLDivElement>(null);
  const rootRef = React.useRef<HTMLFormElement>(null);
  /* the latest form, for async work that outlives a render */
  const formRef = React.useRef(form);
  formRef.current = form;

  /* This editor always edits one work (it is remounted for another one) */
  const target = React.useMemo<Target>(() => ({ id: isNew ? null : work.id, isNew }), [isNew, work.id]);
  const isCurrent = () => ctx.selRef.current.isNew === target.isNew && (target.isNew || sameId(ctx.selRef.current.id, target.id));

  React.useEffect(() => {
    ctx.dirtyRef.current = dirty;
  }, [dirty, ctx.dirtyRef]);
  React.useEffect(() => () => void (ctx.dirtyRef.current = false), [ctx.dirtyRef]);

  /* The sections stop just under the sticky head, however tall it is */
  React.useEffect(() => {
    const head = headRef.current;
    if (!head || typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(() => rootRef.current?.style.setProperty("--head-h", `${Math.ceil(head.offsetHeight)}px`));
    ro.observe(head);
    return () => ro.disconnect();
  }, []);

  const set = (key: keyof Form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  };
  const setMedia = (patch: Partial<Form>, saved: boolean) => {
    setForm((f) => ({ ...f, ...patch }));
    if (!saved) setDirty(true);
  };
  const setPieces = (next: Piece[]) => {
    piecesRef.current = next;
    setPiecesState(next);
  };
  const ok = (title: string, description?: string) => toast({ title, description });
  const fail = (title: string, err?: any) =>
    toast({ title, description: err?.message || (typeof err === "string" ? err : undefined), variant: "destructive" });

  const readForm = () => {
    const images = form.images
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      id: form.id.trim() || undefined,
      name: form.name.trim(),
      channel: form.channel || "film",
      source: form.source || "local",
      meta: form.meta.trim() || undefined,
      year: form.year.trim() || undefined,
      client: form.client.trim() || undefined,
      sort: form.sort === "" ? undefined : Number(form.sort),
      aspect: form.aspect === "" ? undefined : Number(form.aspect),
      url: form.url.trim() || undefined,
      caption: form.caption.trim() || undefined,
      credits: form.credits.trim() || undefined,
      services: form.services.trim() || undefined,
      img: form.img.trim() || undefined,
      video: form.video.trim() || undefined,
      /* Always sent, even empty: an empty box means "streams from nowhere" */
      embed: form.embed.trim(),
      images: images.length ? images : undefined,
      /* Always sent: an empty list means the work has none */
      pieces: piecesRef.current,
      published,
    };
  };

  /* Writes only the media fields of a saved work, leaving any half-edited
     field alone. A new (unsaved) work waits for Guardar. → true when written */
  const persistMedia = async (patch: Partial<Work>, to: Target = target) => {
    if (to.isNew || to.id == null) return false;
    const d = await api<{ work: Work }>(`/api/admin/works/${enc(to.id)}`, { method: "PATCH", body: patch });
    ctx.upsert(d.work);
    return true;
  };

  /* ---- save / delete / duplicate ---- */

  const save = async () => {
    const payload = readForm();
    if (!payload.name) return fail("El nombre es obligatorio.");
    setBusy("Guardando…");
    try {
      if (isNew) {
        const d = await api<{ work: Work }>("/api/admin/works", { method: "POST", body: payload });
        await ctx.reload();
        ctx.dirtyRef.current = false;
        setDirty(false);
        location.hash = `trabajos/${enc(d.work.id)}`;
        ok("Trabajo creado", published ? "Ya está en la web." : "Guardado como borrador.");
      } else {
        await api(`/api/admin/works/${enc(work.id)}`, { method: "PUT", body: { ...payload, id: work.id } });
        const list = await ctx.reload();
        const fresh = list.find((w) => sameId(w.id, work.id));
        if (fresh) {
          setForm(toForm(fresh));
          setPublished(fresh.published !== false);
          setPieces(normalizePieces(fresh.pieces));
        }
        setDirty(false);
        ok("Guardado", published ? "Los cambios ya están en la web." : "Es un borrador: no se ve en la web.");
      }
    } catch (err: any) {
      const fields: string[] = Array.isArray(err?.data?.fields) ? err.data.fields : [];
      fail(
        "No se ha guardado",
        fields.includes("embed")
          ? "Eso no es un enlace de Vimeo o YouTube. Pega la dirección del vídeo o vacía la casilla."
          : fields.includes("pieces")
            ? "No se ha podido leer uno de los materiales. Quítalo y vuelve a añadirlo."
            : err
      );
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    if (isNew) return ctx.go("trabajos");
    const yes = await ctx.confirm({
      title: `¿Borrar «${form.name || work.id}»?`,
      description: "Desaparece de la web y del catálogo. No se puede deshacer.",
      action: "Borrar trabajo",
      destructive: true,
    });
    if (!yes) return;
    try {
      await api(`/api/admin/works/${enc(work.id)}`, { method: "DELETE" });
      await ctx.reload();
      ctx.dirtyRef.current = false;
      location.hash = "trabajos";
      ok("Trabajo borrado");
    } catch (err) {
      fail("No se ha borrado", err);
    }
  };

  const duplicate = async () => {
    const base = readForm();
    const copy = { ...base, id: undefined, name: `${base.name || "Sin título"} (copia)`, published: false, sort: ctx.count };
    try {
      const d = await api<{ work: Work }>("/api/admin/works", { method: "POST", body: copy });
      await ctx.reload();
      ctx.dirtyRef.current = false;
      location.hash = `trabajos/${enc(d.work.id)}`;
      ok("Trabajo duplicado", "La copia es un borrador.");
    } catch (err) {
      fail("No se ha duplicado", err);
    }
  };

  /* ---- cover and main film ---- */

  const setBar = (which: keyof Bars, bar?: Bar) => ctx.setBars((b) => ({ ...b, [which]: bar }));
  const barProgress = (which: keyof Bars, prefix: string) => (loaded: number, total: number) => {
    const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
    setBar(which, {
      ratio,
      label: total ? `${prefix} ${Math.round(ratio * 100)} % · ${formatBytes(loaded)} de ${formatBytes(total)}` : prefix,
    });
  };

  const uploadCover = async (file: File) => {
    if (!IMAGE_EXT_RE.test(file.name)) return fail("La portada tiene que ser una imagen (JPG, PNG, WebP o AVIF).");
    setBusy("Subiendo portada…");
    try {
      const data = await sendFile(file, file.name);
      if (isCurrent()) setMedia({ img: data.url }, true);
      const saved = await persistMedia({ img: data.url });
      if (!saved && isCurrent()) setDirty(true);
      ok("Portada subida", savedNote(saved));
    } catch (err) {
      if (isCurrent()) setDirty(true);
      fail("No se ha subido la portada", err);
    } finally {
      setBusy("");
    }
  };

  const uploadVideo = async (file: File) => {
    if (!VIDEO_EXT_RE.test(file.name)) {
      return fail("Ese formato no se ve en todos los navegadores", "Exporta el vídeo en MP4 (H.264) o WebM y vuelve a subirlo.");
    }
    if (isUploading() || piecesBusy) return fail("Ya hay otra subida en marcha.");

    const onProgress = barProgress("main", "Subiendo…");
    onProgress(0, file.size);
    let data: { url: string };
    try {
      data = await sendFile(file, file.name, { onProgress });
    } catch (err: any) {
      setBar("main");
      if (!err.cancelled) fail("No se ha subido el vídeo", err);
      return;
    }
    setBar("main", { ratio: 1, label: "Leyendo el vídeo…" });

    const patch: Partial<Work> = { video: data.url };
    let coverNote = "";
    /* The tile takes the video's real shape, and a cover if it has none */
    try {
      const probe = await probeVideo(data.url, { seekTo: (d) => Math.min(1.5, d * 0.25) });
      if (probe.videoWidth && probe.videoHeight) patch.aspect = Number((probe.videoWidth / probe.videoHeight).toFixed(4));
      const hasCover = isCurrent() ? Boolean(formRef.current.img.trim()) : true;
      if (!hasCover) {
        const cover = await sendFile(await frameToBlob(probe), "cover.jpg");
        patch.img = cover.url;
        coverNote = " Se ha sacado una portada del vídeo.";
      }
    } catch (err: any) {
      coverNote = ` (${err?.message || "no se ha podido leer el vídeo"}: comprueba que se reproduce.)`;
    }
    setBar("main");

    if (!isCurrent()) {
      /* The editor moved on: write straight to the work it was started for */
      if (target.isNew || target.id == null) return;
      try {
        const res = await api<{ work: Work }>(`/api/admin/works/${enc(target.id)}`, { method: "PATCH", body: patch });
        ctx.upsert(res.work);
        ok(`Vídeo de «${res.work.name}» subido y guardado`);
      } catch (err) {
        fail("El vídeo se ha subido pero no se ha guardado", err);
      }
      return;
    }

    try {
      const saved = await persistMedia(patch);
      setMedia(
        {
          video: patch.video,
          ...(patch.img ? { img: patch.img } : {}),
          ...(patch.aspect ? { aspect: String(patch.aspect) } : {}),
        },
        saved
      );
      ok("Vídeo subido", `${savedNote(saved)}${coverNote}`);
    } catch (err) {
      setMedia({ video: patch.video }, false);
      fail("El vídeo se ha subido pero no se ha guardado: pulsa Guardar", err);
    }
  };

  const frameAsCover = async () => {
    const video = videoRef.current;
    if (!video) return;
    setBusy("Capturando fotograma…");
    try {
      if (video.readyState < 2) {
        await new Promise((resolve, reject) => {
          video.addEventListener("loadeddata", resolve, { once: true });
          video.addEventListener("error", () => reject(new Error("No se ha podido cargar el vídeo")), { once: true });
          video.load();
        });
      }
      const cover = await sendFile(await frameToBlob(video), "cover.jpg");
      setMedia({ img: cover.url }, true);
      const saved = await persistMedia({ img: cover.url });
      if (!saved) setDirty(true);
      ok("Portada sacada del vídeo", savedNote(saved));
    } catch (err) {
      fail("No se ha podido capturar el fotograma", err);
    } finally {
      setBusy("");
    }
  };

  const removeVideo = async () => {
    if (!form.video) return;
    const yes = await ctx.confirm({
      title: "¿Quitar el vídeo de este trabajo?",
      description: "La portada se queda.",
      action: "Quitar vídeo",
      destructive: true,
    });
    if (!yes) return;
    try {
      /* An empty string clears the field server-side */
      const saved = await persistMedia({ video: "" });
      setMedia({ video: "" }, saved);
      ok("Vídeo quitado", savedNote(saved));
    } catch (err) {
      fail("No se ha podido quitar el vídeo", err);
    }
  };

  /* ---- materials ---- */

  const savePieces = async (next: Piece[], what: string) => {
    setPieces(next);
    try {
      const saved = await persistMedia({ pieces: next });
      if (!saved) setDirty(true);
      ok(what, savedNote(saved));
    } catch (err) {
      setDirty(true);
      fail("No se ha guardado: pulsa Guardar", err);
    }
  };

  const movePiece = (from: number, to: number) => {
    const list = piecesRef.current;
    if (to < 0 || to >= list.length || to === from) return;
    const next = list.slice();
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    savePieces(next, "Orden cambiado");
  };

  const removePiece = async (index: number) => {
    const { kind } = pieceLabel(piecesRef.current[index]);
    const yes = await ctx.confirm({
      title: `¿Quitar este ${kind === "Foto" ? "material" : kind.toLowerCase()} del trabajo?`,
      action: "Quitar",
      destructive: true,
    });
    if (!yes) return;
    savePieces(
      piecesRef.current.filter((_, i) => i !== index),
      `${kind} quitado`
    );
  };

  const captionPiece = (index: number, value: string) => {
    const caption = value.trim();
    if ((piecesRef.current[index]?.caption || "") === caption) return;
    savePieces(
      piecesRef.current.map((p, i) => {
        if (i !== index) return p;
        const next = { ...p };
        if (caption) next.caption = caption;
        else delete next.caption;
        return next;
      }),
      "Pie cambiado"
    );
  };

  /* Adds materials to the work the upload was started for — this one, or,
     when the editor has moved on meanwhile, straight to that work */
  const addPieces = async (added: Piece[], what: string) => {
    if (!added.length) return;
    if (isCurrent()) return savePieces([...piecesRef.current, ...added].slice(0, MAX_PIECES), what);
    if (target.isNew || target.id == null) return;
    try {
      const stored = ctx.worksRef.current.find((w) => sameId(w.id, target.id));
      const next = [...normalizePieces(stored?.pieces), ...added].slice(0, MAX_PIECES);
      const res = await api<{ work: Work }>(`/api/admin/works/${enc(target.id)}`, { method: "PATCH", body: { pieces: next } });
      ctx.upsert(res.work);
      ok(`${what} en «${res.work.name}»`, "Guardado.");
    } catch (err) {
      fail("Se ha subido pero no se ha guardado", err);
    }
  };

  const roomFor = (count = 1) => {
    if (piecesRef.current.length + count <= MAX_PIECES) return true;
    fail(`Un trabajo puede tener hasta ${MAX_PIECES} vídeos y fotos extra.`);
    return false;
  };

  /* Several at once — photos, GIFs and videos mixed — added in the order
     given. What was uploaded before an error or a cancel is kept. */
  const uploadPieces = async (files: File[]) => {
    const isVideo = (f: File) => VIDEO_EXT_RE.test(f.name);
    const usable = files.filter((f) => IMAGE_EXT_RE.test(f.name) || isVideo(f));
    const skipped = files.length - usable.length;
    if (!usable.length) {
      return fail("Nada que añadir", "Las imágenes tienen que ser JPG, PNG, WebP, AVIF o GIF, y los vídeos MP4 (H.264) o WebM.");
    }
    if (!roomFor(usable.length)) return;
    if (isUploading() || piecesBusy) return fail("Ya hay otra subida en marcha.");

    const added: Piece[] = [];
    let stopped = "";
    piecesBusy = true;
    for (let i = 0; i < usable.length; i += 1) {
      const file = usable[i];
      const onProgress = barProgress("piece", `${i + 1} de ${usable.length} · ${file.name} ·`);
      onProgress(0, 0);
      try {
        if (isVideo(file)) {
          const data = await sendFile(file, file.name, { onProgress });
          const piece: Piece = { video: data.url };
          /* Its shape, and a still to show before it plays */
          try {
            const probe = await probeVideo(data.url, { seekTo: (d) => Math.min(1.5, d * 0.25) });
            if (probe.videoWidth && probe.videoHeight) piece.aspect = Number((probe.videoWidth / probe.videoHeight).toFixed(4));
            piece.poster = (await sendFile(await frameToBlob(probe), "piece-cover.jpg")).url;
          } catch {
            /* It still plays: it just has no still of its own */
          }
          added.push(piece);
        } else {
          const { blob, name, aspect } = await preparePhoto(file);
          const data = await sendFile(blob, name, { onProgress });
          added.push(aspect ? { image: data.url, aspect } : { image: data.url });
        }
      } catch (err: any) {
        stopped = err.cancelled ? "cancelada" : err.message || "la subida ha fallado";
        break;
      }
    }
    setBar("piece");
    piecesBusy = false;

    const videos = added.filter((p) => p.video).length;
    const parts: string[] = [];
    if (added.length - videos) parts.push(plural(added.length - videos, "imagen", "imágenes"));
    if (videos) parts.push(plural(videos, "vídeo", "vídeos"));
    const notes: string[] = [];
    if (skipped) notes.push(`${plural(skipped, "archivo saltado", "archivos saltados")} (no es imagen ni MP4 / WebM)`);
    if (stopped) notes.push(`parada en el archivo ${added.length + 1}: ${stopped}`);
    const note = notes.length ? ` (${notes.join("; ")})` : "";

    if (!added.length) {
      if (stopped === "cancelada") return ok(`No se ha añadido nada${note}.`);
      return fail(`No se ha añadido nada${note}.`);
    }
    await addPieces(added, `${parts.join(" y ")} añadid${added.length === 1 ? "o" : "os"}${note}`);
  };

  const addLink = async () => {
    const value = link.trim();
    if (!value) return;
    const { vimeo, youtube } = splitEmbed(value);
    if (!vimeo && !youtube) return fail("Eso no es un enlace de Vimeo o YouTube", "Pega la dirección del vídeo.");
    if (!roomFor()) return;
    setLink("");
    await addPieces([youtube ? { youtube } : { vimeo }], `Vídeo de ${youtube ? "YouTube" : "Vimeo"} añadido`);
  };

  /* Files dropped anywhere on the Materials block are uploaded too */
  const carriesFiles = (e: React.DragEvent) => [...(e.dataTransfer?.types || [])].includes("Files");
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      dropDepth.current += 1;
      setIsDrop(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      dropDepth.current = Math.max(0, dropDepth.current - 1);
      if (!dropDepth.current) setIsDrop(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      dropDepth.current = 0;
      setIsDrop(false);
      const files = [...(e.dataTransfer.files || [])];
      if (files.length) uploadPieces(files);
    },
  };

  const viewHref = !isNew && work.id !== "" ? `/work/${slugify(String(work.id))}` : "";
  const sectionStyle = { scrollMarginTop: "calc(var(--head-h, 8rem) + 5rem)" } as React.CSSProperties;
  const goTo = (id: string) => document.getElementById(`trabajo-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <form
      ref={rootRef}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {/* ---- head: stays on screen while the form scrolls ---- */}
      <div ref={headRef} className="sticky top-16 z-10 -mx-[var(--gutter)] bg-background/90 px-[var(--gutter)] pb-3 pt-2 backdrop-blur lg:mx-0 lg:px-0">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="mb-1 hidden text-sm text-muted-foreground md:block">{isNew ? "Nuevo trabajo" : `/work/${slugify(String(work.id))}`}</p>
            <h2 className="truncate text-3xl font-bold leading-[0.95] tracking-display md:text-5xl">{form.name || (isNew ? "Nuevo trabajo" : "Sin título")}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-9 cursor-pointer items-center gap-2.5 rounded-full border px-3 text-sm">
              <Switch
                checked={published}
                onCheckedChange={(v) => {
                  setPublished(v);
                  setDirty(true);
                }}
                aria-label="Publicado en la web"
              />
              <span className={published ? "" : "text-muted-foreground"}>{published ? "En la web" : "Borrador"}</span>
            </label>
            {viewHref ? (
              <Button asChild variant="ghost" className="text-muted-foreground">
                <a href={viewHref} target="_blank" rel="noopener">
                  Ver <ExternalLink className="size-3.5" />
                </a>
              </Button>
            ) : null}
            <Button type="submit" disabled={!!busy && busy === "Guardando…"}>
              {busy === "Guardando…" ? <Loader2 className="animate-spin" /> : null}
              {isNew ? "Crear trabajo" : dirty ? "Guardar" : "Guardado"}
            </Button>
          </div>
        </div>
        <nav aria-label="Partes del trabajo" className="mt-3 flex items-center gap-1 overflow-x-auto">
          {SECTIONS.map((s) => (
            <Button key={s.id} type="button" variant="ghost" size="sm" className="shrink-0 border text-muted-foreground" onClick={() => goTo(s.id)}>
              {s.label}
              {s.id === "materiales" && pieces.length ? <span className="text-foreground">{pieces.length}</span> : null}
            </Button>
          ))}
          {busy ? (
            <p aria-live="polite" className="ml-2 flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {busy}
            </p>
          ) : dirty ? (
            <p className="ml-2 shrink-0 text-xs text-muted-foreground">Cambios sin guardar</p>
          ) : null}
        </nav>
      </div>

      {/* ---- Título ---- */}
      <Block id="titulo" title="Título" note="El nombre sobre la película y la línea que lo acompaña." style={sectionStyle}>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <Field label="Nombre" htmlFor="w-name">
            <Input id="w-name" required value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus={isNew} />
          </Field>
          <Field label="Línea de créditos" htmlFor="w-meta">
            <Input id="w-meta" value={form.meta} placeholder="Dirección · Campaña" onChange={(e) => set("meta", e.target.value)} />
          </Field>
          <Field label="Cliente" htmlFor="w-client">
            <Input id="w-client" value={form.client} onChange={(e) => set("client", e.target.value)} />
          </Field>
          <Field label="Año" htmlFor="w-year">
            <Input id="w-year" value={form.year} inputMode="numeric" onChange={(e) => set("year", e.target.value)} />
          </Field>
        </div>
      </Block>

      {/* ---- Película ---- */}
      <Block id="pelicula" title="Película" note="La portada de la retícula y la película que se reproduce al abrir el trabajo." style={sectionStyle}>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="grid content-start gap-3">
            <p className="text-sm text-muted-foreground">Portada</p>
            <Preview url={form.img || thumbOf(work)} kind="image" empty="Sin portada" />
            <div className="flex flex-wrap gap-2">
              <FileButton accept="image/*" onFiles={(f) => uploadCover(f[0])}>
                <ImagePlus /> Subir portada
              </FileButton>
              <Button type="button" variant="outline" disabled={!form.video.trim()} onClick={frameAsCover}>
                <Film /> Usar fotograma
              </Button>
            </div>
            <Hint>«Usar fotograma» toma el fotograma que se ve ahora en el vídeo de la derecha.</Hint>
          </div>

          <div className="grid content-start gap-3">
            <p className="text-sm text-muted-foreground">Película principal</p>
            <Preview
              url={form.video}
              kind="video"
              empty={form.embed.trim() ? "Se reproduce desde el enlace de abajo" : "Sin vídeo"}
              videoRef={videoRef}
            />
            <div className="flex flex-wrap gap-2">
              <FileButton accept="video/mp4,video/webm,.mp4,.webm" onFiles={(f) => uploadVideo(f[0])}>
                <Upload /> Subir vídeo
              </FileButton>
              <Button type="button" variant="outline" disabled={!form.video.trim()} onClick={removeVideo}>
                <X /> Quitar vídeo
              </Button>
            </div>
            <UploadBar bar={bars.main} />
            <Field
              label="…o reprodúcela desde Vimeo o YouTube"
              htmlFor="w-embed"
              hint="Pega el enlace y pulsa Guardar: la película se reproduce desde allí, sin subir nada. El vídeo tiene que permitir insertarse en otras webs. Si hay un archivo subido, se usa ese. Para archivos, MP4 (H.264) o WebM."
            >
              <Input
                id="w-embed"
                value={form.embed}
                inputMode="url"
                autoComplete="off"
                placeholder="https://vimeo.com/123456789 · https://youtu.be/…"
                onChange={(e) => set("embed", e.target.value)}
              />
            </Field>
          </div>
        </div>
      </Block>

      {/* ---- Texto ---- */}
      <Block id="texto" title="Texto" note="Se muestra bajo la película. Deja vacío lo que no necesites." style={sectionStyle}>
        <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
          <Field label="Descripción" htmlFor="w-caption">
            <Textarea id="w-caption" rows={6} value={form.caption} onChange={(e) => set("caption", e.target.value)} />
          </Field>
          <Field label="Créditos — uno por línea, «Rol: Nombre»" htmlFor="w-credits">
            <Textarea
              id="w-credits"
              rows={6}
              value={form.credits}
              placeholder="Dirección: Nombre Apellido"
              onChange={(e) => set("credits", e.target.value)}
            />
          </Field>
          <Field label="Servicios — uno por línea (opcional)" htmlFor="w-services">
            <Textarea
              id="w-services"
              rows={4}
              value={form.services}
              placeholder={"Dirección\nProducción\nPostproducción"}
              onChange={(e) => set("services", e.target.value)}
            />
          </Field>
          <Field label="Enlace al proyecto en otro sitio (opcional)" htmlFor="w-url" wide>
            <Input id="w-url" value={form.url} placeholder="https://…" inputMode="url" onChange={(e) => set("url", e.target.value)} />
          </Field>
        </div>
      </Block>

      {/* ---- Materiales ---- */}
      <Block
        id="materiales"
        title="Materiales"
        count={pieces.length || undefined}
        note="Todo lo demás que entregó el proyecto —más vídeos, fotos, GIFs—. Se muestran bajo la película principal, en este orden: en mosaico en ordenador, uno bajo otro en el móvil."
        style={sectionStyle}
        {...dropProps}
      >
        <div
          className={cn(
            "grid justify-items-center gap-4 rounded-3xl border border-dashed p-6 text-center transition-colors md:p-8",
            isDrop && "border-foreground bg-accent"
          )}
        >
          <p className="text-sm text-muted-foreground">Suelta aquí fotos, GIFs y vídeos, varios a la vez</p>
          <FileButton variant="default" multiple accept="image/*,video/mp4,video/webm,.mp4,.webm" onFiles={uploadPieces}>
            <Upload /> Elegir archivos
          </FileButton>
          <div className="flex w-full max-w-md gap-2">
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                /* Enter adds the link; it must not save the whole form */
                if (e.key !== "Enter") return;
                e.preventDefault();
                addLink();
              }}
              placeholder="…o pega un enlace de Vimeo / YouTube"
              inputMode="url"
              autoComplete="off"
              aria-label="Enlace de Vimeo o YouTube de otro vídeo"
            />
            <Button type="button" variant="outline" onClick={addLink}>
              Añadir
            </Button>
          </div>
        </div>
        <UploadBar bar={bars.piece} />
        <PieceList
          pieces={pieces}
          cover={form.img}
          onMove={movePiece}
          onRemove={removePiece}
          onCaption={captionPiece}
        />
        <Hint>
          Arrastra una fila por su asa, o usa las flechas, para cambiar el orden. Imágenes: JPG, PNG, WebP, AVIF, GIF (los JPG grandes se aligeran al
          subir). Vídeos: MP4 (H.264) o WebM — o, mejor, un enlace de Vimeo / YouTube: los archivos ocupan espacio en el servidor.
        </Hint>
      </Block>

      {/* ---- Ajustes ---- */}
      <Block id="ajustes" title="Ajustes" note="Casi nunca hacen falta. La web pone sola la mayoría." style={sectionStyle}>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Posición en la retícula" htmlFor="w-sort">
            <Input id="w-sort" type="number" value={form.sort} onChange={(e) => set("sort", e.target.value)} />
          </Field>
          <Field label="Formato (ancho ÷ alto)" htmlFor="w-aspect">
            <Input id="w-aspect" type="number" step="any" placeholder="1.777…" value={form.aspect} onChange={(e) => set("aspect", e.target.value)} />
          </Field>
          <Field label="Canal" htmlFor="w-channel">
            <ChoiceSelect
              id="w-channel"
              value={form.channel}
              options={[
                { value: "film", label: "Film" },
                { value: "instagram", label: "Instagram" },
              ]}
              onChange={(v) => {
                const ch = v || "film";
                setForm((f) => ({ ...f, channel: ch, source: ch === "instagram" ? "instagram" : "local" }));
                setDirty(true);
              }}
            />
          </Field>
          <Field label="Origen" htmlFor="w-source">
            <ChoiceSelect
              id="w-source"
              value={form.source}
              options={[
                { value: "local", label: "Archivo propio" },
                { value: "instagram", label: "Instagram" },
              ]}
              onChange={(v) => set("source", v || "local")}
            />
          </Field>
        </div>

        <Collapsible className="mt-6 rounded-3xl border">
          <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-3xl px-5 py-4 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
            Direcciones y archivos
            <span className="text-muted-foreground transition-transform group-data-[state=open]:rotate-45">
              <Plus className="size-4" />
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
            <Field label="Dirección del trabajo (ID)" htmlFor="w-id" wide hint={isNew ? "Déjalo vacío: se crea a partir del nombre." : "No se puede cambiar una vez creado."}>
              <Input id="w-id" value={form.id} readOnly={!isNew} className={cn(!isNew && "text-muted-foreground")} onChange={(e) => set("id", e.target.value)} />
            </Field>
            <Field label="Archivo de portada" htmlFor="w-img">
              <Input id="w-img" value={form.img} onChange={(e) => set("img", e.target.value)} />
            </Field>
            <Field label="Archivo de vídeo" htmlFor="w-video">
              <Input id="w-video" value={form.video} onChange={(e) => set("video", e.target.value)} />
            </Field>
            <Field label="Pase de imágenes de la retícula — direcciones separadas por comas" htmlFor="w-images" wide>
              <Textarea
                id="w-images"
                rows={3}
                value={form.images}
                placeholder="/instagram/…/01.jpg, …"
                onChange={(e) => set("images", e.target.value)}
              />
            </Field>
          </CollapsibleContent>
        </Collapsible>

        <div className="mt-8 flex flex-wrap justify-end gap-2">
          {!isNew ? (
            <Button type="button" variant="outline" onClick={duplicate}>
              <Copy /> Duplicar trabajo
            </Button>
          ) : null}
          <Button type="button" variant="outline" className="border-destructive/60 text-destructive hover:bg-destructive hover:text-destructive-foreground" onClick={remove}>
            <Trash2 /> {isNew ? "Descartar" : "Borrar trabajo"}
          </Button>
        </div>
      </Block>
    </form>
  );
}

/* ------------------------------------------------------------ pieces */

function pieceLabel(piece: Piece): { kind: string; href: string; text: string } {
  if (piece.image) {
    return { kind: /\.gif(\?|$)/i.test(piece.image) ? "GIF" : "Foto", href: piece.image, text: piece.image.split("/").pop() || "" };
  }
  if (piece.video) return { kind: "Vídeo", href: piece.video, text: piece.video.split("/").pop() || "" };
  if (piece.youtube) return { kind: "YouTube", href: youtubePageUrl(piece.youtube), text: piece.youtube };
  return { kind: "Vimeo", href: vimeoPageUrl(piece.vimeo), text: piece.vimeo || "" };
}

function PieceList({
  pieces,
  cover,
  onMove,
  onRemove,
  onCaption,
}: {
  pieces: Piece[];
  cover: string;
  onMove: (from: number, to: number) => void;
  onRemove: (i: number) => void;
  onCaption: (i: number, value: string) => void;
}) {
  const listRef = React.useRef<HTMLOListElement>(null);
  const dragFrom = React.useRef<number | null>(null);
  const [mark, setMark] = React.useState<{ index: number; side: "before" | "after" } | null>(null);

  /* Where a dragged row would land: the gap it is over, 0…n */
  const gapAt = (clientY: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-piece-index]") || [])];
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) return { gap: Number(row.dataset.pieceIndex), index: Number(row.dataset.pieceIndex), side: "before" as const };
    }
    return { gap: rows.length, index: rows.length - 1, side: "after" as const };
  };

  if (!pieces.length) return null;

  return (
    <ol
      ref={listRef}
      className="mt-4 grid gap-2"
      onDragOver={(e) => {
        if (dragFrom.current == null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const { index, side } = gapAt(e.clientY);
        setMark((m) => (m?.index === index && m.side === side ? m : { index, side }));
      }}
      onDrop={(e) => {
        if (dragFrom.current == null) return;
        e.preventDefault();
        const from = dragFrom.current;
        const { gap } = gapAt(e.clientY);
        dragFrom.current = null;
        setMark(null);
        /* Taking the row out shifts the gaps after it by one */
        onMove(from, gap > from ? gap - 1 : gap);
      }}
    >
      {/* The main film first, so the order reads whole (it is set above) */}
      <li className="flex items-center gap-3 rounded-2xl border border-dashed p-2 pl-10 text-sm text-muted-foreground">
        <span className="grid h-12 w-[76px] shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-xs">
          {cover ? <img src={cover} alt="" loading="lazy" className="size-full object-cover" /> : "Principal"}
        </span>
        Película principal — siempre la primera. Se elige arriba, en Película.
      </li>
      {pieces.map((piece, index) => {
        const { kind, href, text } = pieceLabel(piece);
        const thumb = piece.image || piece.poster || "";
        const url = piece.image || piece.video || piece.vimeo || piece.youtube;
        return (
          <li
            key={`${url}-${index}`}
            data-piece-index={index}
            onDragStart={(e) => {
              dragFrom.current = index;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(index));
              (e.currentTarget as HTMLElement).classList.add("opacity-40");
            }}
            onDragEnd={(e) => {
              const el = e.currentTarget as HTMLElement;
              el.draggable = false;
              el.classList.remove("opacity-40");
              dragFrom.current = null;
              setMark(null);
            }}
            className={cn(
              "relative flex items-center gap-3 rounded-2xl border bg-card p-2",
              mark?.index === index && (mark.side === "before" ? "before:absolute before:-top-1.5 before:inset-x-2 before:h-0.5 before:rounded-full before:bg-ring" : "after:absolute after:-bottom-1.5 after:inset-x-2 after:h-0.5 after:rounded-full after:bg-ring")
            )}
          >
            {/* Dragged by its handle only: the row stays a normal place to type */}
            <span
              title="Arrastra para cambiar el orden"
              aria-hidden="true"
              className="grid w-6 shrink-0 cursor-grab place-items-center self-stretch text-muted-foreground active:cursor-grabbing"
              onPointerDown={(e) => ((e.currentTarget.parentElement as HTMLElement).draggable = true)}
              onPointerUp={(e) => ((e.currentTarget.parentElement as HTMLElement).draggable = false)}
            >
              <GripVertical className="size-4" />
            </span>
            <span className="grid h-12 w-[76px] shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-xs text-muted-foreground">
              {thumb ? (
                <img src={thumb} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
              ) : piece.video ? (
                <video src={`${piece.video}#t=0.5`} muted playsInline preload="metadata" className="size-full object-cover" />
              ) : (
                kind
              )}
            </span>
            <span className="grid min-w-0 flex-1 gap-1.5">
              <span className="truncate text-xs text-muted-foreground">
                {index + 1}. {kind} ·{" "}
                <a href={href} target="_blank" rel="noopener" draggable={false} className="text-foreground underline-offset-4 hover:underline">
                  {text}
                </a>
              </span>
              <Input
                defaultValue={piece.caption || ""}
                placeholder="Pie (opcional)"
                maxLength={300}
                aria-label={`Pie del material ${index + 1}`}
                className="h-8"
                onBlur={(e) => onCaption(index, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            </span>
            <span className="flex shrink-0 flex-col gap-1 sm:flex-row">
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Subir" disabled={index === 0} onClick={() => onMove(index, index - 1)}>
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label="Bajar"
                disabled={index === pieces.length - 1}
                onClick={() => onMove(index, index + 1)}
              >
                <ArrowDown />
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive" aria-label="Quitar" onClick={() => onRemove(index)}>
                <X />
              </Button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------ pieces of UI */

function Block({
  id,
  title,
  note,
  count,
  children,
  ...rest
}: { id: string; title: string; note?: string; count?: number; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section id={`trabajo-${id}`} className="border-t py-8 first-of-type:border-t-0 md:py-10" {...rest}>
      <header className="mb-5 grid gap-1 md:mb-6">
        <h3 className="text-2xl font-bold tracking-tight md:text-3xl">
          {title} {count ? <span className="text-muted-foreground">{count}</span> : null}
        </h3>
        {note ? <p className="max-w-prose text-sm text-muted-foreground">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-xs leading-relaxed text-muted-foreground/80">{children}</p>;
}

function Preview({
  url,
  kind,
  empty,
  videoRef,
}: {
  url: string;
  kind: "image" | "video";
  empty: string;
  videoRef?: React.Ref<HTMLVideoElement>;
}) {
  const isVideo = kind === "video" || /\.(mp4|webm)(\?|$)/i.test(url);
  return (
    <div className="grid aspect-video place-items-center overflow-hidden rounded-3xl border bg-white/[0.02]">
      {!url ? (
        <span className="text-sm text-muted-foreground">{empty}</span>
      ) : isVideo ? (
        <video key={url} ref={videoRef} src={url} muted playsInline controls preload="metadata" className="size-full bg-black object-contain" />
      ) : (
        <img src={url} alt="" className="size-full object-cover" />
      )}
    </div>
  );
}

function FileButton({
  accept,
  multiple,
  onFiles,
  variant = "outline",
  children,
}: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  variant?: "outline" | "default";
  children: React.ReactNode;
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <Button type="button" variant={variant} onClick={() => ref.current?.click()}>
        {children}
      </Button>
    </>
  );
}

function UploadBar({ bar }: { bar?: Bar }) {
  if (!bar) return null;
  return (
    <div className="mt-3 grid gap-2 rounded-3xl border p-4" aria-live="polite">
      <Progress value={bar.ratio * 100} className="h-1" />
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-xs text-muted-foreground">{bar.label}</span>
        <Button type="button" variant="outline" size="sm" onClick={cancelUpload}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
