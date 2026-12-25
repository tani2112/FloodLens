import { readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => f.parentPath.slice(4) + '/' + f.name)
  .sort();
const hash = createHash('sha256');
for (const name of files) hash.update(name).update(readFileSync('dist' + name));
const version = 'fl-app-' + hash.digest('hex').slice(0, 16);
writeFileSync(
  'dist/sw.js',
  `
const version='${version}', files=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('fl-app-')&&k!==version).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;
 const key=e.request.mode==='navigate'&&/^\\/(?:$|simulations|validation|study-areas|comparison|case-studies|projects|about)/.test(u.pathname)?'/index.html':u.pathname;
 if(files.includes(key))e.respondWith(caches.open(version).then(c=>c.match(key)).then(r=>r||fetch(e.request)));
});
`
);
