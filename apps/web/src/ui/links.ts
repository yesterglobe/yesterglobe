import type { RecordDetail } from '@atlas/format';

export const REPOSITORY = 'https://github.com/yesterglobe/yesterglobe';

/** The form on GitHub, already filled in with what it is about. */
export function correctionForm(record: string): string {
  return `${REPOSITORY}/issues/new?${new URLSearchParams({ template: 'correction.yml', record })}`;
}

/** What we wrote ourselves can also be read as a page, see apps/site. */
export function articleOf({ record, dataset }: RecordDetail, locale: string): string | null {
  if (dataset.origin !== 'curated' || record.kind.startsWith('actor')) return null;
  const folder = record.kind === 'story' ? 'stories' : 'events';
  return `/${locale}/${folder}/${record.id.replace(':', '/')}`;
}
