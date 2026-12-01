import { sqliteAdapter } from '@payloadcms/db-sqlite';
import { lexicalEditor } from '@payloadcms/richtext-lexical';
import { fr } from '@payloadcms/translations/languages/fr';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig, type CollectionConfig, type GlobalConfig } from 'payload';
import sharp from 'sharp';

import { PhotosProfil } from './src/collections/PhotosProfil';
import { Users } from './src/collections/Users';
import { avecRoles, avecRolesGlobal } from './src/lib/roles';
import { Media } from './src/collections/Media';
import { Venues } from './src/collections/Venues';
import { Artists } from './src/collections/Artists';
import { Faq } from './src/collections/Faq';
import { Speakers } from './src/collections/Speakers';
import { Products } from './src/collections/Products';
import { Announcements } from './src/collections/Announcements';
import { ProgramDays } from './src/collections/ProgramDays';
import { Settings } from './src/globals/Settings';
import { migrations } from './src/migrations';
import { allowedOrigins } from './src/lib/allowed-origins';
import { rebuildAfterChange, rebuildAfterDelete, rebuildAfterGlobalChange } from './src/lib/site-rebuild';
import { publierAppelCandidatures } from './src/seed/appel-candidatures';
import { appliquerLieuDu13Decembre } from './src/seed/lieu-13-decembre';
import { appliquerCorrectionsDu23Novembre } from './src/seed/programme-23-novembre';
import { appliquerNomFemme2Fois } from './src/seed/nom-femme-2-fois';
import { ajouterProgrammeAuxBillets, rattraperBilletsManquants } from './src/boutique/lib/emission';
import { rattraperEncaissementsManuels } from './src/boutique/lib/especes';
import { completerPhotosArtistes, completerProfilsOrateurs, organiserOrateurs, seedFromContent } from './src/seed/seed-from-content';
// CRN Boutique, intégrée au back-office : catalogue, ventes, billets, contrôle d'accès (le site
// l'affiche sous /boutique). Plan : C:UsersMael.claudeplansjaunty-cuddling-kahn.md.
import { Categories, Plateformes, Produits, Quotas, Variantes } from './src/boutique/collections/catalogue';
import { PointsLivraison } from './src/boutique/collections/logistique';
import { ReglagesBoutique } from './src/boutique/collections/reglages';
import {
  Commandes,
  Consentements,
  DroitsAcces,
  EvenementsWebhook,
  JournalActions,
  Reservations,
  Retraits,
  Scans,
  Titulaires,
} from './src/boutique/collections/ventes';
import { endpoints as endpointsBoutique } from './src/boutique/endpoints';
import { endpoints as endpointsCandidatures } from './src/candidatures/endpoints';
import { journaliser } from './src/boutique/lib/journal';
import { demarrerTachesPlanifiees } from './src/boutique/lib/taches';
import { installerProduitsTest } from './src/boutique/produits-test';
import { urlBackOffice } from './src/boutique/lib/urls';
import { ajouterTeeShirtsGammes, appliquerHorairesDu12Decembre, kitTeeShirtAuChoix, mettreEnVenteTeeShirtsGammes, retirerTailleSTeeShirts, appliquerPrixArticlesAnnonces, installerPointsRelais, seedBoutique } from './src/boutique/seed';
import { mentionControleAgeProduits } from './src/boutique/lib/controle-age';
import { purgerVentesDeTest, supprimerCommandesDeTest } from './src/boutique/purge-ventes';
import { rattraperReseauxSasPay } from './src/boutique/lib/reseaux-saspay';

if (process.env.BOUTIQUE_DEMO === '1' && process.env.NODE_ENV === 'production') {
  throw new Error('BOUTIQUE_DEMO=1 est réservé au développement local : refusé en production.');
}

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

// Toute modification d'un contenu affiché sur le site déclenche sa republication (site statique).
const withSiteRebuild = (c: CollectionConfig): CollectionConfig => ({
  ...c,
  hooks: {
    ...c.hooks,
    afterChange: [...(c.hooks?.afterChange ?? []), rebuildAfterChange],
    afterDelete: [...(c.hooks?.afterDelete ?? []), rebuildAfterDelete],
  },
});
const withGlobalSiteRebuild = (g: GlobalConfig): GlobalConfig => ({
  ...g,
  hooks: { ...g.hooks, afterChange: [...(g.hooks?.afterChange ?? []), rebuildAfterGlobalChange] },
});

