import { parseArgs } from 'node:util';

const HELP = `atlas <command>

  validate              check every record, source and reference
  build                 compile data/ into build/atlas
  schema                write JSON Schemas to data/schema (editor completion)
  import borders        refresh data/datasets/borders-europe-1936
  import weather        refresh data/datasets/weather-1939-09
  import events         refresh data/datasets/world-events
  import names          refresh German state names in data/datasets/borders-world
`;

const { positionals } = parseArgs({ allowPositionals: true });
const [command, target] = positionals;

const imports: Record<string, () => Promise<string>> = {
  borders: async () =>
    (await import('./import/openhistoricalmap.ts')).importOpenHistoricalMap('borders-europe-1936'),
  weather: async () =>
    (await import('./import/weather.ts')).importWeather(
      'weather-1939-09',
      '1939-08-31',
      '1939-10-07',
    ),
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
