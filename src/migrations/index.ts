import * as migration_20261101_141150 from './20261101_141150';
import * as migration_20261101_224214 from './20261101_224214';
import * as migration_20261102_074843 from './20261102_074843';
import * as migration_20261102_083128 from './20261102_083128';
import * as migration_20261104_172946_boutique from './20261104_172946_boutique';
import * as migration_20261105_203919_orateurs_ordre from './20261105_203919_orateurs_ordre';
import * as migration_20261106_120512_produits_reserve_tests from './20261106_120512_produits_reserve_tests';
import * as migration_20261107_075155_profils_utilisateurs from './20261107_075155_profils_utilisateurs';
import * as migration_20261111_125443_actualites_article_visuel from './20261111_125443_actualites_article_visuel';
import * as migration_20261116_140909_caisse_especes from './20261116_140909_caisse_especes';
import * as migration_20261126_195023_billets_empreintes_precedentes from './20261126_195023_billets_empreintes_precedentes';
import * as migration_20261128_103312_paiement_code_marchand from './20261128_103312_paiement_code_marchand';
import * as migration_20261128_182707_controle_age_entree from './20261128_182707_controle_age_entree';

export const migrations = [
  {
    up: migration_20261101_141150.up,
    down: migration_20261101_141150.down,
    name: '20261101_141150',
  },
  {
    up: migration_20261101_224214.up,
    down: migration_20261101_224214.down,
    name: '20261101_224214',
  },
  {
    up: migration_20261102_074843.up,
    down: migration_20261102_074843.down,
    name: '20261102_074843',
  },
  {
    up: migration_20261102_083128.up,
    down: migration_20261102_083128.down,
    name: '20261102_083128',
  },
  {
    up: migration_20261104_172946_boutique.up,
    down: migration_20261104_172946_boutique.down,
    name: '20261104_172946_boutique',
  },
  {
    up: migration_20261105_203919_orateurs_ordre.up,
    down: migration_20261105_203919_orateurs_ordre.down,
    name: '20261105_203919_orateurs_ordre',
  },
  {
    up: migration_20261106_120512_produits_reserve_tests.up,
    down: migration_20261106_120512_produits_reserve_tests.down,
    name: '20261106_120512_produits_reserve_tests',
  },
  {
    up: migration_20261107_075155_profils_utilisateurs.up,
    down: migration_20261107_075155_profils_utilisateurs.down,
    name: '20261107_075155_profils_utilisateurs',
  },
  {
    up: migration_20261111_125443_actualites_article_visuel.up,
    down: migration_20261111_125443_actualites_article_visuel.down,
    name: '20261111_125443_actualites_article_visuel',
  },
  {
    up: migration_20261116_140909_caisse_especes.up,
    down: migration_20261116_140909_caisse_especes.down,
    name: '20261116_140909_caisse_especes',
  },
  {
    up: migration_20261126_195023_billets_empreintes_precedentes.up,
    down: migration_20261126_195023_billets_empreintes_precedentes.down,
    name: '20261126_195023_billets_empreintes_precedentes',
  },
  {
    up: migration_20261128_103312_paiement_code_marchand.up,
    down: migration_20261128_103312_paiement_code_marchand.down,
    name: '20261128_103312_paiement_code_marchand',
  },
  {
    up: migration_20261128_182707_controle_age_entree.up,
    down: migration_20261128_182707_controle_age_entree.down,
    name: '20261128_182707_controle_age_entree'
  },
];
