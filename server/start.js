import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApi } from './api.js';
import { openDatabase } from './database.js';
import { createHttpServer, publicEndpoint } from './http.js';
import { withAccess } from './access.js';
import { filename } from './paths.js';

const port = Number(process.env.PORT ?? 3127);
const endpoint = publicEndpoint(process.env.PORSI_PUBLIC_ORIGIN);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT.');
mkdirSync(dirname(filename), { recursive: true });
const db = openDatabase(filename);
if (endpoint && !db.accounts.enabled()) {
  db.close();
  throw Error('Set up the owner locally in Settings → Team access before configuring an HTTPS origin.');
}
const server = createHttpServer(withAccess(createApi(db), db.accounts), endpoint);
server.once('error', err => {
  db.close();
  console.error(err.code === 'EADDRINUSE'
    ? 'Port ' + port + ' is already in use. Choose another PORT or open the existing server.'
    : err.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log('Porsi · http://127.0.0.1:' + server.address().port + '/');
  console.log('SQLite · ' + filename);
  if (endpoint) console.log('Allowed HTTPS proxy origin · ' + endpoint.origin);
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => db.close());
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
