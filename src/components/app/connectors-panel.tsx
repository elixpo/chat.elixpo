"use client";

import { Brush, ChevronDown, ExternalLink, NotebookPen, Plug, RefreshCw, Search } from "lucide-react";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { confirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/menu";
import { ApiError, api, message } from "@/lib/client";
import { DIRECTORY, type DirectoryApp, MAX_OFFERED } from "@/lib/connectors/directory";

interface Connector {
  id: string;
  kind: "blogs" | "sketch" | "mcp";
  name: string;
  address: string;
  enabled: boolean;
  /** The key is no longer accepted. */
  broken: boolean;
  /** Its name in the directory, when it is from there. */
  directory: string | null;
  rules: Record<string, "ask" | "off">;
  tools: { name: string; reads: boolean }[];
}
interface Status {
  available: boolean;
  blogsSignIn: boolean;
  connectors: Connector[];
}

const RESULTS: Record<string, string> = {
  denied: "You chose not to connect it.",
  expired: "That took too long. Try again.",
  failed: "The app could not be connected. Try again.",
};
const words = (name: string) => name.replace(/[_.-]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
const GROUPS = ["Work", "Code", "Business", "Reference"] as const;
const ICONS = { blogs: NotebookPen, sketch: Brush, mcp: Plug };

export function ConnectorsPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsToken, setNeedsToken] = useState(false);
  /** The app a token is being asked for, with the row it signs in again to. */
  const [tokenFor, setTokenFor] = useState<{ name: string; id?: string; app?: DirectoryApp } | null>(null);
  const [query, setQuery] = useState("");
  const load = useCallback(
    () =>
      api<Status>("/api/connectors")
        .then(setStatus)
        .catch((error) => toast.error(message(error))),
    [],
  );
  useEffect(() => {
    load();
    const result = new URLSearchParams(window.location.search).get("connector");
    if (!result) return;
    window.history.replaceState(null, "", "/settings?section=connectors");
    if (result === "connected") toast.success("Connected. Ask for it in any chat.");
    else toast.error(RESULTS[result] ?? RESULTS.failed);
  }, [load]);
  if (!status) return null;

  const connect = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const { authorize } = await api<{ authorize?: string }>("/api/connectors", { body });
      if (authorize) {
        window.location.href = authorize;
        return;
      }
      toast.success("Connected. Ask for it in any chat.");
      setNeedsToken(false);
      setTokenFor(null);
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.code === "needs_token") {
        const app = DIRECTORY.find((entry) => entry.address === body.address);
        if (body.id) setTokenFor({ name: String(body.name), id: String(body.id) });
        else if (app) setTokenFor({ name: app.name, app });
        else setNeedsToken(true);
      }
      toast.error(message(error));
    }
    setBusy(false);
  };
  const submit = (kind: string) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    connect({ kind, ...Object.fromEntries(new FormData(event.currentTarget)) });
  };
  const change = (id: string, method: "PATCH" | "DELETE", body?: object) =>
    api(`/api/connectors/${id}`, { method, body })
      .then(load)
      .catch((error) => toast.error(message(error)));

  const refresh = async (connector: Connector) => {
    setBusy(true);
    try {
      const { count } = await api<{ count: number }>(`/api/connectors/${connector.id}`, {
        method: "PATCH",
        body: { refresh: true },
      });
      toast.success(`${connector.name} has ${count} ${count === 1 ? "tool" : "tools"}.`);
    } catch (error) {
      toast.error(message(error));
    }
    await load();
    setBusy(false);
  };
  const again = (connector: Connector) => {
    const app = DIRECTORY.find((entry) => entry.name === connector.directory);
    if (app?.token) setTokenFor({ name: connector.name, id: connector.id, app });
    else connect({ kind: "mcp", id: connector.id, name: connector.name });
  };
  const pick = (app: DirectoryApp) =>
    app.token ? setTokenFor({ name: app.name, app }) : connect({ kind: "mcp", address: app.address, name: app.name });

  const term = query.trim().toLowerCase();
  const found = DIRECTORY.filter((app) => `${app.name} ${app.text} ${app.group}`.toLowerCase().includes(term));
  const connected = new Set(status.connectors.map((c) => c.directory));
  const offered = status.connectors
    .filter((c) => c.enabled)
    .reduce((sum, c) => sum + c.tools.filter((tool) => c.rules[tool.name] !== "off").length, 0);
  const blogs = status.connectors.some((c) => c.kind === "blogs");
  return (
    <>
      <section className="panel">
        <h2>Connected apps</h2>
        <p className="muted">
          Chat can read from these apps when you ask. Before it changes anything there, it shows you what and waits for
          your answer.
        </p>
        {offered > MAX_OFFERED && (
          <p role="status">
            {offered} tools are on, and a chat can use {MAX_OFFERED} at once. Turn off some tools or apps, or the last
            ones are left out.
          </p>
        )}
        {status.connectors.map((connector) => {
          const Icon = ICONS[connector.kind];
          return (
            <div className="connector" key={connector.id}>
              <label className="switch-row">
                <span className="connector-name">
                  <Icon size={20} />
                  <span>
                    <strong>{connector.name}</strong>
                    {connector.broken && <em className="tag">Sign in again</em>}
                    <p>{connector.address}</p>
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label={`Use ${connector.name}`}
                  checked={connector.enabled}
                  onChange={(event) => change(connector.id, "PATCH", { enabled: event.target.checked })}
                />
              </label>
              <div className="connector-foot">
                {connector.tools.length > 0 && (
                  <details>
                    <summary>
                      {connector.tools.length} tools <ChevronDown size={14} />
                    </summary>
                    <ul>
                      {connector.tools.map((tool) => (
                        <li key={tool.name}>
                          <span>
                            {words(tool.name)} <small>{tool.reads ? "Reads" : "Can make changes"}</small>
                          </span>
                          {connector.kind === "mcp" && (
                            <Select
                              label={`Rule for ${words(tool.name)}`}
                              align="end"
                              value={connector.rules[tool.name] ?? "default"}
                              options={
                                tool.reads
                                  ? [
                                      { value: "default", label: "Allowed" },
                                      { value: "ask", label: "Ask first" },
                                      { value: "off", label: "Off" },
                                    ]
                                  : [
                                      { value: "default", label: "Ask first" },
                                      { value: "off", label: "Off" },
                                    ]
                              }
                              onChange={(rule) => change(connector.id, "PATCH", { tool: tool.name, rule })}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {connector.kind === "mcp" && !connector.broken && (
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => refresh(connector)}>
                    <RefreshCw size={14} /> Refresh tools
                  </button>
                )}
                {connector.kind === "mcp" && connector.broken && (
                  <button
                    type="button"
                    className="btn btn-small btn-dark"
                    disabled={busy}
                    onClick={() => again(connector)}
                  >
                    Sign in again
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={async () => {
                    const yes = await confirm({
                      title: `Disconnect ${connector.name}?`,
                      text: "Chat forgets its key at once. To cancel the key itself, remove it in that app too.",
                      action: "Disconnect",
                      danger: true,
                    });
                    if (yes) change(connector.id, "DELETE");
                  }}
                >
                  Disconnect
                </button>
              </div>
            </div>
          );
        })}
        {!status.connectors.length && status.available && <p>Nothing is connected yet. Pick one below.</p>}
        {!status.available && <p role="status">Connecting apps is not switched on yet.</p>}
      </section>

      {tokenFor && (
        <Dialog title={`Connect ${tokenFor.name}`} onClose={() => setTokenFor(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const token = new FormData(event.currentTarget).get("token");
              const { id, name, app } = tokenFor;
              connect({ kind: "mcp", name, token, ...(id ? { id } : { address: app?.address }) });
            }}
          >
            <label className="field">
              <span>Access token</span>
              <input className="input" name="token" type="password" required autoComplete="off" />
            </label>
            <p className="muted">
              {tokenFor.app?.token ? (
                <>
                  <a href={tokenFor.app.token.url} target="_blank" rel="noreferrer">
                    Make a token at {tokenFor.name} <ExternalLink size={12} />
                  </a>
                  . {tokenFor.app.token.help}
                </>
              ) : (
                `Make a token in the settings of ${tokenFor.name}.`
              )}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setTokenFor(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-dark" disabled={busy}>
                Connect
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {status.available && (
        <section className="panel directory">
          <h2>More apps</h2>
          <p className="muted">
            Each one is run by the company it belongs to. Most take you to their own sign-in page.
          </p>
          <label className="directory-search">
            <Search size={16} />
            <input
              className="input"
              type="search"
              aria-label="Search apps"
              placeholder="Search apps"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {GROUPS.map((group) => {
            const apps = found.filter((app) => app.group === group);
            if (!apps.length) return null;
            return (
              <div key={group}>
                <h3>{group}</h3>
                <ul>
                  {apps.map((app) => (
                    <li key={app.name}>
                      <span className="app-tile" aria-hidden="true">
                        {app.name[0]}
                      </span>
                      <span>
                        <strong>{app.name}</strong>
                        <small>{app.text}</small>
                      </span>
                      {connected.has(app.name) ? (
                        <em className="tag">Connected</em>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-small"
                          aria-label={`Connect ${app.name}`}
                          disabled={busy}
                          onClick={() => pick(app)}
                        >
                          {app.open ? "Add" : "Connect"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {!found.length && <p>No app has that name. Add it by its address under “Another app”.</p>}
        </section>
      )}

      {status.available && (
        <div className="connector-grid">
          {!blogs && (
            <Card
              icon={<NotebookPen size={20} />}
              name="LixBlogs"
              text="Draft, revise and publish posts from a chat. Turn any document into a draft."
            >
              {status.blogsSignIn ? (
                <button
                  type="button"
                  className="btn btn-dark"
                  disabled={busy}
                  onClick={() => connect({ kind: "blogs" })}
                >
                  Connect LixBlogs
                </button>
              ) : (
                <form onSubmit={submit("blogs")}>
                  <label className="field">
                    <span>Access token</span>
                    <input className="input" name="token" type="password" required autoComplete="off" />
                  </label>
                  <p className="muted">
                    Make one in{" "}
                    <a href="https://blogs.elixpo.com/settings" target="_blank" rel="noreferrer">
                      LixBlogs settings <ExternalLink size={12} />
                    </a>{" "}
                    under API. Allow it to read, write and publish blogs.
                  </p>
                  <button type="submit" className="btn btn-dark" disabled={busy}>
                    Connect LixBlogs
                  </button>
                </form>
              )}
            </Card>
          )}
          <Card
            icon={<Brush size={20} />}
            name="LixSketch"
            text="Draw diagrams on a canvas you choose. Each canvas is connected on its own."
          >
            <form onSubmit={submit("sketch")}>
              <label className="field">
                <span>Canvas configuration</span>
                <textarea className="input" name="config" rows={3} required spellCheck={false} />
              </label>
              <p className="muted">
                In your{" "}
                <a href="https://sketch.elixpo.com/profile" target="_blank" rel="noreferrer">
                  LixSketch profile <ExternalLink size={12} />
                </a>
                , create agent access for a canvas and paste what it shows. It includes the key that opens this one
                canvas, so Elixpo Chat can read it.
              </p>
              <button type="submit" className="btn btn-dark" disabled={busy}>
                Connect canvas
              </button>
            </form>
          </Card>
          <Card
            icon={<Plug size={20} />}
            name="Another app"
            text="Any service with a remote MCP server. Connect only servers you trust."
          >
            <form onSubmit={submit("mcp")}>
              <label className="field">
                <span>Server address</span>
                <input className="input" name="address" type="url" required placeholder="https://example.com/mcp" />
              </label>
              {needsToken && (
                <label className="field">
                  <span>Access token</span>
                  <input className="input" name="token" type="password" autoComplete="off" />
                </label>
              )}
              <p className="muted">If it needs a sign-in, you go there next. </p>
              <button type="submit" className="btn btn-dark" disabled={busy}>
                Connect
              </button>
              {!needsToken && (
                <button type="button" className="btn" onClick={() => setNeedsToken(true)}>
                  I have a token
                </button>
              )}
            </form>
          </Card>
        </div>
      )}
    </>
  );
}

function Card({ icon, name, text, children }: { icon: ReactNode; name: string; text: string; children: ReactNode }) {
  return (
    <section className="panel connector-card">
      <h2>
        {icon} {name}
      </h2>
      <p className="muted">{text}</p>
      {children}
    </section>
  );
}
