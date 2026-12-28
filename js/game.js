/* ═══════════════════════════════════════════════════════════════
   GAME — "Впізнай кадр". Picks a random watched title, shows a
   text-free TMDB backdrop, offers 4 title choices. Runs until a
   wrong answer; best streak is saved permanently (and travels with
   backups, like everything else). Reuses tmdbFetch (already has its
   own cache/rate-limit handling) — no separate network layer needed. */
let _gameBackdropCache=_lsJSON('ct_gamebackdrops',{}); /* imdbID -> {backdrops:[paths],ts} | {none:true,ts} */
function _gameCacheSave(){_lsSet('ct_gamebackdrops',JSON.stringify(_gameBackdropCache));}
/* at most 12 frames per title: The Green Mile alone had 124 paths, ~1.1M chars across the whole list */
const GAME_FRAMES=12;
{let t=false;for(const k in _gameBackdropCache){const f=_gameBackdropCache[k].backdrops;if(f&&f.length>GAME_FRAMES){_gameBackdropCache[k].backdrops=f.slice(0,GAME_FRAMES);t=true;}}if(t)_gameCacheSave();}
/* records per game type: frame keeps its old keys, actor has its own */
const _GB_KEYS={frame:['ct_game_highscore','ct_game_roundbest'],actor:['ct_game_actor_hs','ct_game_actor_rb'],quote:['ct_game_quote_hs','ct_game_quote_rb'],director:['ct_game_dir_hs','ct_game_dir_rb'],year:['ct_game_year_hs','ct_game_year_rb']};
const _gameBest={};for(const t in _GB_KEYS)_gameBest[t]={streak:parseInt(localStorage.getItem(_GB_KEYS[t][0])||'0'),round:parseInt(localStorage.getItem(_GB_KEYS[t][1])||'0')};
function _gb(){return _gameBest[_game.type]||_gameBest.frame;}
function _gameBestSave(t=_game.type){const b=_gameBest[t];_lsSet(_GB_KEYS[t][0],String(b.streak));_lsSet(_GB_KEYS[t][1],String(b.round));}
/* game types: «Кадр» guesses the title from a frame, «Актор» guesses where the shown actor played */
const GAME_TYPES={frame:{name:'Кадр',sub:'Кадр без тексту з того, що ти переглянув. Обери назву з чотирьох схожих варіантів',unit:'кадрів',load:'Завантажую кадр…'},
  actor:{name:'Актор',sub:'Фото актора з головних ролей у тому, що ти переглянув. Вгадай, де він грав',unit:'акторів',load:'Шукаю актора…',what:'актора',many:'Актори'},
  quote:{name:'Цитата',sub:'Гасло з картки тайтлу, який ти переглянув. Вгадай, звідки воно',unit:'цитат',load:'Шукаю цитату…',what:'цитату',many:'Цитати'},
  director:{name:'Режисер',sub:'Фото режисера фільму, який ти переглянув. Вгадай, який із чотирьох фільмів зняв він',unit:'режисерів',load:'Шукаю режисера…',what:'режисера',many:'Режисери'},
  year:{name:'Рік',sub:'Постер того, що ти переглянув, і чотири роки поруч. Обери рік виходу',unit:'постерів',load:'Шукаю постер…',what:'рік',many:'Постери'}};
GAME_TYPES.frame.what='кадр';GAME_TYPES.frame.many='Кадри';
const GAME_ROUND=10;
let GAME_MIN=20; /* 1.44: fewer watched titles — the same few come round again and again; the games open from 20 */
function _gameLocked(){return watched.length<GAME_MIN;}
let _game={type:Object.hasOwn(GAME_TYPES,localStorage.getItem('ct_game_type')||'')||['puzzle','chrono'].includes(localStorage.getItem('ct_game_type'))?localStorage.getItem('ct_game_type'):'frame',mode:'streak',filter:'all',pool:[],q:0,score:0,streak:0,recent:[],log:[],answered:true,current:null,next:null};

/* Ukrainian titles for the options: one TMDB /find call per title (it returns the localized title), kept for good.
   '' = TMDB has no title for it; the original title is used then */
let _gameUk=_lsJSON('ct_game_uk',{});
async function _gameUkName(item){
  if(!Object.hasOwn(_gameUk,item.imdbID)){
    try{
      const d=await tmdbFetch(`/find/${item.imdbID}?external_source=imdb_id&language=uk-UA`);
      if(!d)return item.title; /* network or key problem: ask again next time */
      const m=d.movie_results?.[0],t=d.tv_results?.[0];
      const r=item.type==='series'?(t||m):(m||t);
      _gameUk[item.imdbID]=((r&&(r.title||r.name))||'').trim();
      _lsSet('ct_game_uk',JSON.stringify(_gameUk));
    }catch(e){return item.title;}
  }
  return _gameUk[item.imdbID]||item.title;
}
function _gameEligible(){return watched.filter(i=>i.imdbID&&i.title&&(i.type==='movie'||i.type==='series')&&(_game.type!=='actor'||_gameKind(i)!=='anim')
  &&(_game.type!=='director'||i.type==='movie')&&(_game.type!=='year'||(parseInt(i.year)>1880&&!!i.poster)));} /* animation: voice actors only; 1.52: «Режисер» films only (a series has many), «Рік» needs a year and a poster */
function _gameKind(i){const c=i.customCategory||i.type;return c==='anime'||c==='cartoon'?'anim':i.type==='series'?'series':'movie';}

