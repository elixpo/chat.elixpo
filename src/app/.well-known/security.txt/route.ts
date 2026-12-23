import { REPO_URL, SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Where to report a security problem (RFC 9116). The date only says that this file is kept up to date. */
export function GET() {
  const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
  return new Response(
    [
      `Contact: ${REPO_URL}/security/advisories/new`,
      `Expires: ${expires}`,
      `Policy: ${REPO_URL}/blob/main/SECURITY.md`,
      `Canonical: ${SITE_URL}/.well-known/security.txt`,
      "Preferred-Languages: en",
      "",
    ].join("\n"),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
}
