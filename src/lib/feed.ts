import { listEpisodes, type ShowKind } from "@/lib/shows";
import { SITE_URL } from "@/lib/site";

const CHANNEL = {
  podcast: { title: "Elixpo Podcast", text: "One topic, properly explained. A new episode every day." },
  news: { title: "Elixpo News", text: "The day's top story in two minutes, with a link to the reporting." },
};

const xml = (value: string) =>
  value
    // biome-ignore lint/suspicious/noControlCharactersInRegex: XML does not allow them at all
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The newest episodes as RSS, with the tags podcast apps read. */
export async function feed(kind: ShowKind): Promise<Response> {
  const { title, text } = CHANNEL[kind];
  const page = `${SITE_URL}/${kind}`;
  const items = (await listEpisodes(kind, 60)).map(
    (show) => `
    <item>
      <title>${xml(show.title)}</title>
      <link>${page}/${show.day}</link>
      <guid isPermaLink="false">${xml(show.id)}</guid>
      <pubDate>${new Date(show.createdAt).toUTCString()}</pubDate>
      <description>${xml(`${show.summary}\n\nSource: ${show.sourceName}, ${show.sourceUrl}`)}</description>
      <enclosure url="${xml(SITE_URL + show.audio.url)}" length="${show.audio.size}" type="${xml(show.audio.mime)}" />
      <itunes:duration>${Math.round(show.duration)}</itunes:duration>
    </item>`,
  );
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>${title}</title>
    <link>${page}</link>
    <description>${xml(text)} Scripts, voices and pictures are made by models.</description>
    <language>en</language>
    <atom:link href="${page}/feed.xml" rel="self" type="application/rss+xml" />
    <itunes:author>Elixpo</itunes:author>
    <itunes:image href="${SITE_URL}/chat.elixpo.png" />
    <itunes:category text="${kind === "news" ? "News" : "Education"}" />
    <itunes:explicit>false</itunes:explicit>${items.join("")}
  </channel>
</rss>
`;
  return new Response(body, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=900" },
  });
}
