const paths = {
  external:'M5 19L19 5M6 5h13v13',
  expand:'M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6',
  shrink:'M3 9h6V3m6 0v6h6m-6 12v-6h6M3 15h6v6',
  focus:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  menu:'M3 6h18M3 12h18M3 18h18',
  play:'M6 4q0-2 2-1l13 8q2 1 0 2L8 21q-2 1-2-1z',
  pause:'M6 4h3v16H6zM15 4h3v16h-3z',
  prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',x:'M5 5l14 14M5 19 19 5',
  spark:'M12 1Q13 10 23 12Q13 13 12 23Q10 13 1 12Q10 10 12 1Z',
  stars:'M10 4Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4M19 1Q19 5 23 5Q19 6 19 10Q18 6 15 5Q18 5 19 1',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M7 3v4m10-4v4',
  music:'M9 16V5l12-3v12M9 16a3.2 3.2 0 1 0 0 .1M21 14a3.2 3.2 0 1 0 0 .1',
  headphones:'M3 16v-4a9 9 0 0 1 18 0v4M3 15q0-2 2-2h2v8H5q-2 0-2-2zM21 15q0-2-2-2h-2v8h2q2 0 2-2z',
  wave:'M1 15c8-17 12 12 22-6',replay:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  check:'M4 12l5 5L20 6',
  files:'M2 5h8l2 2h10v13H2zM3 10h18',
  time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l-4 3',
};
function icon(name) {
  const fill = ['play','pause','stars'].includes(name);
  return '<svg class="icon i-'+name+'" viewBox="0 0 24 24" fill="'+(fill?'currentColor':'none')+
    '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
}
// Actual GNOME Shell 50 captures from Luma v41. Sizes are the panel bounds
// in the test session. Each opening is a one-shot transparent WebP.
const previews = {
  today: ['Today','Daily','lagoon','today','Open the clock for your forecast, schedule, timers and saved files.'],
  timer: ['Timer','Productivity','iris','timer','Choose a preset or set your own duration. Pause or resume from the countdown pill.'],
  focus: ['Focus','Productivity','ember','focus','Start a 25-minute session with Do Not Disturb and an optional five-minute break.'],
  stash: ['File Stash','Productivity','iris','today','Keep up to 24 file and folder references here. Drag them back out when you need them.'],
  drop: ['Drop to stash','Productivity','tide','today','Drag a file to the screen edge to reveal a hidden bar. Move to the clock and release to stash it.'],
  weather: ['Weather','Daily','lagoon','weather','Open the current temperature for hourly conditions and the week ahead.'],
  calendar: ['Calendar','Daily','ember','today','Pick a day in Today to see events or add a new one.'],
  alerts: ['Notifications','Daily','iris','alerts','A new message briefly takes the place of the clock.'],
  flow: ['Flow quick controls','System','lagoon','flow','The network pill brings Wi-Fi, Bluetooth, brightness and sound together.'],
  cpu: ['Activity','System','tide','cpu','Select a meter to see what’s using your processor and memory.'],
  ram: ['Memory','System','iris','ram','Check memory in use, available space and the processes using the most RAM.'],
  gpu: ['Graphics','System','lagoon','gpu','See recent GPU activity and video memory on supported hardware.'],
  apps: ['App launcher','System','ember','apps','Find an app from the bar or press Super + / on your desktop.'],
  sound: ['Sound output','Audio','iris','sound','Select an output from the sound pill without leaving the desktop.'],
  music: ['Music','Audio','lagoon','music','The clock becomes a player while music is playing.'],
  headphones: ['Bluetooth earbuds','Audio','ember','today','When supported earbuds connect, the clock shows the battery levels they report.'],
  wired: ['Wired IEMs','Audio','lagoon','today','A wired connection shows the jack type or a recognized USB adapter.'],
  ai: ['AI usage','AI usage','tide','ai','See weekly and session limits for Claude and Codex in one place.']
};

function pillImage(key) {
  const file = key === 'music' ? 'song' : 'pill-'+key;
  return '<img class="native-pill" src="assets/gnome/'+file+'.webp" alt="">';
}
// A one-shot WebP must have a separate playback cursor in each view.
// Cache the compressed bytes, but give each play its own temporary URL.
const clips = new Map();
let localPlay = 0;
function fetchClip(key) {
  if (!clips.has(key)) {
    const request = fetch('assets/gnome/'+key+'-open.webp').then(response => {
      if (!response.ok) throw Error('Missing capture');
      return response.blob();
    }).catch(()=>{
      clips.delete(key);
      return null;
    });
    clips.set(key,request);
  }
  return clips.get(key);
}

// Decode offscreen. The current pill stays visible until its replacement is ready.
async function loadPanel(key, animate) {
  const [width,height] = panelSizes[key];
  const image = new Image(width,height);
  image.className = 'native-panel';
  image.alt = previews[key][0]+' in Luma on GNOME';
  if (animate) {
    const local = location.protocol === 'file:';
    const bytes = local ? null : await fetchClip(key);
    if (local || bytes) {
      const url = local ? 'assets/gnome/'+key+'-open.webp?play='+(++localPlay)
        : URL.createObjectURL(bytes);
      try {
        image.src = url;
        await image.decode();
        return image;
      } catch {
        clips.delete(key);
      } finally {
        if (bytes) URL.revokeObjectURL(url);
      }
    }
  }
  image.src = 'assets/gnome/'+key+'.webp';
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

const panelSizes = {
  today: [360, 673],
  timer: [360, 398],
  focus: [360, 432],
  stash: [360, 480],
  calendar: [360, 496],
  drop: [360, 138],
  weather: [360, 584],
  cpu: [400, 481],
  ram: [400, 393],
  gpu: [400, 350],
  ai: [400, 321],
  apps: [490, 592],
  flow: [394, 550],
  sound: [360, 420],
  alerts: [380, 96],
  headphones: [316, 122],
  wired: [316, 122],
  music: [360, 772],
};
