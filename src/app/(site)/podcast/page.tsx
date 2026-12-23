import { PodcastPlayer } from "@/components/site/podcast-player";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "/podcast",
  "Podcast",
  "The latest Elixpo podcast episode, with its pictures and transcript.",
);

export default function Page() {
  return (
    <>
      <header className="page-head">
        <h1>One topic, properly explained.</h1>
        <p>The latest episode, with its transcript as it plays.</p>
      </header>
      <div className="page-body">
        <PodcastPlayer />
      </div>
    </>
  );
}
