/**
 * Remote MCP servers a person can connect with one press. Each is run by the
 * company it belongs to. Before adding one, check that its address answers and
 * that it lets a new app register for sign-in, or give `token`.
 */
export interface DirectoryApp {
  name: string;
  address: string;
  text: string;
  group: "Work" | "Code" | "Business" | "Reference";
  /** For a server that has no sign-in for new apps: where to make a token, and what it needs. */
  token?: { url: string; help: string };
  /** Answers anyone, without an account. */
  open?: boolean;
}

/** Tools of all apps together that one chat is given. Models refuse a request with more than 128 tools. */
export const MAX_OFFERED = 100;

export const DIRECTORY: DirectoryApp[] = [
  { name: "Notion", address: "https://mcp.notion.com/mcp", text: "Find, read and write pages.", group: "Work" },
  { name: "Linear", address: "https://mcp.linear.app/mcp", text: "Issues, projects and comments.", group: "Work" },
  {
    name: "Atlassian",
    address: "https://mcp.atlassian.com/v1/mcp",
    text: "Jira issues and Confluence pages.",
    group: "Work",
  },
  { name: "Todoist", address: "https://ai.todoist.net/mcp", text: "Your tasks and projects.", group: "Work" },
  {
    name: "GitHub",
    address: "https://api.githubcopilot.com/mcp/",
    text: "Repositories, issues and pull requests.",
    group: "Code",
    token: {
      url: "https://github.com/settings/personal-access-tokens/new",
      help: "Choose only the repositories and permissions you want used here.",
    },
  },
  { name: "Sentry", address: "https://mcp.sentry.dev/mcp", text: "Errors and what caused them.", group: "Code" },
  { name: "Cloudflare", address: "https://mcp.cloudflare.com/mcp", text: "Workers, storage and DNS.", group: "Code" },
  { name: "Supabase", address: "https://mcp.supabase.com/mcp", text: "Databases and projects.", group: "Code" },
  { name: "Neon", address: "https://mcp.neon.tech/mcp", text: "Postgres databases and branches.", group: "Code" },
  { name: "Stripe", address: "https://mcp.stripe.com/", text: "Customers, payments and invoices.", group: "Business" },
  {
    name: "Hugging Face",
    address: "https://huggingface.co/mcp",
    text: "Models, datasets and papers.",
    group: "Reference",
    open: true,
  },
  {
    name: "Context7",
    address: "https://mcp.context7.com/mcp",
    text: "Current documentation of code libraries.",
    group: "Reference",
    open: true,
  },
  {
    name: "DeepWiki",
    address: "https://mcp.deepwiki.com/mcp",
    text: "Questions about any public GitHub repository.",
    group: "Reference",
    open: true,
  },
  {
    name: "Microsoft Learn",
    address: "https://learn.microsoft.com/api/mcp",
    text: "Microsoft's official documentation.",
    group: "Reference",
    open: true,
  },
];
