import { APPELS, creneauxPossibles, creneauxPris, json } from "../_appels.js";
// GET /api/creneaux : types d'appel + créneaux libres des 4 prochaines semaines (heure de Paris)
export async function onRequestGet({ env }) {
  let pris = [];
  try { pris = await creneauxPris(env); } catch (e) { console.error("creneaux", e); }
  const jours = creneauxPossibles().map(({ jour, heures }) => ({ jour, heures: heures.filter((h) => !pris.includes(`${jour} ${String(h).padStart(2, "0")}`)) }));
  return json({ appels: Object.entries(APPELS).map(([id, a]) => ({ id, ...a })), jours });
}
