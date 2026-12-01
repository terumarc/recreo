import * as React from "react";
import { ImageUp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Field, FormGrid, PageHeader, Section, useLeaveGuard } from "@/components/common";
import { LoadingPage } from "@/pages/Crm";
import { api, getToken } from "@/lib/api";
// @ts-ignore — shared plain-JS registry, also read by the public site and the API
import { SITE_TEXT_GROUPS } from "../../data/site-texts.js";

/* Textos: the general copy of the public site. Each piece shows its current
   value (index.html's unless changed); saving keeps the ones that differ. */

type Item = { key: string; label: string; type: string; default: string; hint?: string };

let storage: "blob" | "disk" | null = null;
async function uploadImage(file: File): Promise<string> {
  /* Same route as the works CMS: on Vercel the file goes straight to Vercel Blob */
  if (storage === null) {
    const me = await api<{ storage?: string }>("/api/admin/me").catch(() => null);
    storage = me?.storage === "blob" ? "blob" : "disk";
  }
  if (storage === "blob") {
    const { upload } = await import("@vercel/blob/client");
    const clean = file.name.toLowerCase();
    const dot = clean.lastIndexOf(".");
    const ext = dot > 0 ? clean.slice(dot) : ".jpg";
    const stem = (dot > 0 ? clean.slice(0, dot) : clean).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "foto";
    const blob = await upload(`uploads/${stem}${ext}`, file, {
      access: "public",
      handleUploadUrl: "/api/admin/blob-upload",
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    return blob.url;
  }
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/admin/media", { method: "POST", headers: { Authorization: `Bearer ${getToken()}` }, body });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `Error ${res.status} al subir la imagen`);
  return data.url;
}

export function TextsPage() {
  const { toast } = useToast();
  const [values, setValues] = React.useState<Record<string, string> | null>(null);
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  useLeaveGuard(dirty);

  React.useEffect(() => {
    api<{ values: Record<string, string>; updatedAt: string | null }>("/api/panel/textos")
      .then((d) => {
        setValues(d.values || {});
        setUpdatedAt(d.updatedAt);
      })
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>;
  if (!values) return <LoadingPage title="Textos" />;

  const groups = SITE_TEXT_GROUPS as { id: string; title: string; items: Item[] }[];
  const valueOf = (it: Item) => values[it.key] ?? it.default;
  const set = (key: string, v: string) => {
    setValues((p) => ({ ...(p || {}), [key]: v }));
    setDirty(true);
  };

  const save = async () => {
    setBusy(true);
    try {
      const all: Record<string, string> = {};
      for (const g of groups) for (const it of g.items) all[it.key] = valueOf(it);
      const d = await api<{ values: Record<string, string>; updatedAt: string }>("/api/panel/textos", {
        method: "PUT",
        body: { values: all },
      });
      setValues(d.values);
      setUpdatedAt(d.updatedAt);
      setDirty(false);
      toast({ title: "Textos guardados", description: "La web los muestra al recargar." });
    } catch (err: any) {
      toast({ title: "No se han guardado", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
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
        title="Textos"
        actions={
          <Button type="submit" disabled={busy || !dirty}>
            {dirty ? "Guardar textos" : "Guardado"}
          </Button>
        }
      />
      <p className="-mt-3 mb-5 max-w-prose text-sm text-muted-foreground">
        Los textos generales de la web. Los trabajos (vídeos, fotos y textos de cada proyecto) se editan en{" "}
        <a href="#trabajos" className="text-foreground underline underline-offset-4">
          Trabajos
        </a>
        .{updatedAt ? ` Último cambio: ${new Date(updatedAt).toLocaleString("es-ES")}.` : ""}
      </p>
      <nav aria-label="Ir a" className="sticky top-16 z-10 -mx-[var(--gutter)] mb-2 flex gap-1 overflow-x-auto bg-background/90 px-[var(--gutter)] py-2 backdrop-blur">
        {groups.map((g) => (
          <Button
            key={g.id}
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => document.getElementById(`textos-${g.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            {g.title}
          </Button>
        ))}
      </nav>

      {groups.map((g) => (
        <Section key={g.id} id={`textos-${g.id}`} title={g.title}>
          <FormGrid>
            {g.items.map((it) => {
              const v = valueOf(it);
              const changed = v.trim() !== it.default.trim();
              const label = (
                <>
                  {it.label}
                  {changed ? <Badge variant="secondary" className="ml-2 px-2 py-0 text-[10px] font-normal">cambiado</Badge> : null}
                </>
              ) as any;
              const id = `t-${it.key.replace(/\./g, "-")}`;
              const wide = !["text", "email", "phone"].includes(it.type);
              return (
                <Field key={it.key} label={label} htmlFor={id} hint={it.hint} wide={wide}>
                  {it.type === "image" ? (
                    <ImageControl id={id} value={v} fallback={it.default} onChange={(url) => set(it.key, url)} />
                  ) : it.type === "multiline" || it.type === "list" ? (
                    <Textarea id={id} value={v} rows={it.type === "list" ? Math.min(8, v.split("\n").length + 1) : 3} onChange={(e) => set(it.key, e.target.value)} />
                  ) : (
                    <Input id={id} type={it.type === "email" ? "email" : it.type === "phone" ? "tel" : "text"} value={v} onChange={(e) => set(it.key, e.target.value)} />
                  )}
                </Field>
              );
            })}
          </FormGrid>
        </Section>
      ))}
    </form>
  );
}

function ImageControl({ id, value, fallback, onChange }: { id: string; value: string; fallback: string; onChange: (url: string) => void }) {
  const { toast } = useToast();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="flex items-center gap-4">
      <img src={value} alt="" className="h-28 w-20 rounded-md border bg-muted object-contain" />
      <div className="grid justify-items-start gap-2">
        <input
          ref={input}
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            try {
              onChange(await uploadImage(f));
              toast({ title: "Foto subida", description: "Guarda los textos para publicarla." });
            } catch (err: any) {
              toast({ title: "No se ha subido", description: err.message, variant: "destructive" });
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <ImageUp className="size-4" /> {busy ? "Subiendo…" : "Cambiar foto"}
        </Button>
        {value !== fallback ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(fallback)}>
            <RotateCcw className="size-4" /> Volver a la original
          </Button>
        ) : null}
      </div>
    </div>
  );
}
