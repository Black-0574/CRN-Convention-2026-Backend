/**
 * Connaissance « à 360° » de NASTY (Commanditaire, 30 novembre 2026), lue EN DIRECT dans la base
 * du back-office : catalogue et prix du palier en vigueur (avec les dates des hausses), séances de
 * chaque pass, kits, moyens de paiement, livraison et points relais, programme, orateurs,
 * artistes, lieux, FAQ et actualités. Ce que l'équipe modifie dans l'admin est su de NASTY au
 * plus tard 5 minutes après, sans redéploiement.
 *
 * Garde-fous (CLAUDE.md, règle n° 2) : seules les données publiques sont lues — produits visibles
 * (ni brouillons, ni prix à valider, ni produits de test), séances publiques (catalogue.ts ne rend
 * jamais un repas privé), sessions du programme visibles, contenus actifs et publiés. Aucune
 * information de diffusion ou d'enregistrement n'est transmise.
 *
 * Le texte produit est stable tant que les données ne changent pas (aucune heure courante dedans) :
 * il sert de préfixe mis en cache côté API ; la date du jour est envoyée à part (route /api/chat).
 */
import type { Payload } from 'payload';

import { catalogue, type VueProduit, type VueSeance } from '../boutique/lib/catalogue';
import { DELAI_PAIEMENT_HEURES, DELAI_VERIFICATION_HEURES, OPERATEURS } from '../boutique/lib/code-marchand';
import { optionsLivraison } from '../boutique/lib/livraison';

const SITE = 'https://www.crn-convention2026.events';
const DUREE_CACHE_MS = 5 * 60 * 1000;

const jour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Libreville' });
const jourCourt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Africa/Libreville' });
const heure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Libreville' });
const montant = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} F CFA`;
const hhmm = (d: Date) => heure.format(d).replace(/^0?(\d+):(\d+)$/, '$1 h $2');
/** Texte sur une ligne, coupé au dernier mot entier avant `max` caractères. */
const texte = (v: unknown, max = 600) => {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
};
const entrees = (n: number) => `${n} entrée${n > 1 ? 's' : ''}`;

function seances(liste: VueSeance[]): string {
  if (!liste.length) return '';
  const parJour = new Map<string, string[]>();
  for (const s of [...liste].sort((a, b) => (a.debut ? Date.parse(a.debut) : Infinity) - (b.debut ? Date.parse(b.debut) : Infinity))) {
    const cle = s.debut ? jour.format(new Date(s.debut)) : 'date à annoncer';
    const nom = s.nom.replace(/\s*\(\d{1,2}\s*déc\.?\)\s*$/, '');
    parJour.set(cle, [...(parJour.get(cle) ?? []), `${s.debut ? `${hhmm(new Date(s.debut))} ` : ''}${nom} (${s.lieu || 'lieu à annoncer'})`]);
  }
  return [...parJour].map(([j, l]) => `${j} : ${l.join(' ; ')}`).join(' | ');
}

function ficheProduit(p: VueProduit): string {
  const l: string[] = [`### ${p.nom}`, `Lien direct pour acheter : ${SITE}/boutique/produits/${p.slug}`];
  if (p.indisponible) l.push(`Disponibilité : ${p.indisponible}.`);
  if (p.prixXAF !== null) l.push(`Prix actuel : ${montant(p.prixXAF)}.`);
  if (p.paliers.length > 1) {
    l.push(
      `Paliers de prix (heure de Libreville) : ${p.paliers
        .map((pa) => `${montant(pa.prixXAF)} du ${jourCourt.format(new Date(pa.debut))} au ${jourCourt.format(new Date(Date.parse(pa.fin) - 1))}`)
        .join(' ; ')}.`,
    );
    if (p.prochaineBascule) {
      const suivant = p.paliers.find((pa) => Date.parse(pa.debut) >= Date.parse(p.prochaineBascule!));
      if (suivant) l.push(`Prochaine hausse : ${montant(suivant.prixXAF)} à partir du ${jour.format(new Date(suivant.debut))} à 0 h 00.`);
    }
  }
  if (p.badge) l.push(`Mention affichée : « ${p.badge} ».`);
  if (p.ageMin || p.ageMax) l.push(`Réservé aux ${p.ageMin ?? ''} – ${p.ageMax ?? ''} ans au 6 décembre 2026 : date de naissance demandée à l’achat, pièce d’identité vérifiée à la première entrée.`);
  if (p.resume) l.push(`En bref : ${texte(p.resume)}`);
  if (p.description && p.description !== p.resume) l.push(`Description : ${texte(p.description, 900)}`);
  const toutes = p.plateformes.length ? p.plateformes : [];
  if (toutes.length) l.push(`Séances incluses (${entrees(toutes.length)}, une par séance) :${seances(toutes)}.`);
  const parVariante = p.variantes.filter((v) => v.plateformes.length);
  if (parVariante.length) for (const v of parVariante) l.push(`Option « ${v.libelle} » : ${entrees(v.plateformes.length)} —${seances(v.plateformes)}.`);
  else if (p.variantes.length > 1) {
    const libres = p.variantes.filter((v) => v.disponible !== 0).map((v) => v.libelle);
    const epuisees = p.variantes.filter((v) => v.disponible === 0).map((v) => v.libelle);
    l.push(`Choix disponibles : ${libres.join(', ')}.${epuisees.length ? ` Épuisés : ${epuisees.join(', ')}.` : ''}`);
  }
  if (p.kit.length) l.push(`Kit inclus (à retirer ou à faire livrer) : ${p.kit.map((k) => `${k.quantite > 1 ? `${k.quantite} × ` : ''}${k.nom}${k.tailles.length ? ' (modèle, couleur et taille au choix à la commande)' : ''}`).join(', ')}.`);
  if (p.type === 'pass' || p.type === 'ticket') l.push('Billet nominatif : un titulaire (prénom, nom, téléphone) par billet.');
  return l.join('\n');
}

