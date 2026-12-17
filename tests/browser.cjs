// Optional smoke test: build first, then provide playwright-core on NODE_PATH.
// MOSAIC_TEST_FONT may point to a local test font. No image fixtures required.
'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');

(async () => {
  const browser = await chromium.launch({channel:process.env.MOSAIC_BROWSER || 'msedge',headless:true});
  try {
    const page = await browser.newPage({offline:true,viewport:{width:1280,height:900}});
    page.setDefaultTimeout(15000);
    const url = pathToFileURL(resolve(__dirname,'../dist/mosaic-lens.html')).href;
    const requests=[],errors=[];
    page.on('request', r=>requests.push(r.url()));
    page.on('pageerror', e=>errors.push(String(e)));
    page.on('console', m=>{if(m.type()==='error') errors.push(m.text());});
    await page.goto(url);
    const el = id=>page.locator('#'+id);
    const ready = async () => page.waitForSelector('#slots button');
    await page.waitForFunction(()=>document.getElementById('selection').textContent.includes('19 × 19'));
    assert.equal(await el('lines').inputValue(),'');
    assert.equal(await el('answer').innerText(),'');
    assert.equal(await el('demoMode').inputValue(),'phrase');
    assert.equal(await el('pitch').inputValue(),'19');
    assert.equal(await el('size').inputValue(),'48');
    assert.equal(await el('advance').inputValue(),'50');
    assert.equal(await el('mode').inputValue(),'center');
    assert.equal(await page.locator('#slots strong').count(),0);
    assert.ok(!await el('reveal').isVisible());
    await page.evaluate(()=>{
      window.scans=[];
      const rank=MosaicLens.rank;
      MosaicLens.rank=(...args)=>{
        window.scans.push(args[3].length);
        return rank(...args);
      };
    });
    await el('begin').click();
    await ready();
    assert.ok(await page.evaluate(()=>scans.length>0&&scans.every(n=>n===3755)));
    const guesses=await page.locator('#slots strong').allTextContents();
    assert.ok(guesses.length>=8&&guesses.length<=10);
    assert.equal(await el('lines').inputValue(),'');
    assert.equal(await el('answer').innerText(),'');
    await page.locator('#brief summary').click();
    const brief=await el('report').inputValue();
    assert.equal(brief.split('\n').length,guesses.length+3);
    assert.match(brief,/最低误差/);
    assert.ok(!brief.includes('data:image')&&!brief.includes('blob:'));
    await el('selectReport').click();
    assert.ok(await el('report').evaluate(t=>t.selectionEnd-t.selectionStart===t.value.length));
    await page.locator('#brief summary').click();
    const guessesText=await page.locator('#slots button').allInnerTexts();
    guessesText.forEach((s,i)=>assert.equal(s.includes('字同分'),guesses[i]==='□'));
    await el('reveal').click();
    const demo=await el('lines').inputValue();
    assert.equal([...demo].length,guesses.length);
    assert.equal(await el('report').inputValue(),brief);
    assert.equal(await page.locator('#answer strong').innerText(),demo);
    assert.equal(await page.locator('#answer .flow span').count(),guesses.length);
    assert.match(await el('answer').innerText(),/唯一命中/);
    assert.equal(await page.locator('#comparison canvas').count(),3);
    assert.equal(await page.locator('#comparison strong').first().textContent(),demo);
    console.log('Blind sample:',guesses.join(''),await el('answer').innerText());
    if(await page.locator('#scores button').count()>1) {
      await page.locator('#scores button').nth(1).click();
      assert.equal(await page.locator('#scores button').nth(1).getAttribute('aria-pressed'),'true');
    }
    await el('demo').click();
    assert.equal(await el('answer').innerText(),'');
    assert.equal(await el('lines').inputValue(),'');
    assert.equal(await page.locator('#slots strong').count(),0);
    await el('begin').click();await ready();await el('reveal').click();
    assert.notEqual(await el('lines').inputValue(),demo);
    // Probe both ends of the alphabet and a repeated draw, with no vocabulary.
    const expected = await page.evaluate(()=>{
      const pool = MosaicLens.alphabet('common');
      const indices=[0,3754,3754,23,1945,72,3210,1512,240,18];
      const random=Math.random;
      let k=0;
      Math.random=()=>k<indices.length ? (indices[k++]+0.5)/pool.length : random();
      window.restoreRandom=()=>{Math.random=random;};
      window.scans.length=0;
      return indices.map(i=>pool[i]).join('');
    });
    await el('demoMode').selectOption('ten');
    await page.evaluate(()=>window.restoreRandom());
    const assertFresh=async()=>{
      assert.equal(await el('lines').inputValue(),'');
      for(const id of ['slots','scores','answer','comparison','letters'])
        assert.equal(await el(id).textContent(),'');
      assert.ok(!await el('reveal').isVisible());
      assert.ok(!await el('brief').isVisible());
      assert.equal(await el('report').inputValue(),'');
      assert.ok(await el('begin').isVisible());
    };
    await assertFresh();
    assert.equal(await el('count').inputValue(),'10');
    await el('begin').click();await ready();
    assert.ok(await page.evaluate(()=>scans.length>0&&scans.every(n=>n===3755)));
    assert.equal(await page.locator('#slots strong').count(),10);
    assert.equal(await el('lines').inputValue(),'');
    await el('reveal').click();
    assert.equal(await el('lines').inputValue(),expected);
    assert.equal(await page.locator('#answer strong').innerText(),expected);
    assert.equal(await page.locator('#answer .flow span').count(),10);
    console.log('Ten independent draws:',expected,await page.locator('#answer p').innerText());
    await el('demo').click();await assertFresh();
    assert.equal(await el('demoMode').inputValue(),'ten');
    await el('begin').click();await ready();await el('reveal').click();
    const randomTen = await el('lines').inputValue();
    assert.equal([...randomTen].length,10);
    assert.notEqual(randomTen,expected);
    await el('demoMode').selectOption('phrase');await assertFresh();
    const png = await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=400;canvas.height=64;
      const g=canvas.getContext('2d');
      for(let x=0;x<50;x++) for(let y=0;y<8;y++){
        const v=(x*23+y*51)%255;
        g.fillStyle='rgb('+v+','+v+','+v+')';g.fillRect(8*x,8*y,8,8);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await el('file').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.waitForFunction(()=>document.getElementById('selection').textContent.startsWith('选区'));
    assert.equal(await el('pitch').inputValue(),'8');
    const rect=await el('source').boundingBox();
    await page.mouse.move(rect.x+8,rect.y+1);
    await page.mouse.down();
    await page.mouse.move(rect.x+rect.width-8,rect.y+rect.height-1,{steps:6});
    await page.mouse.up();
    assert.match(await el('selection').innerText(),/384 × 62/);
    assert.equal(await el('pitch').inputValue(),'8');
    await page.getByText('精确框选',{exact:true}).click();
    await el('rw').fill('9999');
    await el('apply').click();
    assert.match(await el('rectError').textContent(),/整数/);
    await el('rw').fill('370');
    await el('apply').click();
    assert.match(await el('selection').textContent(),/370 × 62/);
    await el('whole').click();
    for(const [id,v] of Object.entries({count:8,advance:48,size:40,baseline:46,x:8}))
      await el(id).fill(String(v));
    await el('alphabet').selectOption('custom');
    await el('extra').fill(demo+'巷');
    for(const mode of ['center','corner','mean']) {
      await el('mode').selectOption(mode);
      await el('rank').click();
      await ready();
      assert.equal(await page.locator('#slots button').count(),8);
    }
    await el('fill').click();
    assert.equal([...(await el('lines').inputValue())].length,8);
    const fromPixels=await el('report').inputValue();
    await el('lines').fill('字数错误');
    assert.equal(await el('report').inputValue(),fromPixels);
    await el('compare').click();
    assert.match(await el('comparison').innerText(),/每句需要 8/);
    if(process.env.MOSAIC_TEST_FONT) {
      const count=await page.locator('#fonts input').count();
      await el('fontFile').setInputFiles(process.env.MOSAIC_TEST_FONT);
      await page.waitForFunction(n=>document.querySelectorAll('#fonts input').length>n,count);
      await el('rank').click();await ready();
    }
    for(const width of [320,360,768,980,1280]){
      await page.setViewportSize({width,height:800});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    assert.deepEqual(requests,[url]);assert.deepEqual(errors,[]);
    console.log('Offline test passed with one file request, no page errors and no storage entries.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
