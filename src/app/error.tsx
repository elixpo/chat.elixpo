"use client";

import { Failed } from "@/components/site/failed";

/** For the pages outside the app and the site: shared chats and published work. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main>
      <Failed error={error} retry={reset} />
    </main>
  );
}
