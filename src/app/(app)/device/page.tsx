import type { Metadata } from "next";
import { DeviceSignIn } from "@/components/app/device-sign-in";

export const metadata: Metadata = { title: "Sign in a terminal", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const { code } = await searchParams;
  return <DeviceSignIn given={typeof code === "string" ? code.slice(0, 20) : ""} />;
}
