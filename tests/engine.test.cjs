// SPDX-License-Identifier: MIT
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {alphabet,summarize,geometry}=require('../engine.js');

test('coverage and custom supplementary characters',()=>{
  assert.equal(alphabet('common').length,3755);
  assert.equal(alphabet('basic').length,20992);
  assert.equal(alphabet('extended').length,27584);
  assert.deepEqual(alphabet('custom','甲 乙 𠀀 乙'),['甲','乙','𠀀']);
  assert.throws(()=>alphabet('custom',''));
});

test('rank is independent of answer, including ties outside the display limit',()=>{
  const items=Array.from('𠀀'+alphabet('common').slice(0,80).join(''),(char,i)=>({char,loss:i===30?2:1}));
  const last=items[80].char, unique=items[30].char;
  const row=summarize([items],[{cells:[0,0]}]).results[0];
  assert.equal(row.top.length,24);
  assert.equal(row.ties,80);
  assert.equal([...row.peers].length,80);
  assert.ok(row.peers.includes(last)&&!row.peers.includes(unique));
  assert.deepEqual(row.lookup('𠀀'),{rank:1,ties:80});
  assert.deepEqual(row.lookup(last),{rank:1,ties:80});
  assert.deepEqual(row.lookup(unique),{rank:81,ties:1});
  assert.equal(row.lookup(''),null);
});

test('flat input is not a result, full blocks assigned once per sample',()=>{
  const image={width:40,height:40,data:new Uint8ClampedArray(40*40*4).fill(255)};
  const p={count:2,size:18,advance:20,baseline:26,x:0,pitch:10,ox:0,oy:0,fg:0,bg:255,mode:'corner'};
  assert.throws(()=>geometry(image,p),/同色/);
  for(let y=10;y<20;y++) for(let x=0;x<10;x++){
    const k=(40*y+x)*4; image.data.fill(0,k,k+3);
  }
  for(const mode of ['mean','center','corner']){
    const slots=geometry(image,{...p,mode});
    assert.deepEqual(slots.map(s=>s.cells.length),[8,8]);
    assert.equal(slots[0].cells.filter(c=>c.value===0).length,1);
    assert.ok(slots[1].cells.every(c=>c.value===255));
  }
});
