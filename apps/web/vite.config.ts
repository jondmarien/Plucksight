import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import { alphaTab } from "@coderline/alphatab-vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const apiUrl = process.env.API_URL ?? "http://localhost:3000";

// Link previews read the HTML before React starts. Only the public demo has a fixed address.
const demoPreview = (): Plugin => ({
  name: "plucksight:demo-preview",
  apply: (_, { command, mode }) => command === "build" && mode === "demo",
  async buildStart() {
    this.emitFile({
      type: "asset",
      fileName: "plucksight.png",
      source: await readFile(join(import.meta.dirname, "../../docs/assets/demo/plucksight.png")),
    });
  },
  transformIndexHtml(html) {
    const url = "https://www.plucksight.app/";
    const description =
      "Play along with Porch Light, follow the guitar tab and slow down a chord change. Plucksight is free to self-host, source on GitHub.";
    const tags = {
      description,
      "og:title": "Plucksight — Hear a song. See how to play it.",
      "og:description": description,
      "og:type": "website",
      "og:url": url,
      "og:image": url + "plucksight.png",
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:alt": "A cabin at dusk above the four guitar chords of Porch Light.",
      "twitter:card": "summary_large_image",
    };
    const meta = Object.entries(tags).map(([key, content]) => ({
      tag: "meta",
      attrs: { [key.startsWith("og:") ? "property" : "name"]: key, content },
      injectTo: "head" as const,
    }));
    // This tag wins over the header. The demo counts visits, and nothing after ? may go along with
    // that. The app keeps its own, because YouTube wants to know where its player is.
    const page = html.replace("strict-origin-when-cross-origin", "strict-origin");
    if (page === html) this.error("index.html has no referrer policy to change");
    return { html: page, tags: meta };
  },
});

/**
 * Writes `.br` and `.gz` next to every script and style, and the server sends those. Browsers only ask
 * for Brotli on `https` and `localhost`, so a phone in the same network needs the other one.
 */
const precompress = (): Plugin => ({
  name: "fretsight:precompress",
  apply: "build",
  async writeBundle({ dir = "dist" }, bundle) {
    const files = Object.values(bundle).filter(({ fileName }) => /\.(js|css|svg)$/.test(fileName));
    await Promise.all(
      files.map(async (file) => {
        const content = Buffer.from(file.type === "chunk" ? file.code : file.source);
        const path = join(dir, file.fileName);
        await writeFile(`${path}.br`, await promisify(brotliCompress)(content));
        await writeFile(`${path}.gz`, await promisify(gzip)(content, { level: 9 }));
      }),
    );
  },
});

export default defineConfig({
  // The router plugin has to run before the React plugin.
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      quoteStyle: "double",
      semicolons: true,
    }),
    react(),
    tailwindcss(),
    alphaTab(),
    demoPreview(),
    precompress(),
  ],
  // The API expects exactly this address in development, see scripts/start.ts.
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: apiUrl, changeOrigin: false } },
  },
});
