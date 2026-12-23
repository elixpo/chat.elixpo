import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

const PAGES: [path: string, changes: "daily" | "weekly" | "monthly", priority: number][] = [
  ["", "weekly", 1],
  ["/features", "monthly", 0.9],
  ["/pricing", "monthly", 0.9],
  ["/models", "daily", 0.8],
  ["/news", "daily", 0.7],
  ["/podcast", "daily", 0.7],
  ["/help", "monthly", 0.6],
  ["/apps", "monthly", 0.5],
  ["/discover", "daily", 0.4],
  ["/privacy", "monthly", 0.2],
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map(([path, changeFrequency, priority]) => ({ url: SITE_URL + path, changeFrequency, priority }));
}
