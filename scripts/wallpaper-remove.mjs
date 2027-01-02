// Take a live wallpaper off the server, given its address.
//
//   npm run wallpaper:remove -- 'https://…/w/<secret>.png?size=…'
//
// For the site's owner, when an address is reported: someone who holds an
// edit key can store any colours they like, and a calendar's squares can be
// made to spell something. The address is all a report needs to contain, and
// it is all this needs. Nothing stored can be read without it, so there is no
// way to look through what is there.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Where the server files the record for an address, or for the secret alone. As recordIdOf in src/wallpaper/codec.ts. */
export function recordIdFor(address) {
  const match = /(?:^|\/w\/)([A-Za-z0-9_-]{32})(?:\.png)?(?:[?#].*)?$/.exec(String(address).trim());
  if (!match) return null;
  return createHash('sha256').update(`yliw wallpaper id\n${match[1]}`).digest('base64url');
}

/** The statement that removes one record. */
export function removalOf(id) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(id)) throw new Error('Not a record id.');
  return `DELETE FROM wallpapers WHERE id = '${id}'`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const id = recordIdFor(process.argv[2] ?? '');
  if (!id) {
    console.error("Give the wallpaper's address, in quotes: npm run wallpaper:remove -- 'https://…/w/….png?size=…'");
    process.exit(1);
  }
  // The id is 43 letters, digits, - and _, checked above, so it can sit in the statement as it is.
  const result = spawnSync('npx', ['wrangler', 'd1', 'execute', 'yliw-wallpapers', '--remote', '--yes', '--command', removalOf(id)], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log('Done. The address now answers "There is no wallpaper at this address."');
}
