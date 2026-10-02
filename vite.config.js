import { defineConfig } from "vite";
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
    if (req.url === "/cms" || req.url === "/cms/" || req.url === "/admin" || req.url === "/admin/") {
      req.url = "/cms.html";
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
  plugins: [cmsRewritePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        cms: resolve(__dirname, "cms.html"),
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
