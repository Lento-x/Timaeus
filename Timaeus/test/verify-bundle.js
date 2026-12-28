'use strict';

// Identify a portable build by all its files. Electron keeps the application
// outside the executable. Also check the shipped sources against a Git commit.
// Run from the app directory, with the package directory, not the .exe path.
// node test/verify-bundle.js COMMIT PACKAGE [UNZIPPED_PACKAGE [ARCHIVE]]
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const git = (...args) => execFileSync('git',args,{cwd:path.resolve(__dirname,'..'),windowsHide:true});
const hex = data => createHash('sha256').update(data).digest('hex');

function bundle(directory) {
  const paths = fs.readdirSync(directory,{recursive:true}).map(name=>name.split(path.sep).join('/')).sort();
  const manifest = createHash('sha256');
  let files = 0, bytes = 0;
  for (const name of paths) {
    const file = path.join(directory,name);
    const stat = fs.lstatSync(file);
    if (stat.isDirectory()) continue;
    assert(stat.isFile(), 'Not a regular file: ' + name);
    assert(!/^resources\/app\/(?:test|samples|release|\.git|\.timaeus-pack-[^/]+)\//i.test(name),'Unexpected ' + name);
    manifest.update(name + '\0' + hex(fs.readFileSync(file)) + '\n');
    files++;
    bytes += stat.size;
  }
  return {files,bytes,sha256:manifest.digest('hex')};
}

function sources(directory,commit) {
  const root = path.join(directory,'resources','app');
  const entries = git('ls-tree','-rz',commit,'--','js','css','electron','assets','index.html','package.json','README.md','README.en.md','笔记关联.md');
  const config = JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const checked = [];
  for (const entry of entries.toString().split('\0')) {
    if (!entry) continue;
    const [meta,name] = entry.split('\t');
    if (name === 'assets/make_icon.py') continue;
    const [,type,id] = meta.split(' ');
    assert.equal(type,'blob');
    const bytes = fs.readFileSync(path.join(root,name));
    // Git for Windows may check out text with CRLF. Compare canonical
    // content here, exact bytes in the independent directory fingerprint.
    const canonical = bytes.includes(0) ? bytes : Buffer.from(bytes.toString().replace(/\r\n/g,'\n'));
    const hash = createHash(id.length===64?'sha256':'sha1').update('blob '+canonical.length+'\0').update(canonical);
    assert.equal(hash.digest('hex'),id,'Differs from commit: '+name);
    checked.push(name);
  }
  for (const expected of ['index.html','package.json','electron/main.js','js/app.js','css/app.css']) {
    assert(checked.includes(expected),'Missing from Git: '+expected);
  }
  const dependencies = {};
  for (const name of Object.keys(config.dependencies)) {
    const file = path.join(root,'node_modules',name,'package.json');
    dependencies[name] = JSON.parse(fs.readFileSync(file,'utf8')).version;
  }
  let examples = 0;
  if (checked.includes('笔记关联.md')) {
    assert.deepEqual(fs.readFileSync(path.join(directory,'笔记关联.md')),fs.readFileSync(path.join(root,'笔记关联.md')));
    const library = path.join(directory,'示例笔记库');
    const sample = {...require('./note-sample')(),...require('./note-reading-sample')()};
    const docs = fs.readdirSync(library,{recursive:true,withFileTypes:true}).filter(e=>!e.isDirectory());
    assert.equal(docs.length,Object.keys(sample).length,'Unexpected example library contents');
    for (const [name,value] of Object.entries(sample)) {
      assert.equal(fs.readFileSync(path.join(library,name),'utf8'),value,'Example differs: '+name);
      examples++;
    }
  }
  return {checked:checked.length,examples,version:config.version,dependencies};
}

function verify(ref,directory,extracted,zip) {
  const commit = git('rev-parse','--verify','--end-of-options',ref+'^{commit}').toString().trim();
  const result = {commit,...sources(directory,commit),bundle:bundle(directory),
    executable:hex(fs.readFileSync(path.join(directory,'Timaeus.exe')))};
  if (extracted) {
    assert.notEqual(fs.realpathSync.native(extracted),fs.realpathSync.native(directory),'Use two distinct directories');
    result.extracted = bundle(extracted);
    assert.deepEqual(result.extracted,result.bundle,'Unpacked directory differs');
  }
  if (zip) result.archive = {name:path.basename(zip),bytes:fs.statSync(zip).size,sha256:hex(fs.readFileSync(zip))};
  return result;
}

console.log(JSON.stringify(verify(...process.argv.slice(2)),null,2));