async function boutique(payload: Payload, maintenant: Date): Promise<string> {
  const reglages = await payload.findGlobal({ slug: 'reglages-boutique' });
  const produits = (await catalogue(payload, maintenant)).filter((p) => !p.reserveTests && !p.apercu);
  const groupes: [string, VueProduit[]][] = [
    ['Pass (plusieurs séances)', produits.filter((p) => p.type === 'pass')],
    ['Tickets', produits.filter((p) => p.type === 'ticket')],
    ['Articles officiels', produits.filter((p) => p.type !== 'pass' && p.type !== 'ticket')],
  ];
  const l: string[] = ['## Boutique de la Convention — catalogue en direct', `Ventes : ${reglages.ventesOuvertes ? 'ouvertes' : 'FERMÉES pour le moment (ne pas pousser à l’achat ; proposer de revenir ou de contacter la hotline)'}.`, `Accueil de la boutique : ${SITE}/boutique`];
  for (const [titre, liste] of groupes) {
    if (!liste.length) continue;
    l.push(`\n## ${titre}`);
    for (const p of liste) l.push(ficheProduit(p));
  }

  // Paiement
  const especes = reglages.especes as { actif?: boolean; lieu?: string | null; horaires?: string | null; delaiJours?: number | null } | undefined;
  l.push('\n## Moyens de paiement');
  l.push('- Mobile Money en ligne (recommandé, le plus rapide) : à la fin de la commande, sur la page sécurisée de SasPay, prestataire de paiement agréé ; plusieurs opérateurs d’Afrique. Billets émis et envoyés dès le paiement confirmé. La carte bancaire n’est pas proposée. Le site ne conserve aucune donnée de paiement.');
  l.push(
    `- Mobile Money par code marchand (si le paiement en ligne ne passe pas, fréquent avec Airtel Money) : choisir « Code marchand » à la commande ; places et prix réservés ${DELAI_PAIEMENT_HEURES} heures. ` +
      Object.values(OPERATEURS)
        .map((o) => `${o.nom} : composer ${o.ussd}, code commerçant ${o.codeCommercant}, montant exact${o.ussd === '*150#' ? ', référence = numéro de commande (CRN-…)' : ''}`)
        .join(' ; ') +
      `. Ensuite envoyer, sur le suivi de la commande, la capture du SMS de confirmation et l’identifiant de transaction : la réservation est prolongée de ${DELAI_VERIFICATION_HEURES} heures le temps que la COM Boutique vérifie la réception sur le compte marchand, puis les billets sont envoyés.`,
  );
  if (especes?.actif !== false)
    l.push(
      `- Espèces : à la COM Boutique${especes?.lieu ? ` (${especes.lieu})` : ''}${especes?.horaires ? `, ${especes.horaires}` : ''} ; commander d’abord en ligne en choisissant « Espèces », puis payer le montant exact sur place sous ${especes?.delaiJours ?? 5} jours en donnant le numéro de commande.`,
    );

  // Livraison
  const liv = await optionsLivraison(payload);
  l.push('\n## Livraison et retrait des articles (tee-shirts, pagnes, kits des pass)');
  if (liv.convention) l.push(`- Retrait sur le lieu de la Convention${liv.convention.lieu ? ` : ${liv.convention.lieu}` : ''}${liv.convention.horaires ? `, ${liv.convention.horaires}` : ''} (gratuit).`);
  if (liv.eglises.length) l.push(`- Livraison dans une église du réseau CRN : ${liv.eglises.map((e) => `${e.nom} (${e.ville}, ${e.pays}) ${e.fraisXAF ? montant(e.fraisXAF) : 'gratuit'}${e.delai ? `, ${e.delai}` : ''}`).join(' ; ')}.`);
  if (liv.domicile) l.push(`- À domicile ou au travail (${liv.domicile.zone}) : ${montant(liv.domicile.fraisXAF)}${liv.domicile.delai ? `, ${liv.domicile.delai}` : ''}${liv.domicile.conditions ? `. ${texte(liv.domicile.conditions).replace(/\.+$/, '')}` : ''}.`);
  return l.join('\n');
}

