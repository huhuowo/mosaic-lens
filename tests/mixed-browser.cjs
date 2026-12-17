// SPDX-License-Identifier: MIT
// Render a complete line independently of the per-glyph layout and demo generator.
// Windows Edge with Arial, Consolas and Microsoft YaHei.
// --scripts also requires Microsoft JhengHei and SimSun.
const assert=require('node:assert/strict');
const { chromium }=require('playwright-core');
const {pathToFileURL}=require('node:url');
(async()=>{
const browser=await chromium.launch({headless:true,channel:'msedge'});
try {
const page=await browser.newPage({offline:true});
await page.goto(pathToFileURL(process.cwd()+'/dist/mosaic-lens.html').href);
const results=await page.evaluate(async scripts=>{
 const out=[];
 const fonts=['Microsoft JhengHei','SimSun','Microsoft YaHei'];
 if(scripts) for(const name of fonts) {
   const face=await new FontFace(name,'local("'+name+'")').load();
   document.fonts.add(face);
 }
 // A nonuniform, complete 3 x 3 sample can erase real differences.
 if(scripts) for(const [family,pair,pitch,x,baseline] of [
   ['Microsoft YaHei','发發',23,18,55],
   ['Microsoft JhengHei','发發',23,19,52],
   ['SimSun','發髮',24,18,45]
 ]){
   const font={css:'"'+family+'"'}, width=3*pitch;
   const cv=document.createElement('canvas');cv.width=cv.height=width;
   const ctx=cv.getContext('2d',{willReadFrequently:true});
   const p={x,weight:400,baseline,size:48,fg:0,bg:255,mode:'center',pitch,ox:0,oy:0,count:1};
   const pixels=[...pair].map(ch=>{
     ctx.fillStyle='white';ctx.fillRect(0,0,width,width);
     ctx.font='48px '+font.css;ctx.fillStyle='black';ctx.fillText(ch,x,baseline);
     const img=ctx.getImageData(0,0,width,width),d=img.data;
     for(let y=0;y<width;y+=pitch)for(let x=0;x<width;x+=pitch){
       const half=Math.floor(pitch/2), value=d[4*((y+half)*width+x+half)];
       for(let i=0;i<pitch;i++)for(let j=0;j<pitch;j++){
         const k=4*((y+i)*width+x+j);
         d[k]=d[k+1]=d[k+2]=value;
       }
     }
     return img;
   });
   if(pixels[0].data.some((v,i)=>v!==pixels[1].data[i]) ||
      [...pair].some(ch=>MosaicMixed.verify(font,p,pixels[0],ch).rmse!==0))
     throw Error('Coarse comparison changed for '+family+' '+pair);
 }
 const trials=scripts?fonts.flatMap(name=>[
   ['han','头发与发货',name,'mean',4,''],
   ['han','頭髮與發貨',name,'mean',4,''],
   ['han','订单與訂單 A7',name,'mean',4,'']
 ]):[
 ['mixed','订单 A7-03，合计 28.50 元','Microsoft YaHei','mean',4,''],
 ['ascii','Wi-Fi A012.7','Arial','mean',4,''],
 ['numeric','2026-12-16','Arial','mean',5,''],
 ['mixed','编号 c9-A7','Microsoft YaHei','center',3,''],
 ['ascii','O0 I1l','Consolas','corner',4,''],
 ['mixed',' ID: Q8-2a ','Microsoft YaHei','mean',4,''],
 ['mixed','03.50','Microsoft YaHei','mean',4,'##.##']
 ];
 for (const [alphabet,text,fontName,mode,block,pat] of trials){
 const font={css:'"'+fontName+'"'},p={x:10,weight:400,baseline:45,size:44,fg:0,bg:255,mode,pitch:block,ox:0,oy:0,pattern:pat,extra:'',alphabet,count:[...text].length};
 const cv=document.createElement('canvas'),ctx=cv.getContext('2d');
 ctx.font='44px '+font.css;cv.width=Math.ceil((ctx.measureText(text).width+24)/block)*block;cv.height=60;
 ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height);
 ctx.font='44px '+font.css;ctx.fillStyle='black';ctx.fillText(text,10,45);
 const img=ctx.getImageData(0,0,cv.width,cv.height),pixels=img.data;
 for(let y=0;y<cv.height;y+=block)for(let x=0;x<cv.width;x+=block) {
   let val=0,delta=mode==='center'?Math.floor(block/2):0;
   for(let j=0;j<block;j++)for(let i=0;i<block;i++)val+=pixels[4*((y+j)*cv.width+x+i)];
   val=mode==='mean'?val/(block*block):pixels[4*((y+delta)*cv.width+x+delta)];
   for(let j=0;j<block;j++)for(let i=0;i<block;i++){let a=4*((y+j)*cv.width+x+i);pixels[a]=pixels[a+1]=pixels[a+2]=val}
 }
 const start=performance.now();
 const candidates=[];
 for(const family of scripts?fonts:[fontName]) {
   const res=await MosaicMixed.rank({css:'"'+family+'"'},p,img);
   candidates.push({family,first:res.hypotheses[0].line,rmse:res.rmse});
 }
 candidates.sort((a,b)=>a.rmse-b.rmse);
 const best=candidates[0];
 const actual=MosaicMixed.verify(font,p,img,text);
 out.push({text,fontName,candidates,best,actual:actual.rmse,ms:Math.round(performance.now()-start)});
 }
 return out;
},process.argv.includes('--scripts'));
for(const {text,fontName,candidates,best,ms} of results) {
  console.log(JSON.stringify(text),fontName,'=>',JSON.stringify(best.first),ms+'ms',
              ...candidates.map(c=>c.family+' '+c.rmse.toFixed(2)));
}
for(const {text,fontName,candidates,best,actual} of results) {
  assert.equal(best.first,text);
  assert.equal(best.family,fontName);
  assert.equal(best.rmse,actual);
  if(candidates.length>1) assert.ok(candidates[1].rmse>best.rmse);
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
