// SPDX-License-Identifier: MIT
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {alphabet}=require('../engine.js');
const {parsePattern}=require('../mixed.js');

test('data alphabets keep real spaces, case, punctuation and extra characters',()=>{
  const ascii=Array.from({length:95},(_,i)=>String.fromCharCode(32+i));
  assert.deepEqual(alphabet('ascii'),ascii);
  assert.equal(alphabet('mixed').length,3876);
  for(const ch of '，。￥-%. #09')assert.ok(alphabet('numeric').includes(ch));
  assert.equal(alphabet('numeric').includes('A'),false);
  assert.deepEqual(alphabet('ascii',' a\t中中𠀀\n'),[...ascii,'中','𠀀']);
});
test('format literals are explicit, preserve spaces and count Unicode code points',()=>{
  assert.deepEqual(parsePattern(' 汉Aa@#?-. ',10),['= ','汉','A','a','@','#','?','=-','=.','= ']);
  assert.deepEqual(parsePattern('\\A\\#\\?\\\\𠀀',5),['=A','=#','=?','=\\','=𠀀']);
  assert.deepEqual(parsePattern('',2),['?','?']);
  assert.throws(()=>parsePattern('abc\\',3));
  assert.throws(()=>parsePattern('  ',1));
});