async function contenus(payload: Payload, maintenant: Date): Promise<string> {
  const l: string[] = [];
  const [jours, orateurs, artistes, lieux, faq, annonces, reglagesSite] = await Promise.all([
    payload.find({ collection: 'program-days', sort: 'ordre', limit: 50, depth: 1, pagination: false }),
    payload.find({ collection: 'speakers', where: { actif: { equals: true } }, sort: 'ordre', limit: 100, depth: 0, pagination: false }),
    payload.find({ collection: 'artists', where: { actif: { equals: true } }, limit: 100, depth: 0, pagination: false }),
    payload.find({ collection: 'venues', where: { actif: { equals: true } }, limit: 50, depth: 0, pagination: false }),
    payload.find({ collection: 'faq', where: { actif: { equals: true } }, sort: 'ordre', limit: 100, depth: 0, pagination: false }),
    payload.find({ collection: 'announcements', where: { actif: { equals: true } }, sort: '-date', limit: 10, depth: 0, pagination: false }),
    payload.findGlobal({ slug: 'settings' }),
  ]);
  const publie = (d: { datePublication?: string | null }) => !d.datePublication || Date.parse(d.datePublication) <= maintenant.getTime();

  l.push('## Programme officiel (heure de Libreville)');
  for (const j of jours.docs) {
    const sessions = (j.sessions ?? []).filter((s) => s.visible !== false);
    if (!sessions.length) continue;
    l.push(
      `- ${j.label} : ${sessions
        .map((s) => {
          const qui = (s.intervenants ?? []).map((i) => (typeof i === 'object' && i ? i.nom : null)).filter(Boolean);
          return `${s.heureDebut}–${s.heureFin} ${s.titre} (${s.lieu})${qui.length ? `, avec ${qui.join(', ')}` : ''}${s.noteIntervenant ? `, ${s.noteIntervenant}` : ''}`;
        })
        .join(' ; ')}`,
    );
  }

  const categories: Record<string, string> = { hote: 'Hôte', international: 'Orateur international', national: 'Orateur national', prophetique: 'Ministère prophétique', plateforme: 'Intervenante de plateforme' };
  l.push(`\n## Orateurs (fiches sur ${SITE}/orateurs)`);
  for (const o of orateurs.docs.filter(publie)) l.push(`- ${o.nom} — ${categories[o.categorie] ?? o.categorie}${o.fonction ? `, ${o.fonction}` : ''}${o.slug ? ` (${SITE}/orateurs/${o.slug})` : ''}${o.bio ? `. ${texte(o.bio, 280)}` : ''}`);

  if (artistes.docs.length) l.push(`\n## Artistes du Concert pour la vie (${SITE}/artistes)\n${artistes.docs.map((a) => `${a.nom}${a.fonction ? ` (${a.fonction})` : ''}`).join(', ')}.`);
  if (lieux.docs.length) l.push(`\n## Lieux\n${lieux.docs.map((v) => `- ${v.nom} : ${v.adresse}${v.lienCarte ? ` (plan : ${v.lienCarte})` : ''}`).join('\n')}`);

  if (faq.docs.length) {
    l.push(`\n## FAQ officielle (${SITE}/faq)`);
    for (const f of faq.docs) l.push(`Q : ${texte(f.question, 300)}\nR : ${texte(f.reponse, 900)}`);
  }
  if (annonces.docs.length) {
    l.push(`\n## Dernières actualités (${SITE}/actualites)`);
    for (const a of annonces.docs) l.push(`- ${jourCourt.format(new Date(a.date))} — ${a.titre} : ${texte(a.texte, 400)}${a.lienHref ? ` (lien : ${a.lienHref.startsWith('/') ? SITE + a.lienHref : a.lienHref})` : ''}`);
  }
  const bandeau = (reglagesSite as { bandeau?: { actif?: boolean; texte?: string | null; lien?: string | null } }).bandeau;
  if (bandeau?.actif && bandeau.texte) l.push(`\n## Annonce en tête du site\n${bandeau.texte}${bandeau.lien ? ` (${bandeau.lien})` : ''}`);
  return l.join('\n');
}

let enCache: { texte: string; jusqua: number } | null = null;
let enCours: Promise<string> | null = null;

/** Connaissance en direct (mise en cache 5 minutes). En cas d'erreur, la dernière version connue. */
export async function connaissanceEnDirect(payload: Payload, maintenant = new Date()): Promise<string | null> {
  if (enCache && enCache.jusqua > maintenant.getTime()) return enCache.texte;
  enCours ??= (async () => {
    try {
      const texteComplet = [await boutique(payload, maintenant), await contenus(payload, maintenant)].join('\n\n');
      enCache = { texte: texteComplet, jusqua: Date.now() + DUREE_CACHE_MS };
      return texteComplet;
    } finally {
      enCours = null;
    }
  })();
  try {
    return await enCours;
  } catch (err) {
    payload.logger.error(`NASTY : connaissance en direct indisponible (${(err as Error).message}).`);
    return enCache?.texte ?? null;
  }
}
