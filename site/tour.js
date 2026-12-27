const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const announce = message => { $('#status').textContent = message; };
const pressed = (button, value) => button.setAttribute('aria-pressed', String(value));
all('[data-icon]').forEach(node => { node.outerHTML = icon(node.dataset.icon); });

document.documentElement.classList.add('interactive');
const navToggle = $('.nav-toggle');
function setMenu(open) {
  if(navToggle.getAttribute('aria-expanded')===String(open)) return;
  navToggle.setAttribute('aria-expanded',String(open));
  navToggle.setAttribute('aria-label',open?'Close navigation':'Open navigation');
  navToggle.innerHTML=icon(open?'x':'menu');
  $('#navigation').classList.toggle('is-open',open);
}
navToggle.onclick=()=>setMenu(navToggle.getAttribute('aria-expanded')!=='true');
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('header')) setMenu(false);
});
$('header').addEventListener('focusout',e=>{
  if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenu(false);
});
matchMedia('(max-width:759px)').addEventListener('change',()=>setMenu(false));
const desktop = $('.desktop');
const expanded = $('#expanded');
const chapters = all('[data-chapter]');
const sequence = ['today','timer','focus','drop','stash','music','headphones','wired','flow','ai'];
const tour = {scene:'overview', playing:false, progress:null};
const progress = $('.progress');
const viewer = $('#viewer');
const showcase = $('#showcase');
const film = $('video',showcase);
const watch = $('#watch');

