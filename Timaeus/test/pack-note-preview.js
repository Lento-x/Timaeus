/* Make a sibling preview without running it or overwriting a previous build.
 * Usage: node test/pack-note-preview.js notes-1226 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {APP_DIR} = require('../tools/pack');
const sample = require('./note-sample');
const root = path.resolve(__dirname,'..');
const name = process.argv[2] || '';
if (!/^notes-[a-zA-Z0-9-]+$/.test(name)) throw new Error('Provide a new release folder named notes-<suffix>.');
const release = path.join(root,'release');
const folder = path.join(release,name);
const out = path.join(folder,'preview');
fs.mkdirSync(folder,{recursive:true});
if (path.relative(fs.realpathSync(release),fs.realpathSync(folder))!==name)
  throw new Error('Unexpected preview directory');
fs.mkdirSync(out);
const run = spawnSync(process.execPath,[path.join(root,'tools','pack.js'),'--out',out],
  {cwd:root,windowsHide:true,stdio:'inherit'});
if (run.error) throw run.error;
if (run.status!==0) process.exit(run.status ?? 1);
const bundle = path.join(out,APP_DIR);
const app = path.join(bundle,'resources','app');
const manifest = path.join(app,'package.json');
const pkg = JSON.parse(fs.readFileSync(manifest,'utf8'));
if (pkg.main!=='electron/main.js' || !fs.existsSync(path.join(app,'electron','note-worker.js')))
  throw new Error('Unexpected build');
pkg.main = 'electron/note-preview-entry.js';
pkg.name = 'timaeus-notes-preview';
pkg.productName = 'Timaeus Notes Preview';
fs.copyFileSync(path.join(__dirname,'note-preview-entry.js'),path.join(app,pkg.main),fs.constants.COPYFILE_EXCL);
fs.writeFileSync(manifest,JSON.stringify(pkg,null,2)+'\n');
const exe = path.join(bundle,'Timaeus-Notes-Preview.exe');
fs.renameSync(path.join(bundle,'Timaeus.exe'),exe);
const library = path.join(folder,'示例笔记库');
fs.mkdirSync(library);
for (const [file,text] of Object.entries({...sample(),...require('./note-reading-sample')()})) {
  const target = path.join(library,file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,text,{flag:'wx'});
}
fs.copyFileSync(path.join(root,'笔记关联.md'),path.join(folder,'试读指南.md'),fs.constants.COPYFILE_EXCL);
console.log('Preview',exe);
console.log('Fixture',library);
