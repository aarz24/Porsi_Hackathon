import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const filename = process.env.PORSI_DB
  ? resolve(process.env.PORSI_DB)
  : fileURLToPath(new URL('../data/porsi.sqlite', import.meta.url));
