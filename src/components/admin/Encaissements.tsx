/**
 * Tableau des encaissements par moyen de paiement et par opérateur, partagé par le tableau de bord
 * et la rubrique « Rapports financiers » (1er décembre 2026). Composant serveur.
 */
import { formaterXAF, type Repartition } from '../../boutique/domaine/src/index.ts';
import React from 'react';

const Vide = ({ children }: { children: React.ReactNode }) => <p className="crn-tdb-vide">{children}</p>;

/**
 * Encaissements par moyen de paiement (1er décembre 2026) : en ligne (SasPay) par réseau, code
 * marchand par opérateur, espèces ; préventes à part ; puis cumul par opérateur Mobile Money.
 */
export function Encaissements({ r }: { r: Repartition }) {
  const boutique = r.groupes.filter((g) => g.cle !== 'prevente');
  const preventes = r.groupes.find((g) => g.cle === 'prevente');
  if (r.totalBoutique.commandes === 0 && !preventes?.commandes) return <Vide>Aucun encaissement pour le moment.</Vide>;
  const max = Math.max(1, ...r.parOperateur.map((o) => o.montantXAF));
  return (
    <>
      <table className="crn-tdb-table crn-tdb-encaissements">
        <thead>
          <tr><th>Moyen de paiement</th><th>Commandes</th><th>Montant</th></tr>
        </thead>
        <tbody>
          {boutique.map((g) => (
            <React.Fragment key={g.cle}>
              <tr className="crn-tdb-encaissements__moyen">
                <td>{g.libelle}</td>
                <td>{g.commandes}</td>
                <td>{formaterXAF(g.montantXAF)}</td>
              </tr>
              {g.operateurs.map((o) => (
                <tr key={`${g.cle}-${o.libelle}`} className="crn-tdb-encaissements__operateur">
                  <td>{o.libelle}</td>
                  <td>{o.commandes}</td>
                  <td>{formaterXAF(o.montantXAF)}</td>
                </tr>
              ))}
            </React.Fragment>
          ))}
          <tr className="crn-tdb-encaissements__total">
            <td>Total encaissé par la boutique</td>
            <td>{r.totalBoutique.commandes}</td>
            <td>{formaterXAF(r.totalBoutique.montantXAF)}</td>
          </tr>
          {preventes && preventes.commandes > 0 && (
            <tr className="crn-tdb-encaissements__hors">
              <td>{preventes.libelle}, hors encaissements</td>
              <td>{preventes.commandes}</td>
              <td>{formaterXAF(preventes.montantXAF)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {r.parOperateur.length > 0 && (
        <>
          <h3 className="crn-tdb-sous-titre">Par opérateur Mobile Money (en ligne et code marchand)</h3>
          <ul className="crn-tdb-classement">
            {r.parOperateur.map((o) => (
              <li key={o.libelle}>
                <span className="crn-tdb-classement__nom">{o.libelle}</span>
                <span className="crn-tdb-classement__barre" style={{ ['--part' as string]: `${Math.max(4, (o.montantXAF / max) * 100)}%` }} aria-hidden="true" />
                <span className="crn-tdb-classement__valeur">{o.commandes} · {formaterXAF(o.montantXAF)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="crn-tdb-note">Montants des commandes payées (articles et livraison), hors frais SasPay. Le détail de chaque paiement figure dans l’export des ventes.</p>
    </>
  );
}

