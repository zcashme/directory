import "server-only";

import { createHmac } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Attempt rows in zm_auth_state. Types 1-15 belong to auth-service/src/adapter.ts. */
const TYPE_ATTEMPT = 17;
const UNIQUE_VIOLATION = "23505";

/**
 * Count one attempt against a limit of `max` per time window.
 * Returns how many attempts are left, or null when the limit is reached.
 *
 * Each attempt claims a numbered row. The table's primary key lets only one
 * request own a number, so parallel requests cannot exceed the limit.
 * Throws if the database fails, so callers refuse instead of skipping the limit.
 */
export async function takeAttempt(key: string, max: number, windowMs: number): Promise<number | null> {
  const supabase = createSupabaseServerClient();
  if (!supabase) throw new Error("Database connection unavailable");

  const window = Math.floor(Date.now() / windowMs);
  const expiresAt = new Date((window + 1) * windowMs).toISOString();
  const ids = Array.from({ length: max }, (_, n) => `${key}:${window}:${n}`);

  const { data, error } = await supabase
    .from("zm_auth_state")
    .select("id")
    .eq("type", TYPE_ATTEMPT)
    .in("id", ids);
  if (error) throw new Error(`Attempt lookup failed: ${error.message}`);
  const taken = new Set((data ?? []).map((row) => row.id as string));

  for (const [n, id] of ids.entries()) {
    if (taken.has(id)) continue;
    const { error: insertError } = await supabase
      .from("zm_auth_state")
      .insert({ id, type: TYPE_ATTEMPT, payload: {}, expiresAt });
    if (!insertError) return max - n - 1;
    if (insertError.code !== UNIQUE_VIOLATION) throw new Error(`Attempt insert failed: ${insertError.message}`);
  }
  return null;
}

/**
 * Identify the caller by IP address, hashed so the address is never stored.
 * Vercel overwrites x-forwarded-for, so clients cannot choose this value.
 */
export function getClientKey(headers: Headers): string {
  const seed = process.env.ZVS_SECRET_SEED;
  if (!seed) throw new Error("ZVS_SECRET_SEED environment variable is required");
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHmac("sha256", seed).update(`ip:${ip}`).digest("hex").slice(0, 16);
}
