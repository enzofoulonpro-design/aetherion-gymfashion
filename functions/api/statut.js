import { CATALOGUE, json, lireCommande } from "../_boutique.js";
export async function onRequestGet({ request, env }) {
  const orderId = new URL(request.url).searchParams.get("order_id");
  const p = await lireCommande(orderId, env);
  return json(p ? { paye: true, articles: p.ids.map((id) => ({ id, nom: CATALOGUE[id].nom })) } : { paye: false });
}