// A local blob lets the browser seek even on hosts without byte-range support.
// Load it only on request and reuse the same URL for the life of the page.
let filmRequest;
function filmFailed() {
  film.hidden = true;
  $('.film-loading').hidden = true;
  $('.film-error').hidden = false;
}
watch.addEventListener('click',async event=>{
  if (!showcase.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  showcase.showModal();
  syncMotion();
  $('.film-error').hidden = true;
  if (!film.src) {
    if (location.protocol === 'file:') {
      film.src = watch.href;
    } else {
      const request = new AbortController();
      filmRequest = request;
      film.hidden = true;
      $('.film-loading').hidden = false;
      try {
        const response = await fetch(watch.href,{signal:request.signal});
        if (!response.ok) throw new Error('Video unavailable');
        const blob = await response.blob();
        if (request.signal.aborted || !showcase.open) return;
        film.src = URL.createObjectURL(blob);
      } catch {
        if (!request.signal.aborted) filmFailed();
        return;
      }
    }
  }
  $('.film-loading').hidden = true;
  film.hidden = false;
  try {
    await film.play();
  } catch (error) {
    if (!showcase.open || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') film.focus();
    else filmFailed();
  }
});
film.addEventListener('error',filmFailed);
showcase.addEventListener('close',()=>{
  filmRequest?.abort();
  film.pause();
  if (film.error) {
    if (film.src.startsWith('blob:')) URL.revokeObjectURL(film.src);
    film.removeAttribute('src');
    film.load();
  } else if (film.readyState) film.currentTime = 0;
  syncMotion();
  watch.focus({preventScroll:true});
});

// Use the real panel dimensions and each capture's native opening point.
// The website only places the captured pixels and handles tour navigation.
const alignment = {weather:.5, ai:.5, cpu:.145, ram:.5, gpu:.5, sound:.78, flow:.918, apps:0};
const barControls = all('[data-open]',desktop);
const player = $('.player');
const full = $('#fullscreen');
const deckPlay = $('#deck-play');
function placeCapture() {
  const key=tour.scene;
  for(const btn of barControls)btn.classList.remove('covered');
  if (expanded.hidden || key==='overview') return;
  const [width,height]=panelSizes[key];
  const bounds=desktop.getBoundingClientRect();
  const top=$('.bar').getBoundingClientRect().top-bounds.top;
  const room = bounds.height - 2*top;
  // On wide screens the captured strips and panels share the same scale.
  const nativeScale = bounds.width >= 1180 ? bounds.width / 1920 : 1;
  const scale = Math.min(1, nativeScale, (bounds.width-2*top)/width, room/height);
  const w=Math.floor(width*scale);
  const trigger=key in alignment ? barControls.find(btn=>btn.dataset.open===key) : null;
  const origin=trigger?.getBoundingClientRect();
  const anchored=origin?.width>0 && bounds.width>660;
  const x=anchored ? origin.left-bounds.left+origin.width/2-alignment[key]*w : (bounds.width-w)/2;
  const left=Math.round(Math.max(top,Math.min(x,bounds.width-top-w)));
  expanded.style.width=w+'px';
  expanded.style.left=left+'px';
  for(const btn of barControls) {
    const b=btn.getBoundingClientRect();
    const overlap=b.right-bounds.left>left-5 && b.left-bounds.left<left+w+5;
    btn.classList.toggle('covered',overlap);
  }
}
new ResizeObserver(placeCapture).observe(desktop);
function syncFullScreen(){
  const active = document.fullscreenElement === player;
  full.innerHTML = icon(active ? 'shrink' : 'expand');
  full.setAttribute('aria-label', active ? 'Exit full screen' : 'Enter full screen');
  if (active) player.appendChild(viewer);
  else if (viewer.parentElement===player) document.body.appendChild(viewer);
  placeCapture();
}
if (document.fullscreenEnabled && player.requestFullscreen) {
  full.hidden = false;
  full.onclick = async ()=>{
    try {
      if (document.fullscreenElement===player) await document.exitFullscreen();
      else await player.requestFullscreen();
    } catch {
      announce('Full screen is unavailable in this browser.');
    }
  };
  document.addEventListener('fullscreenchange',syncFullScreen);
}
deckPlay.onclick = ()=>{
  if (tour.scene==='overview') showScene('today',true);
  else setPlay(!tour.playing);
};

function warmClip(key) {
  if (!previews[key] || reduced.matches || navigator.connection?.saveData || location.protocol==='file:') return;
  fetchClip(key);
}
for (const button of [...barControls,...chapters,$('#play'),deckPlay]) {
  const warm = ()=>warmClip(button.dataset.open || button.dataset.chapter || 'today');
  button.addEventListener('pointerenter',warm);
  button.addEventListener('focus',warm);
}

function foldCard(){
  expanded.replaceChildren();
  expanded.hidden=true;
  placeCapture();
}
function clearProgress() {
  if(tour.progress){
    tour.progress.onfinish=null;
    tour.progress.cancel();
    tour.progress=null;
  }
  progress.hidden = true;
}
function setPlay(playing) {
  tour.playing = playing;
  deckPlay.innerHTML = icon(playing?'pause':'play');
  deckPlay.setAttribute('aria-label', playing ? 'Pause tour from desktop' : 'Play tour from desktop');
  $('#pause').innerHTML = icon(playing?'pause':'play');
  $('#pause').setAttribute('aria-label', playing?'Pause tour':'Continue tour');
  if(!playing){ tour.progress?.pause(); return; }
  if(expanded.hidden) return; // Start the scene timer when its panel is visible.
  if(tour.progress){ tour.progress.play(); return; }
  const i=sequence.indexOf(tour.scene);
  progress.hidden=false;
  const from=Math.max(i,0)/sequence.length;
  const to=(i+1)/sequence.length;
  tour.progress=$('span',progress).animate(
    [{transform:'scaleX('+from+')'},{transform:'scaleX('+to+')'}],
    {duration:4800,fill:'both',easing:reduced.matches?'steps(1,end)':'linear'}
  );
  tour.progress.onfinish=()=>{
    if (i===sequence.length-1) endTour();
    else showScene(sequence[i+1],true);
  };
}
// Chapter controls sit below the display. Bring the chosen native panel
// into view when the visitor selected it from below the fold.
function revealDesktop() {
  if (document.fullscreenElement || expanded.hidden) return;
  const bounds = expanded.getBoundingClientRect();
  const header = $('header').getBoundingClientRect();
  if (bounds.top < header.bottom || bounds.bottom > innerHeight) {
    desktop.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'});
  }
}
let sceneRequest = 0;
async function showScene(key, playing = false) {
  const request = ++sceneRequest;
  const home = key==='overview';
  clearProgress();
  tour.scene = key;
  foldCard();
  setPlay(playing && !home);
  desktop.classList.toggle('presenting',!home);
  $('.tour-caption').hidden = home;
  $('.opening').inert = !home;
  for (const btn of chapters) pressed(btn,btn.dataset.chapter===({wired:'headphones',drop:'stash'}[key]??key));
  for (const btn of barControls) btn.setAttribute('aria-expanded','false');
  if (home) return;

  const [name,,,,description] = previews[key];
  $('#scene-name').textContent = name;
  $('#scene-description').textContent = description;
  const image = await loadPanel(key,!reduced.matches);
  if (request !== sceneRequest) return;
  if (!image) {
    endTour();
    announce(name+' preview unavailable. Please try again.');
    return;
  }
  expanded.replaceChildren(image);
  expanded.hidden=false;
  for (const btn of barControls) btn.setAttribute('aria-expanded',String(btn.dataset.open===key));
  placeCapture();
  if (tour.playing) setPlay(true);
  if (!playing || key === sequence[0]) revealDesktop();
  expanded.setAttribute('aria-label','Enlarge '+name+' preview');
  if(document.activeElement.closest('.bar') && (!document.activeElement.offsetWidth ||
      getComputedStyle(document.activeElement).visibility==='hidden'))
    (document.fullscreenElement===player ? deckPlay : $('#end')).focus({preventScroll:true});
  if (!playing) announce(name+'. '+description);
}
function endTour() {
  const focusInside = $('.tour-caption').contains(document.activeElement);
  showScene('overview');
  if (focusInside) $('#play').focus({preventScroll:true});
}
function moveScene(step) {
  const index = sequence.indexOf(tour.scene);
  showScene(sequence[(index+step+sequence.length)%sequence.length]);
}
$('#play').onclick = ()=>{
  showScene('today', true);
  $('#pause').focus({preventScroll:true});
};
$('#pause').onclick = ()=>setPlay(!tour.playing);
$('#scene-prev').onclick = ()=>moveScene(-1);
$('#scene-next').onclick = ()=>moveScene(1);
$('#end').onclick = endTour;
chapters.forEach(btn=>btn.onclick=()=>showScene(btn.dataset.chapter));
all('[data-open]').forEach(btn=>btn.onclick=()=>{
  const key = btn.dataset.open;
  showScene(tour.scene===key?'overview':key);
});
desktop.addEventListener('click', e=>{
  if (e.target===desktop) endTour();
});
let wallpaper = $('.scenery');
let wallpaperRequest = 0;
all('.papers button').forEach((button,index)=>button.onclick=async()=>{
  const request = ++wallpaperRequest;
  const name = button.dataset.paper;
  if (!document.fullscreenElement && desktop.getBoundingClientRect().top < $('header').offsetHeight)
    desktop.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'});
  if(name===desktop.dataset.wall) return;
  // Keep the current scene visible until the requested full-size image is ready.
  const image = new Image();
  image.className = 'scenery';
  image.dataset.paper = name;
  image.alt = '';
  image.src = 'assets/'+name+'.webp';
  try {
    await image.decode();
  } catch {
    if(request===wallpaperRequest) announce('Wallpaper unavailable. Please try again.');
    return;
  }
  if(request!==wallpaperRequest) return;
  const previous = wallpaper;
  previous.after(image);
  wallpaper = image;
  if(reduced.matches) previous.remove();
  else image.animate([{opacity:0},{opacity:1}],{duration:500,easing:'ease-out'})
    .finished.then(()=>previous.remove(),()=>previous.remove());
  desktop.dataset.wall = name;
  all('.papers button').forEach((b,i)=>pressed(b,i===index));
  announce(button.getAttribute('aria-label')+' wallpaper selected');
});
const tourArea = $('#tour');
new IntersectionObserver(([entry])=>{
  if (!entry.isIntersecting && tour.playing) setPlay(false);
}).observe(tourArea);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {
    setPlay(false);
    if (showcase.open) film.pause();
  }
});
all('header a, footer a[href^="#"]').forEach(link=>link.addEventListener('click',()=>{
  setMenu(false);
  endTour();
}));
const sections = all('main > [id]');
function updateNav() {
  const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  const current = atEnd ? sections.at(-1) : sections.filter(section=>section.getBoundingClientRect().top <= innerHeight*.38).at(-1) || sections[0];
  all('header a:not(.brand)').forEach(link=>{
    if (link.hash==='#'+current.id) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  });
}
addEventListener('scroll',updateNav,{passive:true});
updateNav();

