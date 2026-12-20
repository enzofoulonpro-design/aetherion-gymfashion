import { CATALOGUE, CHECKOUT, lirePaiement, signatureValide } from "../_boutique.js";
// Whop > Developer > Webhooks : événement payment.succeeded vers /api/whop-webhook
export async function onRequestPost({ request, env }) {
  const corps = await request.text();
  if (!(await signatureValide(corps, request.headers, env.WHOP_WEBHOOK_SECRET))) return new Response("Signature invalide", { status: 401 });
  const evt = JSON.parse(corps);
  if (evt.type !== "payment.succeeded") return new Response("ignoré");
  const p = await lirePaiement(evt.data?.id, env);
  if (!p) return new Response("ignoré"); // autre activité, remboursé ou montant inattendu
  if (!p.email || !env.RESEND_API_KEY) return new Response("pas d'e-mail");
  const r = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": p.id },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "Aetherion Gym <programmes@aetherion-gymfashion.com>",
      to: [p.email],
      subject: "Ton programme Aetherion Gym est prêt",
      html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#10151d;line-height:1.6"><h1 style="font-size:24px">Merci pour ta commande</h1><p>${p.ids.map((i) => CATALOGUE[i].nom).join(", ")} : ton PDF est prêt. Garde cet e-mail pour le retrouver.</p><p><a href="${CHECKOUT}/merci?payment=${p.id}" style="display:inline-block;background:#d9ff3f;color:#0a0d02;font-weight:bold;padding:14px 24px;border-radius:999px;text-decoration:none">Télécharger</a></p></div>`,
    }),
  });
  return new Response(r.ok ? "ok" : "échec e-mail", { status: r.ok ? 200 : 500 });
}
