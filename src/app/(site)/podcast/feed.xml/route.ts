import { feed } from "@/lib/feed";

export const dynamic = "force-dynamic";

export const GET = () => feed("podcast");