/* ── start screen «Великий екран»: game picked by picture tiles, one big screen with the game's own visual ── */
let _gxPics=null,_gxFetching=false;
function _gxVisuals(){
  if(_gxPics)return _gxPics;
  const elig=new Set(_gameEligible().map(i=>i.imdbID));
  const frames=Object.entries(_gameBackdropCache).filter(([k,v])=>elig.has(k)&&v.backdrops?.length).map(([,v])=>v.backdrops[0]);
  const faces=[...Object.values(typeof _sxP==='object'?_sxP:{}).map(v=>v[1]),...Object.values(_gameCast).flatMap(v=>(v.top||[]).slice(0,1).map(a=>a[3]))]
    .filter(p=>typeof p==='string'&&/^\/[\w.-]+$/.test(p));
  const quotes=Object.values(_gameTag).map(v=>v.t).filter(t=>t&&t.length<=110);
  const any=a=>a.length?a[Math.floor(Math.random()*a.length)]:'';
  const f4=[];for(let k=0;k<12&&f4.length<4&&faces.length;k++){const f=any(faces);if(!f4.includes(f))f4.push(f);}
  _gxPics={frame:any(frames),frame2:any(frames),faces:f4,quote:any(quotes)};
  /* nothing cached yet (first visit): fetch one frame for the screen, then redraw once */
  if(!_gxPics.frame&&!_gxFetching&&TMDB_KEY&&!_tmdbBlocked){
    const pool=_gameEligible().filter(i=>i.type==='movie');
    if(pool.length){_gxFetching=true;_gameGetBackdrop(pool[Math.floor(Math.random()*pool.length)]).then(u=>{if(u){_gxPics=null;loadGameTab();}}).catch(()=>{});}
  }
  return _gxPics;
}
const GX_SCREEN={
  frame:{q:'Що це за фільм?',d:'Кадр без тексту з того, що ти переглянув, і чотири схожі назви.'},
  actor:{q:'Де грало це обличчя?',d:'Фото з головних ролей у переглянутому. Обери, де саме.'},
  quote:{q:'Звідки ця цитата?',d:'Гасло з афіші переглянутого тайтлу, назву в ньому приховано.'},
  director:{q:'Що зняв цей режисер?',d:'Фото режисера фільму з переглянутого. Обери, який із чотирьох фільмів його.'},
  year:{q:'Якого це року?',d:'Постер із переглянутого і чотири роки поруч. Обери рік виходу.'},
};
/* 1.51: the record of a game as a line of the phone's list; nothing played yet — no line */
function _gxRec(k){
  let t='';
  if(_gameBest[k]){const b=_gameBest[k];t=[b.streak>0&&`серія ${b.streak}`,b.round>0&&`раунд ${b.round}/${GAME_ROUND}`].filter(Boolean).join(' · ');}
  else if(k==='chrono'){const m=Math.max(0,...Object.values(typeof _chBest==='object'?_chBest:{}).map(Number).filter(Number.isFinite));if(m>0)t=`серія ${m}`;}
  else if(k==='puzzle'){const m=Math.min(...Object.values(typeof _pzBest==='object'?_pzBest:{}).map(v=>+v?.m).filter(n=>n>0));if(Number.isFinite(m))t=`найкраще ${m} ${m%10===1&&m%100!==11?'хід':m%10>=2&&m%10<=4&&(m%100<12||m%100>14)?'ходи':'ходів'}`;}
  return t?`<small class="gx-rec">рекорд: ${t}</small>`:'';
}
function loadGameTab(){
  const el=document.getElementById('gameStart');if(!el)return;
  const all=_gameEligible(),cnt={all:all.length,movie:0,series:0,anim:0};all.forEach(i=>cnt[_gameKind(i)]++);
  if(_game.filter!=='all'&&cnt[_game.filter]<4)_game.filter='all';
  const V=_gxVisuals();
  const h=document.querySelector('#tab-game .section-title'),sb=document.querySelector('#tab-game .recs-sub');
  if(h)h.textContent='Ігри';if(sb)sb.textContent='';
  const img=(p,w)=>_tsImg(p,w);
  const thumb={
    frame:V.frame2||V.frame?`<img src="${esc(img(V.frame2||V.frame,'w300'))}" alt="">`:`<span class="gx-th-ic">${ic('frame')}</span>`,
    actor:V.faces.length?`<span class="gx-th-f">${V.faces.map(f=>`<img src="${esc(img(f,'w185'))}" alt="">`).join('')}</span>`:`<span class="gx-th-ic">${ic('person')}</span>`,
    quote:'<span class="gx-th-q">«»</span>',
    director:_gameDirFace()?`<img src="${esc(img(_gameDirFace(),'w185'))}" alt="">`:`<span class="gx-th-ic">${ic('person')}</span>`,
    year:'<span class="gx-th-q">’95</span>',
  };
  const tdesc={frame:'назви фільм за кадром',actor:'де грало це обличчя',quote:'звідки це гасло',director:'що зняв цей режисер',year:'якого це року'};
  thumb.puzzle=`<span class="gx-th-pz">${'<i></i>'.repeat(9)}</span>`;thumb.chrono='<span class="gx-th-ch"><i></i><i></i><i></i><i></i></span>';
  const GL=[...Object.entries(GAME_TYPES).map(([k,v])=>[k,v.name,tdesc[k],GX_SCREEN[k].d]),
    ['puzzle',"П'ятнашки",'склади постер','Постер розрізано на клітинки, одна порожня. Пересувай, поки картинка не складеться. Від 3×3 до 6×6.'],
    ['chrono','Хронологія','розстав по роках','Постери з переглянутого: розстав від найстарішого до найновішого. Серія до першої помилки.']];
  /* phone: first a list of wide cards; a tap opens that game's screen with «‹ Усі ігри» above it */
  if(_gxPhone()&&_gxList){
    el.innerHTML=`<div class="gx-list" role="list">${GL.map(([k,l,,d])=>`<button class="gx-card" role="listitem" data-act="setGameType" data-args="${A(`${k}`)}">
      <span class="gx-th">${thumb[k]}</span><span class="gx-ct"><b>${l}</b><span>${k!=='puzzle'&&_gameLocked()?`Відкриється з ${GAME_MIN} переглянутих · зараз ${watched.length}`:d}</span>${_gxRec(k)}</span><span class="gx-chev" aria-hidden="true">›</span></button>`).join('')}</div>`;
    return;
  }
  if(!_gxPhone()&&_gameLocked()&&!_gxPicked&&_game.type!=='puzzle')_game.type='puzzle'; /* 1.49: only П’ятнашки are open yet */
  const types=_gxPhone()?`<button class="gx-back" data-act="gxBack"><span aria-hidden="true">‹</span>Усі ігри</button>`
    :`<div class="gx-types" role="group" aria-label="Гра">${GL.map(([k,l,t])=>`<button class="gx-t${_game.type===k?' on':''}" aria-pressed="${_game.type===k}" data-act="setGameType" data-args="${A(`${k}`)}">
      <span class="gx-th">${thumb[k]}</span><span class="gx-t-tx"><b>${l}</b><span>${k!=='puzzle'&&_gameLocked()?`з ${GAME_MIN} переглянутих`:t}</span></span></button>`).join('')}</div>`;
  if(_game.type==='puzzle'){el.innerHTML=types+pzScreen();return;}
  if(_game.type==='chrono'){el.innerHTML=types+chScreen();return;}
  const n=cnt[_game.filter],T=GAME_TYPES[_game.type],S=GX_SCREEN[_game.type],b=_gb();
  const blocked=!TMDB_KEY?'Кадри й фото бере TMDB — додай ключ у Налаштуваннях.':_tmdbBlocked?'TMDB зараз не відповідає, кадри й фото не завантажити. Спробуй трохи згодом.':_gameLocked()?`Гра відкриється, коли в «Переглянутому» буде ${GAME_MIN} тайтлів. Зараз ${watched.length}.`:n<4?`Для гри потрібно щонайменше 4 переглянуті тайтли, а тут ${n}.`:'';
  let bg='',peek='';
  if(_game.type==='frame'&&V.frame){const u=esc(img(V.frame,'w780'));bg=`<img class="gx-bg" src="${u}" alt="">`;peek=`<div class="gx-peek"><img src="${u}" alt=""><i>?</i></div>`;}
  else if(_game.type==='actor'&&V.faces.length){const u=esc(img(V.faces[0],'h632'));bg=`<img class="gx-bg" src="${u}" alt="">`;peek=`<div class="gx-peek gx-peek-p"><img src="${u}" alt=""><i>?</i></div>`;}
  else if(_game.type==='director'&&_gameDirFace()){const u=esc(img(_gameDirFace(),'h632'));bg=`<img class="gx-bg" src="${u}" alt="">`;peek=`<div class="gx-peek gx-peek-p"><img src="${u}" alt=""><i>?</i></div>`;}
  else if(_game.type==='year'){const ps_=watched.filter(i=>i.poster&&parseInt(i.year)>1880),p=ps_[Math.floor(Math.random()*ps_.length)];if(p){const u=esc(ps(p.poster));peek=`<div class="gx-peek gx-peek-p"><img src="${u}" alt=""><i>?</i></div>`;}}
  else if(_game.type==='quote'){peek=`<div class="gx-peek gx-peek-q"><p>${esc(V.quote||'Її хоробрість змінить світ!')}</p></div>`;}
  el.innerHTML=`
    ${types}
    <section class="gx-screen gx-${_game.type}">${bg}${peek}
      <div class="gx-in">
        <div class="gx-k">Впізнай ${T.what}</div>
        <h2 class="gx-q">${S.q}</h2>
        <p class="gx-d">${S.d}</p>
        ${blocked?`<div class="recs-note">${ic('info')}<span>${blocked}</span>${!TMDB_KEY?`<button class="btn" data-act="openIO" data-args="[&quot;stKeys&quot;]">Додати ключ</button>`:''}</div>`:''}
        <p class="pz-lbl">З чого брати</p>
        <div class="cat-seg game-filter" role="group" aria-label="З чого брати">${[['all','Усе'],['movie','Фільми'],['series','Серіали'],['anim','Анімація']].filter(([k])=>k==='all'||cnt[k]>=4)
          .map(([k,l])=>`<button class="cat-chip${_game.filter===k?' on':''}" data-act="setGameFilter" data-args="${A(`${k}`)}">${l}<span class="num">${cnt[k]}</span></button>`).join('')}</div>
        <div class="gx-modes">
          <button class="gx-mode p" data-act="startGame" data-args="[&quot;streak&quot;]" ${blocked?'disabled':''}><b>Серія</b><span>до першої помилки · рекорд <span class="num">${b.streak}</span></span></button>
          <button class="gx-mode" data-act="startGame" data-args="[&quot;round&quot;]" ${blocked?'disabled':''}><b>Раунд з ${GAME_ROUND}</b><span>найкраще <span class="num">${b.round}</span> з ${GAME_ROUND}</span></button>
        </div>
      </div>
    </section>
    <p class="game-keys">Клавіші: <kbd>1</kbd>–<kbd>4</kbd> відповідь · <kbd>Enter</kbd> далі · <kbd>Esc</kbd> вийти</p>`;
}
function setGameFilter(k){_game.filter=k;loadGameTab();}
let _gxPicked=false;
function setGameType(k){_gxPicked=true;if(!GAME_TYPES[k]&&k!=='puzzle'&&k!=='chrono')return;_game.type=k;_game.next=null;_lsSet('ct_game_type',k);
  if(_gxPhone()&&_gxList){_gxList=false;_gxLy=true;_lyOpen('gxGame',()=>{_gxLy=false;_gxList=true;loadGameTab();scrollTo(0,0);});
    loadGameTab();scrollTo(0,0);document.querySelector('#gameStart .gx-back')?.focus();return;}loadGameTab();}
