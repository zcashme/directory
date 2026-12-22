import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/supabase-server";
import { getVerificationAddressError } from "@/lib/profile/zcashAddress";
import { buildZvsMemo, generateSessionId } from "@/lib/verification/session";
import { resolveZnsName, ZnsUnavailableError } from "@/lib/zns/client";

/** The ZVS wallet that receives verification payments and replies with the code. */
const ZVS_ADDRESS =
  "u1gphl7vrklduuv96kpw4eetx4vrs8nnk7w9tuzvppyuuctw0tuskkpmfulrjapr05zh78p3chpxhx3tm28qau3uwd36k94vgucpxphyv5hkg36nhvr4axeljpz04acdhc7vskg9nsxfhylcl5lnspxtkrhjzn5xaedr2ae567ks3gz24u";

const STANDARD = { amount: "0.002", sessionLength: 16 };
/** Active ZNS profiles: 48-digit sessions route to the zero-fee relayer. */
const ZNS = { amount: "0.0001", sessionLength: 48 };

type PaymentRequest =
  | { ok: true; sessionId: string; address: string; memo: string; uri: string }
  | { ok: false; error: string };

function isTruthyLike(value: unknown): boolean {
  if (value === true || value === 1) return true;
  return typeof value === "string" && ["true", "yes", "1", "y", "t"].includes(value.trim().toLowerCase());
}

/** Build the payment that asks ZVS to send a code to the profile's own address. */
export async function buildPaymentRequest(profileId: number): Promise<PaymentRequest> {
  const supabase = createSupabaseServerClient();
  if (!supabase) throw new Error("Database connection unavailable");

  const { data: profile, error } = await supabase
    .from("zcasher")
    .select("address, zns_active, zns_name")
    .eq("id", profileId)
    .maybeSingle();
  if (error) throw new Error(`Profile lookup failed: ${error.message}`);

  let address = profile?.address as string | null | undefined;
  const isZnsActive = isTruthyLike(profile?.zns_active);
  // An inactive name may belong to someone else now, so only an active one sets the address.
  if (isZnsActive) {
    try {
      address = (await resolveZnsName(String(profile?.zns_name || "")))?.address;
    } catch (error) {
      if (!(error instanceof ZnsUnavailableError)) throw error;
      return { ok: false, error: "Cannot verify this profile while Zcash Names is unavailable." };
    }
    if (!address) return { ok: false, error: "This Zcash Name is not currently registered." };
  }
  // Refuse now rather than take a payment for a code that cannot arrive.
  const addressError = getVerificationAddressError(address ?? "");
  if (!address || addressError) return { ok: false, error: addressError ?? "Profile not found" };

  const { amount, sessionLength } = isZnsActive ? ZNS : STANDARD;
  const sessionId = generateSessionId(sessionLength);
  const memo = buildZvsMemo(sessionId, address);
  const uri = `zcash:${ZVS_ADDRESS}?amount=${amount}&memo=${Buffer.from(memo).toString("base64url")}`;
  return { ok: true, sessionId, address, memo, uri };
}
