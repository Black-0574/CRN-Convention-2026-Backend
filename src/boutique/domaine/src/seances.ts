/**
 * Séance du moment au contrôle d'accès (Commanditaire, 30 novembre 2026) : un pass ouvre plusieurs
 * séances, et chaque scan consomme le droit de la séance choisie par l'agent. Pour éviter qu'un
 * agent resté sur la séance précédente ne consomme le mauvais droit, la page de scan propose la
 * séance qui correspond à l'heure.
 *
 * Fenêtre d'une séance : de 60 minutes avant son début (accueil) à 30 minutes après sa fin
 * (retardataires). Sans heure de fin, la séance est réputée durer 3 heures.
 * Priorité : séances en cours, sinon celles qui commencent bientôt (la plus proche d'abord),
 * sinon celles qui viennent de finir (la plus récente d'abord). Entre deux classes qui se suivent,
 * la suivante l'emporte donc sur celle qui vient de finir.
 */
export const ACCUEIL_AVANT_MS = 60 * 60 * 1000;
export const RETARD_APRES_MS = 30 * 60 * 1000;
export const DUREE_PAR_DEFAUT_MS = 3 * 60 * 60 * 1000;

export interface SeanceHoraire {
  debut: string | null;
  fin?: string | null;
}

export type EtatSeance = 'en_cours' | 'bientot' | 'vient_de_finir' | 'plus_tard' | 'passee' | 'sans_horaire';

function bornes(s: SeanceHoraire): { debut: number; fin: number } | null {
  const debut = s.debut ? Date.parse(s.debut) : NaN;
  if (Number.isNaN(debut)) return null;
  const fin = s.fin ? Date.parse(s.fin) : NaN;
  return { debut, fin: Number.isNaN(fin) || fin < debut ? debut + DUREE_PAR_DEFAUT_MS : fin };
}

export function etatSeance(s: SeanceHoraire, maintenant: Date): EtatSeance {
  const b = bornes(s);
  if (!b) return 'sans_horaire';
  const t = maintenant.getTime();
  if (t < b.debut - ACCUEIL_AVANT_MS) return 'plus_tard';
  if (t < b.debut) return 'bientot';
  if (t <= b.fin) return 'en_cours';
  if (t <= b.fin + RETARD_APRES_MS) return 'vient_de_finir';
  return 'passee';
}

/**
 * Séances du moment, de la plus probable à la moins probable ; vide en dehors de toute fenêtre.
 * Toutes du même état : plusieurs séances en cours au même moment (sites différents) sont
 * toutes « du moment », et la page garde celle de l'agent si elle en fait partie.
 */
export function seancesDuMoment<T extends SeanceHoraire>(liste: T[], maintenant: Date): T[] {
  const avec = liste.map((s) => ({ s, etat: etatSeance(s, maintenant), b: bornes(s) }));
  const tri = (etat: EtatSeance, ordre: (a: { debut: number; fin: number }, b: { debut: number; fin: number }) => number) =>
    avec.filter((x) => x.etat === etat).sort((x, y) => ordre(x.b!, y.b!)).map((x) => x.s);
  const enCours = tri('en_cours', (a, b) => b.debut - a.debut);
  if (enCours.length) return enCours;
  const bientot = tri('bientot', (a, b) => a.debut - b.debut);
  if (bientot.length) return bientot;
  return tri('vient_de_finir', (a, b) => b.fin - a.fin);
}
