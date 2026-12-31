// Catalogue et fonctions communes du paiement via gateway.
// Les prix font foi ICI, côté serveur : le navigateur n'envoie que des identifiants.
//
// À configurer dans Cloudflare (projet Pages > Settings > Variables and Secrets) :
//   GATEWAY_API_KEY       (secret)   clé API partagée avec la gateway (HMAC du callback)
//   VENTES_OUVERTES       (texte)    oui  (à ajouter en dernier, quand tout est prêt)
//   RESEND_API_KEY        (secret)   envoi des e-mails avec les PDF joints
//   FROM_EMAIL            (texte)    facultatif
// Liaison D1 : DB -> base de données "aetherion-gym-orders"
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
const GATEWAY_API = "https://api.aetherion-lab.com/api/create-checkout";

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

// ── Créer une commande en D1 et obtenir l'URL de paiement ──
export async function creerCommande(ids, email, env) {
  const orderId = crypto.randomUUID();
  const montant = total(ids);              // recalculé côté serveur, jamais confiance au client
  const slug = ids.join("-").toLowerCase();

  // Insérer dans D1
  await env.DB.prepare(
    "INSERT INTO orders (order_id, articles, amount, currency, email) VALUES (?, ?, ?, 'EUR', ?)"
  ).bind(orderId, ids.join(","), montant, email).run();

  // Appeler la gateway
  const r = await fetch(GATEWAY_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      order_id: orderId,
      amount: montant,
      product_id: slug,
      currency: "EUR",
      return_url: `${SITE}/pay/return.html?order_id=${encodeURIComponent(orderId)}`,
      callback_url: `${SITE}/api/gateway-callback`,
    }),
  });

  if (!r.ok) {
    console.error("Gateway create-checkout", r.status, (await r.text()).slice(0, 500));
    // Supprimer la commande orpheline
    await env.DB.prepare("DELETE FROM orders WHERE order_id = ?").bind(orderId).run();
    return null;
  }

  const data = await r.json();
  return data.redirect_url ? { order_id: orderId, redirect_url: data.redirect_url } : null;
}

// ── Lire une commande payée depuis D1 ──
export async function lireCommande(orderId, env) {
  if (!orderId || typeof orderId !== "string" || orderId.length > 64) return null;
  let row;
  try {
    row = await env.DB.prepare(
      "SELECT order_id, articles, amount, status, payment_id FROM orders WHERE order_id = ? AND status = 'paid'"
    ).bind(orderId).first();
  } catch (e) {
    console.error("lireCommande", String(e), "db:", !!env.DB);
    throw e; // la route appelante renvoie l'erreur au format JSON
  }
  if (!row) return null;
  const ids = row.articles.split(",").filter((x) => Object.hasOwn(CATALOGUE, x));
  if (!ids.length) return null;
  return { id: row.order_id, ids, amount: row.amount, payment_id: row.payment_id };
}