// Back-office de la Convention CRN 2026 (lot L3). Collections/globals alignés 1:1 sur
// site/src/content.config.ts — voir C:\Users\Mael\.claude\plans\jaunty-cuddling-kahn.md
// (section "Lot L3") pour le contexte complet et le flux de publication.
export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname, 'src'),
    },
    meta: {
      title: 'Back-office — Convention CRN 2026',
      titleSuffix: ' — CRN Convention 2026',
      icons: [{ url: '/brand/favicon.png', type: 'image/png' }],
    },
    // Charte du site (GBIS v2.1) : thème clair seul, le thème sombre de Payload sortirait de la
    // palette. Habillage dans src/app/(payload)/crn-admin-theme.css.
    theme: 'light',
    avatar: { Component: '/components/admin/Avatar#Avatar' },
    components: {
      graphics: {
        Logo: '/components/admin/Logo#Logo',
        Icon: '/components/admin/Icon#Icon',
      },
      beforeNavLinks: ['/components/admin/Menu#MarqueMenu'],
      afterNavLinks: ['/components/admin/Menu#CompteMenu'],
      // Tableau de bord par rôle (7 novembre 2026), à la place de l'accueil par défaut.
      views: {
        // Rapports financiers (1er décembre 2026) : encaissements par moyen, opérateur et période.
        rapportsFinanciers: { Component: '/components/admin/RapportsFinanciers#RapportsFinanciers', path: '/rapports-financiers', exact: true },
        // Chemin exact obligatoire dès qu'une vue personnalisée existe : Payload parcourt toutes
        // les vues pour trouver celle d'une adresse, et une vue sans chemin le fait échouer.
        dashboard: { Component: '/components/admin/TableauDeBord#TableauDeBord', path: '/', exact: true },
      },
    },
  },
  // Back-office réservé à l'équipe francophone du Commanditaire : français seul, pas de
  // sélecteur de langue.
  i18n: {
    fallbackLanguage: 'fr',
    supportedLanguages: { fr },
    // Corrige un intitulé resté non traduit dans le pack français officiel de Payload
    // ("Globals(es)" — @payloadcms/translations/languages/fr, clé general.globals).
    translations: {
      fr: {
        general: {
          globals: 'Réglages généraux',
        },
      },
    },
  },
  // Menu et droits par rôle (src/lib/roles.ts) : chaque profil ne voit que ses rubriques.
  collections: [
    ...[Media, Venues, Artists, Faq, Speakers, Products, Announcements, ProgramDays].map(withSiteRebuild),
    // Catalogue de la boutique : journalisé, et republié sur le site (pages /boutique statiques).
    ...[Categories, Plateformes, Quotas, Produits, Variantes].map(journaliser).map(withSiteRebuild),
    Commandes,
    Reservations,
    EvenementsWebhook,
    Titulaires,
    DroitsAcces,
    Scans,
    Retraits,
    PointsLivraison,
    Consentements,
    JournalActions,
    // Comptes en fin de menu (groupe « Administration »).
    Users,
    PhotosProfil,
  ].map(avecRoles),
  globals: [withGlobalSiteRebuild(Settings), withGlobalSiteRebuild(ReglagesBoutique)].map(avecRolesGlobal),
  // Boutique ; dépôt de candidature de la page Contact (13 novembre 2026).
  endpoints: [...endpointsBoutique, ...endpointsCandidatures],
  // Import initial du contenu du site, une seule fois (src/seed). Un échec ne doit pas empêcher
  // le back-office de démarrer : il est journalisé et retenté au démarrage suivant.
  onInit: async (payload) => {
    try {
      await seedFromContent(payload);
      await completerProfilsOrateurs(payload);
      await organiserOrateurs(payload);
      // Photos des artistes (23 novembre 2026), sur les fiches encore sans photo.
      await completerPhotosArtistes(payload);
    } catch (err) {
      payload.logger.error(`Import initial du contenu échoué : ${(err as Error).message}`);
    }
    try {
      await seedBoutique(payload);
      await appliquerPrixArticlesAnnonces(payload);
      // Points relais du réseau et leurs frais (6 novembre 2026), sur une liste encore vide.
      await installerPointsRelais(payload);
      // Nouveaux horaires du 12 décembre (7 novembre 2026), sur les anciennes valeurs seulement.
      await appliquerHorairesDu12Decembre(payload);
      // Produits à 200 F CFA pour les tests des équipes (6 novembre 2026), créés une seule fois.
      await installerProduitsTest(payload);
      // Tee-shirts officiels, gammes 1 à 4 (23 novembre 2026) : créés hors vente, puis mis en vente ci-dessous.
      await ajouterTeeShirtsGammes(payload);
      // Gammes à 10 000 F CFA, couleurs × tailles S à 4XL ; polo et casquette retirés (même jour).
      await mettreEnVenteTeeShirtsGammes(payload);
      // Kit des pass : tee-shirt au choix parmi les gammes ; gammes mises en avant (même jour).
      await kitTeeShirtAuChoix(payload);
      // Taille S retirée des tee-shirts (26 novembre 2026), une fois.
      await retirerTailleSTeeShirts(payload);
      // Pass à tranche d'âge : pièce d'identité vérifiée à l'entrée (28 novembre 2026).
      await mentionControleAgeProduits(payload);
    } catch (err) {
      payload.logger.error(`Import initial du catalogue de la boutique échoué : ${(err as Error).message}`);
    }
    // Mise en production de la boutique (24 novembre 2026) : ventes de test purgées une seule fois,
    // après sauvegarde de la base ; jamais en développement.
    if (process.env.NODE_ENV === 'production') {
      try {
        await purgerVentesDeTest(payload);
      } catch (err) {
        payload.logger.error(`Purge des ventes de test interrompue : ${(err as Error).message}`);
      }
      // Commandes de test (produits à 200 F CFA et CRN-7GN6AT5, 28 novembre 2026), une seule fois.
      try {
        await supprimerCommandesDeTest(payload);
      } catch (err) {
        payload.logger.error(`Suppression des commandes de test interrompue : ${(err as Error).message}`);
      }
      // Paiements SasPay déjà encaissés : opérateur relu chez SasPay pour la répartition des
      // encaissements (1er décembre 2026), une seule fois, sans bloquer le démarrage.
      void rattraperReseauxSasPay(payload).catch((err) =>
        payload.logger.error(`Opérateurs des paiements SasPay non rattrapés : ${(err as Error).message}`),
      );
      // Billets déjà émis : programme complet des séances en page 2 (30 novembre 2026), une seule
      // fois, sans bloquer le démarrage.
      void ajouterProgrammeAuxBillets(payload).catch((err) =>
        payload.logger.error(`Programme complet des billets non ajouté : ${(err as Error).message}`),
      );
    }
    try {
      // Changement de lieu du 13 décembre (11 novembre 2026) : « Lieu à déterminer » et communiqué.
      await appliquerLieuDu13Decembre(payload);
    } catch (err) {
      payload.logger.error(`Changement de lieu du 13 décembre non appliqué : ${(err as Error).message}`);
    }
    try {
      // Appel à candidatures de l'équipe médias (13 novembre 2026), publié une seule fois.
      await publierAppelCandidatures(payload);
    } catch (err) {
      payload.logger.error(`Appel à candidatures non publié : ${(err as Error).message}`);
    }
    try {
      // Commandes en espèces passées « payées » à la main sans billet (17 novembre 2026).
      await rattraperEncaissementsManuels(payload);
    } catch (err) {
      payload.logger.error(`Rattrapage des encaissements en espèces non fait : ${(err as Error).message}`);
    }
    try {
      // Billets manquants des commandes payées avant la correction de l'émission (16 novembre 2026).
      await rattraperBilletsManquants(payload);
    } catch (err) {
      payload.logger.error(`Rattrapage des billets manquants non fait : ${(err as Error).message}`);
    }
    try {
      // « Femme de Foi » devient « Femme 2 Fois » (16 novembre 2026), sur l'ancienne valeur seulement.
      await appliquerNomFemme2Fois(payload);
    } catch (err) {
      payload.logger.error(`Nom « Femme 2 Fois » non appliqué : ${(err as Error).message}`);
    }
    try {
      // Matin de gloire 6h–8h, ordination sans responsables, Jek Kalombo orateur national (23 nov. 2026).
      await appliquerCorrectionsDu23Novembre(payload);
    } catch (err) {
      payload.logger.error(`Corrections du 23 novembre non appliquées : ${(err as Error).message}`);
    }
    demarrerTachesPlanifiees(payload);
  },
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'src/payload-types.ts'),
  },
  // SQLite (fichier local) plutôt que PostgreSQL : tourne sans serveur de base de données dédié,
  // compatible avec un hébergement mutualisé (Hostinger) qui n'offre pas Docker/Postgres.
  db: sqliteAdapter({
    client: {
      url: process.env.DATABASE_URI || 'file:./crn-convention.db',
    },
    // Applique les migrations en attente à la connexion en production : l'hébergement
    // (Hostinger) n'offre ni terminal ni node_modules complet pour lancer `payload migrate`.
    prodMigrations: migrations,
  }),
  sharp,
  // Autorise uniquement le site public (ou le serveur de build) à appeler l'API — l'API n'est de
  // toute façon jamais appelée depuis le navigateur du visiteur (voir flux de publication).
  cors: allowedOrigins(),
  // Sessions par cookie (back-office, poste de scan) acceptées seulement depuis ces origines.
  csrf: [...allowedOrigins(), urlBackOffice()],
});
