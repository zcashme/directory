import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import { orQuote } from "@/lib/supabase/postgrest";
import { jsonResponse } from "@/lib/api/response";
import { checkProfileLink } from "@/lib/profile/profileRules";
import { getPublicPaymentAddress, isZnsActiveProfile } from "@/lib/profile/profileUtils";
import { normalizeSocialUsername, type SocialPlatform } from "@/lib/profile/usernameNormalizer";
import { resolveProfileSlug } from "@/lib/profile/usernameResolution";
import { extractProviderHandleFromUrl, getProviderKeyForPlatform } from "@/ui/links/providers";

const CACHE_SECONDS = 300;

const PLATFORM_ALIASES = new Map<string, SocialPlatform>(Object.entries({
  x: "X",
  twitter: "X",
  github: "GitHub",
  instagram: "Instagram",
  reddit: "Reddit",
  linkedin: "LinkedIn",
  discord: "Discord",
  tiktok: "TikTok",
  bluesky: "Bluesky",
  mastodon: "Mastodon",
  snapchat: "Snapchat",
  telegram: "Telegram",
} as const));

/**
 * True when the URL is this account's page. Labels are never compared: Discord
 * labels are typed by the user, so a match there proves nothing.
 */
function isAccountUrl(url: string, platform: SocialPlatform, handle: string): boolean {
  // Read the URL as verification did when it granted the badge.
  const providerKey = getProviderKeyForPlatform(platform);
  let account = providerKey && extractProviderHandleFromUrl(url, providerKey);
  if (!account) {
    const checked = checkProfileLink({ url });
    if (checked.ok && checked.link.platform === platform) account = checked.link.label;
  }
  return account?.toLowerCase() === handle.toLowerCase();
}

export async function GET(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const rawPlatform = (searchParams.get("platform") || "").trim().toLowerCase();
  const rawHandle = searchParams.get("handle") || "";

  const platform = PLATFORM_ALIASES.get(rawPlatform);
  if (!platform) {
    return jsonResponse({ error: "unsupported_platform", address: null, handle: null }, 400);
  }

  const handle = normalizeSocialUsername(rawHandle, platform);
  // Also keeps the LIKE wildcards % and * out of the query below.
  if (!/^[a-z0-9._-]{1,64}$/i.test(handle)) {
    return jsonResponse({ error: "invalid_handle", address: null, handle: null }, 400);
  }

  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return jsonResponse({ error: "server_misconfigured", address: null, handle }, 500);
  }

  // Narrow by URL in the database, then compare exactly in isAccountUrl.
  const escaped = handle.replace(/[\\_]/g, "\\$&");
  const urlFilter = [`/${escaped}`, `/@${escaped}`]
    .flatMap((path) => [`%${path}`, `%${path}/%`, `%${path}?%`, `%${path}#%`])
    .concat("%\\%%") // Any percent-encoded URL: its handle may be spelled differently.
    .map((pattern) => `url.ilike.${orQuote(pattern)}`)
    .join(",");

  const { data: links, error: linksError } = await supabase
    .from("zcasher_links")
    .select("zcasher_id,url")
    .eq("platform", platform)
    .eq("is_verified", true)
    .or(urlFilter)
    .order("id", { ascending: true })
    .limit(100);

  if (linksError) {
    return jsonResponse({ error: "lookup_failed", address: null, handle }, 500);
  }

  const matches = (links ?? []).filter((link) => isAccountUrl(link.url, platform, handle));
  if (!matches.length) {
    return jsonResponse({ error: "not_found", address: null, handle }, 404);
  }

  const { data: profiles, error: profileError } = await supabase
    .from("zcasher")
    .select("id,address,name,address_verified,slug,zns_name,zns_active")
    .in("id", [...new Set(matches.map((link) => link.zcasher_id))]);

  if (profileError || !profiles?.length) {
    return jsonResponse({ error: "profile_lookup_failed", address: null, handle }, 500);
  }

  const payable = profiles
    .filter((candidate) => candidate.address?.trim())
    .sort((a, b) => Number(!!b.address_verified) - Number(!!a.address_verified) || a.id - b.id);

  // Badges outlive a handle changing hands, so do not guess which owner is current.
  if (new Set(payable.map((candidate) => candidate.address.trim())).size > 1) {
    return jsonResponse({ error: "ambiguous_handle", address: null, handle }, 409);
  }
  const [profile] = payable;

  let address = getPublicPaymentAddress(profile);

  // A Zcash Name's address can change on chain, so ask the registry as /api/lookup does.
  if (profile && isZnsActiveProfile(profile)) {
    const resolved = await resolveProfileSlug(profile.zns_name || profile.slug || profile.name);
    if (resolved.kind === "profile" && resolved.profile.zns_resolution === "unavailable") {
      return jsonResponse({ error: "zns_unavailable", address: null, handle }, 503);
    }
    address = resolved.kind === "profile" && resolved.profile.id === profile.id
      ? getPublicPaymentAddress(resolved.profile)
      : null;
  }

  if (!profile || !address) {
    return jsonResponse({ error: "address_missing", address: null, handle }, 404);
  }

  return jsonResponse(
    {
      link: {
        platform: platform.toLowerCase(),
        handle,
        url: matches.find((link) => link.zcasher_id === profile.id)?.url,
        is_verified: true,
      },
      address,
      profile_name: profile.name,
      address_verified: !!profile.address_verified,
    },
    200,
    CACHE_SECONDS
  );
}
