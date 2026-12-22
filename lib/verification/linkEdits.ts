import "server-only";

import type { ProfileEditsPayload } from "@/lib/api/types";
import { checkProfileLink, MAX_PROFILE_LINKS } from "@/lib/profile/profileRules";

export interface StoredLink {
  id: number;
  url: string;
  label: string | null;
  platform: string | null;
  is_verified: boolean | null;
}

interface LinkValues {
  url: string;
  label: string;
  platform: string;
  is_verified: boolean;
  verified_at: string | null;
}

export type LinkChange =
  | { kind: "delete"; id: number }
  | { kind: "update"; id: number; values: Partial<LinkValues> }
  | { kind: "insert"; values: LinkValues };

/**
 * Turn submitted link edits into database changes, or explain what is wrong.
 * Nothing is written here, so a refused edit leaves the profile untouched.
 *
 * A verified badge belongs to one URL: changing the URL removes it.
 */
export function planLinkEdits(
  edits: ProfileEditsPayload["links"],
  stored: StoredLink[]
): { ok: true; changes: LinkChange[] } | { ok: false; error: string } {
  if (edits === undefined || edits === null) return { ok: true, changes: [] };
  if (!Array.isArray(edits) || edits.length > stored.length + MAX_PROFILE_LINKS) {
    return { ok: false, error: "Invalid links." };
  }

  const byId = new Map(stored.map((link) => [link.id, link]));
  const deleted = new Set<number>();
  const changes: LinkChange[] = [];
  let added = 0;
  // PGPZ sign-in adds one proof link, which must fit on a full profile too.
  let hasPgpzLink = stored.some((link) => link.platform === "PGPZ");

  for (const edit of edits) {
    const current = edit?.id ? byId.get(edit.id) : undefined;
    if (edit?.id && !current) {
      if (edit._delete) continue; // Already gone.
      return { ok: false, error: "A link you edited no longer exists. Please refresh and try again." };
    }

    if (edit?._delete) {
      if (current && !deleted.has(current.id)) {
        deleted.add(current.id);
        changes.push({ kind: "delete", id: current.id });
      }
      continue;
    }

    // Same URL: keep the badge, and leave older links alone even if they break newer rules.
    const sameUrl = current && current.url === edit.url;
    if (sameUrl && current.is_verified) continue;

    const checked = checkProfileLink(edit);
    if (!checked.ok) {
      if (sameUrl) continue;
      return { ok: false, error: checked.error };
    }
    const { isPgpzProof, ...link } = checked.link;
    if (current?.is_verified && link.url === current.url) continue;
    const values: LinkValues = {
      ...link,
      is_verified: isPgpzProof,
      verified_at: isPgpzProof ? new Date().toISOString() : null,
    };

    if (current) {
      changes.push({ kind: "update", id: current.id, values });
    } else {
      if (!isPgpzProof || hasPgpzLink) added += 1;
      hasPgpzLink ||= isPgpzProof;
      changes.push({ kind: "insert", values });
    }
  }

  // Someone already over the limit can still edit and delete.
  if (added > 0 && stored.length - deleted.size + added > MAX_PROFILE_LINKS) {
    return { ok: false, error: `A profile can have up to ${MAX_PROFILE_LINKS} links.` };
  }
  return { ok: true, changes };
}
