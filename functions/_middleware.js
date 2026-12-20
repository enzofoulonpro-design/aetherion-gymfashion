// checkout.aetherion-gymfashion.com n'affiche que le paiement ; le reste du site renvoie vers le domaine principal.
import { SITE } from "./_boutique.js";
export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (!url.hostname.startsWith("checkout.")) return next();
  const p = url.pathname;
  if (p === "/") return env.ASSETS.fetch(new Request(new URL("/paiement", url), request));
  if (p.startsWith("/api/") || p.startsWith("/img/") || p.startsWith("/pay/") || ["/paiement", "/merci", "/merci.html"].includes(p)) return next();
  if (p === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
  return Response.redirect(SITE + p, 302);
}
