import * as React from "react";
import { ExternalLink, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Toaster } from "@/components/ui/toaster";
import { api, getToken, setToken, unauthorized } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CrmPage } from "@/pages/Crm";
import { EstudioPage, QuoteEditorPage, QuotesPage } from "@/pages/Quotes";
import { TextsPage } from "@/pages/Texts";
import { MessagesPage } from "@/pages/Messages";
import { NetworkPage } from "@/pages/Network";
import { CaptacionPage } from "@/pages/Captacion";
import { WorksPage } from "@/pages/Works";
import { TarifasPage } from "@/pages/Tarifas";
import { GastosPage } from "@/pages/Gastos";

/* The private panel (/admin): one shared password, then Trabajos (the works
   on the site — /cms now opens here), Textos, Mensajes, Red, Captación, CRM and Presupuestos. Hash routes keep the place on
   reload: #trabajos[/id|/nuevo] · #captacion[/cola[/id]] · #crm[/id] · #presupuestos · #presupuestos/nuevo[/contacto] ·
   #presupuestos/<id> · #estudio · #tarifas[/tabla] · #gastos · #textos · #mensajes · #red */

function useHash() {
  const [hash, setHash] = React.useState(() => location.hash.replace(/^#/, "") || "crm");
  React.useEffect(() => {
    const fn = () => {
      setHash(location.hash.replace(/^#/, "") || "crm");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  return hash;
}

type Auth = "checking" | "locked" | "open";

export function App() {
  const [auth, setAuth] = React.useState<Auth>("checking");
  const [gateError, setGateError] = React.useState("");

  const enter = React.useCallback(async () => {
    await api("/api/panel/estado");
    setAuth("open");
  }, []);

  React.useEffect(() => {
    /* a saved password — or a CMS left open — lets us straight in */
    enter().catch((err) => {
      if (getToken()) setToken("");
      setGateError(err.status === 401 ? "" : err.message);
      setAuth("locked");
    });
    const onUnauth = () => {
      setToken("");
      setGateError("La sesión ha caducado. Vuelve a escribir la contraseña.");
      setAuth("locked");
    };
    unauthorized.addEventListener("unauthorized", onUnauth);
    return () => unauthorized.removeEventListener("unauthorized", onUnauth);
  }, [enter]);

  return (
    <>
      {auth === "checking" ? (
        <p className="grid min-h-screen place-items-center text-5xl font-bold tracking-display text-muted-foreground">Recreo®</p>
      ) : auth === "locked" ? (
        <Gate
          error={gateError}
          onSubmit={async (pw) => {
            setToken(pw);
            try {
              await enter();
              setGateError("");
            } catch (err: any) {
              setToken("");
              setGateError(err.status === 401 ? "Contraseña incorrecta." : err.message);
            }
          }}
        />
      ) : (
        <Shell
          onLogout={() => {
            setToken("");
            setGateError("");
            setAuth("locked");
          }}
        />
      )}
      <Toaster />
    </>
  );
}

function Gate({ error, onSubmit }: { error: string; onSubmit: (pw: string) => Promise<void> }) {
  const [pw, setPw] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-4xl font-bold tracking-display">
            Recreo® <span className="text-muted-foreground">Panel</span>
          </CardTitle>
          <CardDescription>Solo para el estudio. Escribe la contraseña.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              await onSubmit(pw.trim());
              setBusy(false);
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="pw">Contraseña</Label>
              <Input id="pw" type="password" autoComplete="current-password" autoFocus required value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" disabled={busy}>
              Entrar
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

const NAV = [
  { href: "#trabajos", label: "Trabajos", key: "trabajos" },
  { href: "#textos", label: "Textos", key: "textos" },
  { href: "#mensajes", label: "Mensajes", key: "mensajes" },
  { href: "#red", label: "Red", key: "red" },
  { href: "#captacion", label: "Captación", key: "captacion" },
  { href: "#crm", label: "CRM", key: "crm" },
  { href: "#presupuestos", label: "Presupuestos", key: "presupuestos" },
  { href: "#tarifas", label: "Tarifas", key: "tarifas" },
  { href: "#gastos", label: "Gastos", key: "gastos" },
];

function Shell({ onLogout }: { onLogout: () => void }) {
  const hash = useHash();
  const [section, a, b] = hash.split("/");
  const active = section === "estudio" ? "presupuestos" : section;

  let page: React.ReactNode;
  if (section === "trabajos") page = <WorksPage openId={a ? decodeURIComponent(a) : undefined} />;
  else if (section === "textos") page = <TextsPage />;
  else if (section === "mensajes") page = <MessagesPage />;
  else if (section === "red") page = <NetworkPage />;
  else if (section === "presupuestos" && a === "nuevo") page = <QuoteEditorPage key={`nuevo-${b || ""}`} contactoId={b} />;
  else if (section === "presupuestos" && a) page = <QuoteEditorPage key={a} id={a} />;
  else if (section === "presupuestos") page = <QuotesPage />;
  else if (section === "estudio") page = <EstudioPage />;
  else if (section === "gastos") page = <GastosPage />;
  else if (section === "tarifas") page = <TarifasPage key={a || "profesionales"} tab={a} />;
  else if (section === "captacion") page = <CaptacionPage />;
  else page = <CrmPage openId={section === "crm" ? a : undefined} />;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-16 items-center gap-4 bg-background/80 px-[var(--gutter)] backdrop-blur md:gap-6">
        <a href="#captacion" className="hidden text-lg font-bold tracking-tight sm:inline">
          Recreo®
        </a>
        <nav aria-label="Secciones" className="flex gap-0.5 overflow-x-auto rounded-full border bg-white/[0.035] p-1">
          {NAV.map((n) => (
            <Button
              key={n.key}
              asChild
              variant="ghost"
              size="sm"
              className={cn("text-muted-foreground", active === n.key && "bg-foreground text-background hover:bg-foreground hover:text-background")}
            >
              <a href={n.href} aria-current={active === n.key ? "page" : undefined}>
                {n.label}
              </a>
            </Button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="hidden text-muted-foreground sm:inline-flex">
            <a href="/" target="_blank" rel="noopener">
              Ver web <ExternalLink className="size-3.5" />
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={onLogout} aria-label="Salir">
            <LogOut className="size-4" />
            <span className="hidden sm:inline">Salir</span>
          </Button>
        </div>
      </header>
      <main className="w-full px-[var(--gutter)] pb-24 pt-8 md:pt-12">{page}</main>
    </div>
  );
}
