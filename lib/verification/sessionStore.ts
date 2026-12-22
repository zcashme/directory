import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";

/** Session rows in zm_auth_state. Types 1-15 belong to auth-service/src/adapter.ts. */
const TYPE_SESSION = 16;
const SESSION_TTL_MS = 60 * 60 * 1000;

/** What the server remembers about a session ID it issued. */
export interface VerificationSession {
  profileId: number;
  address: string;
}

// Every function throws if the database fails, so callers refuse to verify.
function sessions() {
  const supabase = createSupabaseServerClient();
  if (!supabase) throw new Error("Database connection unavailable");
  return supabase.from("zm_auth_state");
}

export async function createSession(sessionId: string, session: VerificationSession): Promise<void> {
  const { error } = await sessions().insert({
    id: sessionId,
    type: TYPE_SESSION,
    payload: session,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });
  if (error) throw new Error(`Session create failed: ${error.message}`);
}

/** Returns null if the session was never issued, has expired or was already used. */
export async function getSession(sessionId: string): Promise<VerificationSession | null> {
  const { data, error } = await sessions()
    .select("payload")
    .eq("id", sessionId)
    .eq("type", TYPE_SESSION)
    .is("consumedAt", null)
    .gt("expiresAt", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(`Session lookup failed: ${error.message}`);
  return (data?.payload as VerificationSession | undefined) ?? null;
}

/** Mark a session used. Only one request can win; the others get false. */
export async function consumeSession(sessionId: string): Promise<boolean> {
  const { data, error } = await sessions()
    .update({ consumedAt: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("type", TYPE_SESSION)
    .is("consumedAt", null)
    .select("id");
  if (error) throw new Error(`Session update failed: ${error.message}`);
  return (data ?? []).length === 1;
}

/** Make a session usable again when the code was right but nothing was saved. */
export async function releaseSession(sessionId: string): Promise<void> {
  const { error } = await sessions()
    .update({ consumedAt: null })
    .eq("id", sessionId)
    .eq("type", TYPE_SESSION);
  if (error) throw new Error(`Session release failed: ${error.message}`);
}
