/**
 * API de la boutique (préfixe /api). Public : catalogue, « mis en avant » (site de la Convention),
 * commande, paiement, suivi, téléchargement de billet signé. Réservé : scan (COM Boutique),
 * tableau de bord, exports (comptabilité), réconciliation (administrateur). En développement
 * seulement : simulation de l'agrégateur de paiement (Mobile Money multi-pays et carte) et lecture
 * des e-mails capturés.
 */
import { ErreurSasPay, SasPay, traiterWebhook, type BacASable, type MoyenPaiement } from './domaine/src/index.ts';
import type { Endpoint, PayloadRequest } from 'payload';

import { roleDe, type Role } from './lib/acces';
import { lienBillet, lienValide, lireBillet } from './lib/billets';
import { regenererBillet } from './lib/emission';
import { catalogue, DEMO, estVisible, vueProduit } from './lib/catalogue';
import { optionsLivraison, texteLivraison } from './lib/livraison';
import { chercherEnCaisse, choisirEspeces, encaisserEspeces, envoiBillets, estEnEspeces, journeeDuCaissier, reglagesEspeces, validerCodeMarchand } from './lib/especes';
import { choisirCodeMarchand, DELAI_PAIEMENT_HEURES, estEnCodeMarchand, lirePreuve, OPERATEURS, procedure, recevoirPreuve } from './lib/code-marchand';
import { courrielsDe, lireCourriel } from './lib/messagerie';
import { enregistrerPrevente, optionsPreventes, type SaisiePrevente } from './lib/preventes';
import { bacASableActif, depot, prestataire } from './lib/paiement';
import { scanner } from './lib/scan';
import { csv, tableau } from './lib/tableau';
import { reconcilier, reconcilierEnArrierePlan, relireCommande } from './lib/taches';
import { urlBackOffice, urlSuivi } from './lib/urls';
import { creerCommande, ErreurVente, type EntreeCommande } from './lib/ventes';
import { csvRapport, nomExport, rapportEncaissements } from './lib/rapports';

const DEV = process.env.NODE_ENV !== 'production';

/** Libellés des moyens de paiement dans l'export comptable. */
const MOYENS_EXPORT: Record<string, string> = {
  mobile_money: 'Mobile Money en ligne (SasPay)',
  carte: 'Carte bancaire (SasPay)',
  especes: 'Espèces (COM Boutique)',
  code_marchand: 'Mobile Money par code marchand',
  prevente: 'Prévente (payée avant l’ouverture)',
};

const json = (donnees: unknown, status = 200) => Response.json(donnees, { status, headers: { 'Cache-Control': 'no-store' } });
const erreur = (message: string, status = 400) => json({ erreur: message }, status);

const param = (req: PayloadRequest, nom: string) => String((req.routeParams as Record<string, unknown> | undefined)?.[nom] ?? '');
const query = (req: PayloadRequest, nom: string) => req.searchParams?.get(nom) ?? null;

async function corpsJson<T>(req: PayloadRequest): Promise<T | null> {
  try {
    return ((await req.json?.()) ?? null) as T | null;
  } catch {
    return null;
  }
}

const autorise = (req: PayloadRequest, ...roles: Role[]) => {
  const r = roleDe(req);
  return r === 'admin' || (r !== undefined && roles.includes(r));
};

async function commandeSuivie(req: PayloadRequest) {
  const { docs } = await req.payload.find({ collection: 'commandes', where: { numero: { equals: param(req, 'numero') } }, limit: 1, depth: 1 });
  const c = docs[0];
  return c && c.jetonSuivi === query(req, 't') ? c : null;
}

/** Commande d'après la référence de paiement externe (page de paiement simulée, local uniquement). */
async function commandeParReference(req: PayloadRequest, referenceExterne: string) {
  if (!referenceExterne) return null;
  const { docs } = await req.payload.find({ collection: 'commandes', where: { 'paiement.referenceExterne': { equals: referenceExterne } }, limit: 1, depth: 0 });
  return docs[0] ?? null;
}