// Browsers can snap a short wheel step back to the same section. Advance
// explicitly at a boundary, but leave tall lists and expanded answers scrollable.
const scrollStops = all('.tour-heading, .player, .gallery, .widget-index, #compatibility, #early-access, footer');
const siteHeader = $('header');
function stepSection(direction) {
  const top = siteHeader.getBoundingClientRect().bottom;
  const stops = scrollStops.map(node => {
    const bounds = node.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(node).scrollMarginTop) || 0;
    return {node, start:bounds.top-top-margin, end:bounds.bottom-innerHeight};
  });
  // Oversized snap areas have a range of valid resting positions.
  const limit = 2;
  if (stops.some(s=>direction>0
    ? s.start<=limit && s.end>limit
    : s.end>=-limit && s.start < -limit)) return false;

  const next = direction>0
    ? stops.find(s=>s.start>limit)
    : stops.reverse().find(s=>s.start < -limit);
  if (!next) return false;
  const alignEnd = next.node.matches('footer') || (direction<0 && next.end>next.start);
  next.node.scrollIntoView({
    block:alignEnd?'end':'start',
    behavior:reduced.matches?'instant':'smooth'
  });
  return true;
}

let lastWheel = -Infinity;
let wheelDistance = 0;
let stepped = false;
window.addEventListener('wheel',event=>{
  if (!event.cancelable || event.defaultPrevented || viewer.open || showcase.open || document.fullscreenElement ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      Math.abs(event.deltaY)<=Math.abs(event.deltaX)) return;
  const dy = event.deltaY;
  const direction = Math.sign(dy);
  // Group momentum events from one trackpad swipe into one step.
  if (event.timeStamp-lastWheel>180 || direction!==Math.sign(wheelDistance)) {
    wheelDistance=0;
    stepped=false;
  }
  lastWheel = event.timeStamp;
  wheelDistance+=dy;
  if (stepped || (!event.deltaMode && Math.abs(wheelDistance)<8)) {
    event.preventDefault();
    return;
  }
  if (stepSection(direction)) {
    stepped=true;
    event.preventDefault();
  }
},{passive:false});