let _gxList=true; /* phone: the «Ігри» tab opens on the list of games */
const _gxPhone=()=>matchMedia('(max-width:700px)').matches;
let _gxLy=false; /* phone: the game screen has its own history entry, so Back returns to the list */
function _gxLayerDone(){if(_gxLy){_gxLy=false;_lyDone('gxGame');}}
function gxBack(){_gxLayerDone();_gxList=true;loadGameTab();scrollTo(0,0);document.querySelector(`#gameStart .gx-card[data-args*="${_game.type}"]`)?.focus();}

/* bumped on every start and close: an answer that arrives for an older game must not paint over the current one */
let _gameRun=0;
function startGame(mode){
  _gameRun++;if(typeof _pzStop==='function')_pzStop();if(typeof _chStop==='function')_chStop();document.querySelector('#gameModalBg .game-modal')?.classList.remove('pz-on');
  mode=mode||_game.mode;
  if(!Object.hasOwn(GAME_TYPES,_game.type))_game.type='frame'; /* 1.49.2: П’ятнашки/Хронологія start elsewhere */
  const pool=_gameEligible().filter(i=>_game.filter==='all'||_gameKind(i)===_game.filter);
  if(pool.length<4||_gameLocked())return;
  _game={..._game,mode,pool,q:0,score:0,streak:0,recent:[],used:new Set(),log:[],answered:true,current:null,next:null};
  document.getElementById('gameTitle').textContent=(mode==='round'?`Раунд з ${GAME_ROUND} ${GAME_TYPES[_game.type].unit}`:'Серія')+(_game.type!=='frame'&&mode!=='round'?` · ${GAME_TYPES[_game.type].name}`:'');
  if(document.getElementById('gameModalBg').classList.contains('hidden'))_gameFocus.el=null;
  document.getElementById('gameModalBg').classList.remove('hidden');_lyOpen('game',()=>closeGameModal());_inertSync();
  _focusIn(document.querySelector('#gameModalBg .game-modal'),_gameFocus);
  document.getElementById('gameOver').classList.add('hidden');
  document.getElementById('gamePlay').classList.remove('hidden');
  gameNextQuestion();
}
const _gameFocus={el:null}; /* the start button that opened the game window */
function closeGameModal(){
  _gameRun++;if(typeof _pzStop==='function')_pzStop();if(typeof _chStop==='function')_chStop();document.getElementById('gameModalBg').classList.add('hidden');_game.answered=true;
  _lyDone('game');_inertSync();loadGameTab();
  _focusBack(_gameFocus,()=>document.querySelector('#gameStart button')); /* the start screen was redrawn: its first button */
}

