/**
 * The API on Vercel: the same Hono app as server/index.js, run as one
 * function. vercel.json sends /api/* (as ?__path=) and the link-preview
 * /share/* (as ?__share=) here; the original address is rebuilt before the
 * app sees the request. Its data (catalog, contact messages) and the CMS
 * uploads live in Vercel Blob — see server/lib/store.js.
 */
import { handle } from "hono/vercel";
import { createApp } from "../server/app.js";

const app = createApp();
const run = handle(app);

function original(request) {
  const url = new URL(request.url);
  const apiPath = url.searchParams.get("__path");
  const sharePath = url.searchParams.get("__share");
  if (apiPath == null && sharePath == null) return request;
  url.searchParams.delete("__path");
  url.searchParams.delete("__share");
  url.pathname = sharePath != null ? `/share/${sharePath}` : `/api/${apiPath}`;
  const hasBody = !["GET", "HEAD"].includes(request.method);
  return new Request(url, {
    method: request.method,
    headers: request.headers,
    body: hasBody ? request.body : undefined,
    duplex: hasBody ? "half" : undefined,
  });
}

const handler = (request) => run(original(request));

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
