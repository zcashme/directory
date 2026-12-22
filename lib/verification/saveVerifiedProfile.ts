import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import type { ConfirmOtpResponse, ProfileEditsPayload } from "@/lib/api/types";
import { getUsernameError } from "@/lib/zns/availability";
import { INVALID_USERNAME_ERROR, znsUpdateHref } from "@/lib/zns/name";
import { resolveZnsName, ZnsUnavailableError } from "@/lib/zns/client";
import { getProfileTextError } from "@/lib/profile/profileRules";
import { planLinkEdits, type StoredLink } from "@/lib/verification/linkEdits";
import { getVerificationAddressError } from "@/lib/profile/zcashAddress";
import {
  getProfileCardTheme,
  getProfileCardBorder,
  getProfilePageBackground,
  normalizeProfileCardBorderId,
  normalizeProfileCardThemeSelectionId,
  normalizeProfilePageBackgroundId,
  normalizeProfileThemePackageSelectionId,
} from "@/lib/profile/profileCardTheme";
import {
  AVATAR_BUCKET,
  AVATAR_FOLDER,
  MAX_AVATAR_SIZE_BYTES,
  ALLOWED_AVATAR_MIME_TYPES,
  ALLOWED_AVATAR_EXTENSIONS,
  avatarPath,
  removeExistingAvatar,
} from "@/lib/profile/avatarStorage";

const AVATAR_HISTORY_FOLDER = "avatar_history";

function isTruthyLikeAddressVerified(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "yes" || normalized === "1" || normalized === "y" || normalized === "t";
  }
  return false;
}

