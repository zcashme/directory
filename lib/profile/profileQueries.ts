import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import { normalizeUsernameForCompare } from "@/lib/profile/usernamePolicy";

/**
 * Get total count of all profiles
 */
export async function getProfileCount(): Promise<number> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return 0;

  const { count, error } = await supabase
    .from("zcasher")
    .select("id", { count: "exact", head: true });

  if (error) {
    return 0;
  }

  return count ?? 0;
}

export interface UsernameAvailability {
  exists: boolean;
  verifiedExists: boolean;
  takenByOtherVerified: boolean;
}

export async function getUsernameAvailability(
  username: string,
  currentProfileId?: number
): Promise<UsernameAvailability> {
  if (!username || !username.trim()) {
    return { exists: false, verifiedExists: false, takenByOtherVerified: false };
  }

  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return { exists: false, verifiedExists: false, takenByOtherVerified: false };
  }

  const compareTarget = normalizeUsernameForCompare(username);
  const { data, error } = await supabase
    .from("zcasher")
    .select("id,name,address_verified")
    .ilike("name", username.trim());

  if (error || !Array.isArray(data)) {
    // Never report a name as free when it could not be checked.
    throw new Error("Could not check username availability. Please try again.");
  }

  const matches = data.filter((row: { name?: string }) =>
    normalizeUsernameForCompare(row.name ?? "") === compareTarget
  );
  const exists = matches.length > 0;
  const verifiedMatches = matches.filter((row: { address_verified?: boolean }) =>
    row.address_verified === true
  );
  const verifiedExists = verifiedMatches.length > 0;
  const takenByOtherVerified = verifiedMatches.some((row: { id?: number }) =>
    typeof currentProfileId === "number" ? row.id !== currentProfileId : true
  );

  return { exists, verifiedExists, takenByOtherVerified };
}

/**
 * Count profiles whose name is the same as `name`, using the same comparison as
 * username checks (case-insensitive; spaces and underscores equivalent).
 * `ilike` only narrows the candidates: `_` in it matches any character.
 */
export async function getDuplicateNameCount(name: string): Promise<number> {
  if (!name || !name.trim()) return 0;

  const supabase = createSupabaseServerClient();
  if (!supabase) return 0;

  const { data, error } = await supabase
    .from("zcasher")
    .select("id,name")
    .ilike("name", name.trim());

  if (error || !Array.isArray(data)) {
    return 0;
  }

  const target = normalizeUsernameForCompare(name);
  return data.filter((row: { name?: string }) =>
    normalizeUsernameForCompare(row.name ?? "") === target
  ).length;
}
