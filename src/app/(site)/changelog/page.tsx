import Link from "next/link";
import { Lumi } from "@/components/ui/scene";
import { CHANGES } from "@/lib/changelog";
import { pageMetadata, REPO_URL } from "@/lib/site";

export const metadata = pageMetadata("/changelog", "What is new", "What changed in Elixpo Chat, newest first.");

const month = (value: string) =>
  new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}-01`));

export default function Page() {
  return (
    <>
      <header className="page-head">
        <Lumi pose="gift" />
        <h1>What is new</h1>
        <p>The changes you can notice, newest first.</p>
      </header>
      <div className="page-body prose changelog">
        {CHANGES.map(({ date, title, items }) => (
          <section key={date + title}>
            <p className="muted">
              <time dateTime={date}>{month(date)}</time>
            </p>
            <h2>{title}</h2>
            <ul>
              {items.map(({ name, text, href }) => (
                <li key={name}>
                  <strong>{href ? <Link href={href}>{name}</Link> : name}.</strong> {text}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="muted">
          Every single change is in the <a href={`${REPO_URL}/commits/main`}>history of the code</a>.
        </p>
      </div>
    </>
  );
}
