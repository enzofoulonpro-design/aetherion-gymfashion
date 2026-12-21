import { APPELS, json, libelleCreneau, lireAppel } from "../_appels.js";
export async function onRequestGet({ request, env }) {
  const a = await lireAppel(new URL(request.url).searchParams.get("order_id"), env);
  if (!a || (a.status !== "paid" && a.status !== "conflit")) return json({ paye: false });
  return json({ paye: true, conflit: a.status === "conflit", appel: APPELS[a.appel]?.nom, quand: libelleCreneau(a.creneau), format: a.format });
}
