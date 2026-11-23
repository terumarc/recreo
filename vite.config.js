import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const API = {
  target: "http://localhost:8787",
  changeOrigin: true,
};

/** Pretty CMS paths: /cms → cms.html */
function cmsRewritePlugin() {
  const rewrite = (req, _res, next) => {
    if (req.url === "/cms" || req.url === "/cms/") {
      req.url = "/cms.html";
    } else if (req.url === "/admin" || req.url === "/admin/") {
      req.url = "/panel.html";
    } else if (/^\/network\/?(\?.*)?$/.test(req.url)) {
      req.url = "/network.html" + (req.url.split("?")[1] ? `?${req.url.split("?")[1]}` : "");
    }
    next();
  };
  return {
    name: "cms-rewrite",
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  plugins: [cmsRewritePlugin(), react()],
  /* "@/…" = the private panel (shadcn/ui convention) */
  resolve: { alias: { "@": resolve(__dirname, "src/admin") } },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        cms: resolve(__dirname, "cms.html"),
        panel: resolve(__dirname, "panel.html"),
        network: resolve(__dirname, "network.html"),
      },
    },
  },
  server: {
    proxy: {
      "/api": API,
      "/uploads": API,
    },
  },
  preview: {
    proxy: {
      "/api": API,
      "/uploads": API,
    },
  },
});
