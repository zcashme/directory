/**
 * Client for the public ZcashMe APIs (https://zcash.me/docs/api).
 *
 * They find profiles, check verification codes and save edits. This service
 * only signs people in, so it never does any of that itself.
 */

const API_URL = process.env.ZCASHME_API_URL || "https://zcash.me";
/** Saving a profile can take a while. */
const TIMEOUT_MS = 30_000;

export interface ProfileLink {
  id: number;
  url: string;
  label: string;
  platform: string;
  is_verified: boolean;
}

export interface ProfileMatch {
  id: number;
  /** The unique name in the profile's zcash.me link. */
  username: string;
  name: string;
  display_name: string | null;
  bio: string | null;
  profile_image_url: string | null;
  address: string | null;
  address_verified: boolean;
  links: ProfileLink[];
}

export interface ProfileEdits {
  display_name?: string | null;
  bio?: string | null;
  links: Array<{ id?: number; url: string; label?: string; platform?: string; _delete?: boolean }>;
}

type Reply<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function call(path: string, body?: object): Promise<{ status: number; json: any }> {
  const response = await fetch(new URL(path, API_URL), {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  return { status: response.status, json: await response.json() };
}

/** Find profiles by username, display name or social handle. */
export async function searchProfiles(query: string): Promise<ProfileMatch[]> {
  // These characters separate filters in the directory search; "_" matches any character.
  const q = query.trim().slice(0, 100).replace(/[,()"\\%]/g, "_");
  if (!q) return [];
  const { status, json } = await call(`/api/directory?limit=10&q=${encodeURIComponent(q)}`);
  if (status !== 200) throw new Error(`Directory search failed: ${status}`);

  return json.results.map((row: any): ProfileMatch => ({
    id: row.id,
    // Names can be shared, so a profile without a stored slug needs its ID.
    username: row.slug || `${row.username}-${row.id}`,
    name: row.username,
    display_name: row.display_name,
    bio: row.bio,
    profile_image_url: row.profile_image_url,
    address: row.address,
    address_verified: row.address_verified,
    links: [...row.authenticated_links, ...row.unauthenticated_links],
  }));
}

export interface StartedVerification {
  sessionId: string;
  profileId: number;
  memo: string;
  uri: string;
}

export async function startVerification(username: string): Promise<Reply<StartedVerification>> {
  const { status, json } = await call("/api/profile/verification", { username });
  if (json.ok) return { ok: true, data: json.data };
  return { ok: false, status, error: json.error || "Could not start verification." };
}

/**
 * Check the code and save the edits. Only `ok: true` proves control of the profile.
 * `linksSaved` is false when the code was right but some links were not saved.
 */
export async function confirmVerification(
  sessionId: string,
  code: string,
  edits: ProfileEdits,
): Promise<Reply<{ linksSaved: boolean }>> {
  const { status, json } = await call("/api/profile/verification", { sessionId, code, edits });
  if (status === 200 && json.data?.status === "verified") {
    if (!json.ok) console.error("Verified, but some links were not saved:", json.error);
    return { ok: true, data: { linksSaved: json.ok } };
  }
  return { ok: false, status, error: json.error || "Verification failed." };
}
