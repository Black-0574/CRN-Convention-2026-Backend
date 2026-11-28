import { existsSync } from 'node:fs';
import type { CollectionSlug, Payload } from 'payload';

import { lignes, sql } from './lib/db';

/**
 * Mise en production de la boutique (24 novembre 2026, demande du Commanditaire) : purge, une seule
 * fois, des données de vente accumulées pendant les tests, puis remise à zéro des compteurs
 * « vendus » et « réservés » des variantes et des quotas. Le catalogue, le contenu du site, les
 * comptes de l'équipe et le journal des actions ne sont pas touchés.
 *
 * Garde-fous :
 * - une seule fois : la purge est inscrite au journal des actions, qui ne se modifie pas depuis l'admin ;
 * - sauvegarde complète de la base (`VACUUM INTO`) à côté du fichier de la base avant toute
 *   suppression ; sans sauvegarde, rien n'est supprimé ;
 * - rien n'est supprimé si une commande a été créée après AVANT (vente réelle après la mise en ligne).
 */
const ACTION = 'purge des ventes de test (mise en production)';
const AVANT = '2026-11-24T18:00:00.000Z';
const SAUVEGARDE = 'avant-purge-ventes-2026-11-24';

/** Données de vente, des dépendantes aux commandes. */
const COLLECTIONS: CollectionSlug[] = [
  'scans',
  'retraits',
  'droits-acces',
  'consentements',
  'reservations',
  'titulaires',
  'evenements-webhook',
  'commandes',
];

/** Fichier de sauvegarde à côté de la base (`file:/…/crn-convention.db` → `/…/crn-convention-avant-purge-….db`). */
function cheminSauvegarde(nom = SAUVEGARDE): string {
  const base = (process.env.DATABASE_URI || 'file:./crn-convention.db').replace(/^file:/, '');
  return base.replace(/(\.db)?$/, `-${nom}.db`);
}

export async function purgerVentesDeTest(payload: Payload): Promise<void> {
  const deja = await payload.count({ collection: 'journal-actions', where: { action: { equals: ACTION } } });
  if (deja.totalDocs > 0) return;

  const recentes = await payload.count({ collection: 'commandes', where: { createdAt: { greater_than_equal: AVANT } } });
  if (recentes.totalDocs > 0) {
    payload.logger.error(`Purge des ventes annulée : ${recentes.totalDocs} commande(s) créée(s) après le ${AVANT}.`);
    return;
  }

  const sauvegarde = cheminSauvegarde();
  if (!existsSync(sauvegarde)) await lignes(payload, sql`VACUUM INTO ${sauvegarde}`);
  if (!existsSync(sauvegarde)) {
    payload.logger.error(`Purge des ventes annulée : sauvegarde ${sauvegarde} introuvable.`);
    return;
  }

  const supprimes: Record<string, number> = {};
  for (const collection of COLLECTIONS) {
    const { docs, errors } = await payload.delete({ collection, where: { id: { exists: true } } });
    if (errors.length) throw new Error(`${collection} : ${errors.map((e) => e.message).join(' ; ')}`);
    supprimes[collection] = docs.length;
  }
  await lignes(payload, sql`UPDATE variantes SET stock_vendu = 0, stock_reserve = 0`);
  await lignes(payload, sql`UPDATE quotas SET vendus = 0, reserves = 0`);

  await payload.create({
    collection: 'journal-actions',
    data: { action: ACTION, collection: 'commandes', details: { supprimes, compteursRemisAZero: true, sauvegarde } },
  });
  payload.logger.info(`Ventes de test purgées : ${JSON.stringify(supprimes)} ; sauvegarde ${sauvegarde}.`);
}

/**
 * Commandes de test (28 novembre 2026, demande du Commanditaire) : suppression, une seule fois, de
 * CRN-7GN6AT5 (désignée par le Commanditaire) et des
 * commandes qui ne contiennent que des produits « réservés aux tests » (TEST — 200 F CFA), avec
 * leurs titulaires et billets, droits d'accès, scans, retraits, réservations, consentements et
 * événements de paiement. Les compteurs des variantes et des quotas sont diminués de ce que ces
 * commandes y avaient inscrit (réservations actives → « réservés », converties → « vendus »).
 * Une commande qui mêle un produit de test et un vrai produit est conservée. Les produits de test
 * restent en vente pour les essais.
 *
 * Garde-fous : une seule fois (journal des actions) ; sauvegarde complète préalable, sans laquelle
 * rien n'est supprimé.
 */
const ACTION_TEST = 'suppression des commandes de test (produits à 200 F CFA)';
const SAUVEGARDE_TEST = 'avant-suppression-commandes-test-2026-11-28';
/** Commandes de test désignées par le Commanditaire (même jour), supprimées quel que soit leur contenu. */
const NUMEROS_DE_TEST = ['CRN-7GN6AT5'];

