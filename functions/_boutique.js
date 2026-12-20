// Catalogue et fonctions communes du paiement Whop.
// Les prix font foi ICI, côté serveur : le navigateur n'envoie que des identifiants.
//
// À configurer dans Cloudflare (projet Pages > Settings > Variables and Secrets) :
//   WHOP_API_KEY         (secret)   clé API Whop dédiée à Aetherion Gym
//   WHOP_WEBHOOK_SECRET  (secret)   secret du webhook (ws_...)
//   WHOP_ACCOUNT_ID      (texte)    biz_...
//   WHOP_PRODUCT_ID      (texte)    prod_... du produit « Programmes Aetherion Gym »
//   VENTES_OUVERTES      (texte)    oui  (à ajouter en dernier, quand le médiateur figure dans les CGV)
//   RESEND_API_KEY       (secret)   envoi des e-mails avec les PDF joints
//   FROM_EMAIL           (texte)    facultatif
// Liaison R2 : PDFS -> bucket privé contenant les PDF
export const CATALOGUE = {
  H1: { nom: "Programme Fondation", detail: "Push Pull Legs, 3 séances par semaine", prix: 19, pdf: "fondation.pdf", dispo: true },
  H2: { nom: "Programme Hypertrophie", detail: "Upper + Push Pull Legs, 4 séances par semaine", prix: 27, pdf: "hypertrophie.pdf", dispo: true },
  H3: { nom: "Programme Élite", detail: "Upper Lower + Push Pull Legs, 5 séances par semaine", prix: 59, pdf: "elite.pdf", dispo: true },
  F1: { nom: "Programme Sculpt", detail: "Programme femme, 3 séances par semaine", prix: 27, pdf: "sculpt.pdf", dispo: true },
};
export const CONTACT = "enzofoulonpro@gmail.com";
export const SITE = "https://aetherion-gymfashion.com";
export const CHECKOUT = "https://checkout.aetherion-gymfashion.com";
const MARQUE = "aetherion-gym";

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export function lireArticles(ids) {
  if (!Array.isArray(ids)) return null;
  const uniques = [...new Set(ids)];
  if (!uniques.length || uniques.length > 4) return null;
  if (!uniques.every((id) => typeof id === "string" && Object.hasOwn(CATALOGUE, id) && CATALOGUE[id].dispo)) return null;
  return uniques;
}
export const total = (ids) => ids.reduce((s, id) => s + CATALOGUE[id].prix, 0);

const api = (env) => env.WHOP_API_BASE || "https://api.whop.com/api/v1";

export async function creerPaiement(ids, env) {
  const r = await fetch(`${api(env)}/checkout_configurations`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WHOP_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      account_id: env.WHOP_ACCOUNT_ID,
      variant: {
        product_id: env.WHOP_PRODUCT_ID,
        title: ids.map((id) => CATALOGUE[id].nom.replace("Programme ", "")).join(" + ").slice(0, 80),
        description: "Programme de musculation en PDF, Aetherion Gym",
        billing_type: "one_time",
        initial_price: total(ids),
        currency: "eur",
        visibility: "hidden",
      },
      metadata: { site: MARQUE, articles: ids.join(","), renonciation_retractation: new Date().toISOString() },
      redirect_url: `${CHECKOUT}/merci`,
    }),
  });
  if (!r.ok) {
    console.error("Whop checkout_configurations", r.status, (await r.text()).slice(0, 500));
    return null;
  }
  const c = await r.json();
  return c.id && c.purchase_url ? { id: c.id, url: c.purchase_url } : null;
}

// Seule preuve d'achat acceptée : le paiement relu chez Whop avec notre clé.
export async function lirePaiement(id, env) {
  if (!env.WHOP_API_KEY || !/^pay_[A-Za-z0-9]{6,64}$/.test(id || "")) return null;
  const r = await fetch(`${api(env)}/payments/${id}`, { headers: { Authorization: `Bearer ${env.WHOP_API_KEY}` } });
  if (!r.ok) return null;
  const p = await r.json();
  if (p.status !== "paid" || p.refunded_at || ["refunded", "dispute_lost"].includes(p.substatus)) return null;
  if (p.metadata?.site !== MARQUE || String(p.currency).toLowerCase() !== "eur") return null;
  const ids = String(p.metadata.articles || "").split(",").filter((x) => Object.hasOwn(CATALOGUE, x));
  if (!ids.length || !(Number(p.total) >= total(ids))) return null;
  return { id: p.id, email: p.user?.email || null, ids };
}

export async function signatureValide(corps, entetes, secret) {
  const id = entetes.get("webhook-id"), t = entetes.get("webhook-timestamp"), sig = entetes.get("webhook-signature");
  if (!secret || !id || !t || !sig || !(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
  const enc = new TextEncoder();
  const cle = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const s of sig.split(" ")) {
    if (!s.startsWith("v1,")) continue;
    try {
      const octets = Uint8Array.from(atob(s.slice(3)), (c) => c.charCodeAt(0));
      if (await crypto.subtle.verify("HMAC", cle, octets, enc.encode(`${id}.${t}.${corps}`))) return true;
    } catch {}
  }
  return false;
}
