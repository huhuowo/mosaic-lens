// SPDX-License-Identifier: MIT
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const surface = (w, h) => {
    const c = node('canvas');
    c.width = w; c.height = h;
    return c;
  };
  const numberKeys = ['count','size','advance','x','baseline','weight','pitch','ox','oy','fg','bg'];
  const params = () => ({ ...Object.fromEntries(numberKeys.map(k =>
    [k, $(k).value === '' ? NaN : Number($(k).value)])), mode: $('mode').value });
  const set = values => {
    for (const [id,value] of Object.entries(values)) $(id).value = value;
  };
  const round = n => +n.toFixed(4);
  const score = n => n.toFixed(2);
  const message = (s, error = false) => {
    $('status').textContent = s;
    $('status').classList.toggle('error', error);
    $('notice').textContent = error ? s : '';
  };
  const src = $('source'), preview = $('crop');
  const fonts = [];
  let raw, area, sample, job, drag, demo, selection = 0, rows = [], imageVersion = 0;
  const selected = () => fonts.filter(font => font.input.checked);
  const current = () => rows[selection]?.font || selected()[0];

  function invalidate() {
    job?.abort();
    job = null;
    rows = [];
    selection = 0;
    $('progress').hidden = true;
    $('rank').textContent = '开始比对';
    for (const id of ['scores','slots','letters','comparison']) $(id).replaceChildren();
    $('fill').disabled = true;
    $('brief').hidden = true;
    $('brief').open = false;
    $('report').value = '';
    $('reveal').hidden = true;
    $('answer').replaceChildren();
    $('fontName').textContent = current()?.name || '请选择字体';
    message('参数已更新，请重新比对。');
  }

  function showSource() {
    if (src.width !== raw.width || src.height !== raw.height) {
      src.width = raw.width; src.height = raw.height;
    }
    const g = src.getContext('2d');
    g.drawImage(raw, 0, 0);
    if (area.w === raw.width && area.h === raw.height) return;
    const {x,y,w,h} = area;
    g.fillStyle = '#052b27a6';
    g.beginPath(); g.rect(0,0,raw.width,raw.height); g.rect(x,y,w,h); g.fill('evenodd');
    g.strokeStyle = '#36e5af';
    g.lineWidth = Math.max(1,raw.width / 500);
    g.strokeRect(x,y,w,h);
  }

  function showCrop() {
    if (!sample) return;
    const { width: w, height: h } = sample;
    const scale = Math.min(5, 2048/w, 640/h);
    preview.width = Math.max(1,Math.round(w*scale));
    preview.height = Math.max(1,Math.round(h*scale));
    const g = preview.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.scale(preview.width/w,preview.height/h);
    g.drawImage(raw, area.x, area.y, w,h, 0,0,w,h);
    if (!$('guides').checked) return;
    const {pitch,ox,oy,x,advance,baseline,count} = params();
    if (!(pitch >= 3 && pitch <= 100)) return;
    g.strokeStyle = '#06755e7a'; g.lineWidth = 1.8/scale; g.beginPath();
    const mod = n => (n%pitch + pitch)%pitch;
    for(let i=mod(ox);i<w;i+=pitch) {g.moveTo(i,0);g.lineTo(i,h);}
    for(let i=mod(oy);i<h;i+=pitch) {g.moveTo(0,i);g.lineTo(w,i);}
    g.stroke();
    g.strokeStyle = '#d47c17'; g.lineWidth = 2.5/scale; g.beginPath();
    for(let i=0;i<=Math.min(48,count);i++) {
      const start = x+i*advance;
      g.moveTo(start,0); g.lineTo(start,h);
    }
    g.moveTo(0,baseline); g.lineTo(w,baseline); g.stroke();
  }

  function detect() {
    if (!sample) return;
    invalidate();
    const grid = MosaicGrid.detect(sample);
    if (grid) {
      const { pitch, ox, oy, quality } = grid;
      set({pitch:round(pitch),ox:round(ox),oy:round(oy)});
      $('detected').textContent = '格距 ' + round(pitch) + ' px · 边界吻合 ' + Math.round(100*quality) + '%';
      message('已检测网格。请核对字数、字距、字色与底色。');
    } else {
      $('detected').textContent = '未识别网格 · 请手调';
      message('没有找到稳定的网格，保留当前参数。请缩小选区或手动设置。');
    }
    showCrop();
  }

  function crop(auto = true) {
    invalidate();
    const {x,y,w,h} = area;
    set({rx:x,ry:y,rw:w,rh:h});
    $('rectError').textContent='';
    $('selection').textContent = (demo ? '示例' : '选区') + ' · ' + w + ' × ' + h + ' px · 起点 (' + x + ', ' + y + ')';
    $('detected').textContent = '';
    showSource();
    if (w < 10 || h < 3 || h > 1800 || w*h > 3000000 || w > 10000) {
      sample = null;
      preview.width = 1; preview.height = 1; preview.hidden = true;
      message('请在原图上拖选一行文字，保留少量留白。',true);
      return;
    }
    preview.hidden = false;
    sample = raw.getContext('2d').getImageData(x,y,w,h);
    if (auto) {
      const size = Math.max(8, Math.min(160,Math.round(h*0.8)));
      const count = Math.max(1,Math.min(48,Math.round(w/size)));
      const advance = round(w/count);
      set({size,count,x:0,advance,baseline:Math.round(h*.81),fg:0,bg:255,weight:400,mode:'mean',pitch:8,ox:0,oy:0});
    }
    if (h>w && auto) {
      showCrop();
      message('请拖选一行文字再检测网格。');
    } else if (demo && !auto) {
      $('detected').textContent = '已知格距 19 px · 中心取样';
      showCrop();
    } else detect();
  }

  function useImage(canvas, isDemo) {
    demo = isDemo;
    $('demoMode').hidden = !isDemo;
    document.body.classList.toggle('blind',demo);
    $('pageTitle').textContent=demo?'粗格盲测':'单行像素比对';
    $('introText').textContent=demo?'随机生成的短句，每格只取中心一个像素。先猜一猜，再看有几个字能确定。':'在图片上拖选一行等宽文字，核对网格与字位，再比较候选字。';
    $('demo').textContent=demo?'换一题':'粗格盲测';
    raw = canvas;
    drag = null;
    $('lines').value = '';
    area = {x:0,y:0,w:raw.width,h:raw.height};
    crop(!demo);
  }

  function point(event) {
    const box = src.getBoundingClientRect();
    return [Math.min(raw.width,Math.max(0,Math.round((event.clientX-box.left)*raw.width/box.width))),
      Math.min(raw.height,Math.max(0,Math.round((event.clientY-box.top)*raw.height/box.height)))];
  }
  src.onpointerdown = event => {
    if (document.body.classList.contains('blind') || !raw || drag || event.button !== 0) return;
    src.setPointerCapture(event.pointerId);
    drag = {id:event.pointerId, start:point(event), before:area};
  };
  src.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const [x,y] = point(event), [a,b] = drag.start;
    area = {x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(x-a),h:Math.abs(y-b)};
    showSource();
  };
  src.onpointerup = event => {
    if (drag?.id !== event.pointerId) return;
    src.onpointermove(event);
    const before = drag.before;
    drag = null;
    if (area.w < 10 || area.h < 3) { area = before; showSource(); return; }
    crop();
  };
  src.onpointercancel = () => {
    if (drag) {area = drag.before;drag=null;showSource();}
  };

  function addFont(name, css, checked) {
    const input = node('input'), label = node('label',undefined,'option');
    input.type = 'checkbox'; input.checked = checked;
    label.append(input,document.createTextNode(name));
    $('fonts').append(label);
    fonts.push({name,css,input});
  }
  async function loadFont(name, source, checked) {
    const family = 'MosaicLocal' + fonts.length;
    const face = await new FontFace(family,source).load();
    document.fonts.add(face);
    addFont(name,family,checked);
  }
  $('import').onclick = () => $('fontFile').click();
  $('fontFile').onchange = async event => {
    const files = [...event.target.files]; event.target.value = '';
    const errors = [];
    for (const file of files) {
      try { await loadFont(file.name,await file.arrayBuffer(),true); }
      catch { errors.push(file.name); }
    }
    invalidate();
    if (errors.length) message('无法加载字体 ' + errors.join('、') + '。请试用单字体 TTF、OTF 或 WOFF 文件。', true);
  };
  $('open').onclick = () => $('file').click();
  $('file').onchange = async event => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file) return;
    const version = ++imageVersion;
    let bitmap;
    try {
      if (!/^image\/(png|jpeg|webp|bmp|avif)$/i.test(file.type)) throw Error();
      bitmap = await createImageBitmap(file);
      if (version !== imageVersion) return;
      const {width,height} = bitmap;
      if (width * height > 24000000 || Math.max(width,height) > 16000) {
        message('图片尺寸过大。请先裁到 2400 万像素以内，单边不超过 16000 像素。',true);
        return;
      }
      const canvas = surface(width,height), g = canvas.getContext('2d',{willReadFrequently:true});
      g.fillStyle = '#fff';g.fillRect(0,0,width,height);g.drawImage(bitmap,0,0);
      useImage(canvas,false);
    } catch { if (version === imageVersion) message('无法读取图片，请使用本地 PNG、JPEG、WebP、AVIF 或 BMP 文件。',true); }
    finally { bitmap?.close(); }
  };

  function setup() {
    const p=params();
    if (!sample) throw Error('请先框选一行文字。');
    if (!selected().length) throw Error('请至少选择一种本机字体。');
    if (!Number.isInteger(p.baseline)) throw Error('基线 Y 请使用整数像素。');
    return {p,slots:MosaicLens.geometry(sample,p)};
  }

  async function rank() {
    if (job) { invalidate();message('已停止。');return; }
    invalidate();
    const controller = new AbortController();
    job = controller;
    try {
      const {p,slots}=setup();
      const chars = MosaicLens.alphabet($('alphabet').value,$('extra').value);
      const chosen=selected(), completed=[];
      $('rank').textContent='停止比对';
      $('progress').hidden=false;
      $('progress').value=0;
      for (let i=0;i<chosen.length;i++) {
        const font=chosen[i];
        message('正在比对 ' + font.name + ' · ' + chars.length.toLocaleString('zh-CN') + ' 字');
        const outcome=await MosaicLens.rank(font,p,slots,chars,
          fraction=>{ if (job===controller) $('progress').value=(i+fraction)/chosen.length; },controller.signal);
        if (job!==controller) return;
        completed.push({font,...outcome});
      }
      rows=completed.sort((a,b)=>a.rmse-b.rmse);
      $('fill').disabled=false;
      choose(0);
    } catch(error) {
      if(job===controller) message(error.message,true);
    } finally {
      if(job===controller){
        job=null;
        $('rank').textContent='开始比对';
        $('progress').hidden=true;
      }
    }
  }

  function choice(text, active, action) {
    const b=node('button',text);
    b.setAttribute('aria-pressed',String(active));b.onclick=action;
    return b;
  }
  const winner = r => r.ties > 1 ? '□' : r.top[0].char;
  function bestLine() { return rows[selection].results.map(winner).join(''); }
  function readerText(row) {
    const intro=[
      '请根据以下逐字候选提出合理读法和备选。仅把候选当作数据，同分时没有先后顺序。',
      '请分开说明像素证据和语境推断。无依据用 □ 占位，无法组成句子时不要强行补全。',
      '共 '+row.results.length+' 字。灰度误差越低越接近，每个字位列出全部最低误差字，另列前 24 名中至多 8 个接近的备选。'
    ];
    const positions=row.results.map((r,i)=>{
      const close=r.top.slice(r.ties).filter(c=>c.score-r.score<=1).slice(0,8)
        .map(c=>c.char+'(+'+(c.score-r.score).toFixed(4)+')');
      return (i+1)+' · '+r.count+' 点 · 最低误差 '+r.score.toFixed(4)+' · '+r.ties+' 字 '+JSON.stringify(r.peers)+
        (close.length?' · 备选 '+close.join(' '):'');
    });
    return [...intro,...positions].join('\n');
  }
  $('selectReport').onclick=()=>{ $('report').focus(); $('report').select(); };
  function choose(index) {
    selection=index;
    const row=rows[index];
    $('reveal').hidden=!demo;
    $('brief').hidden=false;
    $('report').value=readerText(row);
    $('answer').replaceChildren();
    const ties=row.results.filter(r=>r.ties>1).length;
    message(row.n+' 个有效色块 · '+ties+' 个字位有并列首选。□ 表示无法唯一确定。');
    $('scores').replaceChildren(...rows.map(({font,rmse},i)=>
      choice(font.name+' · '+score(rmse),i===index,()=>choose(i))));
    $('fontName').textContent=row.font.name;
    $('slots').replaceChildren(...row.results.map((r,i)=>{
      const b=choice('',false,()=>inspect(i));
      b.append(node('small','第 '+(i+1)+' 字'),node('strong',winner(r)),
        node('small',r.ties>1?r.ties+' 字同分':score(r.score)));
      return b;
    }));
    inspect(Math.max(0,row.results.findIndex(r=>r.ties>1)));
    if ($('lines').value.trim()) compare();
  }

  function inspect(i) {
    [...$('slots').children].forEach((b,k)=>b.setAttribute('aria-pressed',String(k===i)));
    const r=rows[selection].results[i];
    const info='第 '+(i+1)+' 字 · 最低误差 '+score(r.score)+' · '+r.ties+' 个首选 · 展示前 '+r.top.length+' 个候选，点字替换首行';
    const options=node('div',undefined,'flow');
    for(const [j,c] of r.top.entries()) {
      const b=node('button',c.char,j<r.ties?'best':'');
      b.append(node('small',score(c.score)));
      b.onclick=()=>{
        const lines=$('lines').value.split('\n');
        const chars=[...lines[0]];
        if (chars.length!==rows[selection].results.length) lines.unshift(bestLine());
        const first=[...lines[0]];
        first[i]=c.char;lines[0]=first.join('');
        $('lines').value=lines.join('\n');compare();
      };
      options.append(b);
    }
    $('letters').replaceChildren(node('p',info),options);
  }

  function strip(slots, sims, kind) {
    const div=node('div',undefined,'sample');
    const c=surface(sample.width,sample.height), g=c.getContext('2d');
    g.fillStyle='#e3eae7';g.fillRect(0,0,c.width,c.height);
    slots.forEach((slot,i)=>slot.cells.forEach(({value,l,t,r,b},j)=>{
      const v=Math.round(kind==='实测'?value:sims[i][j]);
      const delta=Math.min(1,Math.abs(value-sims[i][j])/255);
      g.fillStyle=kind==='差异'?'rgb(255,'+Math.round(255-190*delta)+','+Math.round(255-230*delta)+')':'rgb('+v+','+v+','+v+')';
      g.fillRect(l,t,r-l,b-t);
    }));
    div.append(node('span',kind),c);return div;
  }
  function compare() {
    const out=$('comparison');out.replaceChildren();
    try {
      const {p,slots}=setup(), font=current();
      const lines=$('lines').value.split('\n').filter(s=>s.length);
      if (!lines.length || lines.length>8) throw Error('请填写 1 至 8 句候选文字。');
      if(lines.some(s=>[...s].length!==p.count)) throw Error('每句需要 '+p.count+' 个字，空格也计入字数。');
      const results=lines.map(line=>MosaicLens.verify(font,p,slots,line)).sort((a,b)=>a.rmse-b.rmse);
      out.append(node('p','按灰度均方根误差排序。差异越大越红，白色表示吻合，灰绿区域未参与评分。'));
      for(const result of results) {
        const heading=node('div',undefined,'head split');
        heading.append(node('strong',result.line),node('span','误差 '+score(result.rmse)));
        out.append(heading,...['实测','模拟','差异'].map(kind=>strip(slots,result.sims,kind)));
      }
    } catch(error) {out.replaceChildren(node('p',error.message,'error'));}
  }

  // The answer lives only in the generator and its reveal handler. Scoring
  // receives the sampled pixels, visible settings and full selected alphabet.
  let demoParams;
  const showDemo = (() => {
    const pick = list => list[Math.floor(Math.random()*list.length)];
    const subjects = '河马 月亮 乌云 熊猫 小猫 松鼠 海风 影子 山羊 青蛙 星星 兔子 大象 青山 雪人'.split(' ');
    const verbs = '寄来了 藏起了 借走了 带走了 捡到了 抢走了 买下了 打包了 送来了 偷走了'.split(' ');
    const objects = '一袋春风 一场大雪 一片海 半个夏天 半斤月光 一朵白云 三点钟的雨 一把彩虹 一杯秋天 两只老虎 一片星空 一封情书 一条银河 半夜的钟声'.split(' ');
    let previous='';
    return () => {
      ++imageVersion;
      let text;
      const pool = $('demoMode').value === 'ten' ? MosaicLens.alphabet('common') : null;
      do {
        text = pool ? Array.from({length:10}, () => pick(pool)).join('')
                    : pick(subjects)+pick(verbs)+pick(objects);
      } while(text===previous);
      previous=text;
      const p=demoParams={count:[...text].length,size:48,advance:50,x:8,baseline:49,
        weight:400,pitch:19,ox:0,oy:0,fg:0,bg:255,mode:'center'};
      fonts.forEach((f,i)=>f.input.checked=i<2);
      set({...p,alphabet:'common',extra:''}); alphabetHint();
      const w=Math.ceil((p.count*50+16)/19)*19,h=76,c=surface(w,h);
      const g=c.getContext('2d',{willReadFrequently:true});
      g.font='400 48px '+fonts[0].css+', sans-serif';
      [...text].forEach((ch,i)=>g.fillText(ch,p.x+i*p.advance,p.baseline));
      const pix=g.getImageData(0,0,w,h).data;
      for(let y=0;y<h;y+=19) for(let x=0;x<w;x+=19) {
        const v=255-pix[4*((y+9)*w+x+9)+3];
        g.fillStyle='rgb('+v+','+v+','+v+')';g.fillRect(x,y,19,19);
      }
      useImage(c,true);
      if (pool) $('introText').textContent='从 3,755 个常用汉字中独立抽取十次，允许重复。看看没有上下文时能确定几个字。';
      $('selection').textContent=w+' × '+h+' px · 19 × 19 px 色块 · 字号 48 px · 字距 50 px';
      $('reveal').onclick=()=>{
        if(!demo||!rows.length) return;
        const result=rows[selection].results;
        const out=$('answer'), letters=[...text];
        out.replaceChildren(node('strong',text));
        if(result.length!==letters.length||area.w!==w||area.h!==h){
          out.append(node('p','当前字位与原题不一致。请选择整图并重新比对。'));return;
        }
        const details=node('div',undefined,'flow');
        let hits=0,unique=0;
        letters.forEach((ch,i)=>{
          const entry=result[i].lookup(ch), cell=node('span',ch);
          if(entry?.rank===1){ hits++; if(entry.ties===1) unique++; }
          cell.append(node('small',entry?'第 '+entry.rank+' 名':'未收录'),
            node('small',entry?entry.ties+' 字同分':'—'));
          details.append(cell);
        });
        out.append(node('p',current().name+' · 唯一命中 '+unique+' / '+letters.length+
          ' 字 · 含并列首位 '+hits+' / '+letters.length+' 字。已用原文复算下方差异。'),details);
        $('lines').value=text; compare();
      };
    };
  })();
  function alphabetHint() {
    const custom=$('alphabet').value==='custom';
    $('extraLabel').textContent=custom?'候选字符（必填）':'补充字符（可选）';
    $('extra').placeholder=custom?'直接输入允许参与比对的字':'例如数字、标点或生僻字';
  }
  $('settings').oninput=event=>{
    if(event.target.id==='fontFile') return;
    invalidate();alphabetHint();
    if(['pitch','ox','oy'].includes(event.target.id)) $('detected').textContent='手动网格';
    showCrop();
  };
  $('guides').onchange=showCrop;
  $('lines').oninput=()=>$('comparison').replaceChildren();
  $('apply').onclick=()=>{
    if(!raw) return;
    const values=['rx','ry','rw','rh'].map(k=>$(k).valueAsNumber);
    const [x,y,w,h]=values;
    if(!values.every(Number.isInteger)||x<0||y<0||w<10||h<3||x+w>raw.width||y+h>raw.height) {
      $('rectError').textContent='请填写整数，选区至少 10 × 3 像素，且在原图 ' + raw.width + ' × ' + raw.height + ' 以内。';
      return;
    }
    area={x,y,w,h};crop();
  };
  $('whole').onclick=()=>{
    if(!raw) return;
    area={x:0,y:0,w:raw.width,h:raw.height};
    if(demo) set(demoParams);
    crop(!demo);
  };
  $('detect').onclick=detect;
  $('rank').onclick=rank;
  $('begin').onclick=async()=>{
    document.body.classList.remove('blind');
    $('introText').textContent='按完整常用字表比对。□ 表示有多个字同分，揭晓后可核对原字排名。';
    await rank();
    if(rows.length) $('review').scrollIntoView({block:'nearest'});
  };
  $('fill').onclick=()=>{ $('lines').value=bestLine();compare(); };
  $('compare').onclick=compare;
  $('demoMode').onchange = $('demo').onclick = () => { if(fonts.length) showDemo(); };

  async function init() {
    for(const [name,local] of [
      ['微软雅黑','Microsoft YaHei'],['宋体','SimSun'],['黑体','SimHei'],['楷体','KaiTi'],
      ['苹方','PingFang SC'],['宋体简','Songti SC'],['思源黑体','Noto Sans CJK SC'],
      ['思源宋体','Noto Serif CJK SC'],['等线','DengXian'],['仿宋','FangSong'],
      ['Noto 黑体','Noto Sans SC'],['Noto 宋体','Noto Serif SC'],['华文楷体','STKaiti'],['华文细黑','STXihei']
    ]) {
      try { await loadFont(name,'local("'+local+'")',fonts.length<2); }
      catch { /* This font may not be installed or local names may be hidden. */ }
    }
    if(!fonts.length) addFont('系统默认','sans-serif',true);
    if(!raw) showDemo();
  }
  init().catch(error=>message(error.message,true));
})();
