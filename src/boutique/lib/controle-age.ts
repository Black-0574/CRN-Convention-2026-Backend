/**
 * Contrôle d'âge des pass réservés à une tranche d'âge (Pass Génération, Pass Génération Plus ;
 * Commanditaire, 28 novembre 2026). La date de naissance déclarée à l'achat ne suffit pas : l'âge
 * se vérifie à l'entrée, pièce d'identité en main. Le billet porte la tranche et la date déclarée ;
 * au premier scan, l'agent confirme l'âge avant que l'entrée ne soit acceptée, ou la refuse (le
 * droit n'est pas consommé, la personne est orientée vers la boutique). Aucune copie de pièce
 * d'identité n'est demandée ni conservée.
 */
import type { Payload } from 'payload';

import type { Produit } from '../../payload-types';

export interface Tranche {
  min: number | null;
  max: number | null;
}

export function trancheAge(p: Pick<Produit, 'ageMin' | 'ageMax'> | null | undefined): Tranche | null {
  if (!p || (!p.ageMin && !p.ageMax)) return null;
  return { min: p.ageMin ?? null, max: p.ageMax ?? null };
}

/** « 18 – 28 ans », « 18 ans et plus », « jusqu'à 28 ans ». */
export function libelleTranche(t: Tranche): string {
  if (t.min && t.max) return `${t.min} – ${t.max} ans`;
  if (t.min) return `${t.min} ans et plus`;
  return `jusqu’à ${t.max} ans`;
}

const jourFr = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** « 12 mars 2001 » à partir de « 2001-03-12 » ; null si la date est absente ou illisible. */
export function dateNaissanceFr(date: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  return m ? jourFr.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))) : null;
}

/** Ligne du billet PDF : « Pass 18 – 28 ans · né(e) le 12 mars 2001 · âge vérifié à l'entrée ». */
export function mentionBillet(t: Tranche, dateNaissance: string | null | undefined): string {
  const nele = dateNaissanceFr(dateNaissance);
  return `Pass ${libelleTranche(t)}${nele ? ` · né(e) le ${nele}` : ''} · âge vérifié à l’entrée`;
}

const ANCIENNE_MENTION = '(contrôle déclaratif)';
const NOUVELLE_MENTION = '(pièce d’identité vérifiée à l’entrée)';

/**
 * Descriptions des pass à tranche d'âge (28 novembre 2026) : « contrôle déclaratif » devient
 * « pièce d'identité vérifiée à l'entrée ». Seules les descriptions qui portent encore l'ancienne
 * mention sont touchées : une description réécrite depuis l'admin reste telle quelle.
 */
export async function mentionControleAgeProduits(payload: Payload): Promise<void> {
  const { docs } = await payload.find({ collection: 'produits', where: { description: { contains: ANCIENNE_MENTION } }, depth: 0, pagination: false });
  for (const p of docs) {
    if (!trancheAge(p) || typeof p.description !== 'string') continue;
    await payload.update({ collection: 'produits', id: p.id, data: { description: p.description.replace(ANCIENNE_MENTION, NOUVELLE_MENTION) } });
    payload.logger.info(`${p.nom} : mention du contrôle d’âge à l’entrée.`);
  }
}
