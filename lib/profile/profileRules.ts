/**
 * What a profile may contain. Signup and verified edits both check these on the
 * server; the forms check the same limits so people see a problem before paying.
 */

import { derivePlatform, extractDomain } from "@/lib/profile/profileLinks";
import { isValidUrl, normalizeUrl } from "@/lib/profile/urlValidation";

export const MAX_DISPLAY_NAME_LENGTH = 32;
export const MAX_BIO_LENGTH = 100;
export const MAX_PROFILE_LINKS = 20;
const MAX_LABEL_LENGTH = 64;

const TEXT_FIELDS = [
  ["display_name", "Display name", MAX_DISPLAY_NAME_LENGTH],
  ["bio", "Bio", MAX_BIO_LENGTH],
  ["nearest_city_name", "City", 100],
  ["country", "Country", 60],
  ["iso2", "Country code", 2],
] as const;

export type ProfileTextFields = Partial<Record<(typeof TEXT_FIELDS)[number][0], unknown>>;

/** Check the text fields that are present. Returns what is wrong, or null. */
export function getProfileTextError(fields: ProfileTextFields): string | null {
  for (const [field, label, max] of TEXT_FIELDS) {
    const value = fields[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") return `${label} must be text.`;
    if (value.trim().length > max) return `${label} must be ${max} characters or less.`;
  }
  return null;
}

/** Path of a profile page on each site. Any other page is saved as a plain link. */
const PROFILE_PATHS: Record<string, RegExp> = {
  X: /^\/@?([^/]+)\/?$/,
  GitHub: /^\/([^/]+)\/?$/,
  Instagram: /^\/([^/]+)\/?$/,
  Reddit: /^\/(?:user|u)\/([^/]+)\/?$/,
  LinkedIn: /^\/in\/([^/]+)\/?$/,
  Discord: /^\/users\/([^/]+)\/?$/,
  TikTok: /^\/@([^/]+)\/?$/,
  Bluesky: /^\/profile\/([^/]+)\/?$/,
  Mastodon: /^\/@([^/]+)\/?$/,
  Snapchat: /^\/(?:add\/|@)([^/]+)\/?$/,
  Telegram: /^\/([^/]+)\/?$/,
  PGPZ: /^\/challenge\/(PGPZ-[0-9A-F]{10})\/?$/,
};

function getHandle(platform: string, pathname: string): string | null {
  const segment = PROFILE_PATHS[platform]?.exec(pathname)?.[1];
  if (!segment) return null;
  try {
    const handle = decodeURIComponent(segment);
    return /[\s/\\]/.test(handle) ? null : handle;
  } catch {
    return null;
  }
}

export interface CheckedLink {
  url: string;
  label: string;
  platform: string;
  /** The URL is a PGPZ proof, which PGPZ checks itself, so it needs no sign-in. */
  isPgpzProof: boolean;
}

/**
 * Check a submitted link and work out how it is stored. The platform and label
 * come from the URL, so a link cannot claim to be a site or account it is not.
 */
export function checkProfileLink(link: unknown): { ok: true; link: CheckedLink } | { ok: false; error: string } {
  const { url: rawUrl, label: rawLabel } = (link ?? {}) as { url?: unknown; label?: unknown };
  if (typeof rawUrl !== "string") return { ok: false, error: "Enter a URL." };

  const { valid, reason } = isValidUrl(rawUrl);
  if (!valid) return { ok: false, error: reason ?? "URL is not correctly formatted." };
  // Use the address browsers will open: "/alice/../bob" is really "/bob".
  const parsed = new URL(normalizeUrl(rawUrl.trim()));
  const url = parsed.href;

  const site = derivePlatform(url);
  const handle = getHandle(site, parsed.pathname);
  const platform = handle ? site : "Other";

  // Discord URLs hold a number, so only Discord names are typed in.
  const typedLabel = platform === "Discord" && typeof rawLabel === "string" ? rawLabel.trim() : "";
  const label = (typedLabel || handle || extractDomain(url)).slice(0, MAX_LABEL_LENGTH);
  return { ok: true, link: { url, label, platform, isPgpzProof: platform === "PGPZ" } };
}
