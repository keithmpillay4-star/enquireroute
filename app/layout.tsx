import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import { Suspense } from "react";
import { connection } from "next/server";
import { getConfig } from "../config";
import { loadProfile } from "../lib/profile";
import { signedInUser } from "../lib/session";
import { logoutAction } from "./login/actions";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Serif for the things that are letters: the list headline, the letterhead, the reply text.
const newsreader = Newsreader({
  variable: "--font-serif",
  subsets: ["latin"],
  weight: ["400", "500"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "EnquireRoute",
  description: "Review AI-drafted replies to customer enquiries. A person approves every reply before it can be sent.",
};

// Same request-time pattern as the pages: config is read behind connection() inside Suspense.
// Shows only the mode and model id, never the key.
async function ModeTag() {
  await connection();
  let text: string;
  try {
    const cfg = getConfig();
    // Only the stand-in classifier is labelled. A real model needs no badge on screen.
    if (cfg.mode !== "mock") return null;
    // The research assistant calls a paid model from n8n even in demo mode, so say so.
    text = process.env.N8N_RESEARCH_URL ? "Demo mode (research assistant on)" : "Demo mode (no AI calls)";
  } catch {
    text = "AI not configured";
  }
  return <span className="font-mono text-xs text-ink-3" data-testid="ai-mode">{text}</span>;
}

// Business name from the profile in business.md, read per request like the mode tag.
async function BusinessName() {
  await connection();
  const { name } = loadProfile();
  return <span className="hidden text-sm text-ink-3 sm:inline">for {name}</span>;
}

async function SignOut() {
  await connection();
  const who = await signedInUser();
  if (!who) return null;
  return (
    <form action={logoutAction} className="flex items-baseline gap-3">
      <span className="text-[13px] text-ink-3">Signed in as {who}</span>
      <button type="submit" className="rounded-sm text-[13px] text-ink-2 underline underline-offset-4 hover:text-ink">
        Sign out
      </button>
    </form>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <header className="border-b border-line">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-x-6 px-4 sm:px-8">
            <h1 className="flex items-baseline gap-2">
              <span className="text-base font-medium">EnquireRoute</span>
              <Suspense fallback={null}>
                <BusinessName />
              </Suspense>
            </h1>
            <p className="flex items-center gap-x-4 text-[13px] text-ink-2">
              <Suspense fallback={null}>
                <ModeTag />
              </Suspense>
              <Suspense fallback={null}>
                <SignOut />
              </Suspense>
            </p>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-8">{children}</main>
      </body>
    </html>
  );
}
