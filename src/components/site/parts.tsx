import { ChevronDown } from "lucide-react";
import type { Question } from "@/lib/site";

/** Structured data for search engines. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      // A "<" inside the text could otherwise close the script early.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

export function Questions({ items }: { items: Question[] }) {
  return (
    <div className="questions">
      {items.map(({ q, a }) => (
        <details key={q}>
          <summary>
            {q}
            <ChevronDown size={18} />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