function _gameHud(){
  const h=document.getElementById('gameHud');if(!h)return;
  if(_game.mode==='round'){
    const dots=Array.from({length:GAME_ROUND},(_,k)=>{const l=_game.log[k];return `<i class="${l?(l.ok?'ok':'bad'):k===_game.q-1?'cur':''}"></i>`;}).join('');
    h.innerHTML=`<span class="game-dots" aria-label="Кадр ${_game.q} з ${GAME_ROUND}, правильно ${_game.score}">${dots}</span><span class="num">${_game.score}/${GAME_ROUND}</span>`;
  }else h.innerHTML=`<span>Серія <b class="num">${_game.streak}</b></span><span class="game-hud-dim">рекорд <span class="num">${_gb().streak}</span></span>`;
}

async function _gameGetBackdrop(item){
  const cached=_gameBackdropCache[item.imdbID];
  if(cached){
    if(cached.none)return null;
    if(cached.backdrops?.length)return`https://image.tmdb.org/t/p/w780${cached.backdrops[Math.floor(Math.random()*cached.backdrops.length)]}`;
  }
  try{
    const f=await tmdbFindIds(item.imdbID);
    const isSeries=item.type==='series';
    const kind=isSeries?(f.t?'tv':f.m?'movie':null):(f.m?'movie':f.t?'tv':null);
    if(!kind){_gameBackdropCache[item.imdbID]={none:true,ts:Date.now()};_gameCacheSave();return null;}
    const imgData=await tmdbFetch(`/${kind}/${kind==='tv'?f.t:f.m}/images`);
    if(!imgData){_gameNet=true;return null;} /* no answer is not «no frames»: do not cache it as none */
    const all=imgData.backdrops||[];
    /* text-free frames first (no language = no title lettering), best rated first */
    const clean=all.filter(b=>!b.iso_639_1),use=(clean.length?clean:all).slice().sort((a,b)=>(b.vote_average||0)-(a.vote_average||0)).map(b=>b.file_path).slice(0,GAME_FRAMES);
    if(!use.length){_gameBackdropCache[item.imdbID]={none:true,ts:Date.now()};_gameCacheSave();return null;}
    _gameBackdropCache[item.imdbID]={backdrops:use,ts:Date.now()};_gameCacheSave();
    return`https://image.tmdb.org/t/p/w780${use[Math.floor(Math.random()*use.length)]}`;
  }catch(e){_gameNet=true;return null;}
}
/* next title with a usable frame, avoiding the last ten shown; the image is fetched into the cache */
async function _gamePick(){
  const fresh=_game.pool.filter(p=>!_game.used.has(p.imdbID)&&p.imdbID!==_game.current?.item.imdbID);
  const src=fresh;if(!src.length)return {done:true}; /* 1.44: every title once per game */
  const tried=new Set();
  for(let i=0;i<10&&tried.size<src.length;i++){
    const cand=src[Math.floor(Math.random()*src.length)];
    if(tried.has(cand.imdbID))continue;tried.add(cand.imdbID);
    const url=await _gameGetBackdrop(cand);
    if(url){
      const items=[cand,..._gameDistractors(cand)];
      const [,names]=await Promise.all([new Promise(r=>{const im=new Image();im.onload=im.onerror=r;im.src=url;}),Promise.all(items.map(_gameUkName))]);
      const opts=items.map((it,k)=>({id:it.imdbID,name:names[k]}));
      /* two options that read the same in Ukrainian would be unanswerable: fall back to the originals for those */
      opts.forEach((o,k)=>{if(opts.some((p,j)=>j!==k&&p.name===o.name))o.name=items[k].title;});
      return{item:cand,url,name:opts[0].name,opts};
    }
  }
  return null;
}
/* wrong options look like the right one: same kind, nearby years, a shared genre —
   but never another part of the same franchise (near-identical frames) */
