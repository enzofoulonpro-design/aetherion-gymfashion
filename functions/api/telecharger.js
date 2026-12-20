import { CATALOGUE, lireCommande } from "../_boutique.js";
export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const p = await lireCommande(q.get("order_id"), env);
  const id = q.get("article");
  if (!p || !p.ids.includes(id)) return new Response("Paiement introuvable ou non confirmé.", { status: 403 });
  const fichier = await env.PDFS?.get(CATALOGUE[id].pdf);
  if (!fichier) return new Response("Programme momentanément indisponible. Ton achat est bien enregistré.", { status: 404 });
  return new Response(fichier.body, { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="Aetherion-Gym-${CATALOGUE[id].pdf}"`,
    "Cache-Control": "private, no-store",
  } });
}
