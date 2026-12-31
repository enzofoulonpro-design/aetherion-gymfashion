// Réservation d'appels (1 h) : catalogue, disponibilités, paiement via la gateway, e-mails.
// Les prix et les disponibilités font foi ICI, côté serveur.
//
// Utilise les mêmes réglages Cloudflare que la boutique (DB, GATEWAY_API_KEY, RESEND_API_KEY, VENTES_OUVERTES)
// + la migration migrations/0002_appels.sql à appliquer sur la base D1.
//   LIEN_VISIO (facultatif) : lien Google Meet permanent, ajouté automatiquement aux confirmations.
//
// La visio découverte (gratuit: true) se réserve sans paiement et reste ouverte même si VENTES_OUVERTES ≠ "oui".

import { CONTACT, SITE, json } from "./_boutique.js";

export const APPELS = {
  "visio-decouverte":     { nom: "Visio découverte offerte", detail: "On fait connaissance, tu me parles de ton objectif et on voit ensemble quel coaching te convient. Sans paiement ni engagement.", prix: 0, duree: 20, gratuit: true },
  "decouverte-muscu":     { nom: "Appel découverte muscu", detail: "On fait le point sur ton niveau, tes objectifs et la bonne façon de t'entraîner.", prix: 43 },
  "coaching-femme":       { nom: "Coaching femme", detail: "Objectifs, choix des exercices et organisation de tes séances, pensés pour toi.", prix: 64 },
  "decouverte-nutrition": { nom: "Appel découverte nutrition", detail: "Tes habitudes, tes besoins et les premiers ajustements simples à mettre en place.", prix: 71 },
  "mobilite-posture":     { nom: "Mobilité et posture", detail: "Amplitude, placement et routines pour mieux bouger sur tes mouvements clés.", prix: 82 },
  "analyse-technique":    { nom: "Analyse technique vidéo", detail: "On décortique tes vidéos d'exécution et on corrige ta technique ensemble.", prix: 90 },
  "plan-nutrition":       { nom: "Plan nutrition prise de masse / sèche", detail: "Calories, macros et repas types construits avec toi pour ta phase.", prix: 99 },
  "biomecanique":         { nom: "Explication biomécanique", detail: "Leviers, angles, tension : comprendre pourquoi un exercice marche, et le régler pour toi.", prix: 116 },
  "programme-sur-mesure": { nom: "Programme sur mesure en direct", detail: "On construit ensemble ton programme semaine par semaine pendant l'appel.", prix: 129 },
  "bilan-transformation": { nom: "Bilan transformation complet", detail: "Entraînement, nutrition, récupération : un plan d'action complet pour les 3 prochains mois.", prix: 160 },
  "preparation-objectif": { nom: "Préparation objectif précis", detail: "Shooting, compétition ou date clé : la stratégie détaillée pour être prêt le jour J.", prix: 189 },
};

// ── Disponibilités (heure de Paris). Chaque nombre = heure de début d'un créneau d'1 h. ──
// 0 = dimanche, 1 = lundi … 6 = samedi
export const DISPOS = {
  1: [10, 11, 12, 14, 15, 16, 17, 18, 19],
  2: [10, 11, 12, 14, 15, 16, 17, 18, 19],
  3: [10, 11, 12, 14, 15, 16, 17, 18, 19],
  4: [10, 11, 12, 14, 15, 16, 17, 18, 19],
  5: [10, 11, 12, 14, 15, 16, 17, 18, 19],
  6: [10, 11, 12],
  0: [],
};
// Jours fermés (vacances, etc.) au format "AAAA-MM-JJ"
export const JOURS_FERMES = ["2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01"];
// Créneaux bloqués à la main au format "AAAA-MM-JJ HH" (ex. "2027-01-05 14")
export const CRENEAUX_BLOQUES = [];
export const DELAI_MIN_H = 24;   // réservation au moins 24 h à l'avance
export const HORIZON_J = 28;     // jusqu'à 4 semaines à l'avance
export const MAX_VISIOS_JOUR = 3; // visios offertes par jour au maximum (garde des créneaux pour les appels payants)
const BLOCAGE_MIN = 30;          // un créneau est retenu 30 min pendant le paiement

const GATEWAY_API = "https://api.aetherion-lab.com/api/create-checkout";
const TZ = "Europe/Paris";
const pad = (n) => String(n).padStart(2, "0");

