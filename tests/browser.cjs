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
      assert.equal(await el('rawLine').inputValue(),'');
      assert.equal(await el('pattern').inputValue(),'');
      for(const id of ['slots','scores','answer','comparison','letters','sentences','variantList','variantResult','fontErrors'])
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
    const sentencesReady=async()=>{
      await page.waitForFunction(()=>document.querySelector('#sentences button') || document.getElementById('notice').textContent,null,{timeout:60000});
      assert.equal(await el('notice').innerText(),'');
    };
    await page.evaluate(()=>{
      window.dataScans=[];
      const rank=MosaicMixed.rank;
      MosaicMixed.rank=(font,p,img,progress,signal)=>{
        window.dataScans.push([p.alphabet,p.pattern,font.name]);
        return rank(font,p,img,progress,signal);
      };
    });
    for(const kind of ['mixed','numeric']){
      await el('demoMode').selectOption(kind);await assertFresh();
      assert.equal(await el('alphabet').inputValue(),kind);
      assert.ok(await el('advance').isDisabled());
      await el('begin').click();await sentencesReady();
      assert.equal(await el('lines').inputValue(),'');
      assert.equal(await el('answer').textContent(),'');
      const raw=await el('rawLine').inputValue();
      const report=await el('report').inputValue();
      assert.equal(await page.locator('#sentences code').first().textContent(), raw.replaceAll(' ','␣'));
      assert.ok(report.includes(JSON.stringify(raw)));
      assert.match(report,/未提供格式提示/);
      await el('selectLine').click();
      assert.ok(await el('rawLine').evaluate(t=>t.selectionEnd-t.selectionStart===t.value.length));
      await el('reveal').click();
      const actual=await el('lines').inputValue();
      assert.match(actual,kind==='mixed'?/^[一-龥]{2} [A-Z][0-9][./-][a-z][0-9]$/:/^[0-9],[0-9]{3}[.][0-9]{2}$/);
      assert.equal(await el('report').inputValue(),report);
      assert.equal(await page.locator('#answer strong').textContent(),actual);
      assert.equal(await page.locator('#comparison canvas').count(),3);
      console.log(kind,{raw,actual},await el('answer').innerText());
      if(kind==='mixed') assert.ok((await el('answer').innerText()).includes('␣'));
      else assert.equal(raw,actual);
      const alternate=actual.slice(0,-1)+(actual.endsWith('1')?'2':'1');
      await el('lines').fill(actual+'\n'+alternate+'\n'+'W'.repeat(actual.length));
      await el('compare').click();
      assert.equal(await page.locator('#comparison canvas').count(),6);
      assert.match(await el('comparison').innerText(),/第 3 句/);
      await page.locator('#sentences button').first().click();
      assert.equal(await el('lines').inputValue(),raw);
      for(const width of [320,768,1280]) {
        await page.setViewportSize({width,height:800});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      }
    }
    assert.deepEqual(await page.evaluate(()=>dataScans.map(x=>x.slice(0,2))),[['mixed',''],['numeric','']]);
    await el('pattern').fill('#,###.##');
    await el('rank').click();await sentencesReady();
    assert.match(await el('report').inputValue(),/不计作独立识别/);
    await el('reveal').click();assert.match(await el('answer').innerText(),/不统计盲测命中/);
    for(const mode of ['center','corner','mean']) {
      await el('mode').selectOption(mode);
      await el('rank').click();await sentencesReady();
      await el('fill').click();
      assert.equal(await page.locator('#comparison canvas').count(),3);
    }
    await el('alphabet').selectOption('ascii');
    assert.equal(await el('pattern').inputValue(),'');
    await el('rank').click();await sentencesReady();
    assert.ok(await el('advance').isDisabled());
    await el('fixed').check();
    assert.ok(await el('advance').isEnabled());
    assert.ok(await el('pattern').isHidden());
    await el('rank').click();await ready();
    assert.equal(await page.locator('#slots button').count(),8);
    await el('demoMode').selectOption('phrase');await assertFresh();
    const reference=await page.evaluate(()=>({
      sizes:['han','hans','hant'].map(k=>MosaicLens.alphabet(k).length),
      variants:MosaicLens.variants('😀发型與髮型'),
      fonts:[...document.querySelectorAll('#fonts label')].map(el=>el.textContent)
    }));
    assert.deepEqual(reference.sizes,[5284,5284,5284]);
    const fa=reference.variants.find(x=>x.char==='发');
    assert.equal(fa.position,2);
    assert.ok(fa.traditional.includes('發')&&fa.traditional.includes('髮'));
    await el('demoMode').selectOption('han');await assertFresh();
    assert.equal(await el('alphabet').inputValue(),'han');
    assert.equal(await el('pattern').inputValue(),'');
    assert.ok(await el('advance').isDisabled());
    await el('begin').click();await sentencesReady();
    const rankedFonts=await page.locator('#scores button').allTextContents();
    const initialRaw=await el('rawLine').inputValue();
    const unchangedReport=await el('report').inputValue();
    assert.ok(unchangedReport.includes(JSON.stringify(initialRaw)));
    assert.equal(await el('lines').inputValue(),'');
    assert.equal(await el('answer').textContent(),'');
    assert.ok(await el('variants').isVisible());
    assert.match(await el('variants').innerText(),/不代表像素命中/);
    const mapped=await page.evaluate(()=>MosaicLens.variants(document.getElementById('rawLine').value));
    assert.ok(mapped.length>0);
    for(const label of await page.locator('#variantList button').evaluateAll(buttons=>buttons.map(b=>b.ariaLabel||b.getAttribute('aria-label')))) {
      const match=label.match(/将 (.) 替换为 (.)$/u);
      assert.ok(match && match[1]!==match[2]);
    }
    assert.deepEqual(await page.locator('#variantList b').allTextContents(),mapped.map(v=>v.char));
    assert.equal(await el('rawLine').inputValue(),initialRaw);
    await el('reveal').click();
    const actualHan=await el('lines').inputValue();
    assert.match(actualHan,/^.{2}與.{2} [A-Z][0-9]$/u);
    assert.equal(await el('report').inputValue(),unchangedReport);
    assert.equal(await el('rawLine').inputValue(),initialRaw);
    console.log('Han blind sample:',{initialRaw,actualHan,rankedFonts});
    if(reference.fonts.includes('微软正黑体')&&reference.fonts.includes('微软雅黑')){
      assert.ok(rankedFonts.some(s=>s.includes('微软正黑体')));
      assert.ok(rankedFonts.some(s=>s.includes('微软雅黑')));
    }
    const tryAlternative=page.getByRole('button',{name:'第 3 位，将 與 替换为 与',exact:true});
    if(rankedFonts.length>1){
      await tryAlternative.click();
      assert.equal(await page.locator('#variantResult .variantScore').count(),2);
      await page.locator('#scores button').nth(1).click();
      assert.equal(await page.locator('#scores button').nth(1).getAttribute('aria-pressed'),'true');
      assert.equal(await el('variantResult').textContent(),'');
      assert.equal(await el('lines').inputValue(),actualHan);
      assert.equal(await page.locator('#comparison canvas').count(),3);
      await page.locator('#scores button').first().click();
      assert.equal(await el('rawLine').inputValue(),initialRaw);
    }
    const other=actualHan.slice(0,2)+'与'+actualHan.slice(3);
    await el('lines').fill(actualHan+'\n'+other);await el('compare').click();
    assert.equal(await page.locator('#comparison canvas').count(),6);
    assert.match(await el('lines').inputValue(),/與.*\n.*与/);
    // The selected hypothesis deliberately differs from the first edited row.
    const edited=other+'\n'+actualHan;
    await el('lines').fill(edited);await el('compare').click();
    const ranking=await el('sentences').innerText();
    const comparison=await el('comparison').innerText();
    await page.evaluate(()=>{window.firstPlot=document.querySelector('#comparison canvas');});
    await tryAlternative.click();
    const verdict=await el('variantResult').innerText();
    const substitute=[...initialRaw];
    substitute[2]='与';
    assert.deepEqual(await page.locator('#variantResult code').allTextContents(),
      [initialRaw,substitute.join('')].map(s=>s.replaceAll(' ','␣')));
    assert.match(verdict,/第 3 位 · 與 → 与/);
    assert.match(verdict,/两句(?:不)?同分/);
    assert.equal((verdict.match(/RMSE [0-9]+[.][0-9]{4}/g)||[]).length,2);
    assert.equal(await el('rawLine').inputValue(),initialRaw);
    assert.equal(await el('lines').inputValue(),edited);
    assert.equal(await el('sentences').innerText(),ranking);
    assert.equal(await el('report').inputValue(),unchangedReport);
    assert.equal(await el('comparison').innerText(),comparison);
    assert.ok(await page.evaluate(()=>window.firstPlot===document.querySelector('#comparison canvas')));
    console.log('Single-character comparison:',verdict);
    await page.setViewportSize({width:320,height:800});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
    assert.ok(await el('selectLine').evaluate(button=>{
      const box=button.getBoundingClientRect();
      return box.width>=button.scrollWidth && box.right<=document.getElementById('rawBox').getBoundingClientRect().right+1;
    }));
    await page.setViewportSize({width:1280,height:800});
    await page.locator('#sentences button').nth(1).click();
    assert.equal(await el('variantResult').textContent(),'');
    const checkedFonts=()=>page.locator('#fonts label:has(input:checked)').allTextContents();
    const initialFonts=await checkedFonts();
    for(const kind of ['hans','hant']){
      await el('alphabet').selectOption(kind);
      assert.deepEqual(await checkedFonts(),initialFonts);
      assert.ok(await el('advance').isDisabled());
      await el('rank').click();await sentencesReady();
      assert.equal(await el('lines').inputValue(),'');
      assert.match(await el('hanHint').textContent(),/同分顺序/);
      console.log(kind,await el('scores').innerText(),await el('rawLine').inputValue());
      await el('fixed').check();
      assert.ok(await el('advance').isEnabled());
      await el('rank').click();await ready();
      assert.equal(await page.locator('#slots button').count(),[...actualHan].length);
      await el('fixed').uncheck();
    }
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
      await el('alphabet').selectOption('mixed');
      assert.ok(await page.locator('#fonts input').last().isChecked());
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
