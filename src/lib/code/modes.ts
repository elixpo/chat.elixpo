/** How much Crumb may do without asking. These are the modes of `crumb exec --approvals`. */
export const MODES = {
  "full-access": {
    name: "Work freely",
    note: "Edits files and runs commands. It all happens in a throwaway sandbox, not on your computer.",
  },
  "sensitive-only": { name: "Skip risky steps", note: "Edits files, but declines risky commands and downloads." },
  "always-ask": { name: "Look only", note: "Reads and explains the code. Changes nothing." },
} as const;

export type Mode = keyof typeof MODES;
export const isMode = (value: unknown): value is Mode => typeof value === "string" && Object.hasOwn(MODES, value);
