import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";

export const AVATAR_BUCKET = "zcashme";
export const AVATAR_FOLDER = "avatars";
export const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024;
export const ALLOWED_AVATAR_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
export const ALLOWED_AVATAR_EXTENSIONS = new Set(["jpg", "png"]);

/** Canonical avatar path: avatars/{id}_zmp.png */
export function avatarPath(profileId: number): string {
  return `${AVATAR_FOLDER}/${profileId}_zmp.png`;
}

export async function removeExistingAvatar(
  supabase: NonNullable<ReturnType<typeof createSupabaseServerClient>>,
  profileId: number
): Promise<{ ok: boolean; error?: string }> {
  const prefix = `${profileId}_zmp`;
  const { data: files, error: listError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .list(AVATAR_FOLDER, { limit: 200, search: prefix });

  if (listError) {
    return { ok: false, error: listError.message || "Failed to list existing avatars." };
  }

  const targets = (files || [])
    .map((f) => f.name)
    .filter((name) => new RegExp(`^${profileId}_zmp\\.[^./]+$`, "i").test(name))
    .map((name) => `${AVATAR_FOLDER}/${name}`);

  if (targets.length === 0) return { ok: true };

  const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove(targets);
  if (removeError) {
    return { ok: false, error: removeError.message || "Failed to remove previous avatar." };
  }
  return { ok: true };
}
