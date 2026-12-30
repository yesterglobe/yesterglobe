import { parseArgs } from 'node:util';

const HELP = `atlas <command>

  validate              check every record, source and reference
  build                 compile data/ into build/atlas
  voice                 record the sentences of stories that have no recording yet
  schema                write JSON Schemas to data/schema (editor completion)
  import borders <id>   refresh borders-europe-1936 or borders-united-states
  import lands          refresh data/datasets/lands-united-states
  import islands <id>   refresh the islands of a dataset, e.g. borders-pacific-islands
  import peoples <id>   refresh the lands of peoples from their edges, e.g. lands-early-europe
  import weather <id>   refresh one of data/datasets/weather-*
  import ground <id>    refresh the streets and walls of a scene, e.g. berlin-wall
  import sky <id>       refresh where Moon and Sun stood during a voyage, e.g. moon-landing
  import events         refresh data/datasets/world-events
  import names          refresh German state names in data/datasets/borders-world
`;

const { positionals } = parseArgs({ allowPositionals: true });
const [command, target, dataset] = positionals;

const imports: Record<string, () => Promise<string>> = {
  borders: async () => {
    if (!dataset) throw new Error('Which one? Name a dataset, e.g. borders-united-states');
    return (await import('./import/openhistoricalmap.ts')).importOpenHistoricalMap(dataset);
  },
  lands: async () => (await import('./import/cessions.ts')).importCessions('lands-united-states'),
  islands: async () => {
    if (!dataset) throw new Error('Which ones? Name a dataset, e.g. borders-pacific-islands');
    return (await import('./import/islands.ts')).importIslands(dataset);
  },
  peoples: async () => {
    if (!dataset) throw new Error('Which ones? Name a dataset, e.g. lands-early-europe');
    return (await import('./import/peoples.ts')).importPeoples(dataset);
  },
  weather: async () => {
    if (!dataset) throw new Error('Which one? Name a dataset, e.g. weather-1940-05');
    return (await import('./import/weather.ts')).importWeather(dataset);
  },
  ground: async () => {
    if (!dataset) throw new Error('Which one? Name a dataset, e.g. berlin-wall');
    return (await import('./import/ground.ts')).importGround(dataset);
  },
  sky: async () => {
    if (!dataset) throw new Error('Which one? Name a dataset, e.g. moon-landing');
    return (await import('./import/sky.ts')).importSky(dataset);
  },
  events: async () =>
    (await import('./import/wikidata-events.ts')).importWikidataEvents('world-events'),
  names: async () => (await import('./import/state-names.ts')).importStateNames('borders-world'),
};

const started = performance.now();
try {
  if (command === 'import' && target && imports[target]) {
    console.log(`${target}\n  ${await imports[target]()}`);
  } else if (command === 'validate') {
    const { loadAtlas } = await import('./load.ts');
    const { check } = await import('./check.ts');
    const atlas = await loadAtlas();
    process.exitCode = check(atlas) ? 0 : 1;
  } else if (command === 'build') {
    const { build } = await import('./build/index.ts');
    process.exitCode = (await build()) ? 0 : 1;
  } else if (command === 'voice') {
    const { loadAtlas } = await import('./load.ts');
    const { record } = await import('./voice/record.ts');
    console.log(await record(await loadAtlas()));
  } else if (command === 'schema') {
    const { writeSchemas } = await import('./schema.ts');
    console.log(await writeSchemas());
  } else {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
if (command) console.log(`${((performance.now() - started) / 1000).toFixed(1)} s`);