// ── Vérification de la signature HMAC-SHA256 du callback gateway ──
// Le corps brut est signé tel quel (jamais un JSON.stringify).
// Signature = HMAC-SHA256 hex de "${timestamp}.${corps brut}" avec GATEWAY_API_KEY.
export async function verifierSignatureGateway(corpsRaw, entetes, secret) {
  const timestamp = entetes.get("x-gateway-timestamp");
  const signature = entetes.get("x-gateway-signature");

  if (!secret || !timestamp || !signature) return false;

  // Fenêtre de 5 minutes
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;

  // Calculer HMAC-SHA256
  const enc = new TextEncoder();
  const cle = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", cle, enc.encode(`${timestamp}.${corpsRaw}`));

  // Convertir en hex
  const attendu = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");

  // Comparaison en temps constant
  if (attendu.length !== signature.length) return false;
  const a = enc.encode(attendu);
  const b = enc.encode(signature);
  if (a.length !== b.length) return false;
  // timingSafeEqual via XOR accumulation
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ── Marquer une commande comme payée (idempotent sur payment_id) ──
export async function marquerPayee(orderId, paymentId, amount, currency, env) {
  // Vérifier que la commande existe et est pending
  const commande = await env.DB.prepare(
    "SELECT order_id, articles, amount, status, payment_id FROM orders WHERE order_id = ?"
  ).bind(orderId).first();

  if (!commande) return { ok: false, reason: "commande_introuvable" };

  // Déjà payée avec ce payment_id ?
  if (commande.status === "paid" && commande.payment_id === paymentId) {
    return { ok: true, already_paid: true, commande };
  }

  // Vérifier que le montant correspond
  if (Number(amount) !== commande.amount) {
    return { ok: false, reason: "montant_incorrect" };
  }

  // Vérifier la devise
  if (String(currency).toUpperCase() !== "EUR") {
    return { ok: false, reason: "devise_incorrecte" };
  }

  // Marquer payée (UPDATE atomique avec condition)
  const result = await env.DB.prepare(
    "UPDATE orders SET status = 'paid', payment_id = ?, paid_at = datetime('now') WHERE order_id = ? AND status = 'pending'"
  ).bind(paymentId, orderId).run();

  if (!result.meta.changes) {
    // Peut arriver si déjà payée entre-temps (race condition)
    const recheck = await env.DB.prepare(
      "SELECT payment_id FROM orders WHERE order_id = ? AND status = 'paid'"
    ).bind(orderId).first();
    if (recheck?.payment_id === paymentId) return { ok: true, already_paid: true, commande };
    return { ok: false, reason: "deja_traitee" };
  }

  return { ok: true, already_paid: false, commande };
}

// ── Envoi de l'e-mail avec les PDF joints ──
export async function envoyerEmail(commande, env) {
  const ids = commande.articles.split(",").filter((x) => Object.hasOwn(CATALOGUE, x));
  if (!ids.length || !env.RESEND_API_KEY) return false;

  // Lire l'e-mail depuis la commande en D1
  const row = await env.DB.prepare("SELECT email FROM orders WHERE order_id = ?").bind(commande.order_id).first();
  const email = row?.email;
  if (!email) return false;

  const jointes = [];
  for (const id of ids) {
    const f = await env.PDFS?.get(CATALOGUE[id].pdf);
    if (f) jointes.push({ filename: `Aetherion-Gym-${CATALOGUE[id].pdf}`, content: base64(await f.arrayBuffer()) });
  }

  const cgv = await env.ASSETS?.fetch(new Request(`${SITE}/cgv.pdf`));
  if (cgv?.ok) jointes.push({ filename: "CGV-Aetherion-Gym.pdf", content: base64(await cgv.arrayBuffer()) });

  const r = await fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": commande.order_id },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "Aetherion Gym <programmes@aetherion-gymfashion.com>",
      to: [email],
      reply_to: CONTACT,
      attachments: jointes,
      subject: "Ton programme Aetherion Gym est prêt",
      html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#10151d;line-height:1.6"><h1 style="font-size:24px">Merci pour ta commande</h1><p>Ton PDF est joint à cet e-mail. Tu peux aussi le télécharger ici :</p><p><a href="${SITE}/pay/return.html?order_id=${encodeURIComponent(commande.order_id)}" style="display:inline-block;background:#d9ff3f;color:#0a0d02;font-weight:bold;padding:14px 24px;border-radius:999px;text-decoration:none">Télécharger</a></p><ul>${ids.map((i) => `<li>${CATALOGUE[i].nom} : ${CATALOGUE[i].prix} €</li>`).join("")}</ul><p style="font-size:13px;color:#5b6775">Commande ${commande.order_id}. Tu as demandé à recevoir ton programme immédiatement et reconnu perdre ton droit de rétractation dès que tu y as accès. Les conditions générales de vente sont jointes. TVA non applicable, article 293 B du CGI. Vendeur : Aetherion Gym, SIRET 102 457 652 00018. Une question ? Réponds à cet e-mail.</p></div>`,
    }),
  });

  return r.ok;
}

function base64(tampon) {
  const o = new Uint8Array(tampon);
  let s = "";
  for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768));
  return btoa(s);
}
