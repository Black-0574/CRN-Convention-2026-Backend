/**
 * Import initial du catalogue de la CRN Boutique (idempotent : ne fait rien si des produits
 * existent déjà).
 *
 * Sources (aucune donnée inventée) :
 * - produits, prix et horaires validés pour le site : docs/donnees-reference.md (7 tickets, tee-shirt,
 *   pagne) → mis en vente ;
 * - pass Or, Diamant, Convention Intégral (paliers), Génération, Génération Plus : montants et
 *   contenus du prompt maître « CRN Boutique », validés par le Commanditaire le 4 novembre 2026
 *   → mis en vente ;
 * - articles de kit (stylo, bloc-notes, gourde, ventilateurs) : sans prix propre, jamais vendus
 *   seuls (« Prix à valider ») ;
 * - capacités des quotas et stocks : inconnus → vides en production (ventes bloquées / stock non
 *   suivi) ; valeurs de démonstration UNIQUEMENT si BOUTIQUE_DEMO=1.
 *
 * Comptes : un administrateur et un agent COM Boutique de démonstration, identifiants lus dans .env
 * (BOUTIQUE_ADMIN_EMAIL / BOUTIQUE_ADMIN_MOT_DE_PASSE, BOUTIQUE_AGENT_EMAIL / BOUTIQUE_AGENT_MOT_DE_PASSE).
 *
 * Appelé au démarrage du back-office (onInit), après l'import du contenu du site.
 */
import type { Payload } from 'payload';

