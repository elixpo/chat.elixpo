import { AudioLines, FileSearch, FolderClosed } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PACKS } from "@/lib/models/packs";

export const metadata: Metadata = { title: { absolute: "Elixpo Chat: ask, search, make and build in one place" } };

const LEADING = [
  {
    icon: FileSearch,
    label: "Search",
    title: "Answers with their sources",
    text: "The agent searches the web, opens the pages it needs and links each one next to the step that used it.",
  },
  {
    icon: AudioLines,
    label: "Media",
    title: "Images, video, speech and music",
    text: "Ask in the chat or work directly in Studio, with guided recipes, style presets and your own reference pictures.",
  },
  {
    icon: FolderClosed,
    label: "Artifacts",
    title: "Documents and small apps",
    text: "Pages, diagrams and code open beside the conversation. Edit them yourself, or ask for a change and compare versions.",
  },
];

export default function Home() {
  return (
    <>
      <header className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Elixpo Chat</p>
          <h1>
            Ask it, find it, <em>make it.</em>
          </h1>
          <p>One conversation that can search the web, read your files, draw, film, speak and build a working page.</p>
          <form className="hero-prompt" action="/chat/new">
            <input
              name="q"
              autoComplete="off"
              placeholder="What do you want to do?"
              aria-label="What do you want to do?"
            />
            <button className="btn btn-dark" type="submit">
              Start
            </button>
          </form>
        </div>
        <div className="hero-objects" aria-hidden="true">
          <span className="orbit orbit-one" />
          <span className="orbit orbit-two" />
          <div className="object object-image">IMAGE</div>
          <div className="object object-audio">AUDIO</div>
          <div className="object object-text">TEXT</div>
        </div>
      </header>

      <section className="section">
        <header>
          <h2>One request can use every tool.</h2>
          <p>
            Ask for a researched report with a cover image and a narrated summary. The agent plans the steps, shows each
            one and saves the results to your library.
          </p>
        </header>
        <div className="grid-3">
          {LEADING.map(({ icon: Icon, label, title, text }) => (
            <article className="feature" key={label}>
              <div className="feature-art" aria-hidden="true">
                <i />
                <i />
                <Icon />
              </div>
              <div className="feature-copy">
                <small className="meta">{label}</small>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section standard">
        <header>
          <h2>Pick the effort, not the model.</h2>
          <p>
            Each pack uses the routes our Crumb coding agent uses, with a fallback when a model is down.{" "}
            <Link href="/models" style={{ textDecoration: "underline" }}>
              See every model
            </Link>
          </p>
        </header>
        <div>
          {Object.values(PACKS).map((pack) => (
            <article key={pack.id}>
              <h3>{pack.name}</h3>
              <p>{pack.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section">
        <header style={{ marginBottom: 0 }}>
          <h2>Start free. Upgrade when you need more.</h2>
          <p style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link className="btn btn-dark" href="/chat/new">
              Open chat
            </Link>
            <Link className="btn" href="/pricing">
              Compare plans
            </Link>
          </p>
        </header>
      </section>
    </>
  );
}
