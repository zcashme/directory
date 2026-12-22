import type { ProfileEditsPayload } from "@/lib/api/types";
import { resolveProfileSlug } from "@/lib/profile/usernameResolution";
import { verifyOtp } from "@/lib/verification/otp";
import { buildPaymentRequest } from "@/lib/verification/paymentRequest";
import { DAY_MS, getClientKey, HOUR_MS, takeAttempt } from "@/lib/verification/rateLimit";
import { saveVerifiedProfile } from "@/lib/verification/saveVerifiedProfile";
import { buildZvsMemo } from "@/lib/verification/session";
import { consumeSession, createSession, getSession, releaseSession } from "@/lib/verification/sessionStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface VerificationBody {
  username?: unknown;
  sessionId?: unknown;
  code?: unknown;
  edits?: ProfileEditsPayload;
}

const reply = (httpStatus: number, body: object): Response =>
  Response.json(body, { status: httpStatus, headers: { "Cache-Control": "no-store" } });

const fail = (httpStatus: number, status: string, error: string, extra: object = {}): Response =>
  reply(httpStatus, { ok: false, error, data: { status, ...extra } });

/**
 * Prove control of a profile's wallet, then save edits to it.
 *
 *   Start:   { username }               -> { sessionId, profileId, memo, uri }
 *   Confirm: { sessionId, code, edits } -> saved, or why not
 *
 * Public: the site and wallets both call it. Safety comes from the code sent to
 * the owner's wallet and the attempt limits, not from who is calling.
 */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as VerificationBody | null;
  try {
    return body?.sessionId === undefined
      ? await start(request, body)
      : await confirm(request, body);
  } catch (error) {
    console.error("Profile verification failed:", error);
    return fail(503, "error", "Verification is temporarily unavailable. Please try again later.");
  }
}

async function start(request: Request, body: VerificationBody | null): Promise<Response> {
  const username = body?.username;
  if (typeof username !== "string" || !/^[^%]{1,100}$/.test(username.trim())) {
    return fail(400, "invalid", "Invalid input.");
  }

  if ((await takeAttempt(`start:ip:${getClientKey(request.headers)}`, 30, HOUR_MS)) === null) {
    return fail(429, "locked", "Too many QR codes requested. Please try again later.");
  }

  // The same lookup as the profile page and /api/lookup. Names can be shared,
  // but the username in a profile's URL belongs to one profile.
  const resolved = await resolveProfileSlug(username);
  if (resolved.kind !== "profile") return fail(404, "not_found", "Profile not found.");

  const profileId = resolved.profile.id;
  const payment = await buildPaymentRequest(profileId);
  if (!payment.ok) return fail(400, "invalid", payment.error);

  const { sessionId, address, memo, uri } = payment;
  await createSession(sessionId, { profileId, address });
  return reply(200, { ok: true, data: { sessionId, profileId, memo, uri } });
}

async function confirm(request: Request, { sessionId, code, edits }: VerificationBody): Promise<Response> {
  if (
    typeof sessionId !== "string" || !/^(\d{16}|\d{48})$/.test(sessionId) ||
    typeof code !== "string" || !/^\d{6}$/.test(code)
  ) {
    return fail(400, "invalid", "Invalid input.");
  }

  // The session, not the caller, says which profile and address this is for.
  const session = await getSession(sessionId);
  if (!session) return fail(400, "expired", "This verification has expired. Please generate a new QR code.");

  // Count before checking the code. The IP goes first so a blocked IP cannot
  // use up a profile's attempts.
  const ipLeft = await takeAttempt(`code:ip:${getClientKey(request.headers)}`, 100, DAY_MS);
  const profileLeft = ipLeft === null ? null : await takeAttempt(`code:profile:${session.profileId}`, 10, HOUR_MS);
  if (ipLeft === null || profileLeft === null) {
    return fail(429, "locked", "Too many attempts. Please try again later.");
  }

  if (!(await verifyOtp(buildZvsMemo(sessionId, session.address), code))) {
    return fail(400, "invalid_code", "Invalid verification code.", { attemptsLeft: Math.min(ipLeft, profileLeft) });
  }

  if (!(await consumeSession(sessionId))) {
    return fail(409, "expired", "This code has already been used. Please generate a new QR code.");
  }

  const result = await saveVerifiedProfile(session.profileId, session.address, edits);
  if (result.ok || result.data?.status === "verified") return reply(200, result);

  // Nothing was saved (a taken username, for example), so let the owner fix it
  // and send the same code again instead of paying for a new one.
  await releaseSession(sessionId);
  return reply(result.data?.status === "invalid" ? 400 : 500, result);
}
