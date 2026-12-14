// What one phone must send when it first meets the cloud copy: pure, so it can be tested without a network.

/** One stored row in the cloud: a record (`e` = store), a setting (`e` = 'kv') or a deletion (`x`). */
export type CloudDoc = { e: string; k: string; j: string | null; t: string; x: boolean; by?: string };

export const docId = (e: string, k: string) => `${e}~${k}`.replace(/\//g, '_');

/** Local records the cloud lacks, or holds an older copy of, or deleted before they were last edited. */
export function recordsToSend(local: Record<string, { id: string; updated_date?: string }[]>, remote: Map<string, CloudDoc>) {
  const out: { e: string; rec: any }[] = [];
  for (const [e, rows] of Object.entries(local)) {
    for (const rec of rows ?? []) {
      const d = remote.get(docId(e, rec.id));
      const mine = String(rec.updated_date ?? '');
      if (!d || mine > d.t) out.push({ e, rec });
    }
  }
  return out;
}

/** Settings this phone holds that the cloud does not have yet (a setting the cloud has wins on first link). */
export function settingsToSend(local: Record<string, unknown>, remote: Map<string, CloudDoc>) {
  return Object.entries(local).filter(([k, v]) => v !== undefined && !remote.has(docId('kv', k)));
}