// Heure de Paris d'un instant, sous forme de millisecondes « naïves » (comme si Paris était UTC)
function naifParis(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}
// Instant UTC réel d'une heure de Paris
export function versUTC(jour, heure) {
  const [a, m, j] = jour.split("-").map(Number);
  const naif = Date.UTC(a, m - 1, j, heure);
  let t = naif - 3600e3;
  t = naif - (naifParis(new Date(t)) - t);
  return new Date(t);
}

// Liste des jours et créneaux proposables (sans tenir compte des réservations)
export function creneauxPossibles() {
  const maintenant = naifParis();
  const limite = maintenant + DELAI_MIN_H * 3600e3;
  const base = new Date(maintenant);
  const jours = [];
  for (let i = 0; i <= HORIZON_J; i++) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + i));
    const jour = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const heures = JOURS_FERMES.includes(jour) ? [] : (DISPOS[d.getUTCDay()] || [])
      .filter((h) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h) >= limite)
      .filter((h) => !CRENEAUX_BLOQUES.includes(`${jour} ${pad(h)}`));
    jours.push({ jour, heures });
  }
  return jours;
}

export function creneauValide(creneau) {
  if (typeof creneau !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}$/.test(creneau)) return false;
  const [jour, h] = creneau.split(" ");
  return creneauxPossibles().some((j) => j.jour === jour && j.heures.includes(Number(h)));
}

export async function creneauxPris(env) {
  if (!env.DB) return [];
  await env.DB.prepare("UPDATE appels SET status = 'expire' WHERE status = 'pending' AND expire_at < datetime('now')").run();
  const { results } = await env.DB.prepare("SELECT creneau FROM appels WHERE status IN ('pending','paid')").all();
  return results.map((r) => r.creneau);
}

export const libelleCreneau = (creneau) => {
  const [jour, h] = creneau.split(" ");
  const d = versUTC(jour, Number(h));
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
  return `${date} à ${Number(h)} h (heure de Paris)`;
};

// ── Créer la réservation et obtenir l'URL de paiement ──
export async function creerReservation(r, env) {
  const orderId = crypto.randomUUID();
  const appel = APPELS[r.appel];
  try {
    await env.DB.prepare(
      `INSERT INTO appels (order_id, appel, creneau, amount, nom, email, telephone, format, message, expire_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+${BLOCAGE_MIN} minutes'))`
    ).bind(orderId, r.appel, r.creneau, appel.prix, r.nom, r.email, r.telephone, r.format, r.message).run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return { erreur: "pris" };
    throw e;
  }

  const g = await fetch(GATEWAY_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      order_id: orderId,
      amount: appel.prix,
      product_id: `appel-${r.appel}`,
      currency: "EUR",
      return_url: `${SITE}/pay/appel.html?order_id=${encodeURIComponent(orderId)}`,
      callback_url: `${SITE}/api/gateway-callback`,
    }),
  });
  const data = g.ok ? await g.json().catch(() => ({})) : {};
  if (!data.redirect_url) {
    console.error("Gateway create-checkout (appel)", g.status);
    await env.DB.prepare("DELETE FROM appels WHERE order_id = ?").bind(orderId).run();
    return { erreur: "gateway" };
  }
  return { order_id: orderId, redirect_url: data.redirect_url };
}

// ── Réserver la visio découverte offerte (sans paiement) : une par e-mail, MAX_VISIOS_JOUR par jour ──
export async function reserverVisioOfferte(r, env) {
  const orderId = crypto.randomUUID();
  const email = r.email.toLowerCase();
  const jour = r.creneau.slice(0, 10);
  try {
    const res = await env.DB.prepare(
      `INSERT INTO appels (order_id, appel, creneau, amount, nom, email, telephone, format, message, status, expire_at)
       SELECT ?1, ?2, ?3, 0, ?4, ?5, ?6, 'Visio', ?7, 'paid', datetime('now')
       WHERE NOT EXISTS (SELECT 1 FROM appels WHERE appel = ?2 AND email = ?5 AND status = 'paid')
         AND (SELECT COUNT(*) FROM appels WHERE appel = ?2 AND status = 'paid' AND substr(creneau, 1, 10) = ?8) < ?9`
    ).bind(orderId, r.appel, r.creneau, r.nom, email, r.telephone, r.message, jour, MAX_VISIOS_JOUR).run();
    if (!res.meta.changes) {
      const deja = await env.DB.prepare("SELECT 1 AS x FROM appels WHERE appel = ? AND email = ? AND status = 'paid'").bind(r.appel, email).first();
      return { erreur: deja ? "deja_offerte" : "jour_complet" };
    }
  } catch (e) {
    if (String(e).includes("UNIQUE")) return { erreur: "pris" };
    throw e;
  }
  try { await envoyerEmailsAppel({ ...r, order_id: orderId, email, format: "Visio", amount: 0, status: "paid" }, env); } catch (e) { console.error("E-mail visio", e); }
  return { order_id: orderId, redirect_url: `/pay/appel.html?order_id=${orderId}` };
}

