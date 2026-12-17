/* SPDX-License-Identifier: MIT */
'use strict';
(() => {
  const rules={'#':/[0-9]/, A:/[A-Z]/, a:/[a-z]/, '@':/[a-zA-Z]/, '汉':/[\u3400-\u4dbf\u4e00-\u9fff\u{20000}-\u{2ee5f}\u{30000}-\u{3347f}]/u};
  function parsePattern(text,count) {
    if(!text) return Array(count).fill('?');
    const pattern=[];let escape=false;
    for(const ch of text) {
      if(!escape && ch==='\\') {escape=true;continue;}
      pattern.push(!escape && (Object.hasOwn(rules,ch)||ch==='?')?ch:'='+ch);
      escape=false;
    }
    if(escape) throw Error('格式提示不能以单个反斜杠结束。');
    if(pattern.length!==count) throw Error('格式提示有 '+pattern.length+' 位，请对齐字数。空格也占一位。');
    return pattern;
  }
  function prepare(ctx,font,p) {
    ctx.font=p.weight+' '+p.size+'px '+font.css+', sans-serif';
    ctx.textBaseline='alphabetic'; ctx.fontKerning='none';ctx.fillStyle='#000';
  }
  // Advance by the actual text metrics. Retain fractions between glyphs.
  function draw(ctx,font,p,text) {
    prepare(ctx,font,p);
    let cursor=p.x;const starts=[];
    for(const c of text) {
      const x=Math.round(cursor);
      starts.push(x);ctx.fillText(c,x,p.baseline);cursor+=ctx.measureText(c).width;
    }
    return {starts,end:Math.round(cursor)};
  }
  function observations(p,img) {
    const {width,height,data}=img;
    if(![p.size,p.x,p.baseline,p.fg,p.bg,p.pitch,p.ox,p.oy].every(Number.isFinite) ||
        p.size<8||p.size>160||p.pitch<3||p.pitch>100||p.x<0||p.x>=width||
        !Number.isInteger(p.count)||p.count<1||p.count>48||!Number.isInteger(p.baseline)||
        p.baseline<0||p.baseline>height+p.size||Math.abs(p.fg-p.bg)<10||
        Math.min(p.fg,p.bg)<0||Math.max(p.fg,p.bg)>255||!['center','corner','mean'].includes(p.mode))
      throw Error('请核对字数、字号、左边距、基线、格距及灰度。');
    if(width/p.pitch>1000||height/p.pitch>80||width*height>2400000)
      throw Error('请只框选一行，缩小选区后再试。');
    const axis=(offset,limit)=>{
      const start=((offset%p.pitch)+p.pitch)%p.pitch, a=[];
      for(let i=0;;i++){
        const l=Math.round(start+i*p.pitch),r=Math.round(start+(i+1)*p.pitch);
        if(r>limit) break;
        const u=p.mode==='center'?Math.floor((l+r)/2):l;
        a.push({l,r,u,v:p.mode==='mean'?r:u+1});
      }
      return a;
    };
    const cols=axis(p.ox,width);
    const rows=axis(p.oy,height).filter(y=>y.r>p.baseline-1.14*p.size && y.l<p.baseline+.35*p.size);
    const cells=[];let min=255,max=0;
    if(!cols.length||!rows.length||cols.length*rows.length>8000)
      throw Error('可用的完整色块数量不合适，请检查选区和格距。');
    for(const col of cols) {
      col.offset=cells.length;
      for(const y of rows) {
        const {l,r}=col,t=y.l,b=y.r,dx=Math.floor((r-l)/4),dy=Math.floor((b-t)/4);
        let total=0,n=0;
        for(let j=t+dy;j<b-dy;j++)for(let i=l+dx;i<r-dx;i++){
          const k=(j*width+i)*4;
          const lum=(data[k]*299+data[k+1]*587+data[k+2]*114)/1000;
          total+=p.bg+(lum-p.bg)*data[k+3]/255;n++;
        }
        const value=total/n;
        min=Math.min(min,value);max=Math.max(max,value);
        cells.push({l,t,r,b,value});
      }
    }
    if(max-min<8) throw Error('有效色块几乎同色，无法区分文字。');
    return {rows,cols,cells,width,height};
  }
  function canvas(w,h) {
    const el=document.createElement('canvas');el.width=w;el.height=h;
    return el.getContext('2d',{willReadFrequently:true});
  }
  function evaluateLine(ctx,font,p,sample,line) {
    if([...line].length!==p.count) throw Error('字数不符，空格也占一位。');
    const {cols,rows,width,height,cells}=sample;
    ctx.clearRect(0,0,width,height);
    const pos=draw(ctx,font,p,line);
    if(pos.end>width+1) throw Error('这句话的宽度超出了选区，请检查字体、字号、字数或左右留白。');
    const rgba=ctx.getImageData(0,0,width,height).data;
    const sim=[];let loss=0;
    for(const col of cols) for(const y of rows) {
      let alpha=0;
      for(let j=y.u;j<y.v;j++)for(let i=col.u;i<col.v;i++) alpha+=rgba[(j*width+i)*4+3];
      const value=p.bg+(p.fg-p.bg)*alpha/(255*(col.v-col.u)*(y.v-y.u));
      loss+=(cells[sim.length].value-value)**2;
      sim.push(value);
    }
    return {line,...pos,rmse:Math.sqrt(loss/cells.length),slots:[{cells}],sims:[sim]};
  }
  function verify(font,p,img,line) {
    const obs=observations(p,img);
    return evaluateLine(canvas(img.width,img.height),font,p,obs,line);
  }

  // Each row is integrated once. Scoring a box then takes two array reads
  // per row regardless of the number of pixels in the box.
  async function glyphs(font,p,obs,chars,tick) {
    const w=Math.ceil(p.size*1.5)+6,base=Math.ceil(p.size*1.2)+3,h=base+Math.ceil(.4*p.size)+4;
    const nx=Math.max(1,Math.floor(1440/w)),ny=Math.max(1,Math.floor(840/h));
    const ctx=canvas(nx*w,ny*h);prepare(ctx,font,p);
    const stride=w+1,nrows=obs.rows.length,step=stride*nrows;
    if(step*chars.length>32000000) throw Error('字号与字表组合过大，请减小字号或缩小字表。');
    const ink=new Uint32Array(step*chars.length);
    const list=[];
    for(let start=0;start<chars.length;start+=nx*ny) {
      ctx.clearRect(0,0,nx*w,ny*h);
      const count=Math.min(chars.length-start,nx*ny);
      for(let j=0;j<count;j++) {
        const ch=chars[start+j],width=ctx.measureText(ch).width;
        if(width<1||width>w-4) throw Error('字表含不受支持的字宽，请检查字体或补充字符。');
        list.push({ch,width,at:(start+j)*step});
        ctx.fillText(ch,(j%nx)*w+3,Math.floor(j/nx)*h+base);
      }
      const pix=ctx.getImageData(0,0,nx*w,Math.ceil(count/nx)*h).data;
      for(let i=0;i<count;i++) {
        const y0=Math.floor(i/nx)*h, x0=(i%nx)*w;
        for(let j=0;j<nrows;j++){
          const top=Math.max(0,base+obs.rows[j].u-p.baseline);
          const bottom=Math.min(h,base+obs.rows[j].v-p.baseline);
          let a=(start+i)*step+j*stride;
          for(let y=top;y<bottom;y++) {
            const pos=((y0+y)*nx*w+x0)*4+3;
            for(let k=0;k<w;k++) ink[a+k+1]+=pix[pos+k*4];
          }
          for(let k=1;k<=w;k++) ink[a+k]+=ink[a+k-1];
        }
      }
      await tick(.23*(start+count)/chars.length);
    }
    return {list,ink,stride};
  }
  async function rank(font,p,img,progress=()=>{},signal) {
    const obs=observations(p,img);
    const {rows,cols,cells,width,height}=obs;
    const pattern=parsePattern(p.pattern||'',p.count);
    const chars=globalThis.MosaicLens.alphabet(p.alphabet||'mixed',p.extra||'');
    for(const k of pattern) if(k[0]==='='&&!chars.includes(k.slice(1))) chars.push(k.slice(1));
    let then=performance.now();
    async function tick(r) {
      signal?.throwIfAborted();
      if(performance.now()-then>25) {
        progress(r);await new Promise(resolve=>setTimeout(resolve,0));then=performance.now();
        signal?.throwIfAborted();
      }
    }
    const {list,ink,stride}=await glyphs(font,p,obs,chars,tick);
    const groups=new Map();
    for(const token of new Set(pattern)) {
      const byAdvance=new Map();
      for(const gl of list) {
        if(token[0]==='='?gl.ch!==token.slice(1):token!=='?'&&!rules[token].test(gl.ch)) continue;
        if(!byAdvance.has(gl.width)) byAdvance.set(gl.width,[]);
        byAdvance.get(gl.width).push(gl);
      }
      if(!byAdvance.size) throw Error('格式提示与当前字表不兼容，请更换字表。');
      groups.set(token,byAdvance);
    }
    const minLen=[0];
    for(let i=p.count-1;i>=0;i--) minLen.unshift(minLen[0]+Math.min(...groups.get(pattern[i]).keys()));
    const cache=new Map(), R=rows.length;
    // Group equal-width characters (especially CJK). Only the most promising
    // shapes need the slower calculation of cells shared with another glyph.
    function plan(left,right) {
      const parts=[];
      for(const col of cols) {
        if(col.v<=left) continue;
        if(col.u>=right) break;
        const a=Math.max(col.u,left)-left+3,b=Math.min(col.v,right)-left+3;
        for(let j=0;j<R;j++){
          const y=rows[j],m=col.offset+j;
          parts.push({a:a+j*stride,b:b+j*stride,j,
            factor:(p.fg-p.bg)/(255*(col.v-col.u)*(y.v-y.u)),target:cells[m].value-p.bg,
            shared:col.u<left,pending:col.v>right});
        }
      }
      return parts;
    }
    function shortlist(gls,parts,key) {
      if(gls.length<=24) return gls;
      if(cache.has(key)) return cache.get(key);
      const core=parts.filter(q=>!q.shared&&!q.pending);
      const check=core.length ? core : parts;
      const best=[];let limit=Infinity;
      for(const gl of gls) {
        let score=0;
        for(let k=0;k<check.length;k++) {
          const q=check[k],a=gl.at;
          const diff=q.target-(ink[a+q.b]-ink[a+q.a])*q.factor;
          score+=diff*diff;
          if(score>=limit) break;
        }
        if(score>=limit) continue;
        let k=best.length;
        while(k&&best[k-1].score>score) k--;
        best.splice(k,0,{gl,score});
        if(best.length>=12){best.length=12;limit=best[11].score;}
      }
      const out=best.map(x=>x.gl);cache.set(key,out);return out;
    }
    const blank=new Float64Array(R);
    let beam=[{text:'',x:p.x,loss:0,carry:blank}];
    for(let i=0;i<p.count;i++) {
      const candidates=[],plans=new Map(),token=pattern[i],group=groups.get(token);
      for(const state of beam) {
        const start=Math.round(state.x);
        for(const [advance,gls] of group){
          const next=state.x+advance,end=Math.round(next);
          if(Math.round(next+minLen[i+1])>width+1) continue;
          const key=start*2048+(end-start);
          if(!plans.has(key)) plans.set(key,plan(start,end));
          const parts=plans.get(key);
          const use=shortlist(gls,parts,token+'|'+key+'|'+advance);
          for(const gl of use) {
            let loss=state.loss,carry=null;
            for(let k=0;k<parts.length;k++) {
              const q=parts[k],a=gl.at;
              const inkValue=(ink[a+q.b]-ink[a+q.a])*q.factor+(q.shared?state.carry[q.j]:0);
              if(q.pending) {
                if(!carry) carry=new Float64Array(R);
                carry[q.j]=inkValue;
              } else loss+=(q.target-inkValue)**2;
            }
            if(i===p.count-1) {
              for(let k=cols.length-1;k>=0&&cols[k].v>end;k--) {
                const col=cols[k];
                for(let j=0;j<R;j++) loss+=(cells[col.offset+j].value-p.bg-(col.u<end&&carry?carry[j]:0))**2;
              }
            }
            const score=i===p.count-1?loss:loss/Math.max(p.pitch,end-p.x);
            candidates.push({score,loss,carry:carry||blank,x:next,text:state.text+gl.ch});
          }
        }
        await tick(.23+.72*(i+1)/p.count);
      }
      if(!candidates.length) throw Error('字数、字号或模板超出选区，请检查左右留白。');
      candidates.sort((a,b)=>a.score-b.score);
      const perWidth=new Map();
      beam=[];
      for(const c of candidates) {
        const slot=Math.round(c.x),n=perWidth.get(slot)||0;
        if(n>=6) continue;
        perWidth.set(slot,n+1);beam.push(c);
        if(beam.length>=36) break;
      }
    }
    // Re-render surviving full strings including bearings and partial blocks.
    const ctx=canvas(width,height),hypotheses=[];
    for(const el of beam) {
      const {line,rmse,starts,end}=evaluateLine(ctx,font,p,obs,el.text);
      hypotheses.push({line,rmse,starts,end});
      await tick(.98);
    }
    hypotheses.sort((a,b)=>a.rmse-b.rmse);
    progress(1);
    return {hypotheses:hypotheses.slice(0,10),rmse:hypotheses[0].rmse,n:cells.length};
  }
  const api={parsePattern,draw,rank,verify};
  globalThis.MosaicMixed=api;
  if(typeof module!=='undefined') module.exports=api;
})();
