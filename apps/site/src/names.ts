import type { Locale } from '@atlas/chronology';
import type { RecordDetail } from '@atlas/format';
import { tr } from './library.ts';

type Named = Pick<RecordDetail['record'], 'id' | 'title' | 'links'>;

/**
 * Names that are not repeated as if they were ours. A reader still finds the record with them in the
 * search of the atlas, and where a text says who used such a word, it says so itself.
 */
const NOT_OURS: Record<string, readonly Locale[]> = {
  // Words of those who did it, or words that make it smaller.
  'holocaust:boycott-of-jewish-businesses': ['de'],
  'holocaust:civil-service-law': ['de', 'en'],
  'holocaust:expulsion-of-polish-jews': ['de'],
  'holocaust:law-for-forced-sterilisation': ['de', 'en'],
  'holocaust:lodz-ghetto': ['de'],
  'holocaust:mass-shootings-in-the-soviet-union': ['de', 'en'],
  'holocaust:murder-of-sick-and-disabled-people': ['de', 'en'],
  'holocaust:reichstag-fire-decree': ['de'],
  'holocaust:yellow-star-in-germany': ['de'],
  'africa:black-death-in-cairo': ['en'],
  'africa:founding-of-cape-town': ['en'],
  'africa:asians-expelled-from-uganda': ['de'],
  'africa:death-of-hammarskjold': ['de'],
  'africa:first-chimurenga': ['de'],
  'africa:rhodes-takes-zimbabwe': ['en'],
  'africa:sack-of-benin': ['de', 'en'],
  'asia:alamut': ['de', 'en'],
  'asia:banda': ['en'],
  'asia:jingkang': ['en'],
  'asia:manila-massacre-1603': ['en'],
  'asia:ainu-protection-act': ['en'],
  'asia:annexation-of-ryukyu': ['en'],
  'asia:criminal-tribes-act': ['de', 'en'],
  'asia:dersim-massacre': ['de'],
  'asia:end-of-the-janissaries': ['de', 'en'],
  'asia:japanese-names-for-koreans': ['en'],
  'asia:korea-japan-treaty-1876': ['de'],
  'asia:puputan-in-bali': ['en'],
  'americas:cajamarca-massacre': ['de', 'en'],
  'americas:conquest-of-the-desert': ['de', 'en'],
  'americas:dakota-war': ['de'],
  'americas:fort-pillow': ['de', 'en'],
  'americas:great-swamp-massacre': ['en'],
  'americas:haymarket': ['de'],
  'americas:attica-prison-uprising': ['en'],
  'americas:internal-conflict-in-peru': ['de'],
  'americas:mass-deportation-of-1954': ['de', 'en'],
  'americas:mexican-repatriation': ['en'],
  'americas:murder-of-george-floyd': ['de'],
  'americas:north-west-resistance': ['de', 'en'],
  'americas:peronist-loyalty-day': ['en'],
  'americas:powhatan-attack-of-1622': ['de', 'en'],
  'americas:reconcentration-in-cuba': ['de', 'en'],
  'americas:trail-of-tears': ['en'],
  'americas:zoot-suit-riots': ['de', 'en'],
  'ww2:battle-of-the-sutjeska': ['en'],
  'ww2:brazil-enters-the-war': ['en'],
  'ww2:channel-dash': ['de'],
  'ww2:first-liberty-ship': ['de', 'en'],
  'ww2:food-rationing-in-britain': ['en'],
  'ww2:last-ships-sunk-in-the-atlantic': ['de', 'en'],
  'ww2:operation-berlin-in-the-atlantic': ['de', 'en'],
  'ww2:operation-drumbeat': ['de', 'en'],
  'ww2:withdrawal-of-the-u-boats': ['en'],
  'ww2:bombing-of-freiburg-1944': ['de', 'en'],
  'ww2:bombing-of-hamburg': ['de'],
  'ww2:bydgoszcz-3-4-september': ['de', 'en'],
  'ww2:comfort-women': ['de', 'en'],
  'ww2:crimes-of-the-french-corps-in-italy': ['en'],
  'ww2:deportations-from-the-warsaw-ghetto': ['de', 'en'],
  'ww2:escape-from-block-20-at-mauthausen': ['de', 'en'],
  'ww2:destruction-of-the-lodz-ghetto': ['de'],
  'ww2:forced-labourers-from-the-east': ['de', 'en'],
  'ww2:german-bunker-programme': ['de'],
  'ww2:italian-military-internees': ['de', 'en'],
  'ww2:massacres-of-3-and-4-november-1943': ['de', 'en'],
  'ww2:murder-of-franz-oppenhoff': ['de'],
  'ww2:mussolini-freed-on-the-gran-sasso': ['de'],
  'ww2:november-pogroms': ['en'],
  'ww2:operation-reinhard': ['de', 'en'],
  'ww2:papuan-carriers': ['en'],
  'ww2:raid-on-drvar': ['de', 'en'],
  'ww2:atlantic-pockets': ['de'],
  'ww2:putten-raid': ['de'],
  'ww2:sigmaringen': ['de'],
  'ww2:women-shorn-in-public': ['en'],
  // The article is about more than the event, or about something next to it. Or our title already has
  // the name that most people know.
  'holocaust:bulgaria-keeps-its-jews': ['en'],
  'holocaust:children-of-bullenhuser-damm': ['de', 'en'],
  'holocaust:deportation-of-the-jews-of-thrace': ['en'],
  'holocaust:exodus-1947': ['de', 'en'],
  'holocaust:first-ghetto-in-piotrkow': ['de', 'en'],
  'holocaust:first-prisoners-at-dachau': ['de', 'en'],
  'holocaust:frankfurt-auschwitz-trial': ['de'],
  'holocaust:gas-van-of-sajmiste': ['de', 'en'],
  'holocaust:hitlers-threat-of-annihilation': ['en'],
  'holocaust:iasi-pogrom': ['de'],
  'holocaust:kindertransport': ['de', 'en'],
  'holocaust:persecution-of-gay-men': ['de'],
  'holocaust:refuge-in-shanghai': ['de', 'en'],
  'holocaust:trains-from-westerbork': ['de', 'en'],
  'africa:algeria-independence': ['de', 'en'],
  'africa:congo-free-state': ['de', 'en'],
  'africa:eritrea-independence': ['de', 'en'],
  'africa:fall-of-sokoto': ['en'],
  'africa:france-takes-madagascar': ['de', 'en'],
  'africa:ghana-independence': ['de', 'en'],
  'africa:guinea-bissau-independence': ['en'],
  'africa:hut-tax-war': ['de'],
  'africa:marikana': ['de'],
  'africa:mauritania-abolishes-slavery': ['de', 'en'],
  'africa:mozambique-independence': ['en'],
  'africa:namibia-independence': ['en'],
  'africa:sahel-drought': ['en'],
  'africa:shark-island': ['de'],
  'africa:south-sudan-independence': ['de', 'en'],
  'africa:zimbabwe-independence': ['de', 'en'],
  'asia:akkad-falls': ['de', 'en'],
  'asia:buddhism-japan': ['de', 'en'],
  'asia:goryeo': ['de', 'en'],
  'asia:han-in-korea-and-vietnam': ['en'],
  'asia:nizamiyya': ['de', 'en'],
  'asia:quran': ['de', 'en'],
  'asia:sasanian-empire': ['de', 'en'],
  'asia:silk-road': ['de', 'en'],
  'asia:song-dynasty': ['de', 'en'],
  'asia:tarim-mummies': ['de', 'en'],
  'asia:ugarit-burns': ['de', 'en'],
  'asia:aceh-queens': ['de', 'en'],
  'asia:arakan-1784': ['de', 'en'],
  'asia:ayutthaya-burns': ['de', 'en'],
  'asia:ayutthaya-founded': ['de', 'en'],
  'asia:batavia': ['de', 'en'],
  'asia:black-death-origin': ['de', 'en'],
  'asia:daulatabad': ['de', 'en'],
  'asia:de-rhodes': ['de', 'en'],
  'asia:death-of-genghis-khan': ['en'],
  'asia:dutch-ceylon': ['en'],
  'asia:fall-of-the-ming': ['de', 'en'],
  'asia:first-saudi-state': ['de', 'en'],
  'asia:inoculation': ['de', 'en'],
  'asia:islam-in-sumatra': ['de', 'en'],
  'asia:kandy': ['de', 'en'],
  'asia:malacca': ['de', 'en'],
  'asia:maragha': ['de'],
  'asia:safed': ['de', 'en'],
  'asia:sanskrit-and-greek': ['de', 'en'],
  'asia:sinan': ['de', 'en'],
  'asia:unification-of-nepal': ['de', 'en'],
  'asia:wali-songo': ['de', 'en'],
  'asia:an-jung-geun': ['de', 'en'],
  'asia:ashio-copper-mine': ['de', 'en'],
  'asia:assam-tea': ['de', 'en'],
  'asia:bibighar-massacre': ['de', 'en'],
  'asia:birobidzhan': ['de', 'en'],
  'asia:ceylon-tea': ['en'],
  'asia:chulalongkorn-reforms': ['de', 'en'],
  'asia:coolie-trade': ['de', 'en'],
  'asia:damascus-1860': ['de', 'en'],
  'asia:dar-al-fonun': ['de', 'en'],
  'asia:destruction-of-vientiane': ['de', 'en'],
  'asia:discovery-of-umami': ['de', 'en'],
  'asia:dunhuang-library-cave': ['en'],
  'asia:execution-of-bhagat-singh': ['de', 'en'],
  'asia:execution-of-the-bab': ['de', 'en'],
  'asia:first-cultured-pearl': ['de', 'en'],
  'asia:first-train-in-india': ['de', 'en'],
  'asia:founding-of-vladivostok': ['de', 'en'],
  'asia:germany-takes-kiautschou': ['de', 'en'],
  'asia:ino-maps-japan': ['de', 'en'],
  'asia:jose-rizal': ['de', 'en'],
  'asia:journey-to-the-east': ['de', 'en'],
  'asia:kenesary-revolt': ['en'],
  'asia:kolyma-camps': ['de', 'en'],
  'asia:letters-of-kartini': ['de', 'en'],
  'asia:lu-xun-diary-of-a-madman': ['de', 'en'],
  'asia:massacres-in-baku': ['de', 'en'],
  'asia:new-delhi-inaugurated': ['de', 'en'],
  'asia:oil-at-masjed-soleyman': ['de', 'en'],
  'asia:old-summer-palace': ['de', 'en'],
  'asia:oshio-rebellion': ['de', 'en'],
  'asia:republic-of-turkey': ['de', 'en'],
  'asia:reza-shah-crowned': ['de', 'en'],
  'asia:rubber-in-malaya': ['de', 'en'],
  'asia:russia-takes-tashkent': ['de', 'en'],
  'asia:saya-san-rebellion': ['de', 'en'],
  'asia:shamil-surrenders': ['de', 'en'],
  'asia:singapore-1819': ['en'],
  'asia:tel-aviv-founded': ['de', 'en'],
  'asia:vietnam-united-1802': ['de', 'en'],
  'asia:wallace-in-the-malay-archipelago': ['de', 'en'],
  'asia:white-rajah-of-sarawak': ['de', 'en'],
  'americas:andersonville': ['de'],
  'americas:air-traffic-controllers-strike': ['en'],
  'americas:alaska-and-hawaii': ['en'],
  'americas:canadas-apology-for-residential-schools': ['de', 'en'],
  'americas:costa-rica-abolishes-its-army': ['en'],
  'americas:covid-19-in-the-americas': ['de', 'en'],
  'americas:dominican-intervention': ['en'],
  'americas:election-of-allende': ['de', 'en'],
  'americas:election-of-lula': ['en'],
  'americas:fall-of-duvalier': ['de', 'en'],
  'americas:first-report-on-aids': ['en'],
  'americas:founding-of-google': ['de'],
  'americas:medicare-in-canada': ['en'],
  'americas:murder-of-archbishop-romero': ['de', 'en'],
  'americas:newfoundland-joins-canada': ['en'],
  'americas:nobel-prize-for-norman-borlaug': ['de', 'en'],
  'americas:personal-computer': ['de', 'en'],
  'americas:polio-eradicated-in-the-americas': ['en'],
  'americas:black-loyalists-leave-new-york': ['en'],
  'americas:chaco-canyon': ['de', 'en'],
  'americas:eruption-of-mount-pelee': ['de'],
  'americas:founding-of-the-naacp': ['de'],
  'americas:maximilian': ['de', 'en'],
  'event:building-of-the-berlin-wall': ['de', 'en'],
  'event:fall-of-the-berlin-wall': ['de'],
  'americas:sinking-of-the-maine': ['en'],
  'americas:women-in-the-war-factories': ['de', 'en'],
  'milestone:columbus-landfall': ['de', 'en'],
  'milestone:da-gama-india': ['en'],
  'milestone:treasure-voyages': ['de'],
  'rome:assassination-of-caesar': ['de'],
  'rome:end-of-the-kings': ['de'],
  'rome:first-slave-war': ['de'],
  'rome:great-persecution': ['de'],
  'ww2:anglo-polish-alliance': ['de'],
  'ww2:arrest-of-the-white-rose': ['de', 'en'],
  'ww2:auschwitz-birkenau': ['de', 'en'],
  'ww2:battle-for-rome-1943': ['en'],
  'ww2:battle-for-the-rhineland': ['de', 'en'],
  'ww2:battle-of-salerno': ['de', 'en'],
  'ww2:battle-of-tarawa': ['de'],
  'ww2:battle-of-the-caucasus': ['de'],
  'ww2:bombing-of-barcelona-1938': ['de'],
  'ww2:bombing-of-milan-1943': ['en'],
  'ww2:bombing-of-pforzheim': ['en'],
  'ww2:bombing-of-rome': ['en'],
  'ww2:bombing-of-sofia': ['de', 'en'],
  'ww2:bombing-of-warsaw-25-september': ['en'],
  'ww2:bombing-war-in-europe': ['en'],
  'ww2:consecration-of-coventry-cathedral': ['de'],
  'ww2:death-of-lydia-litvyak': ['de', 'en'],
  'ww2:declarations-of-war-on-germany': ['de', 'en'],
  'ww2:deportation-of-the-hungarian-jews': ['en'],
  'ww2:destruction-of-anogeia-and-amari': ['en'],
  'ww2:first-kamikaze-attacks': ['de', 'en'],
  'ww2:independence-of-the-philippines': ['en'],
  'ww2:japanese-coup-in-indochina': ['de'],
  'ww2:landing-on-bougainville': ['de', 'en'],
  'ww2:primo-levi-deported-from-fossoli': ['de', 'en'],
  'ww2:raf-battle-of-berlin': ['en'],
  'ww2:raid-on-mannheim-1940': ['de', 'en'],
  'ww2:reconsecration-of-the-frauenkirche': ['en'],
  'ww2:sinking-of-the-tanais': ['en'],
  'ww2:soviet-landings-on-sakhalin-and-the-kurils': ['en'],
  'ww2:stampede-in-genoa': ['en'],
  'ww2:thousand-bomber-raid-on-cologne': ['en'],
  'ww2:vietnamese-independence': ['de', 'en'],
  'ww2:destruction-of-the-krakow-ghetto': ['de', 'en'],
  'ww2:destruction-of-the-minsk-ghetto': ['de', 'en'],
  'ww2:destruction-of-the-vilnius-ghetto': ['de', 'en'],
  'ww2:end-of-the-siege-of-leningrad': ['de', 'en'],
  'ww2:end-of-the-third-republic': ['de'],
  'ww2:five-days-of-freedom-in-tallinn': ['de', 'en'],
  'ww2:gardelegen-massacre': ['de'],
  'ww2:landing-at-novorossiysk': ['de'],
  'ww2:liberation-of-lviv': ['de', 'en'],
  'ww2:liberation-of-oryol-and-belgorod': ['de', 'en'],
  'ww2:massacre-of-klooga': ['de', 'en'],
  'ww2:normandy-landings': ['de', 'en'],
  'ww2:occupation-of-prague': ['en'],
  'ww2:pegasus-bridge': ['en'],
  'ww2:saar-offensive': ['de'],
  'ww2:sinking-of-the-athenia': ['en'],
  'ww2:sinking-of-the-elli': ['en'],
  'ww2:sinking-of-the-lancastria': ['en'],
  'ww2:soviet-invasion-front': ['de', 'en'],
  'ww2:surrender-in-tunisia': ['de', 'en'],
  'ww2:uprising-in-northern-italy': ['en'],
};

