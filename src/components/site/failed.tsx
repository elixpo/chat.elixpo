"use client";

import { useEffect } from "react";
import { Lumi } from "@/components/ui/scene";
import { REPO_URL } from "@/lib/site";

/** Shown in place of a page that failed. */
export function Failed({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="page-head">
      <Lumi pose="puzzle" />
      <h1>This page broke.</h1>
      <p>Lumi is holding the pieces. Try again. Your chats are saved.</p>
      <p>
        <button type="button" className="btn btn-dark" onClick={retry}>
          Try again
        </button>{" "}
        <a className="btn" href={`${REPO_URL}/issues/new`}>
          Report it
        </a>
      </p>
      {error.digest && (
        <p className="muted">
          If you report it, add this code: <code>{error.digest}</code>
        </p>
      )}
    </div>
  );
}
