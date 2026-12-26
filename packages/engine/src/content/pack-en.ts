import { CATEGORIES } from '../categories.js';
import type { ContentPack } from '../types.js';

import { MATHS, SPORT, TECHNOLOGY } from './applied.js';
import { ARCH_HISTORIC, ARCH_MODERN, CASTLES } from './architecture.js';
import { MUSIC, SCREEN } from './arts.js';
import { CENTRAL_ASIA, EAST_ASIA } from './asia.js';
import { CENTRAL_ASIA_DEV, EAST_ASIA_HISTORY } from './asia2.js';
import { SILICON, SOFTWARE } from './computing.js';
import { AFRICA } from './africa.js';
import { ANATOMY } from './anatomy.js';
import { APPLIED_PHYSICS } from './appliedphysics.js';
import { ASTRONOMY } from './astronomy.js';
import { ASSYRIA } from './assyria.js';
import { AUSTRIAN_HISTORY } from './austrianhistory.js';
import { DANISH_HISTORY } from './danishhistory.js';
import { DRAWING_PAPER } from './drawingpaper.js';
import { FASHION_HISTORIC, FASHION_MODERN } from './fashion.js';
import { FRENCH_HISTORY } from './frenchhistory.js';
import { GEOGRAPHY, HISTORY, LITERATURE } from './humanities.js';
import { GERMAN_HISTORY } from './germanhistory.js';
import { HUNGARIAN_HISTORY } from './hungarianhistory.js';
import { INORGANIC_CHEMISTRY } from './inorganicchem.js';
import { ITALIAN_HISTORY } from './italianhistory.js';
import { LYMPHATIC_NERVOUS } from './lymphnerve.js';
import { MATERIALS_SCIENCE } from './materials.js';
import { FINANCE } from './markets.js';
import { MACROECON, MICROECON } from './markets2.js';
import { MORE_MATHS, MORE_SPORT, MORE_TECHNOLOGY } from './more/applied.js';
import { MORE_MUSIC, MORE_SCREEN } from './more/arts.js';
import { MORE_CENTRAL_ASIA } from './more/centralasia.js';
import { MORE_SILICON, MORE_SOFTWARE } from './more/computing.js';
import { MORE_EAST_ASIA } from './more/eastasia.js';
import { MORE_GEOGRAPHY } from './more/geography.js';
import { MORE_HISTORY } from './more/history.js';
import { MORE_LITERATURE } from './more/literature.js';
import { MORE_FINANCE } from './more/markets.js';
import { MORE_BIOLOGY } from './more/sciences.js';
import { CELTIC_MYTH, GREEK_MYTH, NORSE_MYTH } from './mythology.js';
import { ORGANIC_CHEMISTRY } from './organicchem.js';
import { LAWIP } from './lawcat.js';
import { PAINTERS } from './painters.js';
import { PHARMACEUTICALS } from './pharma.js';
import { PHOENICIA } from './phoenicia.js';
import { PHOTOGRAPHY } from './photography.js';
import { PORTUGUESE_HISTORY } from './portuguesehistory.js';
import { ROMANIAN_HISTORY } from './romanianhistory.js';
import { AUTOIMMUNE, DUTCH, MAKER, OBGYN } from './newcats.js';
import { ROYALS_MEDIEVAL, ROYALS_MODERN } from './royalty.js';
import { expand } from './row.js';
import { BIOLOGY } from './sciences.js';
import { SCREEN_TECH } from './screentech.js';
import { SCULPTURE } from './sculpture.js';
import { SPANISH_HISTORY } from './spanishhistory.js';
import { SWISS_HISTORY } from './swisshistory.js';
import { THEORETICAL_PHYSICS } from './theoreticalphysics.js';
import { VIDEOGAMES } from './videogames.js';
import { GASTRONOMY } from './gastronomy.js';
import { OENOLOGY } from './oenology.js';
import { COOKING } from './cooking.js';
import { FOOD_HISTORY } from './foodhistory.js';

/**
 * The bundled bank: sixty-five categories, four tiers (bscba/msc/phd/
 * professor), fifteen questions each.
 *
 * Each category's content lives in a base chunk and (for the categories that
 * predate the tier split) a `more/` chunk, concatenated by `expand`, which is
 * why adding to a category never renumbers what is already there. The review
 * is blunt about this being the long pole (R-12), and the pack format exists
 * so growing it never touches the engine.
 *
 * Order here is the order categories were added, not the order they are
 * dealt: dealing is a shuffled bag seeded by the game id.
 */
