interface Change {
  /** Year and month. */
  date: string;
  title: string;
  items: { name: string; text: string; href?: string }[];
}

/** What people can notice, newest first. Add to it in the pull request that makes the change. */
export const CHANGES: Change[] = [
  {
    date: "2026-12",
    title: "One place for chat, art and code",
    items: [
      { name: "Chat and Elixpo Art are one", text: "Make pictures, video and sound in a chat or in the Studio." },
      {
        name: "Code sessions",
        text: "Give Crumb a repository and say what you want. Read the changes, then open a pull request.",
        href: "/features",
      },
      { name: "Research reports", text: "A plan you approve first, then a report with its sources." },
      {
        name: "Documents and Python",
        text: "Ask about long files with page numbers, and let a reply run code on them.",
      },
      { name: "Voice", text: "Talk with Lumi, or dictate a message." },
      { name: "Skills and tasks", text: "Teach it how you like something done, and schedule it." },
      { name: "Publishing", text: "Give a document or small app its own public address." },
      {
        name: "Connected apps",
        text: "Pick Notion, Linear, GitHub and others from a list, and decide what each tool may do.",
        href: "/settings?section=connectors",
      },
      { name: "A daily podcast", text: "One topic a day, with pictures that follow along.", href: "/podcast" },
      { name: "The news in two minutes", text: "One story a day, with its source.", href: "/news" },
      {
        name: "Your data",
        text: "Download everything you have here, or delete all chats at once.",
        href: "/settings?section=data",
      },
    ],
  },
];