export async function seedBoutique(payload: Payload): Promise<void> {
  const DEMO = process.env.BOUTIQUE_DEMO === '1' && process.env.NODE_ENV !== 'production';

  const L = (jour: string, heure: string) => new Date(`${jour}T${heure}:00+01:00`).toISOString();
  const EGLISE = 'Église Centrale';
  // Le Nomad n'accueille plus le 13 décembre (11 novembre 2026) : nouveau lieu à annoncer.
  const LIEU_13 = 'Lieu à déterminer';

  const creerUtilisateur = async (email: string | undefined, motDePasse: string | undefined, nomComplet: string, role: string) => {
    if (!email || !motDePasse) return payload.logger.warn(`${nomComplet} : identifiants absents de .env, compte non créé.`);
    const existe = await payload.count({ collection: 'users', where: { email: { equals: email } } });
    if (existe.totalDocs) return;
    await payload.create({ collection: 'users', data: { email, password: motDePasse, nom: nomComplet, role: role as never, statut: 'actif' } });
    payload.logger.info(`Compte créé : ${nomComplet} (${role}).`);
  };

  await creerUtilisateur(process.env.BOUTIQUE_ADMIN_EMAIL, process.env.BOUTIQUE_ADMIN_MOT_DE_PASSE, 'Administrateur (démonstration locale)', 'admin');
  await creerUtilisateur(process.env.BOUTIQUE_AGENT_EMAIL, process.env.BOUTIQUE_AGENT_MOT_DE_PASSE, 'Agent COM Boutique (démonstration locale)', 'com_boutique');

  // Livraison : en démonstration locale seulement, un point et des frais fictifs, signalés comme
  // tels (la liste réelle des églises du réseau et les frais sont saisis par le CRN).
  if (DEMO && (await payload.count({ collection: 'points-livraison' })).totalDocs === 0) {
    for (const [i, [nom, ville, pays, fraisXAF]] of ([
      ['Église de démonstration — Libreville', 'Libreville', 'Gabon', 0],
      ['Église de démonstration — Paris', 'Paris', 'France', 15_000],
    ] as const).entries()) {
      await payload.create({ collection: 'points-livraison', data: { nom, ville, pays, fraisXAF, delai: 'démonstration', ordre: i } });
    }
    await payload.updateGlobal({ slug: 'reglages-boutique', data: { livraison: { retraitConvention: true, domicile: { actif: true, zone: 'Libreville', fraisXAF: 2_000, delai: 'démonstration' } } } });
  }

  if ((await payload.count({ collection: 'produits' })).totalDocs > 0) return;

  // ——— Catégories ———
  const cat = async (nom: string, slug: string, pole: 'billetterie' | 'physique' | 'numerique', ordre: number) =>
    (await payload.create({ collection: 'categories', data: { nom, slug, pole, ordre } })).id;
  const catPass = await cat('Pass', 'pass', 'billetterie', 1);
  const catTickets = await cat('Tickets à l’unité', 'tickets', 'billetterie', 2);
  const catArticles = await cat('Articles officiels', 'articles', 'physique', 3);

  // ——— Plateformes (séances) — programme : docs/donnees-reference.md ———
  const plateforme = async (code: string, nom: string, debut: string | null, fin: string | null, lieu: string | null, publique = true) =>
    (await payload.create({ collection: 'plateformes', data: { code, nom, ...(debut ? { debut } : {}), ...(fin ? { fin } : {}), ...(lieu ? { lieu } : {}), publique } })).id;

  const JOURS_ACADEMIE = ['2026-12-08', '2026-12-09', '2026-12-10'];
  const CLASSES = [
    { n: 1, nom: 'Bâtisseurs d’Autels', debut: '09:00', fin: '10:00' },
    { n: 2, nom: 'Le Mystère des Trônes', debut: '10:15', fin: '11:15' },
    { n: 3, nom: 'Architectes de la Cité', debut: '11:30', fin: '12:30' },
  ];
  const jourCourt = (j: string) => `${Number(j.slice(8))} déc.`;
  const academie: Record<number, number[]> = { 1: [], 2: [], 3: [] };
  for (const c of CLASSES) {
    for (const j of JOURS_ACADEMIE) {
      academie[c.n]!.push(await plateforme(`academie-classe-${c.n}-${j}`, `Académie — ${c.nom} (${jourCourt(j)})`, L(j, c.debut), L(j, c.fin), EGLISE));
    }
  }
  const toutesClasses = Object.values(academie).flat();
  const femmeDeFoi = await plateforme('femme-de-foi-live', 'Femme 2 Fois — Live', L('2026-12-12', '09:00'), L('2026-12-12', '12:00'), EGLISE);
  const jaiSoif = await plateforme('jai-soif', 'J’ai soif', L('2026-12-12', '14:00'), L('2026-12-12', '17:30'), EGLISE);
  const diner = await plateforme('diner-des-elites', 'Dîner des Élites', L('2026-12-12', '19:00'), L('2026-12-12', '22:00'), null);
  const concertStandard = await plateforme('concert-standard', 'Concert pour la vie — Standard', L('2026-12-13', '17:00'), null, LIEU_13);
  const concertVip = await plateforme('concert-vip', 'Concert pour la vie — VIP', L('2026-12-13', '17:00'), null, LIEU_13);
  const plenieresReservees = [];
  for (const j of JOURS_ACADEMIE) plenieresReservees.push(await plateforme(`pleniere-placement-reserve-${j}`, `Plénière — placement réservé (${jourCourt(j)})`, L(j, '17:00'), L(j, '21:00'), EGLISE));
  // Jamais affiché au public (règle permanente du site) : n'apparaît que sur le billet du titulaire.
  const repasDiamant = await plateforme('repas-prive-diamant', 'Repas privé des partenaires Diamant', L('2026-12-10', '12:00'), null, 'Palais de l’Orient', false);

  // ——— Quotas (capacités inconnues : vides en production) ———
  const quotaDiner = (await payload.create({ collection: 'quotas', data: { nom: 'Dîner des Élites', ...(DEMO ? { capacite: 50 } : {}) } })).id;
  const quotaRepas = (await payload.create({ collection: 'quotas', data: { nom: 'Repas privé des partenaires Diamant', ...(DEMO ? { capacite: 20 } : {}) } })).id;

  // ——— Produits ———
  type Variante = { libelle: string; stock?: number; plateformes?: number[]; ordre?: number };
  // Créé inactif, puis activé une fois ses variantes en place : un pass dont les séances sont
  // portées par les variantes (ex. choix de la classe) n'est valide qu'avec elles.
  async function produit(d: Record<string, unknown>, variantes: Variante[] = [{ libelle: 'Unique' }]) {
    const p = await payload.create({ collection: 'produits', data: { ...d, actif: false } as never });
    for (const [i, v] of variantes.entries()) {
      await payload.create({
        collection: 'variantes',
        data: { produit: p.id, libelle: v.libelle, sku: `${p.slug}-${v.libelle}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'), ordre: v.ordre ?? i, ...(v.stock !== undefined ? { stock: v.stock } : {}), ...(v.plateformes ? { plateformes: v.plateformes } : {}) },
      });
    }
    if (d.actif) await payload.update({ collection: 'produits', id: p.id, data: { actif: true } });
    return p.id;
  }
  const prix = (prixXAF: number, du = '2026-10-25') => [{ prixXAF, du }];
  const valide = { actif: true, prixAValider: false };
  const aValider = { actif: false, prixAValider: true };

  // Articles officiels (validés, 10 000 F CFA chacun).
  const TAILLES = ['S', 'M', 'L', 'XL', 'XXL'];
  const teeShirt = await produit(
    { nom: 'Tee-shirt officiel', slug: 'tee-shirt-officiel', type: 'physique', categorie: catArticles, resume: 'Tee-shirt officiel de la Convention CRN 2026.', description: 'Tee-shirt officiel de la Convention CRN 2026. Retrait sur le lieu de la Convention.', paliers: prix(10_000), ...valide, misEnAvant: true, ordreMiseEnAvant: 6, ordre: 30 },
    TAILLES.map((libelle) => ({ libelle, ...(DEMO ? { stock: 40 } : {}) })),
  );
  const pagne = await produit(
    { nom: 'Pagne officiel mixte', slug: 'pagne-officiel', type: 'physique', categorie: catArticles, resume: 'Pagne officiel de la Convention CRN 2026, modèle mixte.', description: 'Pagne officiel de la Convention CRN 2026, modèle mixte. Retrait sur le lieu de la Convention.', paliers: prix(10_000), ...valide, misEnAvant: true, ordreMiseEnAvant: 7, ordre: 31 },
    [{ libelle: 'Unique', ...(DEMO ? { stock: 100 } : {}) }],
  );
  await ajouterArticlesAnnonces(payload);
  // Articles de kit sans prix connu : jamais vendus seuls.
  const kitSeul = async (nom: string, slug: string) => produit({ nom, slug, type: 'physique', categorie: catArticles, ...aValider, ordre: 90 });
  const stylo = await kitSeul('Stylo officiel', 'stylo-officiel');
  const blocNotes = await kitSeul('Bloc-notes officiel', 'bloc-notes-officiel');
  const gourde = await kitSeul('Gourde officielle', 'gourde-officielle');
  const ventilateur = await kitSeul('Ventilateur', 'ventilateur');
  const petitVentilateur = await kitSeul('Petit ventilateur', 'petit-ventilateur');

  // Tickets à l'unité (validés).
  await produit(
    { nom: 'Une classe de l’Académie', slug: 'academie-une-classe', type: 'ticket', categorie: catTickets, resume: 'Une classe complète sur trois jours (8, 9 et 10 décembre).', description: 'Classe complète sur trois jours (8, 9, 10 décembre), au choix parmi les trois classes de l’Académie des Sciences Divines, Église Centrale.', paliers: prix(20_000), ...valide, ordre: 20 },
    CLASSES.map((c) => ({ libelle: `Classe ${c.n} — ${c.nom}`, plateformes: academie[c.n]! })),
  );
  await produit({ nom: 'Pass Académie Intégral', slug: 'pass-academie-integral', type: 'ticket', categorie: catTickets, resume: 'Les trois classes de l’Académie, du 8 au 10 décembre.', description: 'Les trois classes de l’Académie des Sciences Divines, du 8 au 10 décembre, Église Centrale.', badge: 'Les trois classes', paliers: prix(50_000), plateformes: toutesClasses, ...valide, misEnAvant: true, ordreMiseEnAvant: 8, ordre: 21 });
  await produit({ nom: 'Femme 2 Fois — Live', slug: 'femme-de-foi-live', type: 'ticket', categorie: catTickets, resume: 'Samedi 12 décembre, 9h–12h, Église Centrale.', description: 'Samedi 12 décembre, 9h–12h, Église Centrale.', paliers: prix(10_000), plateformes: [femmeDeFoi], ...valide, misEnAvant: true, ordreMiseEnAvant: 11, ordre: 22 });
  await produit({ nom: 'J’ai soif', slug: 'jai-soif', type: 'ticket', categorie: catTickets, resume: 'Samedi 12 décembre, 14h–17h30, Église Centrale.', description: 'Samedi 12 décembre, 14h–17h30, Église Centrale.', paliers: prix(5_000), plateformes: [jaiSoif], ...valide, ordre: 23 });
  await produit({ nom: 'Dîner des Élites', slug: 'diner-des-elites', type: 'ticket', categorie: catTickets, resume: 'Samedi 12 décembre, 19h–22h. Lieu à annoncer.', description: 'Samedi 12 décembre, 19h–22h. Lieu à annoncer.', badge: 'Places limitées', paliers: prix(100_000), plateformes: [diner], quotas: [quotaDiner], ...valide, misEnAvant: true, ordreMiseEnAvant: 10, ordre: 24 });
  await produit({ nom: 'Concert pour la vie — Standard', slug: 'concert-standard', type: 'ticket', categorie: catTickets, resume: 'Dimanche 13 décembre, 17h, lieu à déterminer.', description: 'Dimanche 13 décembre, 17h, lieu à déterminer.', paliers: prix(5_000), plateformes: [concertStandard], ...valide, ordre: 25 });
  await produit({ nom: 'Concert pour la vie — VIP', slug: 'concert-vip', type: 'ticket', categorie: catTickets, resume: 'Dimanche 13 décembre, 17h, lieu à déterminer.', description: 'Dimanche 13 décembre, 17h, lieu à déterminer.', paliers: prix(25_000), plateformes: [concertVip], ...valide, misEnAvant: true, ordreMiseEnAvant: 9, ordre: 26 });

  // Pass au prix NON validé (prompt maître) : « Prix à valider », jamais en vente en production.
  const accesIntegral = [...toutesClasses, femmeDeFoi, jaiSoif, diner, concertStandard];
  await produit({
    nom: 'Pass Convention Intégral', slug: 'pass-convention-integral', type: 'pass', categorie: catPass,
    resume: 'Académie (3 classes), Femme 2 Fois — Live, J’ai soif, Dîner des Élites, Concert Standard. Tee-shirt inclus.',
    description: 'Académie des Sciences Divines (3 classes), Femme 2 Fois — Live, J’ai soif, Dîner des Élites, Concert pour la vie — Standard et plateformes générales. Tee-shirt officiel 2026 inclus (taille au choix, à retirer).',
    badge: 'Inclut le tee-shirt',
    paliers: [{ prixXAF: 120_000, du: '2026-10-25', au: '2026-10-31' }, { prixXAF: 150_000, du: '2026-11-01', au: '2026-11-30' }, { prixXAF: 180_000, du: '2026-12-01' }],
    plateformes: accesIntegral, quotas: [quotaDiner], kit: [{ produit: teeShirt, quantite: 1 }],
    ...valide, misEnAvant: true, ordreMiseEnAvant: 1, ordre: 1,
  });
  await produit({ nom: 'Pass Génération', slug: 'pass-generation', type: 'pass', categorie: catPass, resume: 'Pour les 18 – 28 ans : mêmes accès que l’Intégral, hors Dîner des Élites.', description: 'Réservé aux 18 – 28 ans (pièce d’identité vérifiée à l’entrée). Mêmes accès que le Pass Convention Intégral, hors Dîner des Élites.', paliers: prix(50_000), plateformes: [...toutesClasses, femmeDeFoi, jaiSoif, concertStandard], ageMin: 18, ageMax: 28, ...valide, misEnAvant: true, ordreMiseEnAvant: 2, ordre: 2 });
  await produit({ nom: 'Pass Génération Plus', slug: 'pass-generation-plus', type: 'pass', categorie: catPass, resume: 'Pour les 18 – 28 ans : mêmes accès que l’Intégral.', description: 'Réservé aux 18 – 28 ans (pièce d’identité vérifiée à l’entrée). Mêmes accès que le Pass Convention Intégral ; articles vendus séparément.', paliers: prix(100_000), plateformes: accesIntegral, quotas: [quotaDiner], ageMin: 18, ageMax: 28, ...valide, misEnAvant: true, ordreMiseEnAvant: 3, ordre: 3 });
  const accesPartenaire = [...toutesClasses, femmeDeFoi, jaiSoif, diner, concertVip, ...plenieresReservees];
  await produit({
    nom: 'Pass Partenaire Or', slug: 'pass-or', type: 'pass', categorie: catPass,
    resume: 'Accès intégral, Concert VIP, plénières réservées, Dîner des Élites, badge Or.',
    description: 'Accès intégral, Concert pour la vie — VIP, plénières en placement réservé, Dîner des Élites, badge Or. Kit : pagne mixte, tee-shirt 2026, petit ventilateur.',
    badge: 'Places limitées', paliers: prix(500_000), plateformes: accesPartenaire, quotas: [quotaDiner],
    kit: [{ produit: pagne, quantite: 1 }, { produit: teeShirt, quantite: 1 }, { produit: petitVentilateur, quantite: 1 }],
    ...valide, misEnAvant: true, ordreMiseEnAvant: 4, ordre: 4,
  });
  await produit({
    nom: 'Pass Grand Partenaire Diamant', slug: 'pass-diamant', type: 'pass', categorie: catPass,
    resume: 'Accès intégral, Concert VIP, Dîner des Élites et plénières en placement premium, badge Diamant.',
    description: 'Accès intégral, Concert pour la vie — VIP, Dîner des Élites et plénières en placement premium, temps privé réservé aux partenaires Diamant, badge Diamant. Kit : pagne mixte, tee-shirt 2026, stylo, bloc-notes, gourde, ventilateur.',
    badge: 'Places limitées', paliers: prix(1_000_000), plateformes: [...accesPartenaire, repasDiamant], quotas: [quotaDiner, quotaRepas],
    kit: [{ produit: pagne, quantite: 1 }, { produit: teeShirt, quantite: 1 }, { produit: stylo, quantite: 1 }, { produit: blocNotes, quantite: 1 }, { produit: gourde, quantite: 1 }, { produit: ventilateur, quantite: 1 }],
    ...valide, misEnAvant: true, ordreMiseEnAvant: 5, ordre: 5,
  });

  // Aucune vente sans encaissement : hors démonstration locale, ventes ouvertes seulement si un
  // vrai prestataire de paiement est configuré ; sinon le CRN les ouvre dans l'admin (Réglages de
  // la boutique) une fois l'agrégateur raccordé.
  const prestataireReel = Boolean(process.env.PAIEMENT_PRESTATAIRE) && process.env.PAIEMENT_PRESTATAIRE !== 'bac-a-sable';
  await payload.updateGlobal({ slug: 'reglages-boutique', data: { ventesOuvertes: DEMO || prestataireReel } });
  payload.logger.info(`Catalogue importé${DEMO ? ' (avec valeurs de démonstration locales)' : ''}.`);
}

/**
 * Articles officiels annoncés par le Commanditaire le 5 novembre 2026 (pins, huile d'onction, polo,
 * casquette), prix validés le même jour (grille du Commanditaire). Ajoute seulement les slugs
 * absents ; appelé par l'import initial et, sur une base déjà importée, par
 * `npm run ajouter-articles`.
 */
const TAILLES_POLO = ['S', 'M', 'L', 'XL', 'XXL'];
const ARTICLES_ANNONCES = [
  { nom: 'Pins officiel', slug: 'pins-officiel', resume: 'Pins officiel de la Convention CRN 2026.', variantes: ['Unique'], ordre: 32, prixXAF: 5_000 },
  { nom: 'Huile d’onction', slug: 'huile-d-onction', resume: 'Huile d’onction de la Convention CRN 2026.', variantes: ['Unique'], ordre: 33, prixXAF: 3_000 },
  { nom: 'Polo officiel', slug: 'polo-officiel', resume: 'Polo officiel de la Convention CRN 2026.', variantes: TAILLES_POLO, ordre: 34, prixXAF: 12_500 },
  { nom: 'Casquette officielle', slug: 'casquette-officielle', resume: 'Casquette officielle de la Convention CRN 2026.', variantes: ['Unique'], ordre: 35, prixXAF: 10_000 },
];
/** Prix en vigueur à partir de sa validation, à 00h00 Libreville. */
const paliersValides = (prixXAF: number) => [{ prixXAF, du: '2026-11-05' }];

export async function ajouterArticlesAnnonces(payload: Payload): Promise<void> {
  const categorie = (await payload.find({ collection: 'categories', where: { slug: { equals: 'articles' } }, limit: 1 })).docs[0];
  if (!categorie) return payload.logger.warn('Rayon « Articles officiels » introuvable : articles annoncés non ajoutés.');
  for (const a of ARTICLES_ANNONCES) {
    if ((await payload.count({ collection: 'produits', where: { slug: { equals: a.slug } } })).totalDocs) continue;
    // Créé inactif, activé une fois ses variantes en place (comme le reste du catalogue).
    const p = await payload.create({
      collection: 'produits',
      data: { nom: a.nom, slug: a.slug, type: 'physique', categorie: categorie.id, resume: a.resume, description: a.resume, paliers: paliersValides(a.prixXAF), actif: false, prixAValider: false, ordre: a.ordre } as never,
    });
    for (const [i, libelle] of a.variantes.entries()) {
      await payload.create({ collection: 'variantes', data: { produit: p.id, libelle, sku: `${a.slug}-${libelle}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'), ordre: i } });
    }
    await payload.update({ collection: 'produits', id: p.id, data: { actif: true } });
    payload.logger.info(`Article ajouté : ${a.nom} (${a.prixXAF} F CFA).`);
  }
}

/**
 * Base déjà importée (production) : ces articles y existent en « Prix à valider ». À chaque
 * démarrage, un article encore en attente de prix (prix à valider, aucun palier) reçoit son prix
 * validé et passe en vente ; un article déjà tarifé ou modifié dans l'admin n'est jamais touché.
 */
export async function appliquerPrixArticlesAnnonces(payload: Payload): Promise<void> {
  for (const a of ARTICLES_ANNONCES) {
    const doc = (await payload.find({ collection: 'produits', where: { slug: { equals: a.slug } }, limit: 1, depth: 0 })).docs[0];
    if (!doc || !doc.prixAValider || (doc.paliers?.length ?? 0) > 0) continue;
    await payload.update({ collection: 'produits', id: doc.id, data: { paliers: paliersValides(a.prixXAF), prixAValider: false, actif: true } as never });
    payload.logger.info(`Prix validé appliqué : ${a.nom} (${a.prixXAF} F CFA), article mis en vente.`);
  }
}

/**
 * Tee-shirts officiels, gammes 1 à 4 (Commanditaire, 23 novembre 2026) : créés en « Prix à
 * valider », hors vente et sans variante, puis mis en vente par `mettreEnVenteTeeShirtsGammes`
 * (prix, couleurs et tailles donnés le même jour). Ajoute seulement les slugs absents ; un
 * tee-shirt modifié dans l'admin n'est jamais touché.
 * À leur création, le « Tee-shirt officiel » unique est retiré de la vente et de la mise en avant
 * (décision du Commanditaire, même jour), une seule fois. Il reste l'article du kit des pass :
 * le kit suit ses variantes (tailles), pas sa mise en vente.
 */
const COULEURS_GAMMES: Record<number, string[]> = {
  1: ['Marron', 'Noir', 'Blanc'],
  2: ['Noir', 'Vert bouteille', 'Bleu nuit'],
  3: ['Bleu nuit', 'Noir', 'Bordeaux', 'Blanc'],
  4: ['Blanc', 'Bleu nuit', 'Bordeaux', 'Rose fuchsia', 'Noir', 'Vert bouteille'],
};
// Taille S retirée le 26 novembre 2026 (voir retirerTailleSTeeShirts).
const TAILLES_TEE_SHIRTS = ['M', 'L', 'XL', 'XXL', '3XL', '4XL'];
const TEE_SHIRTS_GAMMES = [1, 2, 3, 4].map((n) => ({
  n,
  nom: `Tee-shirt officiel — Gamme ${n}`,
  slug: `tee-shirt-officiel-gamme-${n}`,
  resume: `Tee-shirt officiel de la Convention CRN 2026, gamme ${n}.`,
  ordre: 35 + n,
  couleurs: COULEURS_GAMMES[n]!,
}));

export async function ajouterTeeShirtsGammes(payload: Payload): Promise<void> {
  const categorie = (await payload.find({ collection: 'categories', where: { slug: { equals: 'articles' } }, limit: 1 })).docs[0];
  if (!categorie) return payload.logger.warn('Rayon « Articles officiels » introuvable : tee-shirts par gamme non ajoutés.');
  let ajoutes = 0;
  for (const t of TEE_SHIRTS_GAMMES) {
    if ((await payload.count({ collection: 'produits', where: { slug: { equals: t.slug } } })).totalDocs) continue;
    await payload.create({
      collection: 'produits',
      data: { nom: t.nom, slug: t.slug, type: 'physique', categorie: categorie.id, resume: t.resume, description: t.resume, actif: false, prixAValider: true, ordre: t.ordre } as never,
    });
    ajoutes++;
    payload.logger.info(`Article ajouté hors vente (prix à valider) : ${t.nom}.`);
  }
  if (ajoutes) await retirerTeeShirtUnique(payload);
}

/**
 * Mise en vente des gammes (Commanditaire, 23 novembre 2026) : 10 000 F CFA chacune, une variante
 * « Couleur — Taille » par couleur de la gamme et par taille de M à 4XL (S retirée le 26 novembre 2026). Seulement sur une gamme
 * encore « Prix à valider » et sans prix : une gamme modifiée dans l'admin n'est jamais touchée.
 * À la première mise en vente, le polo et la casquette sont retirés de la boutique (même décision).
 */
const PRIX_TEE_SHIRTS_GAMMES = 10_000;

export async function mettreEnVenteTeeShirtsGammes(payload: Payload): Promise<void> {
  let misEnVente = 0;
  for (const t of TEE_SHIRTS_GAMMES) {
    const doc = (await payload.find({ collection: 'produits', where: { slug: { equals: t.slug } }, limit: 1, depth: 0 })).docs[0];
    if (!doc || !doc.prixAValider || (doc.paliers?.length ?? 0) > 0) continue;
    let ordre = 0;
    for (const couleur of t.couleurs) {
      for (const taille of TAILLES_TEE_SHIRTS) {
        const sku = `tee-shirt-gamme-${t.n}-${couleur}-${taille}`.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-');
        ordre++;
        if ((await payload.count({ collection: 'variantes', where: { sku: { equals: sku } } })).totalDocs) continue;
        await payload.create({ collection: 'variantes', data: { produit: doc.id, libelle: `${couleur} — ${taille}`, sku, ordre } });
      }
    }
    await payload.update({ collection: 'produits', id: doc.id, data: { paliers: [{ prixXAF: PRIX_TEE_SHIRTS_GAMMES, du: '2026-11-23' }], prixAValider: false, actif: true } as never });
    misEnVente++;
    payload.logger.info(`Mis en vente : ${t.nom} (${PRIX_TEE_SHIRTS_GAMMES} F CFA, ${t.couleurs.length} couleurs × ${TAILLES_TEE_SHIRTS.length} tailles).`);
  }
  if (misEnVente) await retirerPoloEtCasquette(payload);
}

/**
 * Kit des pass Intégral, Or et Diamant (Commanditaire, 23 novembre 2026) : l'ancien tee-shirt
 * (tailles S à XXL) est remplacé par un tee-shirt au choix parmi les gammes 1 à 4. Article de kit
 * seul (jamais vendu à part) dont chaque variante est « Gamme N — Couleur — Taille » : chaque
 * titulaire choisit la gamme, la couleur et la taille à la commande. Remplacement fait une fois
 * (kit qui contient encore l'ancien tee-shirt) ; descriptions des pass ajustées au passage.
 * Les 4 gammes passent aussi « mises en avant » (accueil du site), une fois.
 */
const PASS_AVEC_TEE_SHIRT = ['pass-convention-integral', 'pass-or', 'pass-diamant'];
const TEXTES_KIT: [string, string][] = [
  ['Tee-shirt officiel 2026 inclus (taille au choix, à retirer)', 'Tee-shirt officiel 2026 inclus, au choix parmi les gammes 1 à 4 (gamme, couleur et taille au choix, à retirer)'],
  ['tee-shirt 2026,', 'tee-shirt 2026 au choix (gammes 1 à 4),'],
];

export async function kitTeeShirtAuChoix(payload: Payload): Promise<void> {
  const ancien = (await payload.find({ collection: 'produits', where: { slug: { equals: 'tee-shirt-officiel' } }, limit: 1, depth: 0 })).docs[0];
  if (!ancien) return;
  const categorie = (await payload.find({ collection: 'categories', where: { slug: { equals: 'articles' } }, limit: 1 })).docs[0];
  let auChoix = (await payload.find({ collection: 'produits', where: { slug: { equals: 'tee-shirt-officiel-au-choix' } }, limit: 1, depth: 0 })).docs[0];
  if (!auChoix) {
    auChoix = await payload.create({
      collection: 'produits',
      data: {
        nom: 'Tee-shirt officiel au choix',
        slug: 'tee-shirt-officiel-au-choix',
        type: 'physique',
        categorie: categorie?.id,
        resume: 'Tee-shirt officiel inclus dans le kit des pass, au choix parmi les gammes 1 à 4.',
        actif: false,
        prixAValider: true,
        ordre: 90,
      } as never,
    });
    let ordre = 0;
    for (const t of TEE_SHIRTS_GAMMES) {
      for (const couleur of t.couleurs) {
        for (const taille of TAILLES_TEE_SHIRTS) {
          ordre++;
          const sku = `kit-tee-shirt-gamme-${t.n}-${couleur}-${taille}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          await payload.create({ collection: 'variantes', data: { produit: auChoix.id, libelle: `Gamme ${t.n} — ${couleur} — ${taille}`, sku, ordre } });
        }
      }
    }
    payload.logger.info(`Article de kit créé : Tee-shirt officiel au choix (${ordre} variantes).`);
  }
  for (const slug of PASS_AVEC_TEE_SHIRT) {
    const pass = (await payload.find({ collection: 'produits', where: { slug: { equals: slug } }, limit: 1, depth: 0 })).docs[0];
    const kit = pass?.kit ?? [];
    const idDe = (p: unknown) => (typeof p === 'object' && p ? (p as { id: number }).id : Number(p));
    if (!pass || !kit.some((k) => idDe(k.produit) === ancien.id)) continue;
    let description = pass.description ?? '';
    for (const [avant, apres] of TEXTES_KIT) description = description.replace(avant, apres);
    await payload.update({
      collection: 'produits',
      id: pass.id,
      data: { kit: kit.map((k) => ({ produit: idDe(k.produit) === ancien.id ? auChoix.id : idDe(k.produit), quantite: k.quantite })), description } as never,
    });
    payload.logger.info(`${pass.nom} : tee-shirt du kit au choix parmi les gammes 1 à 4.`);
  }
  for (const t of TEE_SHIRTS_GAMMES) {
    const doc = (await payload.find({ collection: 'produits', where: { slug: { equals: t.slug } }, limit: 1, depth: 0 })).docs[0];
    if (!doc || doc.misEnAvant || doc.ordreMiseEnAvant === 6) continue;
    await payload.update({ collection: 'produits', id: doc.id, data: { misEnAvant: true, ordreMiseEnAvant: 6 } });
  }
}

/** Polo et casquette : hors vente et hors mise en avant (conservés en base pour les commandes passées). */
export async function retirerPoloEtCasquette(payload: Payload): Promise<void> {
  for (const slug of ['polo-officiel', 'casquette-officielle']) {
    const doc = (await payload.find({ collection: 'produits', where: { slug: { equals: slug } }, limit: 1, depth: 0 })).docs[0];
    if (!doc || (!doc.actif && !doc.misEnAvant)) continue;
    await payload.update({ collection: 'produits', id: doc.id, data: { actif: false, misEnAvant: false } });
    payload.logger.info(`Retiré de la boutique : ${doc.nom}.`);
  }
}

/** « Tee-shirt officiel » unique : hors vente et hors mise en avant ; ses tailles restent pour les kits. */
export async function retirerTeeShirtUnique(payload: Payload): Promise<void> {
  const ancien = (await payload.find({ collection: 'produits', where: { slug: { equals: 'tee-shirt-officiel' } }, limit: 1, depth: 0 })).docs[0];
  if (!ancien || (!ancien.actif && !ancien.misEnAvant)) return;
  await payload.update({ collection: 'produits', id: ancien.id, data: { actif: false, misEnAvant: false } });
  payload.logger.info('« Tee-shirt officiel » retiré de la vente (remplacé par les gammes 1 à 4) ; il reste dans le kit des pass.');
}

/**
 * Points relais du réseau pour la livraison des articles (liste et frais donnés par le
 * Commanditaire le 6 novembre 2026). Créés une seule fois, sur une liste encore vide : ensuite,
 * ajouts, modifications et retraits se font dans l'admin (Boutique · Logistique). Adresse, horaires
 * et délai restent à saisir par le CRN (« à confirmer » côté client tant qu'ils sont vides).
 */
const POINTS_RELAIS = [
  { nom: 'CRN — Église Centrale', ville: 'Libreville', fraisXAF: 0, ordre: 1 },
  { nom: 'CRN — Église de Plein Ciel', ville: 'Libreville (Plein Ciel)', fraisXAF: 2_000, ordre: 2 },
  { nom: 'CRN — Église d’Angondjé', ville: 'Akanda (Angondjé)', fraisXAF: 2_500, ordre: 3 },
  { nom: 'CRN — Église d’Owendo', ville: 'Owendo', fraisXAF: 2_500, ordre: 4 },
];

export async function installerPointsRelais(payload: Payload): Promise<void> {
  if ((await payload.count({ collection: 'points-livraison' })).totalDocs > 0) return;
  for (const p of POINTS_RELAIS) {
    await payload.create({ collection: 'points-livraison', data: { ...p, pays: 'Gabon', actif: true } });
    payload.logger.info(`Point relais ajouté : ${p.nom} (${p.fraisXAF} F CFA).`);
  }
}

/**
 * Nouveaux horaires du samedi 12 décembre (Commanditaire, 7 novembre 2026) : Femme 2 Fois — Live
 * 9h–12h (au lieu de 8h–11h), J'ai soif 14h–17h30 (au lieu de 13h–16h30). Appliqués au démarrage
 * sur une base déjà importée : programme, fiches Billetterie du site, produits et séances de la
 * boutique. Seules les anciennes valeurs exactes sont remplacées : une saisie ultérieure dans
 * l'admin n'est jamais écrasée.
 */
const HORAIRES_12_DECEMBRE = [
  { titre: 'Femme de Foi — Live', code: 'femme-de-foi-live', avant: ['08:00', '11:00', '8h–11h'], apres: ['09:00', '12:00', '9h–12h'] },
  { titre: 'J’ai soif', code: 'jai-soif', avant: ['13:00', '16:30', '13h–16h30'], apres: ['14:00', '17:30', '14h–17h30'] },
] as const;

const heureLibreville = (heure: string) => new Date(`2026-12-12T${heure}:00+01:00`).toISOString();

export async function appliquerHorairesDu12Decembre(payload: Payload): Promise<void> {
  let n = 0;
  // Programme du jour.
  // Repéré par sa date ou son libellé : la date peut être enregistrée avec ou sans décalage horaire.
  const jour = (await payload.find({ collection: 'program-days', limit: 50, depth: 0, pagination: false })).docs.find(
    (d) => String(d.date).startsWith('2026-12-12') || /12 décembre/.test(d.label),
  );
  if (jour) {
    let change = false;
    const sessions = (jour.sessions ?? []).map((s) => {
      const h = HORAIRES_12_DECEMBRE.find((x) => x.titre === s.titre && s.heureDebut === x.avant[0] && s.heureFin === x.avant[1]);
      if (!h) return s;
      change = true;
      return { ...s, heureDebut: h.apres[0], heureFin: h.apres[1] };
    });
    if (change) {
      await payload.update({ collection: 'program-days', id: jour.id, data: { sessions } });
      n++;
    }
  }
  for (const h of HORAIRES_12_DECEMBRE) {
    const remplacer = (t?: string | null) => (t && t.includes(h.avant[2]) ? t.replace(h.avant[2], h.apres[2]) : null);
    // Fiche Billetterie du site.
    for (const p of (await payload.find({ collection: 'products', where: { nom: { equals: h.titre } }, limit: 5, depth: 0 })).docs) {
      const description = remplacer(p.description);
      if (description) {
        await payload.update({ collection: 'products', id: p.id, data: { description } });
        n++;
      }
    }
    // Produit de la boutique (résumé et description).
    const produit = (await payload.find({ collection: 'produits', where: { slug: { equals: h.code } }, limit: 1, depth: 0 })).docs[0];
    if (produit) {
      const resume = remplacer(produit.resume);
      const description = remplacer(produit.description);
      if (resume || description) {
        await payload.update({ collection: 'produits', id: produit.id, data: { ...(resume ? { resume } : {}), ...(description ? { description } : {}) } });
        n++;
      }
    }
    // Séance (billets, contrôle d'accès, fiches de la boutique).
    const seance = (await payload.find({ collection: 'plateformes', where: { code: { equals: h.code } }, limit: 1, depth: 0 })).docs[0];
    if (seance && seance.debut === heureLibreville(h.avant[0]) && seance.fin === heureLibreville(h.avant[1])) {
      await payload.update({ collection: 'plateformes', id: seance.id, data: { debut: heureLibreville(h.apres[0]), fin: heureLibreville(h.apres[1]) } });
      n++;
    }
  }
  if (n) payload.logger.info(`Horaires du 12 décembre mis à jour (${n} fiche(s)) : Femme 2 Fois — Live 9h–12h, J’ai soif 14h–17h30.`);
}

/**
 * Taille S retirée des tee-shirts (Commanditaire, 26 novembre 2026) : variantes « S » des tee-shirts
 * officiels (gammes 1 à 4 et tee-shirt au choix du kit des pass) désactivées, jamais supprimées
 * (commandes passées intactes). Une seule fois, inscrite au journal des actions : une taille S
 * réactivée ensuite dans l'admin le reste.
 */
const RETRAIT_TAILLE_S = 'retrait de la taille S des tee-shirts';

export async function retirerTailleSTeeShirts(payload: Payload): Promise<void> {
  if ((await payload.count({ collection: 'journal-actions', where: { action: { equals: RETRAIT_TAILLE_S } } })).totalDocs) return;
  const produits = (await payload.find({ collection: 'produits', where: { slug: { like: 'tee-shirt-officiel' } }, limit: 50, depth: 0, pagination: false })).docs;
  let n = 0;
  for (const p of produits.filter((x) => x.slug?.startsWith('tee-shirt-officiel'))) {
    const variantes = (await payload.find({ collection: 'variantes', where: { produit: { equals: p.id }, actif: { equals: true } }, limit: 1000, depth: 0, pagination: false })).docs;
    for (const v of variantes.filter((x) => x.libelle === 'S' || x.libelle.endsWith(' — S'))) {
      await payload.update({ collection: 'variantes', id: v.id, data: { actif: false } });
      n++;
    }
  }
  await payload.create({ collection: 'journal-actions', data: { action: RETRAIT_TAILLE_S, collection: 'variantes', details: { desactivees: n } } });
  if (n) payload.logger.info(`Taille S retirée des tee-shirts : ${n} variante(s) désactivée(s).`);
}