/** Words that do not tell one name from another. */
const SMALL = new Set(
  'der die das des dem den von vom bei beim am an auf im in um und zum zur the of at on in and to'.split(
    ' ',
  ),
);

/** Words that many events share. Two names with nothing else in common mean the same place in two spellings. */
const COMMON = new Set(
  'battle siege massacre schlacht belagerung massaker second zweite krieg war operation'.split(' '),
);

/**
 * The name under which an encyclopedia has the event, if our title says it differently. "Napoleon
 * sells Louisiana" tells more, but people look for the Louisiana Purchase.
 */
export function knownName(record: Named, locale: Locale): string | null {
  // Without a Wikidata id the article is only about something close.
  const article = record.links?.wikidata && record.links.wikipedia?.[locale];
  if (!article || NOT_OURS[record.id]?.includes(locale)) return null;
  const name = article.replace(/ \([^)]*\)$/, '').replaceAll("'", '’');
  return within(name, tr(record.title, locale)) ? null : name;
}

/** Both names if there is room, because one is looked for and the other one tells. */
export function searchTitles(title: string, known: string | null): string[] {
  if (!known) return [title];
  const likeness = alike(title, known);
  const there = new Set(wordsOf(title));
  const shared = wordsOf(known).some((word) => there.has(word) && !COMMON.has(word));
  // Our spelling stays: "Battle of Kyiv" and not "Battle of Kiev".
  if (likeness > 0.6 && !shared) return [title];
  // "Battle of Bunker Hill: Bunker Hill" would say the same twice.
  if ((likeness > 0.5 && shared) || within(title, known)) return [known, title];
  return title.includes(':') ? [known, title] : [`${known}: ${title}`, known, title];
}

const wordsOf = (name: string) =>
  (
    name
      .toLowerCase()
      .replaceAll('’', '')
      .replaceAll("'", '')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => !SMALL.has(word));

/** Whether every word of the first name also stands in the second one. */
function within(name: string, other: string): boolean {
  const there = new Set(wordsOf(other));
  return wordsOf(name).every((word) => there.has(word));
}

/** How many pairs of letters two names share, from 0 to 1. */
function alike(a: string, b: string): number {
  const [x, y] = [pairs(a), pairs(b)];
  const shared = [...x].filter((pair) => y.has(pair)).length;
  return (2 * shared) / (x.size + y.size || 1);
}

function pairs(name: string): Set<string> {
  return new Set(
    wordsOf(name).flatMap((word) => Array.from(word).map((c, i) => c + (word[i + 1] ?? ''))),
  );
}