function formatTimestamp(): string {
  const d = new Date();
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function copyAvatarToHistory(
  supabase: NonNullable<ReturnType<typeof createSupabaseServerClient>>,
  profileId: number
): Promise<void> {
  const prefix = `${profileId}_zmp`;
  const { data: files } = await supabase.storage
    .from(AVATAR_BUCKET)
    .list(AVATAR_FOLDER, { limit: 200, search: prefix });

  const existing = (files || [])
    .map((f) => f.name)
    .filter((name) => new RegExp(`^${profileId}_zmp\\.[^./]+$`, "i").test(name));

  for (const name of existing) {
    const srcPath = `${AVATAR_FOLDER}/${name}`;
    const ext = name.includes(".") ? name.substring(name.lastIndexOf(".")) : "";
    const historyPath = `${AVATAR_HISTORY_FOLDER}/${profileId}_zmp_${formatTimestamp()}${ext}`;

    const { data } = await supabase.storage.from(AVATAR_BUCKET).download(srcPath);
    if (!data) continue;

    const bytes = new Uint8Array(await data.arrayBuffer());
    await supabase.storage.from(AVATAR_BUCKET).upload(historyPath, bytes, {
      contentType: data.type || "application/octet-stream",
      upsert: false,
    });
  }
}

function decodeBase64ToBytes(base64Data: string): Uint8Array | null {
  try {
    const normalized = base64Data.replace(/\s+/g, "");
    const buffer = Buffer.from(normalized, "base64");
    if (!buffer || buffer.length === 0) return null;
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

/**
 * Mark a profile's address verified and apply its edits (or delete it).
 *
 * Does NOT check the verification code. Only call this after the confirm route
 * has proved the caller controls verifiedAddress.
 */
export async function saveVerifiedProfile(
  profileId: number,
  verifiedAddress: string,
  edits?: ProfileEditsPayload
): Promise<ConfirmOtpResponse> {
  try {
    const supabase = createSupabaseServerClient();
    if (!supabase) {
      return {
        ok: false,
        error: "Database connection unavailable",
        data: { status: "error" },
      };
    }

    // Verify address matches profile
    const { data: profile, error: fetchError } = await supabase
      .from("zcasher")
      .select("address, name, display_name, bio, slug, nearest_city_name, category, iso2, country, first_verified_at, created_at, profile_theme_package, zns_active, zns_name")
      .eq("id", profileId)
      .single();

    if (fetchError || !profile) {
      return { ok: false, error: "Profile not found", data: { status: "error" } };
    }

    const znsActive = isTruthyLikeAddressVerified(profile.zns_active);
    let expectedAddress = profile.address as string;
    if (znsActive) {
      try {
        const live = await resolveZnsName(String(profile.zns_name || profile.name || ""));
        if (!live?.address) {
          return {
            ok: false,
            error: "This Zcash Name is not currently registered.",
            data: { status: "invalid" },
          };
        }
        expectedAddress = live.address;
      } catch (error) {
        if (error instanceof ZnsUnavailableError) {
          return {
            ok: false,
            error: "Cannot verify this profile while Zcash Names is unavailable.",
            data: { status: "error" },
          };
        }
        throw error;
      }
    }

    if (verifiedAddress !== expectedAddress) {
      return {
        ok: false,
        error: "Address mismatch. The verification memo does not match this profile.",
        data: { status: "invalid" },
      };
    }

    const refuse = (error: string): ConfirmOtpResponse => ({ ok: false, error, data: { status: "invalid" } });

    if (edits?.name !== undefined && typeof edits.name !== "string") return refuse(INVALID_USERNAME_ERROR);

    // An explicitly cleared username means profile deletion, as promised by
    // the editor. Never perform this before proving ownership of its address.
    if (edits?.name !== undefined && edits.name.trim() === "") {
      if (znsActive || profile.zns_name) {
        return {
          ok: false,
          error: "This username is bound to a Zcash Name and cannot be deleted here.",
          data: { status: "invalid" },
        };
      }

      // Delete the source row, rather than blanking fields or hiding only a
      // search result. The database handles dependent records transactionally.
      const { data: deleted, error: deleteError } = await supabase
        .from("zcasher")
        .delete()
        .eq("id", profileId)
        .eq("address", expectedAddress)
        .select("id")
        .single();

      if (deleteError || !deleted) {
        return {
          ok: false,
          error: "Could not delete your profile. Please try again.",
          data: { status: "error" },
        };
      }

      return { ok: true, data: { status: "deleted" } };
    }

    // Check every edit before writing anything, so a refused edit changes nothing
    // and the owner can fix it and send the same code again.
    const textError = getProfileTextError(edits ?? {});
    if (textError) return refuse(textError);
    // Never fetch an image from an address the caller chose.
    if (edits?.profile_image_url) return refuse("Upload a picture instead of linking to one.");

    if (edits?.name?.trim() && edits.name !== profile.name) {
      const nameError = await getUsernameError(edits.name, profileId, profile.name as string);
      if (nameError) return refuse(nameError);
    }

    const { data: storedLinks, error: storedLinksError } = await supabase
      .from("zcasher_links")
      .select("id, url, label, platform, is_verified")
      .eq("zcasher_id", profileId);
    if (storedLinksError) throw new Error(`Link lookup failed: ${storedLinksError.message}`);
    const linkPlan = planLinkEdits(edits?.links, (storedLinks ?? []) as StoredLink[]);
    if (!linkPlan.ok) return refuse(linkPlan.error);

    // --- Apply profile update -----------------------------------------------
    const now = new Date().toISOString();
    const profileUpdate: Record<string, unknown> = {
      address_verified: true,
      last_verified_at: now,
      ...(profile.first_verified_at ? {} : { first_verified_at: now }),
    };

    // Check the new address before anything is changed.
    if (edits?.address !== undefined) {
      const nextAddress = String(edits.address ?? "").trim();
      const addressError = znsActive
        ? `This payment address is controlled by Zcash Names. Update it at ${znsUpdateHref(String(profile.zns_name || profile.name || ""))}.`
        : getVerificationAddressError(nextAddress);
      if (addressError) return { ok: false, error: addressError, data: { status: "invalid" } };
      profileUpdate.address = nextAddress;
    }

    let uploadedAvatarUrl: string | null = null;
    const removeProfileImage = edits?.remove_profile_image === true;

    if (removeProfileImage && edits?.avatar_upload) {
      return {
        ok: false,
        error: "Cannot delete and upload a profile image in the same verification.",
        data: { status: "invalid" },
      };
    }

    if (edits) {
      if (edits.name !== undefined) {
        if (znsActive) {
          return {
            ok: false,
            error: "This username is bound to a Zcash Name and cannot be changed here.",
            data: { status: "invalid" },
          };
        }
        profileUpdate.name = edits.name;
      }
      if (edits.display_name !== undefined) profileUpdate.display_name = edits.display_name?.trim() || null;
      if (edits.bio !== undefined) profileUpdate.bio = edits.bio?.trim() || null;
      const currentThemePackageSelection = normalizeProfileThemePackageSelectionId(profile.profile_theme_package);
      let activeThemePackage: "maxi_theme" | null = currentThemePackageSelection === "maxi_theme" ? "maxi_theme" : null;

      if (znsActive && edits.profile_theme_package !== undefined) {
        const normalizedThemePackage = normalizeProfileThemePackageSelectionId(edits.profile_theme_package);
        if (!normalizedThemePackage && edits.profile_theme_package !== "") {
          return {
            ok: false,
            error: "Unsupported profile theme package.",
            data: { status: "invalid" },
          };
        }
        if (normalizedThemePackage === "none") {
          profileUpdate.profile_theme_package = null;
          activeThemePackage = null;
        } else {
          profileUpdate.profile_theme_package = normalizedThemePackage ?? null;
          activeThemePackage = normalizedThemePackage === "maxi_theme" ? "maxi_theme" : null;
        }
      }

      if (znsActive && activeThemePackage === "maxi_theme") {
        profileUpdate.profile_card_theme = null;
        profileUpdate.profile_page_bkgd = null;
        profileUpdate.profile_card_border = null;
      }

      if (znsActive && activeThemePackage !== "maxi_theme" && edits.profile_card_theme !== undefined) {
        const normalizedThemeId = normalizeProfileCardThemeSelectionId(edits.profile_card_theme);
        if (!normalizedThemeId && edits.profile_card_theme !== "") {
          return {
            ok: false,
            error: "Unsupported profile card theme.",
            data: { status: "invalid" },
          };
        }
        if (normalizedThemeId === "none") {
          profileUpdate.profile_card_theme = null;
        } else {
          const selectedTheme = getProfileCardTheme(normalizedThemeId);
          profileUpdate.profile_card_theme = selectedTheme?.id ?? null;
        }
      }
      if (znsActive && activeThemePackage !== "maxi_theme" && edits.profile_page_bkgd !== undefined) {
        const normalizedBackgroundId = normalizeProfilePageBackgroundId(edits.profile_page_bkgd);
        if (!normalizedBackgroundId && edits.profile_page_bkgd !== "") {
          return {
            ok: false,
            error: "Unsupported profile page background.",
            data: { status: "invalid" },
          };
        }
        if (normalizedBackgroundId === "none") {
          profileUpdate.profile_page_bkgd = null;
        } else {
          const selectedBackground = getProfilePageBackground(normalizedBackgroundId);
          profileUpdate.profile_page_bkgd = selectedBackground?.id ?? null;
        }
      }
      if (znsActive && activeThemePackage !== "maxi_theme" && edits.profile_card_border !== undefined) {
        const normalizedBorderId = normalizeProfileCardBorderId(edits.profile_card_border);
        if (!normalizedBorderId && edits.profile_card_border !== "") {
          return {
            ok: false,
            error: "Unsupported profile card border.",
            data: { status: "invalid" },
          };
        }
        if (normalizedBorderId === "none") {
          profileUpdate.profile_card_border = null;
        } else {
          const selectedBorder = getProfileCardBorder(normalizedBorderId);
          profileUpdate.profile_card_border = selectedBorder?.id ?? null;
        }
      }
      // Checked above: only an empty value gets this far. An upload below replaces it.
      if (edits.profile_image_url !== undefined) profileUpdate.profile_image_url = null;
      if (edits.nearest_city_name !== undefined) {
        const nextCity = (edits.nearest_city_name ?? "").trim();
        profileUpdate.nearest_city_name = nextCity || null;
      }
      if (edits.country !== undefined) {
        const nextCountry = (edits.country ?? "").trim();
        profileUpdate.country = nextCountry || null;
      }
      if (edits.iso2 !== undefined) {
        const nextIso2 = (edits.iso2 ?? "").trim().toUpperCase();
        profileUpdate.iso2 = nextIso2 || null;
      }
    }

    // Pictures are stored last, once every other edit has been accepted.
    if (removeProfileImage) {
      await copyAvatarToHistory(supabase, profileId);
      const removeExisting = await removeExistingAvatar(supabase, profileId);
      if (!removeExisting.ok) {
        return {
          ok: false,
          error: removeExisting.error || "Failed to delete profile image.",
          data: { status: "error" },
        };
      }
      profileUpdate.profile_image_url = null;
    }

    if (!removeProfileImage && edits?.avatar_upload) {
      const { mimeType, extension, base64Data, sizeBytes, width, height } = edits.avatar_upload;
      const normalizedMimeType = (mimeType || "").toLowerCase();
      const normalizedExtension = (extension || "").toLowerCase();

      if (!ALLOWED_AVATAR_MIME_TYPES.has(normalizedMimeType)) {
        return { ok: false, error: "Unsupported avatar format.", data: { status: "invalid" } };
      }
      if (!ALLOWED_AVATAR_EXTENSIONS.has(normalizedExtension)) {
        return { ok: false, error: "Unsupported avatar file extension.", data: { status: "invalid" } };
      }
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_AVATAR_SIZE_BYTES) {
        return { ok: false, error: "Avatar file exceeds the 2 MB limit.", data: { status: "invalid" } };
      }
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return { ok: false, error: "Invalid avatar dimensions.", data: { status: "invalid" } };
      }

      const fileBytes = decodeBase64ToBytes(base64Data);
      if (!fileBytes) {
        return { ok: false, error: "Could not decode avatar image.", data: { status: "invalid" } };
      }
      if (fileBytes.byteLength > MAX_AVATAR_SIZE_BYTES) {
        return { ok: false, error: "Avatar file exceeds the 2 MB limit.", data: { status: "invalid" } };
      }

      await copyAvatarToHistory(supabase, profileId);
      const removeExisting = await removeExistingAvatar(supabase, profileId);
      if (!removeExisting.ok) {
        return { ok: false, error: removeExisting.error || "Failed to replace existing avatar.", data: { status: "error" } };
      }

      const path = avatarPath(profileId);
      const { error: uploadError } = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(path, fileBytes, {
          contentType: normalizedMimeType,
          upsert: true,
        });

      if (uploadError) {
        return {
          ok: false,
          error: uploadError.message || "Failed to upload avatar image.",
          data: { status: "error" },
        };
      }

      const { data: publicData } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
      uploadedAvatarUrl = publicData?.publicUrl || null;
      if (!uploadedAvatarUrl) {
        return {
          ok: false,
          error: "Avatar uploaded, but public URL generation failed.",
          data: { status: "error" },
        };
      }
      profileUpdate.profile_image_url = uploadedAvatarUrl;
    }

    // DB constraints for style fields may not allow sentinel values like "none" or empty strings.
    for (const key of ["profile_theme_package", "profile_card_theme", "profile_page_bkgd", "profile_card_border"] as const) {
      if (profileUpdate[key] === "none" || profileUpdate[key] === "") {
        profileUpdate[key] = null;
      }
    }

    let { error } = await supabase
      .from("zcasher")
      .update(profileUpdate)
      .eq("id", profileId);

    if (error) {
      const message = String(error.message || "").toLowerCase();
      const missingStyleColumns = (["profile_card_border", "profile_theme_package"] as const).filter((column) =>
        Object.prototype.hasOwnProperty.call(profileUpdate, column) &&
        message.includes(column) &&
        (message.includes("column") || message.includes("schema"))
      );
      if (missingStyleColumns.length > 0) {
        const fallbackUpdate = { ...profileUpdate };
        for (const column of missingStyleColumns) {
          delete fallbackUpdate[column];
        }
        const fallbackResult = await supabase
          .from("zcasher")
          .update(fallbackUpdate)
          .eq("id", profileId);
        error = fallbackResult.error ?? null;
      }
    }

    if (error) {
      return {
        ok: false,
        error: error.message || "Failed to verify profile",
        data: { status: "error" },
      };
    }

    // --- Insert verification snapshot ----------------------------------------
    const verifiedLinksCountAtVerification = (storedLinks ?? []).filter((link) => link.is_verified).length;
    const linksSnapshot = (storedLinks ?? []).map((link) => ({
      url: link.url,
      label: link.label,
      platform: link.platform,
    }));

    await supabase.from("zcasher_verifications").insert({
      zcasher_id: profileId,
      address: profile.address,
      name: profile.name,
      display_name: profile.display_name,
      bio: profile.bio,
      slug: profile.slug,
      nearest_city_name: profile.nearest_city_name,
      category: profile.category,
      iso2: profile.iso2,
      country: profile.country,
      links: linksSnapshot,
      // Preserve the audit schema without accruing rewards for new events.
      commission_rate_at_verification: 0,
      reward_zats: 0,
      counts_for_commission: false,
      verified_links_count_at_verification: verifiedLinksCountAtVerification,
      active_until_at_verification: null,
    });

    // --- Apply link edits ---------------------------------------------------
    const linkErrors: string[] = [];
    for (const change of linkPlan.changes) {
      const table = supabase.from("zcasher_links");
      const { error: linkError } =
        change.kind === "insert"
          ? await table.insert({ zcasher_id: profileId, ...change.values })
          : change.kind === "update"
            ? await table.update(change.values).eq("id", change.id).eq("zcasher_id", profileId)
            : await table.delete().eq("id", change.id).eq("zcasher_id", profileId);
      if (linkError) linkErrors.push(`${change.kind} link: ${linkError.message}`);
    }

    if (linkErrors.length > 0) {
      return {
        ok: false,
        error: `Verified, but link updates failed: ${linkErrors.join("; ")}`,
        data: { status: "verified" },
      };
    }

    return {
      ok: true,
      data: {
        status: "verified",
        profile_image_url:
          typeof profileUpdate.profile_image_url === "string"
            ? profileUpdate.profile_image_url
            : profileUpdate.profile_image_url === null
              ? null
              : undefined,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: String((error as Error)?.message || error),
      data: { status: "error" },
    };
  }
}
