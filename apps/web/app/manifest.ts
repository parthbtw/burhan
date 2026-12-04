import type { MetadataRoute } from "next";

// Makes Burhan Verify installable on a phone (decision D-01). The app opens on the Verify home screen.
// A manifest is read before a language is known, so the names here are the product names only.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Burhan Verify",
    short_name: "Burhan",
    description: "Check a message, link, or number that claims to be from the government.",
    id: "/verify",
    start_url: "/verify",
    scope: "/verify",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f2e6df",
    theme_color: "#f2e6df",
    lang: "en",
    dir: "auto",
    categories: ["utilities", "security"],
    icons: [
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Check a message", url: "/verify/check" },
      { name: "Check a Burhan code", url: "/verify/seal" },
    ],
  };
}
