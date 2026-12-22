"use server";

import { createProfile, insertProfileLinks } from "@/lib/signup/createProfile";
import { getUsernameError, getUsernameJoinAvailability } from "@/lib/zns/availability";
import { checkProfileLink, getProfileTextError, MAX_PROFILE_LINKS } from "@/lib/profile/profileRules";
import type {
  CreateProfileResponse,
  CheckUsernameAvailabilityResponse,
  CreateProfilePayload,
} from "@/lib/api/types";
import { isValidSignupAddress, SIGNUP_ADDRESS_ERROR } from "./addressValidation";

function getLinksError(links: unknown): string | null {
  if (links === undefined) return null;
  if (!Array.isArray(links)) return "Invalid links.";
  if (links.length > MAX_PROFILE_LINKS) return `A profile can have up to ${MAX_PROFILE_LINKS} links.`;
  for (const link of links) {
    const checked = checkProfileLink(link);
    if (!checked.ok) return checked.error;
  }
  return null;
}

/**
 * Server Action for creating a new profile and its links.
 * Links only ever go to the profile created here, never to an ID from the caller.
 * Used by AddUserForm component
 */
export async function createProfileAction(profileData: CreateProfilePayload): Promise<CreateProfileResponse> {
  try {
    if (!isValidSignupAddress(profileData.address)) {
      return { ok: false, error: SIGNUP_ADDRESS_ERROR };
    }
    const problem =
      (await getUsernameError(profileData.name)) ?? getProfileTextError(profileData) ?? getLinksError(profileData.links);
    if (problem) return { ok: false, error: problem };

    const { data, error } = await createProfile(profileData);

    if (error || !data) {
      return {
        ok: false,
        error: error?.message || "Failed to create profile",
      };
    }

    if (profileData.links?.length) {
      try {
        await insertProfileLinks(data.id, profileData.links);
      } catch (linkError) {
        // The profile exists, so signup still succeeds. Links can be added later.
        console.error("Signup links failed:", linkError);
      }
    }

    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error: String((error as Error)?.message || error),
    };
  }
}

/**
 * Server Action for checking username availability and verified ownership collisions.
 */
export async function checkUsernameAvailabilityAction(
  username: string,
  currentProfileId?: number
): Promise<CheckUsernameAvailabilityResponse> {
  try {
    if (!username || typeof username !== "string" || !username.trim()) {
      return {
        ok: true,
        exists: false,
        verified_exists: false,
        taken_by_other_verified: false,
        zns_owned: false,
        waitlist_count: 0,
        valid: false,
        normalized: "",
        protected: false,
      };
    }

    const availability = await getUsernameJoinAvailability(username, currentProfileId);
    return {
      ok: true,
      exists: availability.exists,
      verified_exists: availability.verifiedExists,
      taken_by_other_verified: availability.takenByOtherVerified,
      zns_owned: availability.znsOwned,
      waitlist_count: availability.waitlistCount,
      valid: availability.valid,
      normalized: availability.normalized,
      protected: availability.protected,
    };
  } catch (error) {
    return {
      ok: false,
      error: String((error as Error)?.message || error),
      exists: false,
      verified_exists: false,
      taken_by_other_verified: false,
      zns_owned: false,
      waitlist_count: 0,
      valid: false,
      normalized: "",
      protected: false,
    };
  }
}