function _gameDistractors(item,n=3){
  const kind=_gameKind(item),y=parseInt(item.year)||0,g=new Set((item.genre||'').split(',').map(x=>x.trim()).filter(Boolean));
  const coll=_collCache[item.imdbID]?.collId;
  const ranked=_gameEligible().filter(p=>p.title!==item.title&&p.imdbID!==item.imdbID&&!(coll&&_collCache[p.imdbID]?.collId===coll))
    .map(p=>({p,s:(_gameKind(p)===kind?4:0)+(Math.abs((parseInt(p.year)||0)-y)<=8?2:0)+((p.genre||'').split(',').some(x=>g.has(x.trim()))?1:0)+Math.random()*1.5}))
    .sort((a,b)=>b.s-a.s).slice(0,14);
  const seen=new Set(),out=[];
  for(const r of _gameShuffle(ranked)){if(seen.has(r.p.title))continue;seen.add(r.p.title);out.push(r.p);if(out.length===n)break;}
  return out;
}
function _gameShuffle(arr){const a=arr.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

async function gameNextQuestion(){
  if(_game.mode==='round'&&_game.q>=GAME_ROUND){gameEnd();return;}
  const run=_gameRun;
  _game.q++;_game.answered=true;
  document.getElementById('gameReveal').innerHTML='';
  document.getElementById('gameOpts').innerHTML='';
  const sw=document.getElementById('gameShotWrap');sw.classList.toggle('portrait',_game.type==='actor'||_game.type==='director'||_game.type==='year');sw.classList.toggle('quote',_game.type==='quote');sw.innerHTML=`<div class="spinner" role="status">${GAME_TYPES[_game.type].load}</div>`;
  _gameHud();
  const pick=await(_game.next||_gamePickAny());
  if(run!==_gameRun)return; /* closed or restarted while loading */
  _game.next=null;
  if(document.getElementById('gameModalBg').classList.contains('hidden'))return;
  if(pick?.done){gameEnd('all');return;}
  if(pick?.net){gameEnd('net');return;}
  if(!pick){gameEnd(true);return;}
  _game.current=pick;_game.used.add(pick.item.imdbID);
  _game.recent.push(pick.item.imdbID);if(_game.recent.length>Math.min(10,_game.pool.length-1))_game.recent.shift();
  document.getElementById('gameShotWrap').innerHTML=pick.quote?`<blockquote class="game-quote">«${esc(pick.quote)}»</blockquote>`:`<img src="${esc(pick.url)}" alt="${pick.dir?'Режисер, якого треба впізнати':pick.actor?'Актор, якого треба впізнати':pick.yr?esc(pick.name):'Кадр, який треба впізнати'}">${pick.yr?`<span class="game-cap">${esc(pick.name)}</span>`:''}`;
  const opts=pick.yr?pick.opts.slice().sort((a,b)=>a.name-b.name):_gameShuffle(pick.opts); /* «Рік»: years in order */
  const box=document.getElementById('gameOpts');box.innerHTML='';
  opts.forEach((o,k)=>{const b=document.createElement('button');b.className='game-opt';b.dataset.id=o.id;
    b.innerHTML=`<kbd>${k+1}</kbd><span></span>`;b.querySelector('span').textContent=o.name;b.onclick=()=>_gameAnswer(b);box.appendChild(b);});
  _game.answered=false;
  _game.next=_gamePickAny(); /* the next one loads while you think */
}

function _gameAnswer(btn){
  if(_game.answered)return;_game.answered=true;
  const item=_game.current.item,act=_game.current.actor,dir=_game.current.dir,name=_game.current.name||item.title,ok=btn.dataset.id===item.imdbID;
  document.querySelectorAll('#gameOpts .game-opt').forEach(b=>{b.disabled=true;if(b.dataset.id===item.imdbID)b.classList.add('right');});
  if(!ok)btn.classList.add('wrong');
  _game.log.push({item,ok,name,actor:act?.name,actorId:act?.id});
  const orig=name!==item.title?` <small class="game-orig">(${esc(item.title)})</small>`:'';
  if(ok){_game.score++;_game.streak++;}
  if(_game.mode==='streak'&&_game.streak>_gb().streak){_gb().streak=_game.streak;_gameBestSave();}
  _gameHud();
  const out=ok&&_game.pool.every(p=>_game.used.has(p.imdbID)); /* that was the last title */
  const last=out||(_game.mode==='round'?_game.q>=GAME_ROUND:!ok);
  document.getElementById('gameReveal').innerHTML=`
    <img src="${esc(ps(item.poster)||BLANK)}" alt="" data-fb>
    <div class="game-reveal-txt"><div><b>${ok?'Так!':'Ні.'}</b> ${act?`<a href="https://www.themoviedb.org/person/${encodeURIComponent(act.id)}" target="_blank" rel="noopener">${esc(act.name)}</a>${dir?', режисер фільму ':`${act.character?` (${esc(act.character)})`:''} у `}`:'Це '}<a href="${imdbHref(item)}" target="_blank" rel="noopener">${esc(name)}</a>${orig}</div>
      <span>${esc(item.year||'')} · ${catLabel(item.customCategory||item.type)}${rateL(item)?` · ${rateL(item)}`:''}</span></div>
    <button class="btn primary" id="gameNextBtn" data-act="${last?'gameEnd':'gameNextQuestion'}"${out?' data-args="[&quot;all&quot;]"':''}>${last?'Підсумок':'Далі'} <kbd>Enter</kbd></button>`;
  document.getElementById('gameNextBtn').focus({preventScroll:true});
}

function gameEnd(noMoreImages){
  _game.answered=true;
  const all=noMoreImages==='all';if(all)noMoreImages=false; /* 1.44: every title of the set has been shown */
  if(_game.mode==='round'&&_game.score>_gb().round&&_game.q>=GAME_ROUND){_gb().round=_game.score;_gameBestSave();}
  document.getElementById('gamePlay').classList.add('hidden');
  const over=document.getElementById('gameOver');over.classList.remove('hidden');
  const round=_game.mode==='round';
  const record=round?_game.score>=_gb().round&&_game.score>0&&_game.q>=GAME_ROUND:_game.streak>0&&_game.streak>=_gb().streak;
  if(noMoreImages==='net'){ /* 1.51: TMDB did not answer: not the end of the set */
    const done=_game.log.length>0;
    over.innerHTML=`<div class="game-over-ic">${ic('refresh')}</div><div class="game-over-title">TMDB не відповідає</div><div class="game-over-sub">Не вдалося завантажити ${({frame:'кадри',actor:'фото акторів',quote:'цитати',director:'фото режисерів',year:'постери'}[_game.type]||'дані')}. Перевір з'єднання${done?`; твій результат: ${round?`${_game.score} з ${_game.q-1}`:`серія ${_game.streak}`}`:''}.</div>
      <div class="game-over-btns"><button class="btn primary" id="gameAgainBtn" data-act="startGame">${ic('refresh')}Спробувати ще <kbd>Enter</kbd></button><button class="btn" data-act="closeGameModal">Закрити</button></div>`;
    _gameHud();document.getElementById('gameAgainBtn').focus({preventScroll:true});return;
  }
  const n=_game.pool.length,clean=all&&_game.score===_game.q&&_game.q>0;
  if(all){
    const head=clean?`Ти вгадав усі ${n}!`:`Пройдено всі ${n}`;
    const sub=`Більше тайтлів у цьому наборі немає${clean?' — це максимум':''}. Додавай переглянуте, і гра ставатиме довшою.`;
    over.innerHTML=`<div class="game-over-ic">${ic(clean?'trophy':'check')}</div><div class="game-over-title">${head}</div><div class="game-over-sub">${sub}</div>
      <div class="game-over-btns"><button class="btn primary" id="gameAgainBtn" data-act="startGame">${ic('refresh')}Ще раз <kbd>Enter</kbd></button><button class="btn" data-act="closeGameModal">Закрити</button></div>`;
    _gameHud();document.getElementById('gameAgainBtn').focus({preventScroll:true});return;
  }
  const head=noMoreImages?`${GAME_TYPES[_game.type].many} закінчились`:round?`${_game.score} з ${GAME_ROUND}`:`Серія: ${_game.streak}`;
  const sub=noMoreImages?({frame:'Не вдалося знайти кадри',actor:'Не вдалося знайти фото акторів',quote:'Не вдалося знайти цитати',director:'Не вдалося знайти фото режисерів',year:'Не вдалося знайти постери'}[_game.type])+' для решти тайтлів у цьому наборі.':record?'Новий рекорд!':round?`Найкраще: ${_gb().round} з ${GAME_ROUND}`:`Рекорд лишається ${_gb().streak}`;
  const log=_game.log.slice(-GAME_ROUND);
  over.innerHTML=`
    <div class="game-over-ic">${ic(noMoreImages?'frame':record?'trophy':_game.score?'check':'film')}</div>
    <div class="game-over-title">${head}</div>
    <div class="game-over-sub">${sub}</div>
    ${log.length?`<ol class="game-log">${log.map(l=>`<li class="${l.ok?'ok':'bad'}">${ic(l.ok?'check':'minus')}<a href="${imdbHref(l.item)}" target="_blank" rel="noopener">${l.actor?`${esc(l.actor)} · `:''}${esc(l.name||l.item.title)}</a><span class="num">${esc(l.item.year||'')}</span></li>`).join('')}</ol>`:''}
    <div class="game-over-btns">
      <button class="btn primary" id="gameAgainBtn" data-act="startGame">${ic('refresh')}Ще раз <kbd>Enter</kbd></button>
      <button class="btn" data-act="closeGameModal">Закрити</button>
    </div>`;
  _gameHud();
  document.getElementById('gameAgainBtn').focus({preventScroll:true});
}

/* keyboard: 1–4 answer, Enter next / again, Esc close */
document.addEventListener('keydown',e=>{
  if(document.getElementById('gameModalBg')?.classList.contains('hidden'))return;
  if(e.key==='Escape'){closeGameModal();return;}
  if(/^[1-4]$/.test(e.key)&&!_game.answered){const b=document.querySelectorAll('#gameOpts .game-opt')[+e.key-1];if(b){e.preventDefault();_gameAnswer(b);}return;}
  if(e.key==='Enter'&&document.activeElement?.tagName!=='BUTTON'){const n=document.getElementById('gameNextBtn')||document.getElementById('gameAgainBtn');if(n&&n.offsetParent){e.preventDefault();n.click();}}
});


/* ── ACTOR game: a lead actor's photo from a watched title; the options are titles, and none of the wrong ones
   has that actor in its cast (checked against each title's cast, cached like the frames) ── */
let _gameCast=_lsJSON('ct_game_cast',{}); /* imdbID -> {ids:[up to 30 person ids], top:[[id,name,character,profile]] up to 6} | {none:true,ts} */
async function _gameGetCast(item){
  const c=_gameCast[item.imdbID];
  if(c&&(c.top||(c.ts&&Date.now()-c.ts<7*864e5)))return c.top?c:null;
  try{
    const f=await tmdbFindIds(item.imdbID);
    const kind=item.type==='series'?(f.t?'tv':f.m?'movie':null):(f.m?'movie':f.t?'tv':null);
    if(!kind){_gameCast[item.imdbID]={none:true,ts:Date.now()};_lsSet('ct_game_cast',JSON.stringify(_gameCast));return null;}
    const d=await tmdbFetch(`/${kind}/${kind==='tv'?f.t:f.m}/${kind==='tv'?'aggregate_credits':'credits'}`);
    if(!d){_gameNet=true;return null;} /* network or key problem: ask again next time */
    const cast=(d.cast||[]).slice().sort((a,b)=>(a.order??99)-(b.order??99));
    const top=cast.filter(p=>p.profile_path).slice(0,6).map(p=>[p.id,p.name,(p.character||p.roles?.[0]?.character||'').split('/')[0].trim(),p.profile_path]);
    const r=top.length?{ids:cast.slice(0,30).map(p=>p.id),top}:{none:true,ts:Date.now()};
    _gameCast[item.imdbID]=r;_lsSet('ct_game_cast',JSON.stringify(_gameCast));
    return r.top?r:null;
  }catch(e){_gameNet=true;return null;}
}
async function _gamePickActor(){
  const fresh=_game.pool.filter(p=>!_game.used.has(p.imdbID)&&p.imdbID!==_game.current?.item.imdbID);
  const src=fresh;if(!src.length)return {done:true}; /* 1.44: every title once per game */
  const tried=new Set(),shown=new Set(_game.log.map(l=>l.actorId).concat(_game.current?.actor?.id||[]));
  for(let i=0;i<10&&tried.size<src.length;i++){
    const cand=src[Math.floor(Math.random()*src.length)];
    if(tried.has(cand.imdbID))continue;tried.add(cand.imdbID);
    const cast=await _gameGetCast(cand);if(!cast)continue;
    const lead=cast.top.slice(0,4).filter(a=>!shown.has(a[0]));if(!lead.length)continue;
    const [id,aname,character,profile]=lead[Math.floor(Math.random()*lead.length)];
    /* wrong options: similar titles whose cast does not have this actor */
    const cands=_gameDistractors(cand,7),casts=await Promise.all(cands.map(_gameGetCast));
    const wrong=cands.filter((p,k)=>casts[k]&&!casts[k].ids.includes(id)).slice(0,3);
    if(wrong.length<3)continue;
    const url=`https://image.tmdb.org/t/p/h632${profile}`;
    const items=[cand,...wrong];
    const [,names]=await Promise.all([new Promise(r=>{const im=new Image();im.onload=im.onerror=r;im.src=url;}),Promise.all(items.map(_gameUkName))]);
    const opts=items.map((it,k)=>({id:it.imdbID,name:names[k]}));
    opts.forEach((o,k)=>{if(opts.some((p,j)=>j!==k&&p.name===o.name))o.name=items[k].title;});
    return{item:cand,url,name:opts[0].name,opts,actor:{id,name:aname,character}};
  }
  return null;
}
/* 1.51: a pick that found nothing because TMDB did not answer is told apart from one that really ran out of frames */
let _gameNet=false;
async function _gamePickAny(){
  _gameNet=false;
  const r=await(_game.type==='actor'?_gamePickActor():_game.type==='quote'?_gamePickQuote():_game.type==='director'?_gamePickDirector():_game.type==='year'?_gamePickYear():_gamePick());
  return r||(_gameNet?{net:true}:null);
}

/* ── QUOTE game: the Ukrainian tagline from the title sheet (TMDB); titles without one are skipped;
   the title's own name inside it is hidden ── */
let _gameTag=_lsJSON('ct_game_tag_uk',{}); /* imdbID -> {t:'tagline'} | {none:true,ts} */
try{localStorage.removeItem('ct_game_tag');}catch(e){} /* 1.6 cache: had English fallbacks */
async function _gameGetTag(item){
  const c=_gameTag[item.imdbID];
  if(c&&(c.t||(c.ts&&Date.now()-c.ts<7*864e5)))return c.t||null;
  try{
    const f=await tmdbFindIds(item.imdbID);
    const kind=item.type==='series'?(f.t?'tv':f.m?'movie':null):(f.m?'movie':f.t?'tv':null);
    let t='';
    if(kind){
      const path=`/${kind}/${kind==='tv'?f.t:f.m}`;
      const uk=await tmdbFetch(`${path}?language=uk-UA`);if(!uk){_gameNet=true;return null;} /* network or key problem: ask again next time */
      t=(uk.tagline||'').trim();
    }
    _gameTag[item.imdbID]=t?{t}:{none:true,ts:Date.now()};_lsSet('ct_game_tag_uk',JSON.stringify(_gameTag));
    return t||null;
  }catch(e){_gameNet=true;return null;}
}
function _gameMask(text,names){
  let out=text;
  for(const n of names){
    const core=(n||'').split(/[:—–(]/)[0].trim();if(core.length<3)continue;
    out=out.replace(new RegExp(core.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'…');
  }
  return out;
}
async function _gamePickQuote(){
  const fresh=_game.pool.filter(p=>!_game.used.has(p.imdbID)&&p.imdbID!==_game.current?.item.imdbID);
  const src=fresh;if(!src.length)return {done:true}; /* 1.44: every title once per game */
  const tried=new Set();
  for(let i=0;i<30&&tried.size<src.length;i++){
    const cand=src[Math.floor(Math.random()*src.length)];
    if(tried.has(cand.imdbID))continue;tried.add(cand.imdbID);
    const tag=await _gameGetTag(cand);if(!tag)continue;
    const items=[cand,..._gameDistractors(cand)];
    const names=await Promise.all(items.map(_gameUkName));
    const opts=items.map((it,k)=>({id:it.imdbID,name:names[k]}));
    opts.forEach((o,k)=>{if(opts.some((p,j)=>j!==k&&p.name===o.name))o.name=items[k].title;});
    return{item:cand,quote:_gameMask(tag,[cand.title,names[0]]),name:opts[0].name,opts};
  }
  return null;
}

/* ── 1.52 DIRECTOR game: a photo of the director of a watched film; the options are films, and none of the wrong
   ones was directed by that person (checked against each film's crew, cached like the cast). Films only. ── */
let _gameDir=_lsJSON('ct_game_dir',{}); /* imdbID -> {d:[[id,name,profile]]} | {none:true,ts} */
function _gameDirFace(){for(const k in _gameDir){const p=_gameDir[k].d?.find(x=>x[2]);if(p)return p[2];}return null;}
async function _gameGetDir(item){
  const c=_gameDir[item.imdbID];
  if(c&&(c.d||(c.ts&&Date.now()-c.ts<7*864e5)))return c.d?c:null;
  try{
    const f=await tmdbFindIds(item.imdbID);
    if(!f.m){_gameDir[item.imdbID]={none:true,ts:Date.now()};_lsSet('ct_game_dir',JSON.stringify(_gameDir));return null;}
    const d=await tmdbFetch(`/movie/${f.m}/credits`);
    if(!d){_gameNet=true;return null;} /* network or key problem: ask again next time */
    const ds=(d.crew||[]).filter(p=>p.job==='Director').map(p=>[p.id,p.name,p.profile_path||'']);
    const r=ds.length?{d:ds}:{none:true,ts:Date.now()};
    _gameDir[item.imdbID]=r;_lsSet('ct_game_dir',JSON.stringify(_gameDir));
    return r.d?r:null;
  }catch(e){_gameNet=true;return null;}
}
async function _gamePickDirector(){
  const src=_game.pool.filter(p=>!_game.used.has(p.imdbID)&&p.imdbID!==_game.current?.item.imdbID);
  if(!src.length)return {done:true};
  const tried=new Set(),shown=new Set(_game.log.map(l=>l.actorId).concat(_game.current?.actor?.id||[]));
  for(let i=0;i<10&&tried.size<src.length;i++){
    const cand=src[Math.floor(Math.random()*src.length)];
    if(tried.has(cand.imdbID))continue;tried.add(cand.imdbID);
    const dir=await _gameGetDir(cand);if(!dir)continue;
    const withFace=dir.d.filter(x=>x[2]&&!shown.has(x[0]));if(!withFace.length)continue;
    const [id,dname,profile]=withFace[0];
    /* wrong options: similar films that this person did not direct */
    const cands=_gameDistractors(cand,7),dirs=await Promise.all(cands.map(_gameGetDir));
    const wrong=cands.filter((p,k)=>dirs[k]&&!dirs[k].d.some(x=>x[0]===id)).slice(0,3);
    if(wrong.length<3)continue;
    const url=`https://image.tmdb.org/t/p/h632${profile}`;
    const items=[cand,...wrong];
    const [,names]=await Promise.all([new Promise(r=>{const im=new Image();im.onload=im.onerror=r;im.src=url;}),Promise.all(items.map(_gameUkName))]);
    const opts=items.map((it,k)=>({id:it.imdbID,name:names[k]}));
    opts.forEach((o,k)=>{if(opts.some((p,j)=>j!==k&&p.name===o.name))o.name=items[k].title;});
    return{item:cand,url,name:opts[0].name,opts,actor:{id,name:dname,character:''},dir:true};
  }
  return null;
}

/* ── 1.52 YEAR game: the poster of a watched title (its name under it) and four years close together;
   no network beyond the Ukrainian name, so it never runs out of pictures ── */
async function _gamePickYear(){
  const src=_game.pool.filter(p=>!_game.used.has(p.imdbID)&&p.imdbID!==_game.current?.item.imdbID);
  if(!src.length)return {done:true};
  const cand=src[Math.floor(Math.random()*src.length)];
  const y=parseInt(cand.year),now=new Date().getFullYear();
  const near=_gameShuffle([1,2,3,4,5,6,7].flatMap(d=>[y-d,y+d]).filter(v=>v>=1888&&v<=now)).slice(0,3);
  const url=ps(cand.poster);
  const [,name]=await Promise.all([new Promise(r=>{const im=new Image();im.onload=im.onerror=r;im.src=url;}),_gameUkName(cand)]);
  const opts=[{id:cand.imdbID,name:String(y)},...near.map(v=>({id:'y'+v,name:String(v)}))];
  return{item:cand,url,name,opts,yr:true};
}