export const SEED_PACK: ContentPack = {
  id: 'dohhh.seed',
  version: '0.5.0',
  name: 'Dohhh Seed Bank',
  categories: CATEGORIES,
  questions: [
    ...expand('history', HISTORY, MORE_HISTORY),
    ...expand('centralasia', CENTRAL_ASIA, MORE_CENTRAL_ASIA),
    ...expand('eastasia', EAST_ASIA, MORE_EAST_ASIA),
    ...expand('geography', GEOGRAPHY, MORE_GEOGRAPHY),
    ...expand('literature', LITERATURE, MORE_LITERATURE),
    ...expand('painters', PAINTERS),
    ...expand('sculpture', SCULPTURE),
    ...expand('drawingpaper', DRAWING_PAPER),
    ...expand('photography', PHOTOGRAPHY),
    ...expand('music', MUSIC, MORE_MUSIC),
    ...expand('screen', SCREEN, MORE_SCREEN),
    ...expand('theoreticalphysics', THEORETICAL_PHYSICS),
    ...expand('appliedphysics', APPLIED_PHYSICS),
    ...expand('astronomy', ASTRONOMY),
    ...expand('organicchem', ORGANIC_CHEMISTRY),
    ...expand('inorganicchem', INORGANIC_CHEMISTRY),
    ...expand('materials', MATERIALS_SCIENCE),
    ...expand('biology', BIOLOGY, MORE_BIOLOGY),
    ...expand('pharma', PHARMACEUTICALS),
    ...expand('anatomy', ANATOMY),
    ...expand('lymphnerve', LYMPHATIC_NERVOUS),
    ...expand('maths', MATHS, MORE_MATHS),
    ...expand('technology', TECHNOLOGY, MORE_TECHNOLOGY),
    ...expand('silicon', SILICON, MORE_SILICON),
    ...expand('swe', SOFTWARE, MORE_SOFTWARE),
    ...expand('finance', FINANCE, MORE_FINANCE),
    ...expand('sport', SPORT, MORE_SPORT),
    ...expand('autoimmune', AUTOIMMUNE),
    ...expand('obgyn', OBGYN),
    ...expand('dutch', DUTCH),
    ...expand('maker', MAKER),
    ...expand('lawip', LAWIP),
    ...expand('fashionmodern', FASHION_MODERN),
    ...expand('fashionhistoric', FASHION_HISTORIC),
    ...expand('africa', AFRICA),
    ...expand('germanhistory', GERMAN_HISTORY),
    ...expand('italianhistory', ITALIAN_HISTORY),
    ...expand('spanishhistory', SPANISH_HISTORY),
    ...expand('frenchhistory', FRENCH_HISTORY),
    ...expand('austrianhistory', AUSTRIAN_HISTORY),
    ...expand('swisshistory', SWISS_HISTORY),
    ...expand('danishhistory', DANISH_HISTORY),
    ...expand('hungarianhistory', HUNGARIAN_HISTORY),
    ...expand('romanianhistory', ROMANIAN_HISTORY),
    ...expand('portuguesehistory', PORTUGUESE_HISTORY),
    ...expand('royalsmedieval', ROYALS_MEDIEVAL),
    ...expand('royalsmodern', ROYALS_MODERN),
    ...expand('archmodern', ARCH_MODERN),
    ...expand('archhistoric', ARCH_HISTORIC),
    ...expand('castles', CASTLES),
    ...expand('videogames', VIDEOGAMES),
    ...expand('greekmyth', GREEK_MYTH),
    ...expand('norsemyth', NORSE_MYTH),
    ...expand('celticmyth', CELTIC_MYTH),
    ...expand('assyria', ASSYRIA),
    ...expand('phoenicia', PHOENICIA),
    ...expand('screentech', SCREEN_TECH),
    ...expand('eastasiahistory', EAST_ASIA_HISTORY),
    ...expand('centralasiadev', CENTRAL_ASIA_DEV),
    ...expand('microecon', MICROECON),
    ...expand('macroecon', MACROECON),
    ...expand('gastronomy', GASTRONOMY),
    ...expand('oenology', OENOLOGY),
    ...expand('cooking', COOKING),
    ...expand('foodhistory', FOOD_HISTORY),
  ],
};