export async function supprimerCommandesDeTest(payload: Payload): Promise<void> {
  const deja = await payload.count({ collection: 'journal-actions', where: { action: { equals: ACTION_TEST } } });
  if (deja.totalDocs > 0) return;

  const designees = await payload.find({ collection: 'commandes', where: { numero: { in: NUMEROS_DE_TEST } }, depth: 0, pagination: false });
  const produitsTest = await payload.find({ collection: 'produits', where: { reserveTests: { equals: true } }, depth: 0, pagination: false });
  const idsTest = new Set(produitsTest.docs.map((p) => p.id));

  const candidates = await payload.find({
    collection: 'commandes',
    where: { 'lignes.produit': { in: [...idsTest] } },
    depth: 0,
    pagination: false,
  });
  const idDe = (v: unknown) => (typeof v === 'object' && v !== null ? (v as { id: number }).id : (v as number));
  const aSupprimer = candidates.docs.filter((c) => (c.lignes ?? []).length > 0 && (c.lignes ?? []).every((l) => idsTest.has(idDe(l.produit))));
  const melangees = candidates.docs.filter((c) => !aSupprimer.includes(c) && !NUMEROS_DE_TEST.includes(c.numero)).map((c) => c.numero);
  for (const d of designees.docs) if (!aSupprimer.some((c) => c.id === d.id)) aSupprimer.push(d);

  const sauvegarde = cheminSauvegarde(SAUVEGARDE_TEST);
  if (aSupprimer.length > 0) {
    if (!existsSync(sauvegarde)) await lignes(payload, sql`VACUUM INTO ${sauvegarde}`);
    if (!existsSync(sauvegarde)) {
      payload.logger.error(`Suppression des commandes de test annulée : sauvegarde ${sauvegarde} introuvable.`);
      return;
    }
  }

  const supprimes: Record<string, number> = { commandes: 0, titulaires: 0, 'droits-acces': 0, scans: 0, retraits: 0, reservations: 0, consentements: 0, 'evenements-webhook': 0 };
  const supprimer = async (collection: CollectionSlug, where: Parameters<Payload['delete']>[0]['where']) => {
    const { docs, errors } = await payload.delete({ collection, where });
    if (errors.length) throw new Error(`${collection} : ${errors.map((e) => e.message).join(' ; ')}`);
    supprimes[collection] += docs.length;
  };

  for (const c of aSupprimer) {
    // Compteurs : on retire ce que la commande y avait inscrit.
    const reservations = await lignes<{ cible: string; cible_id: string; quantite: string; statut: string }>(
      payload,
      sql`SELECT cible, cible_id, quantite, statut FROM reservations WHERE commande_id = ${c.id}`,
    );
    for (const r of reservations) {
      const n = Number(r.quantite);
      const id = Number(r.cible_id);
      if (r.statut === 'active') {
        if (r.cible === 'variante') await lignes(payload, sql`UPDATE variantes SET stock_reserve = MAX(COALESCE(stock_reserve, 0) - ${n}, 0) WHERE id = ${id}`);
        else await lignes(payload, sql`UPDATE quotas SET reserves = MAX(COALESCE(reserves, 0) - ${n}, 0) WHERE id = ${id}`);
      } else if (r.statut === 'convertie') {
        if (r.cible === 'variante') await lignes(payload, sql`UPDATE variantes SET stock_vendu = MAX(COALESCE(stock_vendu, 0) - ${n}, 0) WHERE id = ${id}`);
        else await lignes(payload, sql`UPDATE quotas SET vendus = MAX(COALESCE(vendus, 0) - ${n}, 0) WHERE id = ${id}`);
      }
    }
    const titulaires = await payload.find({ collection: 'titulaires', where: { commande: { equals: c.id } }, depth: 0, pagination: false });
    const idsTitulaires = titulaires.docs.map((t) => t.id);
    if (idsTitulaires.length > 0) {
      await supprimer('scans', { titulaire: { in: idsTitulaires } });
      await supprimer('droits-acces', { titulaire: { in: idsTitulaires } });
    }
    await supprimer('retraits', { commande: { equals: c.id } });
    await supprimer('reservations', { commande: { equals: c.id } });
    await supprimer('consentements', { commande: { equals: c.id } });
    await supprimer('evenements-webhook', { referenceCommande: { equals: c.numero } });
    await supprimer('titulaires', { commande: { equals: c.id } });
    await supprimer('commandes', { id: { equals: c.id } });
  }

  const numeros = aSupprimer.map((c) => c.numero);
  await payload.create({
    collection: 'journal-actions',
    data: { action: ACTION_TEST, collection: 'commandes', details: { numeros, supprimes, conservees: melangees, sauvegarde: aSupprimer.length ? sauvegarde : null } },
  });
  payload.logger.info(`Commandes de test supprimées (${numeros.join(', ') || 'aucune'}) : ${JSON.stringify(supprimes)}.`);
  if (melangees.length) payload.logger.warn(`Commandes conservées (produit de test et vrai produit) : ${melangees.join(', ')}.`);
}
