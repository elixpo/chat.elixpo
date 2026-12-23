"use client";

import { Failed } from "@/components/site/failed";
import "./global.css";

/** The last resort, when the outer layout itself failed. It brings its own page. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something broke | Elixpo Chat</title>
        <main>
          <Failed error={error} retry={reset} />
        </main>
      </body>
    </html>
  );
}
