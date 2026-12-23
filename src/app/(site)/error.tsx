"use client";

import { Failed } from "@/components/site/failed";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <Failed error={error} retry={reset} />;
}
