import { envoyerEmail, json, marquerPayee, verifierSignatureGateway } from "../_boutique.js";
import { marquerAppelPaye } from "../_appels.js";

// POST /api/gateway-callback
// Appelé par la gateway après un paiement réussi.
// Headers : x-gateway-timestamp, x-gateway-signature (HMAC-SHA256 hex)
// Corps : { order_id, amount, currency, payment_id, status }
export async function onRequestPost({ request, env }) {
  // Lire le corps brut tel quel (jamais de JSON.stringify)
  const corpsRaw = await request.text();

  // Vérifier la signature HMAC
  if (!(await verifierSignatureGateway(corpsRaw, request.headers, env.GATEWAY_API_KEY))) {
    return json({ ok: false, error: "signature_invalide" }, 401);
  }

  let corps;
  try {
    corps = JSON.parse(corpsRaw);
  } catch {
    return json({ ok: false, error: "json_invalide" }, 400);
  }

  const { order_id, amount, currency, payment_id, status } = corps;

  // Ignorer les statuts autres que payé
  if (status !== "paid" && status !== "succeeded") {
    return json({ ok: true, already_paid: false, ignored: true });
  }

  if (!order_id || !payment_id || amount == null) {
    return json({ ok: false, error: "champs_manquants" }, 400);
  }

  // Réservation d'appel ? (même gateway, table séparée)
  const appel = await marquerAppelPaye(order_id, payment_id, amount, currency || "EUR", env);
  if (appel) return appel.ok ? json({ ok: true, already_paid: appel.already_paid }) : json({ ok: false, error: appel.reason }, 409);

  // Marquer la commande comme payée (idempotent sur payment_id)
  const result = await marquerPayee(order_id, payment_id, amount, currency || "EUR", env);

  if (!result.ok) {
    return json({ ok: false, error: result.reason }, result.reason === "commande_introuvable" ? 404 : 409);
  }

  if (result.already_paid) {
    return json({ ok: true, already_paid: true });
  }

  // Envoyer l'e-mail avec les PDF (best-effort, ne bloque pas le callback)
  try {
    await envoyerEmail(result.commande, env);
  } catch (err) {
    console.error("Erreur envoi e-mail", err);
  }

  return json({ ok: true, already_paid: false });
}
