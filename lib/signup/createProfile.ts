import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import type { Profile } from "@/lib/profile/types";
import type { CreateProfilePayload, ProfileLinkInput } from "@/lib/api/types";
import { checkProfileLink } from "@/lib/profile/profileRules";

interface CreateProfileResult {
  data: Profile | null;
  error: Error | null;
}

export async function createProfile(profileData: CreateProfilePayload): Promise<CreateProfileResult> {
  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return { data: null, error: new Error("Supabase client not available") };
  }

  return supabase.from("zcasher").insert([{
    name: profileData.name,
    display_name: profileData.display_name?.trim() || null,
    bio: profileData.bio?.trim() || null,
    address: profileData.address.trim(),
    nearest_city_name: profileData.nearest_city_name?.trim() || null,
    country: profileData.country?.trim() || null,
    iso2: profileData.iso2?.trim() || null,
    created_at: new Date().toISOString(),
  }]).select().single();
}

export async function insertProfileLinks(zcasherId: number, links: ProfileLinkInput[]): Promise<void> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return;

  for (const entry of links) {
    const checked = checkProfileLink(entry);
    if (!checked.ok) continue;
    const { url, label, platform } = checked.link;
    await supabase.from("zcasher_links").insert([{ zcasher_id: zcasherId, label, url, platform, is_verified: false }]);
  }
}
