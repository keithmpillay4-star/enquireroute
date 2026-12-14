import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/LoginForm";
import { authEnabled } from "../../lib/session-config";
import { loginAction } from "./actions";

// Read at request time (connection() inside Suspense), like the other pages.
async function Login() {
  await connection();
  if (!authEnabled()) redirect("/"); // nothing to sign in to in local-only mode
  return (
    <>
      <h2 className="font-serif text-[32px] leading-10">Sign in</h2>
      <p className="mt-2 text-sm text-ink-2">Sign in with your username and password to review enquiries.</p>
      <LoginForm action={loginAction} />
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading</p>}>
      <Login />
    </Suspense>
  );
}
