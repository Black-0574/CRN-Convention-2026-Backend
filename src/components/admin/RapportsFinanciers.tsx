/**
 * Rubrique « Rapports financiers » du back-office (1er décembre 2026, demande du Commanditaire) :
 * encaissements par moyen de paiement, par opérateur, par période et par jour, détail par client,
 * export CSV. Vue d'administration Payload (admin.components.views), adresse
 * /admin/rapports-financiers ; réservée à l'administrateur, à la comptabilité et au responsable
 * des opérations. Filtres en simple formulaire GET : l'adresse du rapport se partage telle quelle.
 */
import { formaterXAF } from '../../boutique/domaine/src/index.ts';
import { DefaultTemplate } from '@payloadcms/next/templates';
import { Gutter } from '@payloadcms/ui';
import type { AdminViewServerProps } from 'payload';
import { redirect } from 'next/navigation';
import React from 'react';

import type { Role } from '../../boutique/lib/acces';
import { rapportEncaissements, type Rapport } from '../../boutique/lib/rapports';
import { Encaissements } from './Encaissements';

const ROLES_RAPPORTS: Role[] = ['admin', 'comptabilite', 'operations'];
const fuseau = 'Africa/Libreville';
const jourLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const jourMois = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const moment = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: fuseau });
const jour = (j: string) => new Date(`${j}T12:00:00Z`);

const PERIODES: { valeur: string; libelle: string }[] = [
  { valeur: 'aujourdhui', libelle: 'Aujourd’hui' },
  { valeur: 'hier', libelle: 'Hier' },
  { valeur: '7j', libelle: '7 derniers jours' },
  { valeur: '30j', libelle: '30 derniers jours' },
  { valeur: 'mois', libelle: 'Ce mois-ci' },
  { valeur: 'mois_precedent', libelle: 'Mois précédent' },
  { valeur: 'tout', libelle: 'Depuis l’ouverture' },
];
const MOYENS = [
  { valeur: 'tous', libelle: 'Tous les moyens' },
  { valeur: 'saspay', libelle: 'Mobile Money en ligne (SasPay)' },
  { valeur: 'code_marchand', libelle: 'Mobile Money par code marchand' },
  { valeur: 'especes', libelle: 'Espèces (COM Boutique)' },
  { valeur: 'prevente', libelle: 'Préventes' },
];
const OPERATEURS = [
  { valeur: 'tous', libelle: 'Tous les opérateurs' },
  { valeur: 'airtel', libelle: 'Airtel Money' },
  { valeur: 'moov', libelle: 'Moov Money' },
  { valeur: 'autres', libelle: 'Autres réseaux et carte' },
  { valeur: 'non_precise', libelle: 'Opérateur non précisé' },
];

function Indicateur({ libelle, valeur, detail, accent = false }: { libelle: string; valeur: React.ReactNode; detail?: React.ReactNode; accent?: boolean }) {
  return (
    <div className={`crn-tdb-indicateur${accent ? ' crn-tdb-indicateur--accent' : ''}`}>
      <p className="crn-tdb-indicateur__libelle">{libelle}</p>
      <p className="crn-tdb-indicateur__valeur">{valeur}</p>
      {detail && <p className="crn-tdb-indicateur__detail">{detail}</p>}
    </div>
  );
}

