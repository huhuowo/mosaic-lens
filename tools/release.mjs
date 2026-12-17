// SPDX-License-Identifier: MIT
// Assemble local artifacts from a committed tree. Never push or publish here.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const read=path=>readFile(join(root,path),'utf8');
const [version,option]=process.argv.slice(2);
if(!/^v\d+\.\d+\.\d+$/.test(version)||option && option!=='--check')
  throw Error('Usage: node tools/release.mjs vX.Y.Z [--check]');
const base='https://github.com/huhuowo/mosaic-lens';
const sections=(await read('CHANGELOG.md')).split(/^## /m);
const [heading,...body]=(sections[1]||'').split('\n');
if(!heading.startsWith('['+version+']('+base+'/releases/tag/'+version+')') ||
   !body.some(line=>line.startsWith('- ')))
  throw Error('Add the release as the first dated entry in CHANGELOG.md with a summary.');
for(const path of ['README.md','README.en.md']){
  const doc=await read(path);
  if(doc.match(/\*\*(v\d+\.\d+\.\d+)\*\*/)?.[1]!==version || !doc.includes('](CHANGELOG.md)'))
    throw Error('Update the release summary and changelog link in '+path);
}
console.log(version,'matches CHANGELOG.md and both READMEs.');
if(option!=='--check'){
  if(git('status','--porcelain')) throw Error('Commit reviewed changes before packaging.');
  await import('../build.mjs');
  git('archive','--format=zip','--prefix=mosaic-lens/','-o','dist/mosaic-lens-skill.zip',
      'HEAD','SKILL.md','agents','LICENSE','grid.js','python');
  const sums=[];
  for(const file of ['mosaic-lens.html','mosaic-lens-skill.zip']){
    const bytes=await readFile(join(root,'dist',file));
    sums.push(createHash('sha256').update(bytes).digest('hex')+'  '+file);
  }
  await writeFile(join(root,'dist/SHA256SUMS.txt'),sums.join('\n')+'\n');
  const tag=base+'/blob/'+version+'/';
  await writeFile(join(root,'dist/release-notes.md'),body.join('\n').trim()+
    '\n\n[使用说明]('+tag+'README.md) · [历次更新]('+tag+'CHANGELOG.md)\n');
  console.log('Prepared dist/ at',git('rev-parse','HEAD'));
}
