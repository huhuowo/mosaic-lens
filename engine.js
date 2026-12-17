/* SPDX-License-Identifier: MIT */
'use strict';
(() => {
  const range = (start, count) => Array.from({length: count}, (_, i) => String.fromCodePoint(start+i));
  if(typeof module!=='undefined' && typeof require==='function') require('./python/variants.js');
  function variants(text) {
    const {s2t,t2s}=globalThis.MosaicVariantData;
    const results=[];
    let position=0;
    for(const char of text) {
      ++position;
      if(s2t[char] || t2s[char]) results.push({position,char,simplified:t2s[char]||'',traditional:s2t[char]||''});
    }
    return results;
  }
  function hanAlphabet(kind) {
    const {s2t,t2s}=globalThis.MosaicVariantData;
    const first=kind==='hant'?s2t:kind==='hans'?t2s:null;
    const common=alphabet('common');
    // Some mappings include the source (e.g. 后 → 后後). Prefer the
    // distinct target on ties without changing the source data or the set.
    const preferred=first?common.map(c=>first[c]?.replace(c,'')||c).join(''):'';
    return preferred+common.map(c=>c+(s2t[c]||'')+(t2s[c]||'')).join('');
  }
  function alphabet(kind, extra = '') {
    const printable = range(32,95);
    const han=['han','hans','hant'].includes(kind);
    if (han || ['mixed','ascii','numeric'].includes(kind)) {
      const base=han || kind==='mixed'?[...(han?hanAlphabet(kind):alphabet('common')),...printable,...'，。！？、；：‘’“”（）【】《》…—·￥％＋－／～']:
        kind==='numeric'?[...'0123456789 .,+-/:()%#=$<>*，。：￥％']:printable;
      const set=[...new Set([...base,...extra.replace(/[\r\n\t]/g,'')])];
      if(set.length>8192) throw Error('混排字表过大，请减少补充字符。');
      return set;
    }
    let letters = [];
    if (kind === 'common') {
      // GB 2312 level one, in the order supplied by the device's text codec.
      const decoder = new TextDecoder('gb18030', {fatal: true});
      const bytes = new Uint8Array(7510);
      for (let i = 0; i < 3755; ++i) {
        bytes[2*i] = 0xb0 + Math.floor(i/94);
        bytes[2*i+1] = 0xa1 + i%94;
      }
      letters = [...decoder.decode(bytes)];
    } else if (kind === 'basic' || kind === 'extended') {
      letters = range(0x4e00, 0x5200);
      if (kind === 'extended') letters.push(...range(0x3400, 0x19c0));
    } else if (kind !== 'custom') throw Error('未知字表');
    const list = [...new Set([...letters, ...extra.replace(/\s/gu, '')])];
    if (!list.length || list.length > 32000) throw Error('请提供 1 到 32,000 个不同字符。');
    return list;
  }

  function gray({data,width},x,y) {
    const k = (y*width+x)*4;
    const light = (data[k]*299 + data[k+1]*587 + data[k+2]*114)/1000;
    return 255 - (255-light)*data[k+3]/255;
  }
  function mean(img, left, top, right, bottom) {
    let total = 0;
    for(let y=top;y<bottom;y++) for(let x=left;x<right;x++) total += gray(img,x,y);
    return total / ((right-left)*(bottom-top));
  }
  function geometry(img,p) {
    const {width,height} = img;
    const {count,x,advance,baseline,mode,size,pitch,ox,oy,fg,bg} = p;
    if (![count,x,advance,baseline,size,pitch,ox,oy,fg,bg].every(Number.isFinite) ||
        count<1 || count>48 || !Number.isInteger(count) || pitch<3 || pitch>100 ||
        size<8 || size>160 || advance<5 || advance>192 || baseline<0 || baseline>height+size ||
        fg<0 || bg<0 || fg>255 || bg>255 || Math.abs(fg-bg)<10 ||
        !['corner','center','mean'].includes(mode))
      throw Error('请检查字数、字号、字距、格距和灰度。文字与底色需要有足够反差。');
    if (x < -advance/2 || x+count*advance > width+advance/2)
      throw Error('字位超出选区。请核对字数、字距和左边距，或重新框选。');
    if (height/pitch > 60 || width/pitch > 1000)
      throw Error('选区或网格过大，请只框一行字。');
    const buckets = Array.from({length: count}, (_,i) => ({
      start:Math.floor(x+i*advance), end:Math.floor(x+(i+1)*advance), cells:[]
    }));
    const mod = n => ((n%pitch)+pitch)%pitch;
    let min=255, max=0, length=0;
    // Only use complete blocks. Neighbouring glyphs must not contaminate a mean.
    for(let j=0;;j++){
      const t=Math.round(mod(oy)+j*pitch), b=Math.round(mod(oy)+(j+1)*pitch);
      if(b>height) break;
      if(t<baseline-size*1.12-pitch || t>baseline+size*.28) continue;
      for(let i=0;;i++){
        const l=Math.round(mod(ox)+i*pitch), r=Math.round(mod(ox)+(i+1)*pitch);
        if(r>width) break;
        const u=mode==='center'?Math.floor((l+r)/2):l;
        const v=mode==='center'?Math.floor((t+b)/2):t;
        const slot=buckets.find(s=>u>=s.start && (mode==='mean'?r<=s.end:u<s.end));
        if (!slot) continue;
        const dx=Math.floor((r-l)/4),dy=Math.floor((b-t)/4);
        const value=mean(img,l+dx,t+dy,r-dx,b-dy);
        min=Math.min(min,value); max=Math.max(max,value);
        slot.cells.push({u:u-slot.start,v:v-baseline,w:mode==='mean'?r-l:1,
          h:mode==='mean'?b-t:1,l,t,r,b,value});
        length++;
      }
    }
    if (buckets.some(s=>!s.cells.length)) throw Error('有字位没有完整色块。请增加选区留白或检查取色方式和格距。');
    if (max-min<8) throw Error('有效色块几乎同色，无法区分文字。请检查选区和网格。');
    if (length>3600) throw Error('取样过多，请缩小到一段文字。');
    return buckets;
  }

  // Batch glyphs into an atlas. Read each batch once, then project it onto every
  // observed sampling pattern. The page deliberately never persists text or images.
  function atlas(font,p,slots) {
    const w=Math.ceil(Math.max(p.advance,p.size)*1.25)+8, base=Math.ceil(1.2*p.size)+4;
    const h=base+Math.ceil(.35*p.size)+4, cols=Math.max(1,Math.floor(1440/w));
    const rows=Math.max(1,Math.floor(720/h)), capacity=rows*cols;
    const area=document.createElement('canvas');
    area.width=w*cols; area.height=h*rows;
    const ctx=area.getContext('2d',{willReadFrequently:true});
    ctx.font=p.weight+' '+p.size+'px '+font.css+', sans-serif';
    ctx.textBaseline='alphabetic';
    const offsets=slots.map(({cells})=>cells.map(({u,v,w:sw,h:sh})=>{
      const points=[];
      for(let y=v;y<v+sh;y++) for(let x=u;x<u+sw;x++)
        if(x>=0 && x<w-4 && y+base>=0 && y+base<h) points.push(4*((base+y)*area.width+4+x)+3);
      return {points,divisor:sw*sh};
    }));
    function batch(chars,visitor){
      ctx.clearRect(0,0,area.width,area.height);
      chars.forEach((c,i)=>ctx.fillText(c,(i%cols)*w+4,Math.floor(i/cols)*h+base));
      const pix=ctx.getImageData(0,0,area.width,Math.ceil(chars.length/cols)*h).data;
      for(let i=0;i<chars.length;i++){
        const offset=4*((i%cols)*w+Math.floor(i/cols)*h*area.width);
        for(let j=0;j<slots.length;j++){
          const patterns=offsets[j], cells=slots[j].cells;
          let loss=0;
          const sim=visitor.values?[]:null;
          for(let k=0;k<patterns.length;k++){
            const pattern=patterns[k];
            let alpha=0;
            for (const t of pattern.points) alpha+=pix[offset+t];
            const v=p.bg+(p.fg-p.bg)*alpha/(255*pattern.divisor);
            if (sim) sim.push(v);
            loss+=(cells[k].value-v)**2;
          }
          visitor(j,chars[i],loss,sim);
        }
      }
    }
    return {batch,capacity};
  }

  async function rank(font,p,slots,chars,progress,signal) {
    const raster=atlas(font,p,slots);
    const ranked=slots.map(()=>[]);
    let tick=performance.now();
    for(let i=0;i<chars.length;i+=raster.capacity){
      signal.throwIfAborted();
      raster.batch(chars.slice(i,i+raster.capacity),(j,char,loss)=>ranked[j].push({char,loss}));
      if(performance.now()-tick>28){
        progress(Math.min(1,(i+raster.capacity)/chars.length));
        await new Promise(resolve=>setTimeout(resolve,0)); tick=performance.now();
      }
    }
    progress(1);
    return summarize(ranked,slots);
  }
  function summarize(ranked,slots){
    let loss=0,n=0;
    const results=ranked.map((a,i)=>{
      a.sort((a,b)=>a.loss-b.loss);
      const best=a[0].loss, count=slots[i].cells.length;
      loss+=best; n+=count;
      const ties=a.filter(x=>Math.abs(x.loss-best)<1e-7).length;
      const item={ties,count,score:Math.sqrt(best/count),
        top:a.slice(0,24).map(x=>({char:x.char,score:Math.sqrt(x.loss/count)}))};
      Object.defineProperty(item,'peers',{value:a.slice(0,ties).map(x=>x.char).join('')});
      const alphabet=a.map(x=>x.char).join('');
      const losses=Float64Array.from(a,x=>x.loss);
      Object.defineProperty(item,'lookup',{value(char){
        if([...char].length!==1) return null;
        const j=alphabet.indexOf(char);
        if(j<0) return null;
        const index=[...alphabet.slice(0,j)].length;
        const target=losses[index];
        let start=index,end=index+1;
        while(start>0 && target-losses[start-1]<1e-7) start--;
        while(end<losses.length && losses[end]-target<1e-7) end++;
        return {rank:start+1,ties:end-start};
      }});
      return item;
    });
    return {results,rmse:Math.sqrt(loss/n),n};
  }
  function verify(font,p,slots,line) {
    const chars=[...line];
    if(chars.length!==slots.length) throw Error('句子的字数需要与选区一致。');
    const raster=atlas(font,p,slots);
    const sims=[],errors=[];
    let sum=0,n=0;
    const visitor=(j,c,loss,sim)=>{
      if (chars[j]!==c) return;
      sims[j]=sim; errors[j]=Math.sqrt(loss/sim.length);
      sum+=loss; n+=sim.length;
    };
    visitor.values=true;
    const unique=[...new Set(chars)];
    for(let i=0;i<unique.length;i+=raster.capacity)
      raster.batch(unique.slice(i,i+raster.capacity),visitor);
    return {line,sims,errors,rmse:Math.sqrt(sum/n)};
  }
  const api={alphabet,variants,geometry,summarize,rank,verify};
  globalThis.MosaicLens=api;
  if(typeof module!=='undefined') module.exports=api;
})();