// Each scrolling strip has identical halves, so it loops without a jump.
// The stationary collection below is the keyboard-accessible version.
const wall = $('.wall');
const rows = [
  ['cpu','timer','stash','wired','weather','music','drop','apps','ram'],
  ['alerts','focus','flow','today','headphones','calendar','sound','ai','gpu']
];
const keys = ['today','timer','focus','stash','drop','music','headphones','wired','flow','sound','weather','calendar','ai','cpu','ram','gpu','alerts','apps'];
function tile(key, marquee = false) {
  const [name, , scene, pill] = previews[key];
  const preview=pillImage(pill);
  const action='data-preview="'+key+'" aria-label="Replay '+name+'" aria-haspopup="dialog"';
  if(marquee) {
    const [width,height]=panelSizes[key];
    return '<button class="tile bg-'+scene+'" '+action+' tabindex="-1">'+
      '<img class="native-panel" width="'+width+'" height="'+height+'" src="assets/gnome/'+key+'.webp" alt="" loading="lazy"></button>';
  }
  return '<article><button class="tile" '+action+'><span class="resting">'+preview+
    '</span></button><h3 class="tile-name">'+name+icon('play')+'</h3></article>';
}
for (const row of rows) {
  const part = '<div class="run">'+row.map(key=>tile(key,true)).join('')+'</div>';
  wall.insertAdjacentHTML('beforeend','<div class="lane" aria-hidden="true">'+part+part+'</div>');
}
let motionPaused = reduced.matches;
function syncMotion(){
  wall.classList.toggle('stopped',motionPaused || viewer.open || showcase.open);
  $('#motion').innerHTML = icon(motionPaused?'play':'pause');
  $('#motion').setAttribute('aria-label',motionPaused?'Start scrolling':'Pause scrolling');
}
$('#motion').onclick=()=>{
  motionPaused=!motionPaused;
  wall.classList.toggle('user-started',!motionPaused);
  syncMotion();
};
reduced.addEventListener('change',()=>{
  motionPaused=reduced.matches;
  wall.classList.remove('user-started');
  syncMotion();
  if(reduced.matches) {
    if(tour.scene!=='overview')showScene(tour.scene,tour.playing);
    if(viewer.open)replay(currentWidget);
  }
});
new IntersectionObserver(([entry])=>wall.classList.toggle('offscreen',!entry.isIntersecting)).observe(wall);
syncMotion();
let filtered = keys;
const categories=['All','Productivity','Daily','System','Audio','AI usage'];
function filterGallery(category) {
  filtered=keys.filter(key=>category==='All'||previews[key][1]===category);
  all('.filters button').forEach(btn=>pressed(btn,btn.textContent===category));
  $('#collection').innerHTML = filtered.map(key=>tile(key)).join('');
  announce(filtered.length+' previews in '+category);
}
for(const category of categories){
  const button = document.createElement('button');
  button.textContent=category;
  button.setAttribute('aria-controls','collection');
  button.onclick=()=>filterGallery(category);
  $('.filters').appendChild(button);
}
filterGallery('All');
let playlist = [], currentWidget, replayTimer, returnFocus;
const stage = $('.stage');
function replay(key) {
  currentWidget=key;
  clearTimeout(replayTimer);
  const [name, , wall, pill, text] = previews[key];
  stage.className='stage bg-'+wall;
  $('#viewer-name').textContent=name;
  $('.viewer-meta p').textContent=text;
  $('#previous').disabled=$('#next').disabled=playlist.length<2;
  stage.innerHTML='<div class="sample-pill">'+pillImage(pill)+'</div><div class="full-widget" hidden></div>';
  const panel=$('.full-widget',stage);
  const show = async ()=>{
    const image = await loadPanel(key,!reduced.matches);
    if (!viewer.open || !panel.isConnected) return;
    if (!image) {
      $('.viewer-meta p').textContent='Preview unavailable. Select Replay to try again.';
      announce(name+' preview unavailable.');
      return;
    }
    panel.replaceChildren(image);
    $('.sample-pill',stage).hidden=true;
    panel.hidden=false;
  };
  if(reduced.matches) show();
  else {
    warmClip(key);
    replayTimer=setTimeout(show,580);
  }
  announce('Previewing '+name);
}
expanded.onclick=()=>{
  if (tour.scene==='overview')return;
  setPlay(false);
  returnFocus=expanded;
  playlist=keys;
  viewer.showModal();
  syncMotion();
  replay(tour.scene);
};
$('#widgets').addEventListener('click', e=>{
  const btn=e.target.closest('[data-preview]');
  if(!btn)return;
  setPlay(false);
  returnFocus=btn;
  playlist=wall.contains(btn)?keys:filtered;
  viewer.showModal();
  syncMotion();
  replay(btn.dataset.preview);
});
viewer.addEventListener('close',()=>{
  if (viewer.open) return; // A new replay can start before the queued close event.
  clearTimeout(replayTimer);
  stage.replaceChildren();
  syncMotion();
  returnFocus?.focus({preventScroll:true});
});
for (const dialog of [viewer,showcase]) {
  $('.close',dialog).onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
    const bounds=dialog.getBoundingClientRect();
    if (e.clientX<bounds.left || e.clientX>bounds.right || e.clientY<bounds.top || e.clientY>bounds.bottom) dialog.close();
  });
}
function moveWidget(by) {
  replay(playlist[(playlist.indexOf(currentWidget)+by+playlist.length)%playlist.length]);
}
$('#replay').onclick=()=>replay(currentWidget);
$('#next').onclick=()=>moveWidget(1);
$('#previous').onclick=()=>moveWidget(-1);
document.addEventListener('keydown',e=>{
  if(showcase.open||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='Escape' && navToggle.getAttribute('aria-expanded')==='true'){
    setMenu(false);
    navToggle.focus();
    return;
  }
  if(e.key==='Escape' && !viewer.open && !document.fullscreenElement)endTour();
  const dir=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
  if (!dir)return;
  if(viewer.open && playlist.length>1)moveWidget(dir);
  else if(!viewer.open && tour.scene!=='overview' && tourArea.contains(e.target))moveScene(dir);
});
