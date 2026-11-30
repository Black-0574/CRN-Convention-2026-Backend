/**
 * NASTY (/api/chat) : conseillère clientèle du site et de la boutique (nasty.ts,
 * nasty-connaissance.ts). SDK officiel Anthropic, Claude Opus 5.5 à effort « low » (conversation
 * courte : réponse rapide), consignes système mises en cache (préfixe stable), date et heure de
 * Libreville envoyées à chaque tour par un message système en fin de conversation (le cache n'est
 * pas invalidé). Repli côté serveur en cas de refus de sécurité (`fallbacks: "default"`).
 */
import Anthropic from '@anthropic-ai/sdk';
import config from '@payload-config';
import { NextResponse } from 'next/server';
import { getPayload } from 'payload';

import { allowedOrigins } from '../../../../lib/allowed-origins';
import { promptNasty } from '../../../../lib/nasty';
import { connaissanceEnDirect } from '../../../../lib/nasty-connaissance';
import { isRateLimited } from '../../../../lib/rate-limit';

const ALLOWED_ORIGINS = allowedOrigins();
const CONTACT = 'contactez-nous au +241 62 70 51 83 (appel ou WhatsApp) ou à boutique@crn-convention2026.events';
const DIFFICULTE = `Désolée, je rencontre une difficulté technique passagère. Réessayez dans un instant, ou ${CONTACT}.`;

function corsHeaders(requestOrigin: string | null) {
  const origin = requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin) ? requestOrigin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

const maintenantLibreville = () =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Libreville' }).format(new Date());

/** Historique reçu du navigateur : 12 derniers messages, rôles et longueurs contrôlés, alternance respectée. */
function historique(brut: unknown): Anthropic.Beta.BetaMessageParam[] {
  const liste = Array.isArray(brut) ? brut : [];
  const propres = liste
    .filter((m): m is { role: 'user' | 'assistant'; content: string } => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string' && m.content.trim() !== '')
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (propres.length && propres[0]!.role !== 'user') propres.shift();
  return propres;
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (isRateLimited(ip, 15, 60_000)) {
    return NextResponse.json({ error: 'Trop de messages envoyés. Merci de patienter une minute avant de réessayer.' }, { status: 429, headers: corsHeaders(origin) });
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { reply: `Bonjour, je suis NASTY ! Mon accès aux réponses intelligentes n’est pas encore activé par l’équipe du site. En attendant, ${CONTACT}. Les pass et tickets sont en vente sur https://www.crn-convention2026.events/boutique` },
      { headers: corsHeaders(origin) },
    );
  }

  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400, headers: corsHeaders(origin) });
  }
  const messages = historique(body.messages);
  if (messages.length === 0 || messages[messages.length - 1]!.role !== 'user') {
    return NextResponse.json({ error: 'Message manquant.' }, { status: 400, headers: corsHeaders(origin) });
  }

  try {
    const payload = await getPayload({ config });
    const connaissance = await connaissanceEnDirect(payload);
    const client = new Anthropic();
    const reponse = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: promptNasty(connaissance), cache_control: { type: 'ephemeral' } }],
      messages: [...messages, { role: 'system', content: `Date et heure à Libreville : ${maintenantLibreville()}.` }],
    });

    if (reponse.stop_reason === 'refusal') {
      return NextResponse.json({ reply: `Je ne peux pas répondre à cette demande. Pour toute question sur la Convention ou la boutique, ${CONTACT}.` }, { headers: corsHeaders(origin) });
    }
    const reply = reponse.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    return NextResponse.json({ reply: reply || DIFFICULTE }, { headers: corsHeaders(origin) });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.error('NASTY : limite de débit Anthropic atteinte');
    else if (err instanceof Anthropic.APIError) console.error(`NASTY : erreur API Anthropic ${err.status}`, err.message);
    else console.error('NASTY : erreur', err);
    return NextResponse.json({ reply: DIFFICULTE }, { headers: corsHeaders(origin) });
  }
}
