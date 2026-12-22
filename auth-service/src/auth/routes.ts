/**
 * OIDC interaction routes.
 *
 * The person picks their ZcashMe profile, then the ZcashMe API proves they
 * control its wallet and saves any edits. This service only remembers which
 * verification belongs to which sign-in, and finishes the OIDC login.
 */

import type { Express, Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { supabase } from "../supabase.js";
import {
  confirmVerification,
  type ProfileEdits,
  searchProfiles,
  startVerification,
} from "../zcashme-api.js";
import { getPgpzProofLink, type PgpzProofLink } from "./pgpz.js";
import {
  deletePaymentSession,
  getPaymentSession,
  savePaymentSession,
} from "./payment-session.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Only these fields can be edited while signing in. */
function readProfileEdits(value: any): ProfileEdits {
  const edits: ProfileEdits = { links: Array.isArray(value?.links) ? value.links : [] };
  if (typeof value?.display_name === "string") edits.display_name = value.display_name || null;
  if (typeof value?.bio === "string") edits.bio = value.bio || null;
  return edits;
}

/** Add the proof PGPZ asked for, replacing the profile's current PGPZ link. */
async function addProofLink(edits: ProfileEdits, profileId: number, proof: PgpzProofLink): Promise<void> {
  const { data: existing, error } = await supabase
    .from("zcasher_links")
    .select("id")
    .eq("zcasher_id", profileId)
    .eq("platform", "PGPZ")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`PGPZ proof lookup failed: ${error.message}`);

  edits.links = edits.links.filter((link) => !existing || link?.id !== existing.id);
  edits.links.push({ id: existing?.id, url: proof.url, label: proof.label, platform: proof.platform });
}

async function start(req: Request, res: Response, details: any) {
  const username = String(req.body?.username ?? "").trim();
  if (!username) return res.status(400).json({ error: "Choose your profile first." });

  let pendingProof: PgpzProofLink | undefined;
  try {
    pendingProof = getPgpzProofLink(details.params.client_id, details.params.label);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : "Invalid proof request" });
  }

  const started = await startVerification(username);
  if (!started.ok) return res.status(started.status).json({ error: started.error });

  const { sessionId, profileId, memo, uri } = started.data;
  // Stop before anyone pays if the username leads to a different profile.
  if (!profileId || profileId !== req.body?.profileId) {
    return res.status(409).json({ error: "Could not open that profile. Please search again." });
  }

  await savePaymentSession(details.uid, { sessionId, profileId });
  const qr = await QRCode.toDataURL(uri, { width: 240, margin: 1 });
  return res.json({ memo, uri, qr, pendingProof });
}

async function verify(req: Request, res: Response, details: any, provider: any) {
  const session = await getPaymentSession(details.uid);
  if (!session?.sessionId) {
    return res.status(400).json({ error: "Verification session expired. Please start again." });
  }

  const edits = readProfileEdits(req.body?.edits);
  const proof = getPgpzProofLink(details.params.client_id, details.params.label);
  if (proof) await addProofLink(edits, session.profileId, proof);

  const confirmed = await confirmVerification(session.sessionId, String(req.body?.code ?? "").trim(), edits);
  if (!confirmed.ok) return res.status(confirmed.status).json({ error: confirmed.error });
  if (proof && !confirmed.data.linksSaved) {
    return res.status(500).json({ error: "Your PGPZ link could not be saved. Please sign in again." });
  }

  const accountId = String(session.profileId);
  const grant = new provider.Grant({ accountId, clientId: details.params.client_id as string });
  grant.addOIDCScope(details.params.scope || "openid");
  const grantId = await grant.save();
  const redirectTo = await provider.interactionResult(req, res, {
    login: { accountId },
    consent: { grantId },
  });
  // The row expires by itself, so a failed cleanup must not stop the sign-in.
  await deletePaymentSession(details.uid).catch((error) => console.error("Cleanup failed:", error));

  // This endpoint is called with fetch(). Returning a cross-origin redirect
  // makes the browser follow it as an XHR request, which can fail CORS even
  // though the OIDC interaction completed successfully. Let the client perform
  // a top-level navigation instead.
  return res.json({ redirectTo });
}

export function setupAuthRoutes(app: Express, provider: any) {
  app.get("/interaction/:uid", async (req, res) => {
    try {
      const details = await provider.interactionDetails(req, res);
      if (details.prompt.name === "none") {
        return provider.interactionFinished(req, res, {
          error: "login_required",
          error_description: "End-User is not logged in",
        });
      }
      return res.sendFile(path.join(__dirname, "..", "..", "public", "index.html"));
    } catch {
      return res.status(400).send("<h1>Session expired</h1><p>Please restart the login.</p>");
    }
  });

  app.post("/interaction/:uid", async (req, res) => {
    let details: any;
    try {
      details = await provider.interactionDetails(req, res);
    } catch {
      return res.status(403).json({ error: "Sign-in expired. Please go back and start again." });
    }

    try {
      switch (req.body?.action) {
        case "search":
          return res.json({ results: await searchProfiles(String(req.body?.query ?? "")) });
        case "start":
          return await start(req, res, details);
        case "verify":
          return await verify(req, res, details, provider);
        default:
          return res.status(400).json({ error: "Invalid action" });
      }
    } catch (error) {
      // Refuse the sign-in if ZcashMe or the database cannot be reached.
      console.error("Sign-in failed:", error);
      return res.status(503).json({ error: "ZcashMe is unavailable. Please try again." });
    }
  });
}
