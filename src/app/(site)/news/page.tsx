import { NewsPlayer } from "@/components/site/news-player";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/news",
  "News",
  "A short spoken summary of the day, with a link to where it came from.",
);

export default function Page() {
  return (
    <>
      <header className="page-head">
        <h1>Today, in a few minutes.</h1>
        <p>Short spoken stories, each with a link to where it came from.</p>
      </header>
      <div className="page-body">
        <NewsPlayer />
      </div>
    </>
  );
}
