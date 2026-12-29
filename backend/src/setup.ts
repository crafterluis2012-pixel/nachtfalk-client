// Erzeugt den Admin-Schlüssel. Gespeichert wird nur seine Prüfsumme; der Schlüssel erscheint genau einmal.
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './app.ts';

const env = join(dirname(dirname(fileURLToPath(import.meta.url))), '.env');
if (existsSync(env) && !process.argv.includes('--neu')) {
  console.log('Das Backend ist schon eingerichtet. Neuen Admin-Schlüssel erzeugen:  npm run setup -w backend -- --neu');
} else {
  const key = randomBytes(24).toString('base64url');
  writeFileSync(env, `ADMIN_KEY_HASH=${await sha256(key)}\nSESSION_SECRET=${randomBytes(32).toString('hex')}\nPORT=8787\n`, { mode: 0o600 });
  console.log(`\nDein Admin-Schlüssel (jetzt sicher aufbewahren, er wird nicht noch einmal angezeigt):\n\n  ${key}\n\nStarten:  npm run backend\n`);
}
