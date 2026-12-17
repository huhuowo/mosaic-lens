// SPDX-License-Identifier: MIT
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {alphabet,variants}=require('../engine.js');

test('script preference changes order, never the repertoire',()=>{
  const merged=alphabet('han'), sc=alphabet('hans'), tc=alphabet('hant');
  assert.equal(merged.length,5284);
  for(const a of [sc,tc]){
    assert.equal(a.length,merged.length);
    assert.deepEqual(new Set(a),new Set(merged));
  }
  for(const c of '订单與訂單 09.Za，發髮后後台臺颱𰰡')assert.ok(merged.includes(c),c);
  for(const [s,t] of ['发髮','发發','订訂','单單','与與','台臺','后後']){
    assert.ok(sc.indexOf(s)<sc.indexOf(t));
    assert.ok(tc.indexOf(t)<tc.indexOf(s));
  }
  assert.deepEqual(alphabet('han','𠀀𠀀 𰰡'),merged.concat('𠀀'));
});
test('Unihan preserves one-to-many, self variants and code point positions',()=>{
  assert.deepEqual(variants('𠀀A 发髮後').filter(x=>x.position>3),[
    {position:4,char:'发',simplified:'',traditional:'發髮'},
    {position:5,char:'髮',simplified:'发',traditional:''},
    {position:6,char:'後',simplified:'后',traditional:''}
  ]);
  assert.equal(variants('台')[0].traditional,'台檯臺颱');
  assert.equal(variants('后')[0].traditional,'后後');
  assert.deepEqual(variants('ABC 9!?'),[]);
  const {s2t,t2s}=globalThis.MosaicVariantData;
  assert.equal(Object.keys(s2t).length,6462);
  assert.equal(Object.keys(t2s).length,6511);
});
