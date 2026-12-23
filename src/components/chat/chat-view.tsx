"use client";

import { AppWindow, FileSearch, ImagePlus, Link2, Mic, Share2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAccount } from "@/components/app/app-shell";
import { EditableName } from "@/components/ui/editable-name";
import { type ArtifactRef, type AssetRef, partsToText } from "@/lib/agent/events";
import { useAgent } from "@/lib/chat/use-agent";
import { api, message } from "@/lib/client";
import { documentType } from "@/lib/documents/shared";
import { ArtifactPanel, type LoadedArtifact } from "./artifact-panel";
import { assetUrl } from "./asset";
import { CitedFiles } from "./citations";
import { Composer } from "./composer";
import { DocumentPanel } from "./document-view";
import { Message } from "./message";
import { useModelChoice } from "./model-picker";
import { VoiceCall } from "./voice-call";

const STARTERS = [
  { icon: FileSearch, text: "Compare three topics from this week's science news, with sources" },
  { icon: ImagePlus, text: "Draw a poster for a small jazz night in a bookshop" },
  { icon: AppWindow, text: "Build a tip calculator I can use right here" },
  { icon: Mic, text: "Write a 30 second bedtime story and read it aloud" },
];

export function ChatView({
  id,
  initialText = "",
  projectId,
}: {
  id?: string;
  initialText?: string;
  projectId?: string;
}) {
  const account = useAccount();
  const agent = useAgent(id);
  const { messages, status, chat } = agent;
  const [choice, changeChoice] = useModelChoice();
  const [panel, setPanel] = useState<ArtifactRef | LoadedArtifact | null>(null);
  const [calling, setCalling] = useState(false);
  const [starter, setStarter] = useState({ text: initialText, key: 0 });
  const share = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const scrollTop = useRef(0);
  const running = status === "running";

  // A rename in the sidebar shows here too.
  const setChat = agent.setChat;
  useEffect(() => {
    const renamed = (event: Event) => {
      const detail = (event as CustomEvent).detail as { id: string; title?: string } | undefined;
      const title = detail?.title;
      if (title) setChat((current) => (current?.id === detail.id ? { ...current, title } : current));
    };
    window.addEventListener("chats-changed", renamed);
    return () => window.removeEventListener("chats-changed", renamed);
  }, [setChat]);
  const rename = async (title: string) => {
    if (!chat) return;
    try {
      await api(`/api/chats/${chat.id}`, { method: "PATCH", body: { title } });
      window.dispatchEvent(new CustomEvent("chats-changed", { detail: { id: chat.id, title } }));
    } catch (error) {
      toast.error(message(error));
    }
  };
  const [opened, setOpened] = useState<{ asset: AssetRef; at?: string; key: number } | null>(null);
  const openDocument = useCallback((asset: AssetRef, at?: string) => {
    setPanel(null);
    setOpened((current) => ({ asset, at, key: (current?.key ?? 0) + 1 }));
  }, []);
  const openArtifact = useCallback((artifact: ArtifactRef | LoadedArtifact) => {
    setOpened(null);
    setPanel(artifact);
  }, []);
  // Files of the project can be cited too.
  const [projectFiles, setProjectFiles] = useState<AssetRef[]>([]);
  const project = chat?.project_id ?? projectId;
  useEffect(() => {
    if (!project) return;
    api<{ files: AssetRef[] }>(`/api/projects/${project}`)
      .then(({ files }) => setProjectFiles(files))
      .catch(() => {});
  }, [project]);
  const attached = JSON.stringify(
    messages.flatMap((m) =>
      m.role === "user" ? m.parts.flatMap((p) => (p.type === "asset" && p.asset.kind === "file" ? [p.asset] : [])) : [],
    ),
  );
  const cited = useMemo(
    () => ({ files: [...(JSON.parse(attached) as AssetRef[]), ...projectFiles], open: openDocument }),
    [attached, projectFiles, openDocument],
  );
  const openFile = async (asset: AssetRef) => {
    if (documentType(asset.mime)) return openDocument(asset);
    try {
      const response = await fetch(assetUrl(asset.id));
      if (!response.ok) throw new Error();
      const content = await response.text();
      openArtifact({ id: asset.id, title: asset.name, kind: "code", version: 1, content });
    } catch {
      toast.error("That file could not be opened.");
    }
  };

  // Follows new text, loading pictures and the panel opening, unless the reader has scrolled up.
  const showThread = messages.length > 0;
  useEffect(() => {
    const element = scroller.current;
    if (!showThread || !element?.firstElementChild) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element.firstElementChild);
    observer.observe(element);
    return () => observer.disconnect();
  }, [showThread]);

  // Opens an artifact when the running turn makes or changes one.
  const lastParts = messages[messages.length - 1]?.parts;
  useEffect(() => {
    if (!running) return;
    const made = lastParts?.findLast((part) => part.type === "artifact");
    if (made?.type === "artifact") openArtifact(made.artifact);
  }, [running, lastParts, openArtifact]);

  const send = agent.send;
  const edit = useCallback(
    (messageId: string, text: string) => {
      const original = messages.find((m) => m.id === messageId);
      const attachments = original?.parts.flatMap((part) => (part.type === "asset" ? [part.asset] : []));
      follow.current = true;
      send({ text, attachments, ...choice, editMessageId: messageId });
    },
    [messages, choice, send],
  );

  // Sends what was typed on the home page. The mark lives in this tab's own storage, so a
  // link from another site can fill the box but never send.
  useEffect(() => {
    if (!account || !initialText || sessionStorage.getItem("send-now") !== initialText) return;
    sessionStorage.removeItem("send-now");
    setStarter((s) => ({ text: "", key: s.key + 1 }));
    send({ text: initialText, ...choice });
  }, [account, initialText, choice, send]);

  const composer = (
    <Composer
      key={starter.key}
      running={running}
      initialText={starter.text}
      choice={choice}
      onChoice={changeChoice}
      onStop={agent.stop}
      onCall={() => setCalling(true)}
      onSend={(text, attachments, focus) => {
        follow.current = true;
        // The composer moves to the bottom of the page and must start empty there.
        if (starter.text) setStarter((s) => ({ text: "", key: s.key + 1 }));
        send({ text, attachments, ...choice, focus, projectId });
      }}
    />
  );

  if (calling) {
    return (
      <div className="chat">
        <div className="chat-col">
          <VoiceCall
            chatId={chat?.id}
            projectId={projectId}
            onClose={(saved) => {
              setCalling(false);
              follow.current = true;
              if (saved) agent.open(saved);
            }}
          />
        </div>
      </div>
    );
  }

  if (!messages.length && status !== "loading" && !agent.error) {
    return (
      <div className="chat">
        <div className="chat-col" style={{ overflowY: "auto" }}>
          <div className="welcome">
            <h1>
              What are we <em>making today?</em>
            </h1>
            {composer}
            {!projectId && (
              <div className="starters">
                {STARTERS.map(({ icon: Icon, text }) => (
                  <button type="button" key={text} onClick={() => setStarter((s) => ({ text, key: s.key + 1 }))}>
                    <Icon size={18} /> {text}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const title = chat?.title ?? (messages[0] ? partsToText(messages[0].parts).slice(0, 60) : "");
  return (
    <div className="chat" data-panel={Boolean(panel || opened)}>
      <div className="chat-col">
        <header className="chat-head">
          <h1>{chat ? <EditableName value={title} label="Rename chat" onSave={rename} /> : title || "Chat"}</h1>
          {chat && (
            <button type="button" className="btn btn-small" onClick={() => share.current?.showModal()}>
              <Share2 size={14} /> Share
            </button>
          )}
        </header>
        <div
          className="chat-scroll"
          ref={scroller}
          onScroll={(event) => {
            const el = event.currentTarget;
            // Growing content also fires scroll events; only moving up means the reader left the end.
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) follow.current = true;
            else if (el.scrollTop < scrollTop.current) follow.current = false;
            scrollTop.current = el.scrollTop;
          }}
        >
          <div className="thread">
            <CitedFiles.Provider value={cited}>
              {messages.map((item, index) => {
                const isLast = index === messages.length - 1;
                return (
                  <Message
                    key={item.id}
                    message={item}
                    live={running && isLast}
                    progress={isLast ? agent.progress : ""}
                    onOpenArtifact={openArtifact}
                    onOpenFile={openFile}
                    onResearch={
                      running
                        ? undefined
                        : (research) => {
                            follow.current = true;
                            send({ text: "", ...choice, research });
                          }
                    }
                    onEdit={running ? undefined : (text) => edit(item.id, text)}
                    onRegenerate={
                      !running && isLast ? () => send({ text: "", ...choice, regenerate: true }) : undefined
                    }
                  />
                );
              })}
            </CitedFiles.Provider>
            {agent.error && (
              <div className="notice" role="alert">
                <span>{agent.error.message}</span>
                {agent.error.code === "out_of_credits" ? (
                  <Link className="btn btn-small" href="/settings?section=plan">
                    Get more credits
                  </Link>
                ) : agent.error.code === "upgrade_required" ? (
                  <Link className="btn btn-small" href="/pricing">
                    See plans
                  </Link>
                ) : agent.error.code !== "load" && !running && messages.length > 0 && chat ? (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => send({ text: "", ...choice, regenerate: true })}
                  >
                    Try again
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
        {agent.error?.code !== "load" && composer}
      </div>
      {opened && <DocumentPanel key={opened.key} asset={opened.asset} at={opened.at} onClose={() => setOpened(null)} />}
      {panel && (
        <ArtifactPanel
          key={panel.id}
          artifact={panel}
          loaded={"content" in panel ? panel : undefined}
          onClose={() => setPanel(null)}
        />
      )}
      {chat && (
        <dialog ref={share} aria-label="Share chat">
          <div className="dialog-body">
            <div className="toolbar" style={{ margin: 0 }}>
              <h2>Share this chat</h2>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => share.current?.close()}>
                <X size={18} />
              </button>
            </div>
            <p className="muted">
              Anyone with the link can read the messages, including ones added later, plus generated media and
              artifacts. Files you attached stay private.
            </p>
            {chat.is_shared && chat.share_slug ? (
              <input
                className="input"
                readOnly
                aria-label="Share link"
                value={`${window.location.origin}/share/${chat.share_slug}`}
                onFocus={(e) => e.target.select()}
              />
            ) : null}
            <div className="dialog-actions">
              {chat.is_shared ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={async () => {
                    try {
                      await api(`/api/chats/${chat.id}/share`, { method: "DELETE" });
                      agent.setChat({ ...chat, is_shared: 0, share_slug: null });
                    } catch (error) {
                      toast.error(message(error));
                    }
                  }}
                >
                  Stop sharing
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-dark"
                onClick={async () => {
                  try {
                    const slug =
                      chat.is_shared && chat.share_slug
                        ? chat.share_slug
                        : (await api<{ slug: string }>(`/api/chats/${chat.id}/share`, { method: "POST" })).slug;
                    agent.setChat({ ...chat, is_shared: 1, share_slug: slug });
                    await navigator.clipboard.writeText(`${window.location.origin}/share/${slug}`);
                    toast.success("Link copied");
                  } catch (error) {
                    toast.error(message(error));
                  }
                }}
              >
                <Link2 size={15} /> {chat.is_shared ? "Copy link" : "Create link"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
