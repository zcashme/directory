import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import { orQuote } from "@/lib/supabase/postgrest";
import type { Profile } from "@/lib/profile/types";
import { fetchLinksForProfileId } from "@/lib/profile/linksRepository";
import { PROFILE_SUFFIX_RE } from "@/lib/zns/slugs";

const normalize = (value: string = ""): string =>
  value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "");

function pickNameMatch(candidates: Profile[], name: string): Profile | null {
  const matching = candidates.filter(
    (p) => normalize(p.name ?? "") === normalize(name) || normalize(p.slug ?? "") === normalize(name)
  );
  if (!matching.length) return null;
  const verified = matching.find(
    (p) => p.address_verified || (p.verified_links_count ?? 0) > 0 || p.links?.some((l: { is_verified: boolean }) => l.is_verified)
  );
  return verified || matching.slice().sort((a, b) => (a.id ?? 0) - (b.id ?? 0))[0];
}

async function findProfileByName(supabase: any, name: string): Promise<Profile | null> {
  const nameAsSpace = name.replace(/_/g, " ");
  const { data } = await supabase
    .from("zcasher_searchable")
    .select("*")
    .or(`name.ilike.${orQuote(nameAsSpace)},name.ilike.${orQuote(name)},slug.eq.${orQuote(name)}`)
    .limit(20);
  return pickNameMatch((data ?? []) as Profile[], name);
}

async function fetchRowById(supabase: any, id: number): Promise<Profile | null> {
  const { data } = await supabase
    .from("zcasher_searchable")
    .select("*")
    .eq("id", id)
    .limit(1)
    .maybeSingle();
  return (data as Profile) ?? null;
}

async function hydrateProfile(
  supabase: NonNullable<ReturnType<typeof createSupabaseServerClient>>,
  profile: Profile
): Promise<Profile> {
  const { data: profileLinks } = await fetchLinksForProfileId(supabase, profile.id);
  profile.links = profileLinks;
  return profile;
}

export const fetchProfileForId = cache(async function fetchProfileForId(id: number): Promise<Profile | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;

  const data = await fetchRowById(supabase, id);
  if (!data) return null;
  return hydrateProfile(supabase, data);
});

export const fetchProfileForSlug = cache(async function fetchProfileForSlug(rawSlug: string): Promise<Profile | null> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;

  const slug = decodeURIComponent(rawSlug ?? "").trim().toLowerCase();
  if (!slug) return null;

  let profile: Profile | null = null;

  // Try exact slug match first
  const { data } = await supabase
    .from("zcasher_searchable")
    .select("*")
    .eq("slug", slug)
    .limit(1)
    .maybeSingle();
  profile = data || null;

  // Try username-discriminator pattern (e.g., zooko-132)
  // Only for single-dash patterns (exclude multi-dash like "my-profile-name-123")
  if (!profile) {
    const dashMatch = slug.match(PROFILE_SUFFIX_RE);
    if (dashMatch?.groups?.id && dashMatch.groups.base) {
      const id = parseInt(dashMatch.groups.id, 10);
      const username = dashMatch.groups.base;

      const data = await fetchRowById(supabase, id);

      // Validate that the username matches the discriminator
      if (data && normalize(data.name ?? "") === normalize(username)) {
        profile = data;
      } else {
        // If discriminator doesn't exist or username doesn't match, fall back to username search
        profile = await findProfileByName(supabase, username);
      }
    }
  }

  // Try name-based search
  if (!profile) {
    profile = await findProfileByName(supabase, slug);
  }

  if (!profile) return null;
  return hydrateProfile(supabase, profile);
});