function Carte({ titre, children, large = false, action }: { titre: string; children: React.ReactNode; large?: boolean; action?: React.ReactNode }) {
  return (
    <section className={`crn-tdb-carte${large ? ' crn-tdb-carte--large' : ''}`}>
      <header className="crn-tdb-carte__entete">
        <h2>{titre}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const requete = (r: Rapport, autres: Record<string, string> = {}) => {
  const p = new URLSearchParams({ du: r.periode.du, au: r.periode.au, moyen: r.moyen, operateur: r.operateur, ...autres });
  return p.toString();
};

function Filtres({ r }: { r: Rapport }) {
  const lienPeriode = (valeur: string) => `?${new URLSearchParams({ periode: valeur, moyen: r.moyen, operateur: r.operateur }).toString()}`;
  return (
    <section className="crn-rapport-filtres" aria-label="Filtres du rapport">
      <nav className="crn-rapport-periodes" aria-label="Périodes">
        {PERIODES.map((p) => (
          <a key={p.valeur} href={lienPeriode(p.valeur)} className={r.periode.predefinie === p.valeur ? 'actif' : undefined} aria-current={r.periode.predefinie === p.valeur ? 'true' : undefined}>
            {p.libelle}
          </a>
        ))}
      </nav>
      <form method="get" className="crn-rapport-formulaire">
        <label>
          Du
          <input type="date" name="du" defaultValue={r.periode.du} />
        </label>
        <label>
          Au
          <input type="date" name="au" defaultValue={r.periode.au} />
        </label>
        <label>
          Moyen de paiement
          <select name="moyen" defaultValue={r.moyen}>
            {MOYENS.map((m) => (
              <option key={m.valeur} value={m.valeur}>{m.libelle}</option>
            ))}
          </select>
        </label>
        <label>
          Opérateur
          <select name="operateur" defaultValue={r.operateur}>
            {OPERATEURS.map((o) => (
              <option key={o.valeur} value={o.valeur}>{o.libelle}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="crn-tdb-bouton">Afficher</button>
        <a className="crn-tdb-bouton crn-tdb-bouton--secondaire" href={`/api/boutique/rapports/encaissements.csv?${requete(r)}`}>
          Exporter (CSV, avec les clients)
        </a>
      </form>
    </section>
  );
}

function ParJour({ r }: { r: Rapport }) {
  if (r.parJour.length === 0) return <p className="crn-tdb-vide">Aucun encaissement sur la période.</p>;
  return (
    <div className="crn-rapport-defilement">
      <table className="crn-tdb-table crn-rapport-table">
        <thead>
          <tr><th>Jour</th><th>Commandes</th><th>En ligne (SasPay)</th><th>Code marchand</th><th>Espèces</th><th>Préventes</th><th>Total</th></tr>
        </thead>
        <tbody>
          {r.parJour.map((j) => (
            <tr key={j.jour}>
              <td><a href={`?${new URLSearchParams({ du: j.jour, au: j.jour, moyen: r.moyen, operateur: r.operateur }).toString()}`}>{jourLong.format(jour(j.jour))}</a></td>
              <td>{j.commandes}</td>
              <td>{j.parMoyen.saspay ? formaterXAF(j.parMoyen.saspay) : '—'}</td>
              <td>{j.parMoyen.code_marchand ? formaterXAF(j.parMoyen.code_marchand) : '—'}</td>
              <td>{j.parMoyen.especes ? formaterXAF(j.parMoyen.especes) : '—'}</td>
              <td>{j.parMoyen.prevente ? formaterXAF(j.parMoyen.prevente) : '—'}</td>
              <td><strong>{formaterXAF(j.montantXAF)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LIMITE_DETAIL = 500;

function Detail({ r }: { r: Rapport }) {
  if (r.lignes.length === 0) return <p className="crn-tdb-vide">Aucun encaissement sur la période.</p>;
  return (
    <>
      <div className="crn-rapport-defilement">
        <table className="crn-tdb-table crn-rapport-table">
          <thead>
            <tr><th>Payée le</th><th>Commande</th><th>Client</th><th>Téléphone</th><th>Moyen</th><th>Opérateur</th><th>Encaissé par</th><th>Montant</th></tr>
          </thead>
          <tbody>
            {r.lignes.slice(0, LIMITE_DETAIL).map((l) => (
              <tr key={l.numero}>
                <td>{moment.format(new Date(l.payeeA))}</td>
                <td><a href={`/admin/collections/commandes?where[numero][equals]=${encodeURIComponent(l.numero)}`}>{l.numero}</a></td>
                <td>{l.client}</td>
                <td>{l.telephone}</td>
                <td>{l.moyenLibelle}</td>
                <td>{l.operateur ?? '—'}</td>
                <td>{l.encaissePar || '—'}</td>
                <td><strong>{formaterXAF(l.montantXAF)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.lignes.length > LIMITE_DETAIL && (
        <p className="crn-tdb-note">Les {LIMITE_DETAIL} encaissements les plus récents sont affichés ; l’export contient les {r.lignes.length}.</p>
      )}
    </>
  );
}

export async function RapportsFinanciers({ initPageResult, params, searchParams }: AdminViewServerProps) {
  const { req, permissions, locale, visibleEntities } = initPageResult;
  const user = req.user as unknown as { role?: Role } | null;
  if (!user) redirect('/admin/login?redirect=%2Fadmin%2Frapports-financiers');
  const autorise = Boolean(user?.role && ROLES_RAPPORTS.includes(user.role));
  const r = autorise ? await rapportEncaissements(req.payload, (searchParams ?? {}) as Record<string, string | string[] | undefined>) : null;

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={req.payload}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={req.user ?? undefined}
      viewActions={[]}
      // Copie, comme la page racine de Payload (objet en lecture seule sous React 19).
      visibleEntities={{ collections: visibleEntities?.collections, globals: visibleEntities?.globals }}
    >
      <Gutter className="crn-tdb crn-rapport">
        <header className="crn-tdb-bienvenue">
          <div>
            <p className="crn-tdb-bienvenue__date">Boutique de la Convention · encaissements</p>
            <h1>Rapports financiers</h1>
            {r && (
              <p className="crn-tdb-bienvenue__role">
                Du {jourMois.format(jour(r.periode.du))} au {jourMois.format(jour(r.periode.au))}, heure de Libreville
              </p>
            )}
          </div>
        </header>

        {!r ? (
          <p className="crn-tdb-vide">Rubrique réservée à l’administrateur, à la comptabilité et au responsable des opérations.</p>
        ) : (
          <>
            <Filtres r={r} />
            <div className="crn-tdb-indicateurs">
              <Indicateur accent libelle="Total encaissé" valeur={formaterXAF(r.indicateurs.totalXAF)} detail="Boutique, préventes exclues" />
              <Indicateur libelle="Commandes payées" valeur={r.indicateurs.commandes} detail={r.indicateurs.panierMoyenXAF !== null ? `Panier moyen ${formaterXAF(r.indicateurs.panierMoyenXAF)}` : undefined} />
              <Indicateur
                libelle="Net reçu SasPay"
                valeur={r.indicateurs.netSasPayXAF !== null ? formaterXAF(r.indicateurs.netSasPayXAF) : '—'}
                detail={r.indicateurs.fraisSasPayXAF !== null ? `Frais SasPay ${formaterXAF(r.indicateurs.fraisSasPayXAF)}` : 'Selon le détail des paiements'}
              />
              <Indicateur libelle="Préventes" valeur={formaterXAF(r.indicateurs.preventesXAF)} detail="Payées avant l’ouverture, hors encaissements" />
            </div>
            <div className="crn-tdb-grille">
              <Carte titre="Par moyen de paiement et par opérateur" large>
                <Encaissements r={r.repartition} />
              </Carte>
              <Carte titre="Par jour" large>
                <ParJour r={r} />
              </Carte>
              <Carte
                titre={`Détail des encaissements (${r.lignes.length})`}
                large
                action={<a href={`/api/boutique/rapports/encaissements.csv?${requete(r)}`}>Exporter</a>}
              >
                <Detail r={r} />
              </Carte>
            </div>
          </>
        )}
      </Gutter>
    </DefaultTemplate>
  );
}
