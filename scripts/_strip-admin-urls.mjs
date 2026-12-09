import fs from 'node:fs';
import path from 'node:path';

const files = [];
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(astro|ts)$/.test(e.name)) files.push(p);
  }
}
walk('src/pages/admin');
files.push('src/admin/upload.ts');
files.push('src/components/admin/AdminLayout.astro');

let changed = 0;
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  const orig = s;
  // Browser URL paths only: quoted/template literals starting with /admin/
  s = s.replace(/(["'`])\/admin\//g, '$1/');
  s = s.replace(/(["'`])\/api\/admin\//g, '$1/api/');
  s = s.replace(/(["'`])\/api\/admin(["'`])/g, '$1/api$2');
  if (s !== orig) {
    fs.writeFileSync(f, s);
    changed++;
    console.log('updated', f);
  }
}
console.log('files changed:', changed);
