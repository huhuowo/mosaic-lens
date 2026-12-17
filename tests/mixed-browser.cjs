// SPDX-License-Identifier: MIT
// Render a complete line independently of the per-glyph layout and demo generator.
// Windows Edge with Arial, Consolas and Microsoft YaHei.
const assert=require('node:assert/strict');
const { chromium }=require('playwright-core');
const {pathToFileURL}=require('node:url');
(async()=>{
const browser=await chromium.launch({headless:true,channel:'msedge'});
try {
const page=await browser.newPage({offline:true});
await page.goto(pathToFileURL(process.cwd()+'/dist/mosaic-lens.html').href);
const results=await page.evaluate(async()=>{
 const out=[];
 for (const [alphabet,text,fontName,mode,block,pat] of [
 ['mixed','订单 A7-03，合计 28.50 元','Microsoft YaHei','mean',4,''],
 ['ascii','Wi-Fi A012.7','Arial','mean',4,''],
 ['numeric','2026-12-16','Arial','mean',5,''],
 ['mixed','编号 c9-A7','Microsoft YaHei','center',3,''],
 ['ascii','O0 I1l','Consolas','corner',4,''],
 ['mixed',' ID: Q8-2a ','Microsoft YaHei','mean',4,''],
 ['mixed','03.50','Microsoft YaHei','mean',4,'##.##']
 ]){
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
 const start=performance.now();const res=await MosaicMixed.rank(font,p,img);
 const actual=MosaicMixed.verify(font,p,img,text);
 out.push([text,res.hypotheses[0].line,+res.rmse.toFixed(2),+actual.rmse.toFixed(2),Math.round(performance.now()-start)]);
 }
 return out;
});
for(const [expected,first,score,actual,ms] of results) {
  assert.equal(first,expected);
  assert.equal(score,actual);
  console.log(JSON.stringify(expected), 'RMSE', score, ms+'ms');
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
