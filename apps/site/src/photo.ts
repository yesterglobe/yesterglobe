import { stat } from 'node:fs/promises';

/** Gives the file of a picture from Wikimedia Commons, or null if it cannot be had right now. */
export type Pictures = (name: string, width: number) => Promise<string | null>;

/** WhatsApp leaves out previews that are larger, and others get slow. */
export const LARGEST = 300_000;

/** The widest version of a photo that messengers still show. */
export async function previewOf(pictures: Pictures, name: string): Promise<string | null> {
  for (const width of [960, 500]) {
    const file = await pictures(name, width);
    if (!file) return null;
    if ((await stat(file)).size <= LARGEST) return file;
  }
  return null;
}
