import * as React from "react";
import { Mail, Reply } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Empty, PageHeader } from "@/components/common";
import { LoadingPage } from "@/pages/Crm";
import { api } from "@/lib/api";

/* Mensajes: what people sent from the Contact postcard, newest first. Each
   one can be answered straight from your mail app. */

type Mensaje = { id: string; name: string; email: string; message: string; createdAt: string };
type Resp = { mensajes: Mensaje[]; email: { activo: boolean; a: string } };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });

export function MessagesPage() {
  const [data, setData] = React.useState<Resp | null>(null);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    api<Resp>("/api/panel/mensajes")
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>No se han podido cargar los mensajes: {error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <LoadingPage title="Mensajes" />;

  const { mensajes, email } = data;

  return (
    <>
      <PageHeader
        title="Mensajes"
        meta={`${mensajes.length} ${mensajes.length === 1 ? "mensaje" : "mensajes"} desde la postal de Contact`}
      />

      <Alert className="mb-6">
        <Mail className="size-4" />
        <AlertDescription>
          {email.activo
            ? `Cada mensaje nuevo también llega por email a ${email.a}.`
            : `Los mensajes se guardan aquí, pero aún no llegan por email. Para activarlo, añade RESEND_API_KEY en Vercel (se enviarán a ${email.a}).`}
        </AlertDescription>
      </Alert>

      {mensajes.length === 0 ? (
        <Empty title="Aún no hay mensajes" hint="Aparecerán aquí en cuanto alguien envíe la postal de Contact." />
      ) : (
        <ul className="grid gap-4">
          {mensajes.map((m) => (
            <Card asChild key={m.id} className="p-5 md:p-7">
            <li>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-lg font-bold">
                  {m.name} <span className="font-normal text-muted-foreground">{m.email}</span>
                </p>
                <time className="text-sm text-muted-foreground" dateTime={m.createdAt}>
                  {fecha.format(new Date(m.createdAt))}
                </time>
              </div>
              <p className="whitespace-pre-wrap text-base leading-relaxed">{m.message}</p>
              <Button asChild variant="outline" size="sm" className="mt-4">
                <a href={`mailto:${m.email}?subject=${encodeURIComponent("Re: tu mensaje a Recreo")}`}>
                  <Reply className="size-4" /> Responder
                </a>
              </Button>
            </li>
            </Card>
          ))}
        </ul>
      )}
    </>
  );
}