export const endpoints: Endpoint[] = [
  // ——— Site de la Convention (LOT A, A2) ———
  {
    path: '/mis-en-avant',
    method: 'get',
    handler: async (req) => {
      const vues = (await catalogue(req.payload)).filter((v) => v.misEnAvant && v.prixXAF !== null);
      vues.sort((a, b) => a.ordreMiseEnAvant - b.ordreMiseEnAvant);
      return Response.json(
        vues.slice(0, 8).map((v) => ({
          slug: v.slug,
          nom: v.nom,
          image: v.photos[0]?.carte ?? null,
          prixXAF: v.prixXAF,
          badge: v.badge,
          ordre: v.ordreMiseEnAvant,
          ...(v.paliers.length > 1 ? { paliers: v.paliers } : {}),
        })),
        { headers: { 'Cache-Control': 'public, max-age=60' } },
      );
    },
  },

  // ——— Vitrine ———
  {
    path: '/boutique/catalogue',
    method: 'get',
    handler: async (req) => json({ demo: DEMO, produits: await catalogue(req.payload) }),
  },
  {
    path: '/boutique/produits/:slug',
    method: 'get',
    handler: async (req) => {
      const { docs } = await req.payload.find({ collection: 'produits', where: { slug: { equals: param(req, 'slug') } }, limit: 1, depth: 1 });
      const p = docs[0];
      if (!p || !estVisible(p)) return erreur('Produit introuvable.', 404);
      return json({ demo: DEMO, produit: await vueProduit(req.payload, p) });
    },
  },
  {
    path: '/boutique/reglages',
    method: 'get',
    handler: async (req) => {
      const r = await req.payload.findGlobal({ slug: 'reglages-boutique' });
      return json({
        ventesOuvertes: r.ventesOuvertes,
        consentement: r.consentement,
        legal: { cgvVersion: r.legal?.cgvVersion || null, cgv: r.legal?.cgv || null },
        especes: await reglagesEspeces(req.payload),
        // Mobile Money par code marchand (28 novembre 2026) : opérateurs proposés au client.
        codeMarchand: { actif: true, delaiHeures: DELAI_PAIEMENT_HEURES, operateurs: Object.entries(OPERATEURS).map(([id, o]) => ({ id, nom: o.nom })) },
        demo: DEMO,
      });
    },
  },

  // Modes de livraison des articles proposés au client (lus en direct au moment de la commande).
  {
    path: '/boutique/livraison',
    method: 'get',
    handler: async (req) => json(await optionsLivraison(req.payload)),
  },

  // ——— Commande et paiement ———
  {
    path: '/boutique/commandes',
    method: 'post',
    handler: async (req) => {
      const entree = await corpsJson<EntreeCommande>(req);
      if (!entree) return erreur('Requête invalide.');
      try {
        const c = await creerCommande(req.payload, entree);
        return json({ numero: c.numero, jetonSuivi: c.jetonSuivi, totalXAF: c.totalXAF, reservationExpireA: c.reservationExpireA }, 201);
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue, veuillez réessayer.', 500);
      }
    },
  },
  {
    path: '/boutique/commandes/:numero',
    method: 'get',
    handler: async (req) => {
      let c = await commandeSuivie(req);
      if (!c) return erreur('Commande introuvable.', 404);
      if (c.statut === 'en_attente') {
        // Paiement en cours : relecture chez le prestataire à chaque passage de la page de suivi,
        // bornée à 8 s pour que la page reste réactive (la relecture se poursuit sinon en fond).
        const relecture = relireCommande(req.payload, c).catch((e) => req.payload.logger.error(`Relecture de ${c!.numero} : ${(e as Error).message}`));
        await Promise.race([relecture, new Promise((r) => setTimeout(r, 8_000))]);
        c = (await commandeSuivie(req)) ?? c;
      }
      const titulaires = c.statut === 'payee' ? (await req.payload.find({ collection: 'titulaires', where: { commande: { equals: c.id } }, limit: 200, depth: 0, sort: 'numeroBillet' })).docs : [];
      const reglages = await req.payload.findGlobal({ slug: 'reglages-boutique' });
      const especes = estEnEspeces(c) ? await reglagesEspeces(req.payload) : null;
      return json({
        numero: c.numero,
        statut: c.statut,
        totalXAF: c.totalXAF,
        reservationExpireA: c.reservationExpireA,
        prenom: c.prenom,
        lignes: (c.lignes ?? []).map((l) => ({
          libelle: l.libelle,
          quantite: l.quantite,
          prixUnitaireXAF: l.prixUnitaireXAF,
          inclus: Boolean(l.kitDe),
          aLivrer: Boolean(l.kitDe) || (typeof l.produit === 'object' && l.produit.type === 'physique'),
        })),
        paiement: { moyen: c.paiement?.moyen ?? null, detail: c.paiement?.detail ?? null, enCours: Boolean(c.paiement?.referenceExterne) },
        // Paiement en espèces : caisse, horaires et échéance à rappeler au client.
        especes: especes && { lieu: especes.lieu, horaires: especes.horaires, echeance: c.reservationExpireA ?? null },
        // Code marchand : procédure USSD, échéance et preuve déjà envoyée ou non.
        codeMarchand: estEnCodeMarchand(c)
          ? { ...procedure(c), echeance: c.reservationExpireA ?? null, preuveRecue: Boolean(c.codeMarchand?.preuve), idTransaction: c.codeMarchand?.idTransaction ?? null }
          : null,
        // Paiement en ligne en attente : le code marchand est proposé en alternative.
        alternativeCodeMarchand: c.statut === 'en_attente' && !estEnEspeces(c) && !estEnCodeMarchand(c)
          ? Object.entries(OPERATEURS).map(([id, o]) => ({ id, nom: o.nom }))
          : null,
        canalBillets: c.canalBillets ?? 'email',
        // Commande payée : envoi des billets sur WhatsApp, d'un toucher (message déjà rédigé).
        whatsapp: c.statut === 'payee' && titulaires.length ? (await envoiBillets(req.payload, c)).whatsapp.lien : null,
        billets: titulaires.map((t) => ({ numero: t.numeroBillet, titulaire: `${t.prenom} ${t.nom}`, lien: lienBillet(urlBackOffice(), t.numeroBillet) })),
        livraison: c.livraison?.mode
          ? { mode: c.livraison.mode, destination: c.livraison.destination ?? null, fraisXAF: c.livraison.fraisXAF ?? 0, texte: texteLivraison(c.livraison, reglages.livraison?.horairesRetrait) }
          : null,
        ...(DEV ? { courrielsLocaux: await courrielsDe(c.numero) } : {}),
      });
    },
  },
  {
    path: '/boutique/commandes/:numero/paiement',
    method: 'post',
    handler: async (req) => {
      const c = await commandeSuivie(req);
      if (!c) return erreur('Commande introuvable.', 404);
      if (c.statut !== 'en_attente') return erreur('Cette commande n’est plus en attente de paiement.', 409);
      if (estEnEspeces(c)) return erreur('Cette commande est à régler en espèces à la caisse de la COM Boutique.', 409);
      if (estEnCodeMarchand(c)) return erreur('Cette commande est à régler par code marchand : suivez la procédure affichée sur le suivi de votre commande.', 409);
      if (c.reservationExpireA && new Date(c.reservationExpireA) < new Date()) return erreur('Le délai de réservation est dépassé : recommencez votre commande.', 409);
      // L'agrégateur exige un e-mail (customer_email, spécification SasPay) : un client qui reçoit
      // ses billets par WhatsApp seulement le donne à cette étape.
      if (!c.email) {
        const email = String((await corpsJson<{ email?: string }>(req))?.email ?? '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erreur('Indiquez une adresse e-mail : notre partenaire de paiement l’exige pour un paiement Mobile Money.', 400);
        c.email = email;
        await req.payload.update({ collection: 'commandes', id: c.id, data: { email } });
      }
      // Le client choisit son moyen (Mobile Money de son pays ou carte bancaire) sur la page
      // sécurisée de l'agrégateur, qui le renvoie ensuite vers le suivi de sa commande.
      let p;
      let session;
      try {
        p = prestataire();
        session = await p.creerPaiement({
          referenceCommande: c.numero,
          montantXAF: c.totalXAF,
          telephone: c.telephone,
          email: c.email,
          nom: `${c.prenom} ${c.nom}`,
          description: `Commande ${c.numero} — Boutique de la Convention CRN 2026`,
          urlRetour: urlSuivi(c.numero, c.jetonSuivi),
          ...(c.reservationExpireA ? { expireA: new Date(c.reservationExpireA).toISOString() } : {}),
        });
      } catch (e) {
        // Détail (clé refusée, réseau…) dans le journal du back-office, jamais montré au client.
        const code = e instanceof ErreurSasPay && e.codeSasPay ? ` (${e.codeSasPay})` : '';
        req.payload.logger.error(`Paiement ${c.numero} : ${(e as Error).message}${code}`);
        return erreur('Le paiement est momentanément indisponible : réessayez dans un instant.', 502);
      }
      const { referenceExterne, redirection } = session;
      if (!redirection) return erreur('Le prestataire de paiement n’a pas répondu : réessayez dans un instant.', 502);
      await req.payload.update({ collection: 'commandes', id: c.id, data: { paiement: { prestataire: p.nom, referenceExterne } } });
      return json({ referenceExterne, redirection, simulation: p.nom === 'bac-a-sable' });
    },
  },
  // Mobile Money par code marchand (28 novembre 2026) : choix de l'opérateur, réservation de 48 h.
  {
    path: '/boutique/commandes/:numero/code-marchand',
    method: 'post',
    handler: async (req) => {
      const c = await commandeSuivie(req);
      if (!c) return erreur('Commande introuvable.', 404);
      try {
        const maj = await choisirCodeMarchand(req.payload, c, (await corpsJson<{ operateur?: string }>(req))?.operateur);
        return json({ numero: maj.numero, echeance: maj.reservationExpireA, procedure: procedure(maj) });
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue, veuillez réessayer.', 500);
      }
    },
  },
  // Preuve de paiement (capture du SMS et identifiant de transaction), envoyée depuis le suivi.
  {
    path: '/boutique/commandes/:numero/preuve',
    method: 'post',
    handler: async (req) => {
      const c = await commandeSuivie(req);
      if (!c) return erreur('Commande introuvable.', 404);
      let formulaire: FormData;
      try {
        formulaire = await (req as unknown as Request).formData();
      } catch {
        return erreur('Envoi illisible : réessayez avec une image.', 400);
      }
      const fichier = formulaire.get('capture');
      try {
        const maj = await recevoirPreuve(req.payload, c, fichier instanceof Blob ? fichier : null, formulaire.get('idTransaction'));
        return json({ numero: maj.numero, preuveRecue: true, echeance: maj.reservationExpireA });
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue : la preuve n’est pas enregistrée, réessayez.', 500);
      }
    },
  },
  // Paiement en espèces à la caisse de la COM Boutique : réservation prolongée jusqu'à l'échéance.
  {
    path: '/boutique/commandes/:numero/especes',
    method: 'post',
    handler: async (req) => {
      const c = await commandeSuivie(req);
      if (!c) return erreur('Commande introuvable.', 404);
      try {
        const maj = await choisirEspeces(req.payload, c);
        return json({ numero: maj.numero, echeance: maj.reservationExpireA });
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue, veuillez réessayer.', 500);
      }
    },
  },
  {
    path: '/boutique/paiements/:prestataire/webhook',
    method: 'post',
    handler: async (req) => {
      const nom = param(req, 'prestataire');
      let p;
      try {
        p = prestataire(nom);
      } catch {
        return erreur('Prestataire inconnu.', 404);
      }
      const corps = (await req.text?.()) ?? '';
      const entetes = Object.fromEntries(req.headers.entries());
      // SasPay : notification signée sans référence de commande → relecture par l'API du statut
      // des commandes SasPay en attente (mêmes règles de transition, idempotent), en arrière-plan
      // pour répondre aussitôt (SasPay coupe à 15 s).
      if (p instanceof SasPay) {
        const notif = p.lireNotification(corps, entetes);
        if (!notif) return json({ resultat: 'signature_invalide' }, 401);
        reconcilierEnArrierePlan(req.payload, 'saspay');
        return json({ resultat: 'notification', evenement: notif.evenement });
      }
      const r = await traiterWebhook(p, depot(req.payload, nom), corps, entetes);
      return json({ resultat: r.resultat }, r.code);
    },
  },

  // ——— Billets ———
  {
    path: '/boutique/billets/:numero',
    method: 'get',
    handler: async (req) => {
      const numero = param(req, 'numero');
      if (!lienValide(numero, query(req, 'exp'), query(req, 'sig'))) return erreur('Lien de billet invalide ou expiré.', 403);
      const { docs } = await req.payload.find({ collection: 'titulaires', where: { numeroBillet: { equals: numero } }, limit: 1, depth: 0 });
      const t = docs[0];
      if (!t?.fichierBillet) return erreur('Billet introuvable.', 404);
      // PDF perdu (déploiement) : régénéré, l'ancien QR code reste accepté.
      const pdf = await lireBillet(t.fichierBillet).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return regenererBillet(req.payload, t.id);
        throw e;
      });
      return new Response(new Uint8Array(pdf), {
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="billet-${numero}.pdf"`, 'Cache-Control': 'private, no-store' },
      });
    },
  },

  // ——— Contrôle d'accès (COM Boutique) ———
  {
    path: '/boutique/scan/plateformes',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      const { docs } = await req.payload.find({ collection: 'plateformes', limit: 500, depth: 0, sort: 'debut', pagination: false });
      return json(docs.map((p) => ({ code: p.code, nom: p.nom, lieu: p.lieu ?? null, debut: p.debut ?? null, fin: p.fin ?? null })));
    },
  },
  {
    path: '/boutique/scan',
    method: 'post',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      const corps = await corpsJson<{ jeton?: string; plateforme?: string; poste?: string; age?: string }>(req);
      if (!corps?.jeton || !corps.plateforme || !corps.poste) return erreur('Jeton, plateforme et poste requis.');
      // Décision de l'agent sur un pass à tranche d'âge (28 novembre 2026).
      const age = corps.age === 'verifie' || corps.age === 'non_conforme' ? corps.age : undefined;
      try {
        return json(await scanner(req.payload, { jeton: corps.jeton, plateformeCode: corps.plateforme, poste: corps.poste, agentId: Number(req.user!.id), agentNom: [(req.user as { prenom?: string | null }).prenom, (req.user as { nom?: string | null }).nom].filter(Boolean).join(' ') || req.user!.email, ...(age ? { age } : {}) }));
      } catch (e) {
        return erreur((e as Error).message);
      }
    },
  },

  // ——— Caisse de la COM Boutique (paiements en espèces) ———
  {
    path: '/boutique/caisse/commandes',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      return json({
        commandes: await chercherEnCaisse(req.payload, query(req, 'q') ?? ''),
        journee: await journeeDuCaissier(req.payload, Number(req.user!.id)),
      });
    },
  },
  {
    // Billets d'une commande en espèces payée et message WhatsApp (fiche Commande, caisse).
    path: '/boutique/caisse/commandes/:numero/billets',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      const { docs } = await req.payload.find({ collection: 'commandes', where: { numero: { equals: param(req, 'numero') } }, limit: 1, depth: 0 });
      const c = docs[0];
      if (!c) return erreur('Commande introuvable.', 404);
      if (c.statut !== 'payee') return json({ statut: c.statut, billets: [], message: null, whatsapp: null });
      return json({ statut: c.statut, canalBillets: c.canalBillets ?? 'email', email: c.email || null, ...(await envoiBillets(req.payload, c)) });
    },
  },
  {
    path: '/boutique/caisse/commandes/:numero/encaisser',
    method: 'post',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      const corps = await corpsJson<{ montantXAF?: number }>(req);
      try {
        const u = req.user as unknown as { id: number; prenom?: string | null; nom?: string | null; email: string };
        const nom = [u.prenom, u.nom].filter(Boolean).join(' ') || u.email;
        return json(await encaisserEspeces(req.payload, param(req, 'numero'), Number(corps?.montantXAF), { id: Number(u.id), nom }));
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue : l’encaissement n’est pas enregistré, réessayez.', 500);
      }
    },
  },

  // ——— Préventes : pass et tickets payés avant l'ouverture (26 novembre 2026) ———
  {
    path: '/boutique/preventes/options',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à l’administrateur, à la COM Boutique et au responsable des opérations.', 401);
      return json(await optionsPreventes(req.payload));
    },
  },
  {
    path: '/boutique/preventes',
    method: 'post',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à l’administrateur, à la COM Boutique et au responsable des opérations.', 401);
      const corps = await corpsJson<SaisiePrevente>(req);
      if (!corps) return erreur('Saisie invalide.');
      try {
        const u = req.user as unknown as { id: number; prenom?: string | null; nom?: string | null; email: string };
        const nom = [u.prenom, u.nom].filter(Boolean).join(' ') || u.email;
        return json(await enregistrerPrevente(req.payload, corps, { id: Number(u.id), nom }), 201);
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue : la prévente n’est pas enregistrée, réessayez.', 500);
      }
    },
  },

  // Code marchand : capture envoyée par le client, et validation après vérification du compte marchand.
  {
    path: '/boutique/caisse/commandes/:numero/preuve',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations', 'comptabilite')) return erreur('Accès réservé à la COM Boutique.', 401);
      const { docs } = await req.payload.find({ collection: 'commandes', where: { numero: { equals: param(req, 'numero') } }, limit: 1, depth: 0 });
      const preuve = docs[0]?.codeMarchand?.preuve;
      if (!preuve) return erreur('Aucune preuve envoyée pour cette commande.', 404);
      try {
        const { donnees, type } = await lirePreuve(preuve);
        return new Response(new Uint8Array(donnees), { headers: { 'Content-Type': type, 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
      } catch {
        return erreur('Fichier de la preuve introuvable.', 404);
      }
    },
  },
  {
    path: '/boutique/caisse/commandes/:numero/valider-code-marchand',
    method: 'post',
    handler: async (req) => {
      if (!autorise(req, 'com_boutique', 'operations')) return erreur('Accès réservé à la COM Boutique et au responsable des opérations.', 401);
      try {
        const u = req.user as unknown as { id: number; prenom?: string | null; nom?: string | null; email: string };
        const nom = [u.prenom, u.nom].filter(Boolean).join(' ') || u.email;
        return json(await validerCodeMarchand(req.payload, param(req, 'numero'), { id: Number(u.id), nom }));
      } catch (e) {
        if (e instanceof ErreurVente) return erreur(e.message, e.code);
        req.payload.logger.error(e);
        return erreur('Erreur inattendue : la validation n’est pas enregistrée, réessayez.', 500);
      }
    },
  },

  // ——— Pilotage ———
  {
    path: '/boutique/tableau',
    method: 'get',
    handler: async (req) => (autorise(req, 'comptabilite', 'com_boutique', 'operations', 'catalogue') ? json(await tableau(req.payload)) : erreur('Non autorisé.', 401)),
  },
  {
    path: '/boutique/exports/:type',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'comptabilite')) return erreur('Accès réservé à la comptabilité.', 401);
      const type = param(req, 'type');
      let contenu: string;
      if (type === 'ventes.csv') {
        const { docs } = await req.payload.find({ collection: 'commandes', where: { statut: { equals: 'payee' } }, limit: 10000, depth: 0, pagination: false });
        contenu = csv(
          // Moyen, détail (opérateur, transaction, montant net SasPay) et auteur de l'encaissement :
          // chaque moyen se rapproche d'un relevé différent (28 novembre 2026).
          ['Commande', 'Payée le', 'Moyen', 'Détail du paiement', 'Encaissé ou validé par', 'Acheteur', 'E-mail', 'Téléphone', 'Article', 'Quantité', 'Prix unitaire (F CFA)', 'Montant (F CFA)', 'Source', 'Emplacement'],
          docs.flatMap((c) =>
            (c.lignes ?? []).map((l) => [
              c.numero,
              c.paiement?.payeeA ?? '',
              MOYENS_EXPORT[c.paiement?.moyen ?? ''] ?? 'Mobile Money en ligne (SasPay)',
              c.paiement?.detail ?? '',
              c.paiement?.encaissePar ?? '',
              `${c.prenom} ${c.nom}`,
              c.email ?? '',
              c.telephone,
              l.libelle,
              l.quantite,
              l.prixUnitaireXAF,
              l.quantite * l.prixUnitaireXAF,
              c.provenance?.source ?? '',
              c.provenance?.emplacement ?? '',
            ]),
          ),
        );
      } else if (type === 'titulaires.csv') {
        const { docs } = await req.payload.find({ collection: 'titulaires', limit: 10000, depth: 1, pagination: false, sort: 'numeroBillet' });
        contenu = csv(
          ['Billet', 'Prénom', 'Nom', 'Téléphone', 'E-mail', 'Produit', 'Taille tee-shirt', 'Émis le'],
          docs.map((t) => [t.numeroBillet, t.prenom, t.nom, t.telephone, t.email ?? '', typeof t.produit === 'object' ? t.produit.nom : '', t.tailleTeeShirt ?? '', t.emisA ?? '']),
        );
      } else if (type === 'consentements.csv') {
        const { docs } = await req.payload.find({ collection: 'consentements', limit: 10000, depth: 0, pagination: false });
        contenu = csv(['E-mail', 'Téléphone', 'Finalité', 'Accepté', 'Version', 'Horodatage'], docs.map((c) => [c.email ?? '', c.telephone ?? '', c.finalite, c.accepte ? 'oui' : 'non', c.version, c.createdAt]));
      } else return erreur('Export inconnu.', 404);
      return new Response(contenu, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${type}"` } });
    },
  },
  // Rapports financiers (1er décembre 2026) : export CSV des encaissements filtrés (période,
  // moyen, opérateur), avec les clients ; administrateur, comptabilité et responsable des opérations.
  {
    path: '/boutique/rapports/encaissements.csv',
    method: 'get',
    handler: async (req) => {
      if (!autorise(req, 'comptabilite', 'operations')) return erreur('Accès réservé à l’administrateur, à la comptabilité et au responsable des opérations.', 401);
      const parametres = Object.fromEntries(new URL(req.url ?? '', 'http://local').searchParams);
      const rapport = await rapportEncaissements(req.payload, parametres);
      return new Response(csvRapport(rapport), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nomExport(rapport)}"`, 'Cache-Control': 'no-store' },
      });
    },
  },
  {
    path: '/boutique/reconciliation',
    method: 'post',
    handler: async (req) => (autorise(req) ? json(await reconcilier(req.payload)) : erreur('Réservé à l’administrateur.', 401)),
  },

  // ——— Développement local uniquement ———
  {
    path: '/boutique/bac-a-sable/paiement',
    method: 'get',
    handler: async (req) => {
      if (!DEV) return erreur('Indisponible.', 404);
      const c = await commandeParReference(req, query(req, 'ref') ?? '');
      if (!c) return erreur('Paiement inconnu.', 404);
      return json({ numero: c.numero, montantXAF: c.totalXAF, statut: c.statut, email: c.email });
    },
  },
  {
    path: '/boutique/bac-a-sable/paiement',
    method: 'post',
    handler: async (req) => {
      if (!DEV) return erreur('Indisponible.', 404);
      const corps = await corpsJson<{ ref?: string; issue?: string; moyen?: string; detail?: string }>(req);
      const c = await commandeParReference(req, corps?.ref ?? '');
      if (!c?.paiement?.referenceExterne) return erreur('Paiement inconnu.', 404);
      if (corps?.issue !== 'valider' && corps?.issue !== 'refuser') return erreur('Issue inconnue.');
      const moyen: MoyenPaiement | undefined = corps.moyen === 'carte' || corps.moyen === 'mobile_money' ? corps.moyen : undefined;
      // Simule le webhook signé de l'agrégateur, traité exactement comme un vrai.
      const bas: BacASable = bacASableActif();
      const { corps: brut, entetes } = bas.webhook({
        idEvenement: `${c.paiement.referenceExterne}:${corps.issue}`,
        referenceCommande: c.numero,
        referenceExterne: c.paiement.referenceExterne,
        statut: corps.issue === 'valider' ? 'payee' : 'echouee',
        montantXAF: c.totalXAF,
        ...(moyen ? { moyen } : {}),
        ...(corps.detail ? { detail: String(corps.detail).slice(0, 120) } : {}),
      });
      const r = await traiterWebhook(bas, depot(req.payload, bas.nom), brut, entetes);
      return json({ resultat: r.resultat });
    },
  },
  {
    path: '/boutique/dev/courriels/:fichier',
    method: 'get',
    handler: async (req) => {
      if (!DEV) return erreur('Indisponible.', 404);
      try {
        return new Response(await lireCourriel(param(req, 'fichier')), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      } catch {
        return erreur('E-mail introuvable.', 404);
      }
    },
  },
];
