import SupabaseAdapter from "../adapter.js";

const paymentSessions = new SupabaseAdapter("PaymentSession");
const PAYMENT_SESSION_TTL_SECONDS = 10 * 60;

/** The verification a sign-in is waiting for. Never sent back by the browser. */
export interface PaymentSession {
  sessionId: string;
  profileId: number;
}

/** Each sign-in has one payment session. Choosing another profile replaces it. */
export async function savePaymentSession(
  interactionUid: string,
  session: PaymentSession,
): Promise<void> {
  await paymentSessions.upsert(interactionUid, session, PAYMENT_SESSION_TTL_SECONDS);
}

export async function getPaymentSession(interactionUid: string): Promise<PaymentSession | undefined> {
  return paymentSessions.find(interactionUid) as Promise<PaymentSession | undefined>;
}

export async function deletePaymentSession(interactionUid: string): Promise<void> {
  await paymentSessions.destroy(interactionUid);
}