// ── Callback gateway pour un appel (idempotent) ──
export async function marquerAppelPaye(orderId, paymentId, amount, currency, env) {
  let a;
  try { a = await env.DB.prepare("SELECT * FROM appels WHERE order_id = ?").bind(orderId).first(); }
  catch { return null; } // table absente : ne bloque jamais la vente des programmes
  if (!a) return null; // pas un appel
  if (a.payment_id === paymentId && (a.status === "paid" || a.status === "conflit")) return { ok: true, already_paid: true };
  if (a.status === "paid" || a.status === "conflit") return { ok: false, reason: "deja_traitee" };
  if (Number(amount) !== a.amount) return { ok: false, reason: "montant_incorrect" };
  if (String(currency).toUpperCase() !== "EUR") return { ok: false, reason: "devise_incorrecte" };

  let statut = "paid";
  try {
    const res = await env.DB.prepare("UPDATE appels SET status = 'paid', payment_id = ?, paid_at = datetime('now') WHERE order_id = ? AND status IN ('pending','expire')").bind(paymentId, orderId).run();
    if (!res.meta.changes) return { ok: false, reason: "deja_traitee" };
  } catch (e) {
    // Paiement arrivé après expiration et créneau repris entre-temps
    if (!String(e).includes("UNIQUE")) throw e;
    statut = "conflit";
    await env.DB.prepare("UPDATE appels SET status = 'conflit', payment_id = ?, paid_at = datetime('now') WHERE order_id = ?").bind(paymentId, orderId).run();
  }
  try { await envoyerEmailsAppel({ ...a, status: statut }, env); } catch (e) { console.error("E-mail appel", e); }
  return { ok: true, already_paid: false };
}

export async function lireAppel(orderId, env) {
  if (!orderId || typeof orderId !== "string" || orderId.length > 64 || !env.DB) return null;
  return env.DB.prepare("SELECT order_id, appel, creneau, status, format FROM appels WHERE order_id = ?").bind(orderId).first();
}

const lienVisio = (a, env) => (a.format === "Visio" && /^https:\/\/\S+$/.test(env.LIEN_VISIO || "") ? env.LIEN_VISIO : "");

