"use client";

import { SquareTerminal } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { Lumi } from "@/components/ui/scene";
import { api, message } from "@/lib/client";
import { useAccount } from "./app-shell";

/** Confirms the code that Crumb shows in a terminal. */
export function DeviceSignIn({ given }: { given: string }) {
  const account = useAccount();
  const [code, setCode] = useState(given);
  const [found, setFound] = useState<{ code: string; name: string } | null>(null);
  const [answer, setAnswer] = useState<"allow" | "deny" | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const look = async (value: string) => {
    setBusy(true);
    setProblem("");
    try {
      setFound(await api("/api/devices/code", { body: { code: value } }));
    } catch (error) {
      setProblem(message(error));
    }
    setBusy(false);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for the code in the address
  useEffect(() => {
    if (given) look(given);
  }, []);
  const reply = async (next: "allow" | "deny") => {
    setBusy(true);
    try {
      await api("/api/devices/code", { body: { code: found?.code, answer: next } });
      setAnswer(next);
    } catch (error) {
      setFound(null);
      setProblem(message(error));
    }
    setBusy(false);
  };

  return (
    <div className="app-page device">
      <section className="panel">
        <Lumi pose="terminal" />
        {answer ? (
          <div role="status">
            <h1>{answer === "allow" ? "You are signed in" : "Nothing was signed in"}</h1>
            <p>
              {answer === "allow"
                ? "Go back to your terminal. You can sign it out at any time in Settings, under Account."
                : "The terminal was told no. You can close this page."}
            </p>
            <Link className="btn" href="/chat/new">
              Go to chat
            </Link>
          </div>
        ) : found ? (
          <>
            <h1>Sign in this terminal?</h1>
            <p className="device-code">{found.code}</p>
            <p>
              <SquareTerminal size={16} /> <strong>{found.name}</strong>
              {account && ` would use the account of ${account.displayName}.`}
            </p>
            <p className="muted">
              It could use your credits, see your plan and read your code sessions for 90 days. Say yes only if you just
              started this yourself and your terminal shows the same code. If someone sent you here, say no.
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => reply("deny")}>
                No
              </button>
              <button type="button" className="btn btn-dark" disabled={busy} onClick={() => reply("allow")}>
                Yes, sign it in
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              look(code);
            }}
          >
            <h1>Sign in a terminal</h1>
            <p>Crumb shows a code with eight letters. Type it here.</p>
            <label className="field">
              <span>Code</span>
              <input
                className="input device-code"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="ABCD-EFGH"
                maxLength={12}
                required
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
            {problem && <p role="alert">{problem}</p>}
            <button type="submit" className="btn btn-dark" disabled={busy}>
              Continue
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
