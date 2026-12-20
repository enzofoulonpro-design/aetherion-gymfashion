import { CATALOGUE, json, lirePaiement } from "../_boutique.js";
export async function onRequestGet({ request, env }) {
  const p = await lirePaiement(new URL(request.url).searchParams.get("payment"), env);
  return json(p ? { paye: true, articles: p.ids.map((id) => ({ id, nom: CATALOGUE[id].nom })) } : { paye: false });
}
