import { APPELS, creerReservation, creneauValide, json, reserverVisioOfferte } from "../_appels.js";
// POST /api/reservation : visio découverte = réservée sans paiement ; autres appels = retient le créneau 30 min et renvoie l'URL de paiement de la gateway
export async function onRequestPost({ request, env }) {
  const origine = request.headers.get("Origin");
  if (origine && new URL(origine).host !== new URL(request.url).host) return json({ erreur: "origine" }, 403);
  const c = await request.json().catch(() => null);
  if (!c || !Object.hasOwn(APPELS, c.appel)) return json({ erreur: "appel" }, 400);
  if (!creneauValide(c.creneau)) return json({ erreur: "creneau" }, 400);
  const txt = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const r = { appel: c.appel, creneau: c.creneau, nom: txt(c.nom, 100), email: txt(c.email, 200), telephone: txt(c.telephone, 30), message: txt(c.message, 1000), format: c.format === "Téléphone" ? "Téléphone" : "Visio" };
  if (!r.nom) return json({ erreur: "nom" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) return json({ erreur: "email" }, 400);
  if (APPELS[r.appel].gratuit) {
    if (!env.RESEND_API_KEY || !env.DB) return json({ erreur: "ferme" }, 503);
    const res = await reserverVisioOfferte(r, env);
    return json(res, res.erreur ? 409 : 200);
  }
  if (r.format === "Téléphone" && !/^[+\d][\d .-]{7,}$/.test(r.telephone)) return json({ erreur: "telephone" }, 400);
  if (c.accord !== true) return json({ erreur: "accord" }, 400);
  if (env.VENTES_OUVERTES !== "oui" || !env.RESEND_API_KEY || !env.GATEWAY_API_KEY || !env.DB) return json({ erreur: "ferme" }, 503);
  const res = await creerReservation(r, env);
  if (res.erreur === "pris") return json(res, 409);
  if (res.erreur) return json(res, 502);
  return json(res);
}
