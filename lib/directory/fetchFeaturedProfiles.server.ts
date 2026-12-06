import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import { enrichLink } from "@/lib/profile/profileLinks";
import type { Profile, EnrichedProfileLink } from "@/lib/profile/types";
import { fetchLinksByProfileIds } from "@/lib/profile/linksRepository";

function hasNonEmptyText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export async function fetchFeaturedProfilesServer(limit: number = 6): Promise<Profile[]> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return [];

  const { data: profiles } = await supabase
    .from("zcasher_searchable")
    .select("*")
    .eq("featured", true)
    .eq("address_verified", true)
    .not("profile_image_url", "is", null)
    .not("bio", "is", null);

  if (!profiles || profiles.length === 0) return [];

  const eligibleCandidates = profiles.filter((profile) =>
    profile.address_verified === true &&
    hasNonEmptyText(profile.profile_image_url) &&
    hasNonEmptyText(profile.bio)
  );

  if (eligibleCandidates.length === 0) return [];

  // Get all profile IDs
  const profileIds = eligibleCandidates.map((p) => p.id).filter((id): id is number => id !== null);

  // Fetch all links for these profiles (theme, slug and ZNS fields come with the view row)
  const linksByProfileId: Record<number, EnrichedProfileLink[]> = {};
  if (profileIds.length > 0) {
    const { data: linksById } = await fetchLinksByProfileIds(supabase, profileIds);
    linksById.forEach((links, id) => {
      linksByProfileId[id] = links.map(enrichLink);
    });
  }

  const enriched = eligibleCandidates.map((p): Profile => {
    const linkList = linksByProfileId[p.id] || [];
    const linkVerifiedCount =
      p.verified_links_count ?? linkList.filter((l) => l.is_verified).length;

    return {
      ...p,
      links: linkList,
      verified_links_count: linkVerifiedCount,
    } as Profile;
  });

  const eligibleProfiles = enriched.filter((profile) => profile.address_verified === true && (profile.links?.length ?? 0) > 0);

  return eligibleProfiles.sort(() => Math.random() - 0.5).slice(0, limit);
}
