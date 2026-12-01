import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ESTADO_TONE } from "@/lib/api";

/* Small building blocks shared by the panel's pages, on top of shadcn/ui. */

export function PageHeader({
  title,
  eyebrow,
  meta,
  actions,
}: {
  title: string;
  eyebrow?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-2 text-sm text-muted-foreground">{eyebrow}</div> : null}
        <h1 className="text-5xl font-bold leading-[0.88] tracking-display md:text-7xl">{title}</h1>
        {meta ? <p className="mt-3 text-sm text-muted-foreground">{meta}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function StatusBadge({ estado }: { estado: string }) {
  const tone = ESTADO_TONE[estado];
  return (
    <Badge
      variant={tone === "hot" ? "default" : "outline"}
      className={cn(
        "whitespace-nowrap rounded-full font-normal",
        tone === "ok" && "border-success text-success",
        tone === "off" && "text-muted-foreground"
      )}
    >
      {estado}
    </Badge>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  wide,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-2", wide && "col-span-full")}>
      <Label htmlFor={htmlFor} className="font-normal text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground/80">{hint}</p> : null}
    </div>
  );
}

export function FormGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3", className)}>{children}</div>;
}

const NONE = "__none";
/** shadcn Select with an optional "nothing chosen" item */
export function ChoiceSelect({
  id,
  value,
  options,
  onChange,
  empty,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string | null | undefined;
  options: { value: string; label: string }[] | string[];
  onChange: (v: string | null) => void;
  empty?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const opts = (options as any[]).map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <Select value={value ? value : empty ? NONE : undefined} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} aria-label={ariaLabel} className={className}>
        <SelectValue placeholder={empty || "Elige…"} />
      </SelectTrigger>
      <SelectContent>
        {empty ? <SelectItem value={NONE}>{empty}</SelectItem> : null}
        {opts.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 border-t py-6">
      <h2 className="mb-4 text-xl font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed p-10 text-center">
      <p className="font-medium">{title}</p>
      {hint ? <p className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

export function useLeaveGuard(dirty: boolean) {
  React.useEffect(() => {
    if (!dirty) return;
    const fn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
}
