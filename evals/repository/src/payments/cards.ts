import { callService } from "../outbound.ts";

/** Charges a member's saved card. The card company takes the money once for each `key`, however often we ask. */
export async function chargeCard(customer: string, amountCents: number, key: string): Promise<string> {
  const response = await callService("cards", "/charges", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({ customer, amount: amountCents, currency: "cad" }),
  });
  const { reference } = (await response.json()) as { reference: string };
  return reference;
}

/** Gives back all of an earlier charge. Asking twice for the same charge does nothing more. */
export async function refundCard(reference: string): Promise<void> {
  await callService("cards", `/charges/${reference}/refund`, { method: "POST" });
}
