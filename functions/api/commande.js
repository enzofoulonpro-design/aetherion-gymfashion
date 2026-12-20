import { CATALOGUE, creerCommande, json, lireArticles, total } from "../_boutique.js";
// GET : récapitulatif du panier (prix du serveur)
export async function onRequestGet({ request }) {
  const ids = lireArticles((new URL(request.url).searchParams.get("articles") || "").split(","));
  if (!ids) return json({ erreur: "panier" }, 400);
  return json({ articles: ids.map((id) => ({ id, nom: CATALOGUE[id].nom, detail: CATALOGUE[id].detail, prix: CATALOGUE[id].prix })), total: total(ids) });
}
// POST : crée la commande en D1 et obtient l'URL de paiement de la gateway
export async function onRequestPost({ request, env }) {
  const origine = request.headers.get("Origin");
  if (origine && new URL(origine).host !== new URL(request.url).host) return json({ erreur: "origine" }, 403);
  const corps = await request.json().catch(() => null);
  const ids = lireArticles(corps?.articles);
  if (!ids) return json({ erreur: "panier" }, 400);
  if (corps.accord !== true) return json({ erreur: "accord" }, 400);
  const email = typeof corps.email === "string" ? corps.email.trim() : "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ erreur: "email" }, 400);
  // On n'encaisse que si l'on peut livrer
  if (env.VENTES_OUVERTES !== "oui" || !env.RESEND_API_KEY || !env.GATEWAY_API_KEY || !env.DB || !env.PDFS) return json({ erreur: "ferme" }, 503);
  for (const id of ids) if (!(await env.PDFS.head(CATALOGUE[id].pdf))) return json({ erreur: "ferme" }, 503);
  const result = await creerCommande(ids, email, env);
  return result ? json(result) : json({ erreur: "gateway" }, 502);
}
