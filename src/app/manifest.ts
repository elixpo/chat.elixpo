import type { MetadataRoute } from "next";

/** Lets a phone or computer install the site as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/chat/new",
    name: "Elixpo Chat",
    short_name: "Elixpo",
    description: "Ask, search the web, make media and build small apps in one place.",
    start_url: "/chat/new",
    scope: "/",
    display: "standalone",
    background_color: "#fbfbf8",
    theme_color: "#fbfbf8",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "New chat", url: "/chat/new" },
      { name: "Studio", url: "/studio" },
      { name: "Library", url: "/library" },
    ],
  };
}
