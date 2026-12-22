import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readStates } from '../build/territories.ts';
import { loadAtlas } from '../load.ts';
import { cached, request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

interface Labels {
  labels: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
}

/**
 * German names for states of a dataset that only has English ones. Its Wikidata links
 * sometimes point to a successor or a ruling house, so a label is only taken over if
 * the English name of the item really is the name used in the dataset.
 */
export async function importStateNames(dataset: string): Promise<string> {
  const atlas = await loadAtlas();
  const states = await readStates(atlas, dataset);
  const ids = [...new Set(states.flatMap((s) => (s.wikidata ? [s.wikidata] : [])))];
  const entities = new Map<string, Labels>();
  for (let i = 0; i < ids.length; i += 50) {
    const params = new URLSearchParams({
      action: 'wbgetentities',
      format: 'json',
      languages: 'de|en',
      props: 'labels|aliases',
      ids: ids.slice(i, i + 50).join('|'),
    });
    const url = `https://www.wikidata.org/w/api.php?${params}`;
    const body = JSON.parse(await cached(url, async () => (await request(url)).text())) as {
      entities: Record<string, Labels>;
    };
    for (const [id, entity] of Object.entries(body.entities)) entities.set(id, entity);
  }
  const names: Record<string, { de: string }> = {};
  const missing: string[] = [];
  for (const { name, wikidata, weight } of states.sort((a, b) => b.weight - a.weight)) {
    const entity = entities.get(wikidata ?? '');
    const english = [entity?.labels.en?.value, ...(entity?.aliases?.en ?? []).map((a) => a.value)];
    const de = entity?.labels.de?.value;
    if (de && english.some((e) => e && plain(e) === plain(name))) names[name] = { de };
    else
      missing.push(
        `${name}\t${wikidata ?? ''}\t${entity?.labels.en?.value ?? ''}\t${de ?? ''}\t${Math.round(weight)}`,
      );
  }
  const sorted = Object.fromEntries(
    Object.entries(names).sort(([a], [b]) => a.localeCompare(b, 'en')),
  );
  await writeFile(
    path.join(DATASETS_DIR, dataset, 'names.wikidata.json'),
    `${JSON.stringify(sorted, null, 2)}\n`,
  );
  return `${Object.keys(names).length} of ${states.length} names, without a match:\n${missing.join('\n')}`;
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/^the /, '')
    .replace(/[^a-z0-9]+/g, '');
