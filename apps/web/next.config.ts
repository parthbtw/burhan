import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./lib/i18n/request.ts");

const nextConfig: NextConfig = {
  // Lets a phone on the same Wi-Fi or hotspot open the dev server by the laptop's
  // private address (home routers, iPhone hotspot). Development only.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.20.10.*"],
  // On Vercel the API routes read the demo LLM cache from data/demo/llm-cache at run time and
  // find the repository root through pnpm-workspace.yaml, so both must ship with the functions.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  outputFileTracingIncludes: {
    "/api/**": [
      "../../data/demo/llm-cache/**/*.json",
      "../../pnpm-workspace.yaml",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
