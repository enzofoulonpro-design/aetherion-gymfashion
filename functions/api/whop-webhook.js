import { CATALOGUE, CHECKOUT, CONTACT, SITE, lirePaiement, signatureValide } from "../_boutique.js";
// Whop > Developer > Webhooks : événement payment.succeeded vers /api/whop-webhook
export async function onRequestPost({ request, env }) {
  const corps = await request.text();
  if (!(await signatureValide(corps, request.headers, env.WHOP_WEBHOOK_SECRET))) return new Response("Signature invalide", { status: 401 });
  const evt = JSON.parse(corps);
  if (evt.type !== "payment.succeeded") return new Response("ignoré");
  const p = await lirePaiement(evt.data?.id, env);
  if (!p) return new Response("ignoré"); // autre activité, remboursé ou montant inattendu
  if (!p.email || !env.RESEND_API_KEY) return new Response("pas d'e-mail");
  const jointes = [];
  for (const id of p.ids) {
    const f = await env.PDFS?.get(CATALOGUE[id].pdf);
    if (f) jointes.push({ filename: `Aetherion-Gym-${CATALOGUE[id].pdf}`, content: base64(await f.arrayBuffer()) });
  }
  const cgv = await env.ASSETS?.fetch(new Request(`${SITE}/cgv.pdf`));
  if (cgv?.ok) jointes.push({ filename: "CGV-Aetherion-Gym.pdf", content: base64(await cgv.arrayBuffer()) });
  const r = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": p.id },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "Aetherion Gym <programmes@aetherion-gymfashion.com>",
      to: [p.email],
      reply_to: CONTACT,
      attachments: jointes,
      subject: "Ton programme Aetherion Gym est prêt",
      html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#10151d;line-height:1.6"><h1 style="font-size:24px">Merci pour ta commande</h1><p>Ton PDF est joint à cet e-mail. Tu peux aussi le télécharger ici :</p><p><a href="${CHECKOUT}/merci?payment=${p.id}" style="display:inline-block;background:#d9ff3f;color:#0a0d02;font-weight:bold;padding:14px 24px;border-radius:999px;text-decoration:none">Télécharger</a></p><ul>${p.ids.map((i) => `<li>${CATALOGUE[i].nom} : ${CATALOGUE[i].prix} €</li>`).join("")}</ul><p style="font-size:13px;color:#5b6775">Commande ${p.id}. Tu as demandé à recevoir ton programme immédiatement et reconnu perdre ton droit de rétractation dès que tu y as accès. Les conditions générales de vente sont jointes. TVA non applicable, article 293 B du CGI. Vendeur : Enzo Foulon EI, SIRET 102 457 652 00018. Une question ? Réponds à cet e-mail.</p></div>`,
    }),
  });
  return new Response(r.ok ? "ok" : "échec e-mail", { status: r.ok ? 200 : 500 });
}

function base64(tampon) {
  const o = new Uint8Array(tampon);
  let s = "";
  for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768));
  return btoa(s);
}
