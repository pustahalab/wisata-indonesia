
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PartnerSubmission } from '../partner-types';

export type Stored = PartnerSubmission & {
  files: Record<string, string>;
  fileMeta?: Record<string, { name: string; type: string }>;
  requiredKeys: string[];
};

const dir = join(process.cwd(), '.mock-data');
const path = join(dir, 'kyc.json');

export async function readAll(): Promise<Stored[]> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

let queue: Promise<unknown> = Promise.resolve();

export function change<T>(fn: (rows: Stored[]) => T): Promise<T> {
  const task = queue.then(async () => {
    const rows = await readAll();
    const result = fn(rows);

    await mkdir(dir, { recursive: true });
    const temp = join(dir, randomUUID() + '.tmp');

    await writeFile(temp, JSON.stringify(rows), { mode: 0o600 });
    await rename(temp, path);

    return result;
  });

  queue = task.catch(() => undefined);
  return task;
}

export function publicRow(row: Stored): PartnerSubmission {
  return {
    id: row.id,
    businessName: row.businessName,
    partnerType: row.partnerType,
    status: row.status,
    createdAt: row.createdAt,
    documents: row.documents,
    rejectionReason: row.rejectionReason,
  };
}