// ── Fichier agenda (.ics) ──
function ics(a, lien) {
  const [jour, h] = a.creneau.split(" ");
  const debut = versUTC(jour, Number(h));
  const fmt = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Aetherion Gym//Appels//FR", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${a.order_id}@aetherion-gymfashion.com`, `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(debut)}`, `DTEND:${fmt(new Date(debut.getTime() + (APPELS[a.appel].duree || 60) * 60e3))}`,
    `SUMMARY:${esc(`Aetherion Gym — ${APPELS[a.appel].nom}`)}`,
    `DESCRIPTION:${esc(`${a.nom} — ${a.email}${a.telephone ? " — " + a.telephone : ""}\nFormat : ${a.format}\n${lien ? `Lien visio : ${lien}\n` : ""}${a.message || ""}`)}`,
    ...(lien ? [`LOCATION:${esc(lien)}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

async function envoyerEmailsAppel(a, env) {
  if (!env.RESEND_API_KEY) return;
  const appel = APPELS[a.appel];
  const quand = libelleCreneau(a.creneau);
  const lien = lienVisio(a, env);
  const piece = [{ filename: "appel-aetherion-gym.ics", content: btoa(unescape(encodeURIComponent(ics(a, lien)))) }];
  const envoyer = (to, subject, html, cle, jointes) => fetch(`${env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": cle },
    body: JSON.stringify({ from: env.FROM_EMAIL || "Aetherion Gym <programmes@aetherion-gymfashion.com>", to: [to], reply_to: to === CONTACT ? a.email : CONTACT, subject, html, attachments: jointes }),
  });
  const e = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const style = "font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#10151d;line-height:1.6";

  if (a.status === "conflit") {
    await envoyer(a.email, "Ton appel Aetherion Gym : on choisit un nouveau créneau", `<div style="${style}"><h1 style="font-size:22px">Paiement bien reçu</h1><p>Ton paiement de ${a.amount} € pour « ${e(appel.nom)} » est arrivé après la fin de la réservation temporaire, et le créneau du ${e(quand)} a été pris entre-temps.</p><p>Réponds à cet e-mail avec 2 ou 3 disponibilités : on cale un nouveau créneau, ou on te rembourse si tu préfères.</p></div>`, `${a.order_id}-client`);
    await envoyer(CONTACT, `⚠️ Appel payé sans créneau — ${appel.nom}`, `<div style="${style}"><p>${e(a.nom)} (${e(a.email)}, ${e(a.telephone)}) a payé ${a.amount} € pour « ${e(appel.nom)} » mais le créneau ${e(quand)} n'était plus libre. Il faut le recontacter pour reprogrammer ou rembourser.</p><p>Commande ${a.order_id}</p></div>`, `${a.order_id}-coach`);
    return;
  }

  const btnVisio = lien ? `<p><a href="${e(lien)}" style="display:inline-block;background:#d9ff3f;color:#0a0d02;font-weight:bold;padding:14px 24px;border-radius:999px;text-decoration:none">Rejoindre la visio</a></p>` : "";
  const infoVisio = lien ? "Connecte-toi avec le bouton ci-dessous à l'heure du rendez-vous." : "Tu recevras le lien de la visio par e-mail avant l'appel.";

  if (appel.gratuit) {
    await envoyer(a.email, `Ta visio découverte est réservée : ${quand}`, `<div style="${style}"><h1 style="font-size:24px">C'est réservé</h1><p><strong>${e(appel.nom)}</strong> — ${appel.duree} min<br>${e(quand)}</p><p>${infoVisio} Le fichier joint ajoute la visio à ton agenda.</p>${btnVisio}<p>Tu n'as rien à payer. Après la visio, si tu veux continuer, tu choisis ton coaching et tu le règles ici : <a href="${SITE}/appel">aetherion-gymfashion.com/appel</a>.</p><p>Un empêchement ? Réponds à cet e-mail pour déplacer ou annuler.</p></div>`, `${a.order_id}-client`, piece);
    await envoyer(CONTACT, `🎥 Visio découverte : ${a.nom} — ${quand}`, `<div style="${style}"><h1 style="font-size:22px">Nouvelle visio découverte (offerte)</h1><p>${e(quand)} — ${appel.duree} min</p><p>${e(a.nom)}<br>${e(a.email)}<br>${e(a.telephone)}</p><p>${e(a.message)}</p><p>${lien ? `Lien visio (déjà envoyé au client) : <a href="${e(lien)}">${e(lien)}</a>` : "Pense à envoyer le lien Google Meet au client."}</p><p>Après la visio, envoie-lui le lien du coaching qui lui convient :</p><ul>${Object.entries(APPELS).filter(([, x]) => !x.gratuit).map(([id, x]) => `<li><a href="${SITE}/appel?appel=${id}">${e(x.nom)}</a> : ${x.prix} €</li>`).join("")}</ul></div>`, `${a.order_id}-coach`, piece);
    return;
  }

  await envoyer(a.email, `Ton appel Aetherion Gym est réservé : ${quand}`, `<div style="${style}"><h1 style="font-size:24px">C'est réservé</h1><p><strong>${e(appel.nom)}</strong> — 1 h<br>${e(quand)}<br>Format : ${e(a.format)}</p><p>${a.format === "Téléphone" ? "Je t'appelle au numéro que tu as indiqué." : infoVisio} Le fichier joint ajoute l'appel à ton agenda.</p>${btnVisio}<p>Besoin de déplacer l'appel ? Réponds à cet e-mail au moins 24 h avant.</p><p style="font-size:13px;color:#5b6775">Montant payé : ${a.amount} €. Commande ${a.order_id}. Tu as demandé que l'appel ait lieu avant la fin du délai de rétractation de 14 jours. TVA non applicable, article 293 B du CGI. Vendeur : Aetherion Gym, SIRET 102 457 652 00018.</p></div>`, `${a.order_id}-client`, piece);
  await envoyer(CONTACT, `📞 Nouvel appel : ${appel.nom} — ${quand}`, `<div style="${style}"><h1 style="font-size:22px">Nouvel appel réservé et payé</h1><p><strong>${e(appel.nom)}</strong> — ${a.amount} €<br>${e(quand)}<br>Format : ${e(a.format)}</p><p>${e(a.nom)}<br>${e(a.email)}<br>${e(a.telephone)}</p><p>${e(a.message)}</p><p>Ouvre le fichier joint pour l'ajouter à ton agenda.${a.format === "Visio" && !lien ? " Pense à envoyer le lien Google Meet au client." : ""}</p></div>`, `${a.order_id}-coach`, piece);
}

export { json };
