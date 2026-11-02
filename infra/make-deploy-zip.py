# Builds the App Service deployment zip with forward-slash paths. Usage: python -I infra/make-deploy-zip.py <app dir> <out.zip>
import os, sys, zipfile
root, out = sys.argv[1], sys.argv[2]
EXCLUDE_FILES = {'data.db', 'data.db-shm', 'data.db-wal', '.env'}
EXCLUDE_DIRS = {os.path.join('server', d) for d in ('test', 'scripts', 'sql')}
count = 0
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for top in ('dist', 'server'):
        for dirpath, dirnames, filenames in os.walk(os.path.join(root, top)):
            rel_dir = os.path.relpath(dirpath, root)
            dirnames[:] = [d for d in dirnames if os.path.join(rel_dir, d) not in EXCLUDE_DIRS]
            for f in filenames:
                if top == 'server' and rel_dir == 'server' and f in EXCLUDE_FILES:
                    continue
                arc = os.path.join(rel_dir, f).replace(os.sep, '/')
                z.write(os.path.join(dirpath, f), arc)
                count += 1
names = zipfile.ZipFile(out).namelist()
print(f'{count} files; backslash entries: {sum(1 for n in names if chr(92) in n)}')
for must in ('dist/index.html', 'server/index.js', 'server/data/pool.js', 'server/node_modules/mssql/package.json'):
    print(('ok      ' if must in names else 'MISSING ') + must)
for banned in ('server/data.db', 'server/.env', 'server/scripts/access-harness.js', 'server/sql/001_schema.sql'):
    print(('LEAKED  ' if banned in names else 'absent  ') + banned)
