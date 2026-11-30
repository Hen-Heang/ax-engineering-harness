import { mkdir, rm } from 'node:fs/promises';
import { REPOS, SCRATCH } from './support';

/** Every run starts from no records at all. */
export default async function globalSetup(): Promise<void> {
  await rm(SCRATCH, { recursive: true, force: true });
  await mkdir(REPOS, { recursive: true });
}
