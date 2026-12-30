const API_ROOT = '/api/tmdb';
const IMAGE_ROOT = 'https://image.tmdb.org/t/p';
const EMBED_ROOT = 'https://myembed.shop';

const app = document.querySelector('#app');
const header = document.querySelector('#site-header');
const menuButton = document.querySelector('#menu-button');
const searchForm = document.querySelector('#search-form');
const searchInput = document.querySelector('#search-input');
document.body.classList.add('cf-auth-gate');

const state = {
  requestId: 0,
  show: null,
  season: null,
  genres: null,
  categoryCards: null,
  categoryFeed: null,
  categoryObserver: null,
  browseFeed: null,
  browseObserver: null,
  homeFeed: null,
  homeObserver: null,
  tvMode: null,
};

const icons = {
  play: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4.8v14.4c0 .8.9 1.3 1.6.9l11-7.2a1 1 0 0 0 0-1.7L8.6 4c-.7-.5-1.6 0-1.6.8Z"/></svg>',
  star: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 2.8 2.8 5.7 6.3.9-4.5 4.4 1 6.3-5.6-3-5.6 3 1-6.3-4.5-4.4 6.3-.9L12 2.8Z"/></svg>',
};

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character]);
}

function imageUrl(path, size = 'w500') {
  return path ? `${IMAGE_ROOT}/${size}${path}` : '';
}

function titleOf(item) {
  return item.title || item.name || 'Título indisponível';
}

function yearOf(item) {
  const date = item.release_date || item.first_air_date;
  return date ? date.slice(0, 4) : 'Ano indisponível';
}

function typeOf(item) {
  if (item.media_type === 'movie' || item.title) return 'movie';
  return 'tv';
}

function formatRating(value) {
  return Number(value) > 0 ? Number(value).toFixed(1) : null;
}

function formatRuntime(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h ${rest ? `${rest}min` : ''}`.trim() : `${rest}min`;
}

function setTitle(title) {
  document.title = title ? `${title} | CHEFEFLIX` : 'CHEFEFLIX';
}

function setActiveNav(name) {
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === name);
  });
}

async function api(path, parameters = {}) {
  const url = new URL(`${API_ROOT}${path}`, window.location.origin);
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== '') url.searchParams.set(key, value);
  });
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error('O servidor do CHEFEFLIX está desligado. Execute iniciar-chefeflix.cmd e tente novamente.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.status_message || 'Não foi possível carregar os dados.');
  return data;
}

function loading() {
  app.innerHTML = '<div class="page-loader" aria-label="Carregando"><span class="loader-mark"><i></i><b></b></span><p>Preparando sua próxima história</p></div>';
}

function renderError(error) {
  setTitle('Erro');
  app.innerHTML = `
    <section class="page error-state">
      <div class="state-icon">!</div>
      <h2>Algo saiu do roteiro</h2>
      <p>${escapeHtml(error.message || 'Não foi possível carregar esta página. Tente novamente em instantes.')}</p>
      <button class="button button-violet" data-retry>Carregar novamente</button>
    </section>`;
}

function posterMarkup(item) {
  const poster = imageUrl(item.poster_path);
  if (poster) return `<img src="${poster}" alt="Capa de ${escapeHtml(titleOf(item))}" loading="lazy">`;
  return '<div class="no-poster"><span class="brand-mark"><i></i><b></b></span><small>Imagem indisponível</small></div>';
}


/* Floating title preview — independent of the scrolling rails and poster grids. */
const previewCache = new Map();
let previewPanel = null, previewSource = null, previewPending = null;
let previewOpenTimer = 0, previewCloseTimer = 0, previewHideTimer = 0, previewVersion = 0;
let previewIgnoreFocus = false;
const previewStyle = document.createElement('style');
previewStyle.textContent = `
.cf-title-preview{position:fixed;z-index:80;width:min(356px,calc(100vw - 24px));max-height:calc(100dvh - 88px);overflow:auto;overscroll-behavior:contain;color:#f8f8fc;background:#171923;border:1px solid #3a354b;border-radius:15px;box-shadow:0 20px 65px #000c;isolation:isolate;opacity:0;transform:translateX(var(--cf-preview-shift,-10px)) scale(.985);transform-origin:var(--cf-preview-origin,left center);pointer-events:none;transition:opacity .20s ease,transform .24s cubic-bezier(.2,.75,.25,1);scrollbar-width:thin}
.cf-title-preview[hidden]{display:none!important}
.cf-title-preview.is-open{opacity:1;transform:translateX(0) scale(1);pointer-events:auto}
.cf-title-preview.cf-preview-reset{transition:none!important}
.cf-preview-image{position:relative;aspect-ratio:16/9;overflow:hidden;background:#222432;display:grid;place-items:center}
.cf-preview-image img{width:100%;height:100%;object-fit:cover;display:block}
.cf-preview-image.is-poster img{object-position:center 25%}
.cf-preview-image::after{content:'';position:absolute;inset:auto 0 0;height:45%;background:linear-gradient(transparent,#171923b0);pointer-events:none}
.cf-preview-content{padding:17px 18px 18px}
.cf-preview-content h2{font-size:20px;font-weight:750;line-height:1.2;letter-spacing:-.025em;margin:0 0 9px;color:#fff}
.cf-preview-meta{display:flex;gap:9px;align-items:center;flex-wrap:wrap;color:#bcb9c8;font-size:12px;margin-bottom:11px}
.cf-preview-meta .rating{color:#b8a5ff}
.cf-preview-meta .rating svg{width:13px;height:13px}
.cf-preview-summary{font-size:13px;line-height:1.55;color:#d0cdd8;margin:0 0 15px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.cf-preview-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.cf-preview-actions a{display:flex;align-items:center;justify-content:center;gap:7px;min-height:40px;border-radius:8px;font-size:13px;font-weight:700;padding:9px 8px;text-align:center}
.cf-preview-actions a svg{width:15px;height:15px;fill:currentColor}
.cf-preview-play{color:#0e0d15;background:#9b89ff;border:1px solid #9b89ff}
.cf-preview-play:hover{background:#c0b3ff}
.cf-preview-more{color:#f4f1ff;background:#262735;border:1px solid #454354}
.cf-preview-more:hover{background:#373648}
.cf-preview-actions a:focus-visible{outline:2px solid #c4b5fd;outline-offset:2px}
@media(prefers-reduced-motion:reduce){.cf-title-preview{transition:none;transform:none}}
`;
document.head.append(previewStyle);
function rememberPreview(item,type){
  const id=Number(item.id);if(!['movie','tv'].includes(type)||!Number.isSafeInteger(id)||id<=0)return;
  const key=type+':'+id,old=previewCache.get(key);
  previewCache.set(key,{...old,...item,type});
  if(previewCache.size>650)previewCache.delete(previewCache.keys().next().value);
}
function makePreviewPanel(){
  if(previewPanel)return previewPanel;
  previewPanel=document.createElement('aside');previewPanel.className='cf-title-preview';previewPanel.hidden=true;previewPanel.inert=true;previewPanel.setAttribute('aria-hidden','true');
  previewPanel.setAttribute('aria-label','Prévia do título');previewPanel.setAttribute('role','region');
  previewPanel.addEventListener('pointerenter',()=>{clearTimeout(previewCloseTimer);clearTimeout(previewOpenTimer);previewPending=null;});
  previewPanel.addEventListener('pointerleave',event=>{if(previewSource?.contains(event.relatedTarget))return;schedulePreviewClose();});
  previewPanel.addEventListener('focusin',()=>clearTimeout(previewCloseTimer));
  previewPanel.addEventListener('focusout',event=>{if(!previewPanel.contains(event.relatedTarget)&&!previewSource?.contains(event.relatedTarget))schedulePreviewClose();});
  document.body.append(previewPanel);return previewPanel;
}
function closeTitlePreview(immediate=false){
  clearTimeout(previewOpenTimer);clearTimeout(previewCloseTimer);previewVersion++;previewPending=null;
  if(previewSource)previewSource.removeAttribute('aria-expanded');
  previewSource=null;const panel=previewPanel;if(!panel)return;
  if(!immediate&&!panel.classList.contains('is-open'))return;
  clearTimeout(previewHideTimer);panel.classList.remove('is-open');panel.inert=true;panel.setAttribute('aria-hidden','true');
  const finish=()=>{if(panel.classList.contains('is-open'))return;panel.hidden=true;panel.replaceChildren();delete panel.dataset.previewKey;};
  if(immediate||matchMedia('(prefers-reduced-motion: reduce)').matches)finish();
  else previewHideTimer=setTimeout(finish,245);
}
function schedulePreviewClose(){
  clearTimeout(previewOpenTimer);previewPending=null;clearTimeout(previewCloseTimer);
  previewCloseTimer=setTimeout(()=>{if(previewPanel?.contains(document.activeElement)||previewSource?.matches(':focus-visible'))return;closeTitlePreview();},200);
}
function positionPreview(source){
  if(!source.isConnected||!previewPanel||previewPanel.hidden)return;
  const rect=(source.querySelector('.poster, img, .cf-poster-null')||source).getBoundingClientRect();
  const headerBottom=header?.getBoundingClientRect().bottom||0;
  const topLimit=Math.max(12,headerBottom+8),bottomLimit=window.innerHeight-12;
  previewPanel.style.maxHeight=Math.max(170,bottomLimit-topLimit)+'px';
  const width=previewPanel.offsetWidth,height=previewPanel.offsetHeight;
  const gap=10, right=rect.right+gap, left=rect.left-width-gap;
  // Open beside the poster: right by default, flip only when the viewport has no room.
  const x=right+width<=window.innerWidth-12?right:left>=12?left:Math.min(Math.max(12,right),Math.max(12,window.innerWidth-width-12));
  const opensLeft=x+width<=rect.left;previewPanel.style.setProperty('--cf-preview-shift',opensLeft?'10px':'-10px');previewPanel.style.setProperty('--cf-preview-origin',opensLeft?'right center':'left center');
  previewPanel.style.left=x+'px';
  previewPanel.style.top=Math.min(Math.max(topLimit,rect.top),Math.max(topLimit,bottomLimit-height))+'px';
}
function previewImage(path,size){return typeof path==='string'&&/^\/[A-Za-z0-9._-]+$/.test(path)?imageUrl(path,size):'';}
function paintPreview(source,item,loading=false){
  if(previewSource!==source||!source.isConnected)return;
  const panel=makePreviewPanel(),[type,id]=source.dataset.cfPreview.split(':');
  const data=item||{},title=data.title||data.name||source.querySelector('h3,strong')?.textContent||'Título';
  const backdrop=previewImage(data.backdrop_path,'w780'),poster=previewImage(data.poster_path,'w500')||source.querySelector('img')?.getAttribute('src')||'';
  const visual=backdrop||(/^https:\/\/image\.tmdb\.org\/t\/p\//.test(poster)?poster:'');
  const rating=formatRating(data.vote_average);
  const year=yearOf(data);
  const synopsis=data.overview?.trim()||(loading?'Carregando sinopse…':'Sinopse indisponível para este título.');
  const detail='#/'+type+'/'+id;
  const original=new URLSearchParams((source.getAttribute('href')||'').split('?')[1]||'');
  original.set('watch','1');
  const key=source.dataset.cfPreview,entering=panel.hidden||panel.dataset.previewKey!==key||!panel.classList.contains('is-open');
  clearTimeout(previewHideTimer);
  if(entering){panel.classList.add('cf-preview-reset');panel.classList.remove('is-open');}
  panel.dataset.previewKey=key;
  panel.innerHTML='';const visualEl=document.createElement('div');visualEl.className='cf-preview-image'+(backdrop?'':' is-poster');
  if(visual){const img=document.createElement('img');img.src=visual;img.alt='';img.addEventListener('error',()=>{img.remove();});visualEl.append(img);}
  else visualEl.innerHTML='<span class="brand-mark" aria-hidden="true"><i></i><b></b></span>';
  panel.append(visualEl);
  const content=document.createElement('div');content.className='cf-preview-content';
  content.innerHTML='<h2>'+escapeHtml(title)+'</h2><div class="cf-preview-meta"><span>'+(type==='movie'?'Filme':'Série')+'</span>'+(year==='Ano indisponível'?'':'<span>· '+escapeHtml(year)+'</span>')+(rating?'<span class="rating">'+icons.star+' '+escapeHtml(rating)+'</span>':'')+'</div><p class="cf-preview-summary">'+escapeHtml(synopsis)+'</p><div class="cf-preview-actions"><a class="cf-preview-play" href="'+escapeHtml(detail+'?'+original.toString())+'">'+icons.play+' Assistir</a><a class="cf-preview-more" href="'+escapeHtml(detail)+'">Mais detalhes</a></div>';
  panel.append(content);panel.hidden=false;positionPreview(source);
  if(entering){void panel.offsetWidth;panel.classList.remove('cf-preview-reset');void panel.offsetWidth;panel.classList.add('is-open');}
  panel.inert=false;panel.removeAttribute('aria-hidden');
}
async function openTitlePreview(source){
  if(!source.isConnected||!source.dataset.cfPreview||document.body.classList.contains('cf-auth-gate'))return;
  clearTimeout(previewCloseTimer);clearTimeout(previewOpenTimer);
  if(previewSource===source&&previewPanel&&!previewPanel.hidden)return;
  if(previewSource)previewSource.removeAttribute('aria-expanded');
  previewSource=source;previewPending=null;const version=++previewVersion;
  const key=source.dataset.cfPreview,[type,id]=key.split(':');
  if(!['movie','tv'].includes(type)||!/^\d+$/.test(id))return;
  source.setAttribute('aria-expanded','true');const known=previewCache.get(key);
  const needsDetails=!known||!known.overview||!known.backdrop_path;
  paintPreview(source,known,needsDetails);
  if(!needsDetails)return;
  try{const data=await api('/'+type+'/'+id);rememberPreview(data,type);if(previewVersion===version&&previewSource===source&&!previewPanel.hidden){const focused=previewPanel.contains(document.activeElement);if(!focused)paintPreview(source,data);}}
  catch{if(previewVersion===version&&previewSource===source&&!previewPanel.hidden&&!previewPanel.contains(document.activeElement))paintPreview(source,known,false);}
}
function scheduleTitlePreview(source){
  clearTimeout(previewCloseTimer);
  if(previewSource===source){clearTimeout(previewOpenTimer);previewPending=null;return;}
  if(previewPending===source)return;
  clearTimeout(previewOpenTimer);previewPending=source;
  previewOpenTimer=setTimeout(()=>openTitlePreview(source),320);
}
document.addEventListener('pointerover',event=>{
  if(event.pointerType!=='mouse'||!matchMedia('(any-hover: hover)').matches)return;
  const source=event.target.closest?.('[data-cf-preview]');if(source&&!source.contains(event.relatedTarget))scheduleTitlePreview(source);
});
document.addEventListener('pointerout',event=>{
  const source=event.target.closest?.('[data-cf-preview]');if(!source||source.contains(event.relatedTarget)||previewPanel?.contains(event.relatedTarget))return;
  if(source===previewSource||source===previewPending)schedulePreviewClose();
});
document.addEventListener('focusin',event=>{
  const source=event.target.closest?.('[data-cf-preview]');
  if(source&&source.matches(':focus-visible')&&!previewIgnoreFocus)scheduleTitlePreview(source);
});
document.addEventListener('focusout',event=>{
  if(event.target===previewSource||event.target===previewPending){if(!previewPanel?.contains(event.relatedTarget))schedulePreviewClose();}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&(previewSource||previewPending)){const source=previewSource;const wasInside=previewPanel?.contains(document.activeElement);closeTitlePreview();if(wasInside&&source?.isConnected){previewIgnoreFocus=true;source.focus();previewIgnoreFocus=false;}return;}
  if(event.key==='Tab'&&!event.shiftKey&&event.target===previewSource&&previewPanel&&!previewPanel.hidden){event.preventDefault();previewPanel.querySelector('a')?.focus();}
});
document.addEventListener('pointerdown',event=>{if(previewPanel&&!previewPanel.hidden&&!previewPanel.contains(event.target)&&!previewSource?.contains(event.target))closeTitlePreview();});
window.addEventListener('resize',()=>closeTitlePreview(true));
window.addEventListener('scroll',event=>{if(previewPanel?.contains(event.target))return;closeTitlePreview(true);},{passive:true,capture:true});

function mediaCard(item, showTypeBadge = false) {
  const type = typeOf(item);
  rememberPreview(item, type);
  const rating = formatRating(item.vote_average);
  return `
    <a class="media-card ${showTypeBadge ? 'category-media-card' : ''}" href="#/${type}/${Number(item.id)}" data-cf-preview="${type}:${Number(item.id)}" aria-label="Ver detalhes de ${escapeHtml(titleOf(item))}">
      <div class="poster">
        ${posterMarkup(item)}
        ${showTypeBadge ? `<span class="type-badge">${type === 'movie' ? 'Filme' : 'Série'}</span>` : ''}
        <span class="card-play">${icons.play}</span>
      </div>
      <div class="card-info">
        <h3>${escapeHtml(titleOf(item))}</h3>
        <div class="card-meta">
          <span>${escapeHtml(yearOf(item))} · ${type === 'movie' ? 'Filme' : 'Série'}</span>
          ${rating ? `<span class="rating">${icons.star}${rating}</span>` : ''}
        </div>
      </div>
    </a>`;
}

function rail(title, items, href) {
  if (!items?.length) return '';
  return `
    <section class="rail">
      <div class="rail-head"><h2>${escapeHtml(title)}</h2><a href="${href}">Ver todos →</a></div>
      <div class="card-row">${items.slice(0, 14).map(mediaCard).join('')}</div>
    </section>`;
}

function heroMarkup(item) {
  const type = typeOf(item);
  const rating = formatRating(item.vote_average);
  const backdrop = imageUrl(item.backdrop_path, 'original') || imageUrl(item.poster_path, 'original');
  return `
    <section class="hero">
      <div class="hero-bg" style="background-image:url('${backdrop}')"></div>
      <div class="hero-content">
        <div class="eyebrow">Em alta agora</div>
        <h1>${escapeHtml(titleOf(item))}</h1>
        <p class="hero-copy">${escapeHtml(item.overview || 'Informações sobre este título ainda não estão disponíveis em português.')}</p>
        <div class="meta">
          <span>${escapeHtml(yearOf(item))}</span>
          <span>${type === 'movie' ? 'Filme' : 'Série'}</span>
          ${rating ? `<span class="rating">${icons.star}${rating}</span>` : ''}
        </div>
        <div class="actions">
          <a class="button" href="#/${type}/${Number(item.id)}?watch=1">${icons.play} Assistir agora</a>
          <a class="button button-secondary" href="#/${type}/${Number(item.id)}">Mais informações</a>
        </div>
      </div>
    </section>`;
}

async function renderHome(requestId) {
  setActiveNav('home');
  setTitle('');
  const [trending, popularMovies, popularShows, topMovies] = await Promise.all([
    api('/trending/all/week'),
    api('/movie/popular', { page: 1 }),
    api('/tv/popular', { page: 1 }),
    api('/movie/top_rated', { page: 1 }),
  ]);
  if (requestId !== state.requestId) return;
  const hero = trending.results.find((item) => item.backdrop_path && item.overview && ['movie', 'tv'].includes(item.media_type)) || trending.results[0];
  if (!hero) throw new Error('O catálogo está temporariamente vazio.');
  const catalogItems = interleaveResults(popularMovies.results || [], popularShows.results || []);
  state.homeFeed = {
    requestId,
    loading: false,
    seen: new Set(catalogItems.map((item) => `${item.media_type}-${item.id}`)),
    movie: { page: 1, totalPages: Math.min(Number(popularMovies.total_pages) || 1, 500) },
    tv: { page: 1, totalPages: Math.min(Number(popularShows.total_pages) || 1, 500) },
  };
  app.innerHTML = `
    ${heroMarkup(hero)}
    <div class="home-rails">
      ${rail('Em destaque', trending.results, '#/browse/trending')}
      ${rail('Filmes populares', popularMovies.results, '#/browse/movie')}
      ${rail('Séries para maratonar', popularShows.results, '#/browse/tv')}
      ${rail('Mais bem avaliados', topMovies.results, '#/browse/movie')}
    </div>
    <section class="home-catalog">
      <div class="rail-head"><div><div class="eyebrow">Continue explorando</div><h2>Todo o catálogo</h2></div></div>
      <div class="media-grid" id="home-catalog-grid">${catalogItems.map((item) => mediaCard(item, true)).join('')}</div>
      <div class="feed-sentinel" id="home-catalog-sentinel" aria-live="polite"><span>Role para descobrir mais títulos</span></div>
    </section>`;
  const sentinel = document.querySelector('#home-catalog-sentinel');
  state.homeObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) loadMoreHome();
  }, { rootMargin: '160px 0px' });
  state.homeObserver.observe(sentinel);
  cfAccount.mountHome(requestId);
}

async function renderBrowse(kind, requestId) {
  const isMovie = kind === 'movie';
  const isTrending = kind === 'trending';
  setActiveNav(isTrending ? 'home' : kind);
  const heading = isTrending ? 'Em alta' : isMovie ? 'Filmes' : 'Séries';
  setTitle(heading);
  const data = isTrending
    ? await api('/trending/all/week')
    : await api(`/${kind}/popular`, { page: 1 });
  if (requestId !== state.requestId) return;
  const items = (data.results || []).filter((item) => typeOf(item) !== 'person');
  const seen = new Set(items.map((item) => item.id));
  if (!isTrending) {
    state.browseFeed = {
      kind,
      requestId,
      page: Number(data.page) || 1,
      totalPages: Math.min(Number(data.total_pages) || 1, 500),
      loading: false,
      seen,
    };
  }
  app.innerHTML = `
    <section class="page">
      <div class="page-heading">
        <div><div class="eyebrow">Explore o catálogo</div><h1>${heading}</h1></div>
        <span class="result-count" id="browse-count">${isTrending ? `${items.length} títulos nesta seleção` : `${items.length} títulos exibidos`}</span>
      </div>
      <div class="media-grid" id="browse-grid">${items.map(mediaCard).join('')}</div>
      ${isTrending ? '' : '<div class="feed-sentinel" id="browse-sentinel" aria-live="polite"><span>Role para ver mais títulos</span></div>'}
    </section>`;
  if (!isTrending) {
    const sentinel = document.querySelector('#browse-sentinel');
    state.browseObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMoreBrowse();
    }, { rootMargin: '160px 0px' });
    state.browseObserver.observe(sentinel);
  }
}

async function loadMoreBrowse() {
  const feed = state.browseFeed;
  if (!feed || feed.loading || feed.requestId !== state.requestId || feed.page >= feed.totalPages) return;
  feed.loading = true;
  const sentinel = document.querySelector('#browse-sentinel');
  if (sentinel) sentinel.innerHTML = '<span class="feed-loader"></span><span>Carregando mais títulos...</span>';
  try {
    const data = await api(`/${feed.kind}/popular`, { page: feed.page + 1 });
    if (feed !== state.browseFeed || feed.requestId !== state.requestId) return;
    feed.page = Number(data.page) || feed.page + 1;
    feed.totalPages = Math.min(Number(data.total_pages) || feed.totalPages, 500);
    const fresh = (data.results || []).filter((item) => {
      if (feed.seen.has(item.id)) return false;
      feed.seen.add(item.id);
      return true;
    });
    document.querySelector('#browse-grid')?.insertAdjacentHTML('beforeend', fresh.map(mediaCard).join(''));
    const count = document.querySelector('#browse-count');
    if (count) count.textContent = `${feed.seen.size} títulos exibidos`;
    if (feed.page >= feed.totalPages) {
      if (sentinel) sentinel.innerHTML = '<span>Todos os títulos disponibilizados pelo TMDB foram exibidos.</span>';
    } else {
      if (sentinel) sentinel.innerHTML = '<span>Continue rolando para ver mais</span>';
    }
  } catch (error) {
    if (feed !== state.browseFeed) return;
    state.browseObserver?.disconnect();
    if (sentinel) sentinel.innerHTML = `<span>${escapeHtml(error.message)}</span><button class="feed-retry" data-browse-retry>Tentar novamente</button>`;
  } finally {
    if (feed === state.browseFeed) feed.loading = false;
  }
}

async function loadMoreHome() {
  const feed = state.homeFeed;
  if (!feed || feed.loading || feed.requestId !== state.requestId) return;
  const movieDone = feed.movie.page >= feed.movie.totalPages;
  const tvDone = feed.tv.page >= feed.tv.totalPages;
  if (movieDone && tvDone) return;
  feed.loading = true;
  const sentinel = document.querySelector('#home-catalog-sentinel');
  if (sentinel) sentinel.innerHTML = '<span class="feed-loader"></span><span>Carregando mais títulos...</span>';
  try {
    const [movies, shows] = await Promise.all([
      movieDone ? Promise.resolve({ results: [], page: feed.movie.page, total_pages: feed.movie.totalPages }) : api('/movie/popular', { page: feed.movie.page + 1 }),
      tvDone ? Promise.resolve({ results: [], page: feed.tv.page, total_pages: feed.tv.totalPages }) : api('/tv/popular', { page: feed.tv.page + 1 }),
    ]);
    if (feed !== state.homeFeed || feed.requestId !== state.requestId) return;
    feed.movie.page = Number(movies.page) || feed.movie.page;
    feed.tv.page = Number(shows.page) || feed.tv.page;
    feed.movie.totalPages = Math.min(Number(movies.total_pages) || feed.movie.totalPages, 500);
    feed.tv.totalPages = Math.min(Number(shows.total_pages) || feed.tv.totalPages, 500);
    const fresh = interleaveResults(movies.results || [], shows.results || []).filter((item) => {
      const key = `${item.media_type}-${item.id}`;
      if (feed.seen.has(key)) return false;
      feed.seen.add(key);
      return true;
    });
    document.querySelector('#home-catalog-grid')?.insertAdjacentHTML('beforeend', fresh.map((item) => mediaCard(item, true)).join(''));
    const finished = feed.movie.page >= feed.movie.totalPages && feed.tv.page >= feed.tv.totalPages;
    if (sentinel) sentinel.innerHTML = finished ? '<span>Todo o catálogo disponibilizado pelo TMDB foi exibido.</span>' : '<span>Continue rolando para ver mais</span>';
  } catch (error) {
    if (feed !== state.homeFeed) return;
    state.homeObserver?.disconnect();
    if (sentinel) sentinel.innerHTML = `<span>${escapeHtml(error.message)}</span><button class="feed-retry" data-home-retry>Tentar novamente</button>`;
  } finally {
    if (feed === state.homeFeed) feed.loading = false;
  }
}

function genreKey(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

function genreSlug(name) {
  return genreKey(name).replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

async function getGenres() {
  if (state.genres) return state.genres;
  const [movies, shows] = await Promise.all([api('/genre/movie/list'), api('/genre/tv/list')]);
  const merged = new Map();
  for (const genre of movies.genres || []) {
    const key = genreKey(genre.name);
    merged.set(key, { name: genre.name, movieId: genre.id, tvId: null });
  }
  for (const genre of shows.genres || []) {
    const key = genreKey(genre.name);
    const current = merged.get(key) || { name: genre.name, movieId: null, tvId: null };
    current.tvId = genre.id;
    merged.set(key, current);
  }
  state.genres = [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return state.genres;
}

async function renderCategories(requestId) {
  setActiveNav('categories');
  setTitle('Categorias');
  const genres = await getGenres();
  if (requestId !== state.requestId) return;

  if (!state.categoryCards) {
    const covers = await Promise.allSettled(genres.map((genre) => {
      const type = genre.movieId ? 'movie' : 'tv';
      const id = genre.movieId || genre.tvId;
      return api(`/discover/${type}`, { with_genres: id, page: 1, sort_by: 'popularity.desc', include_adult: false });
    }));
    if (requestId !== state.requestId) return;
    state.categoryCards = genres.map((genre, index) => {
      const data = covers[index].status === 'fulfilled' ? covers[index].value : null;
      const feature = data?.results?.find((item) => item.backdrop_path) || data?.results?.find((item) => item.poster_path);
      return { ...genre, image: feature?.backdrop_path || feature?.poster_path || null };
    });
  }

  app.innerHTML = `
    <section class="page categories-page">
      <div class="page-heading"><div class="category-intro"><div class="eyebrow">Explore por gênero</div><h1>Categorias</h1><p>Descubra novos mundos. Escolha um gênero e explore filmes e séries selecionados do catálogo.</p></div></div>
      <div class="category-grid">${state.categoryCards.map((genre) => {
        const parameters = new URLSearchParams({ name: genre.name });
        if (genre.movieId) parameters.set('movie', genre.movieId);
        if (genre.tvId) parameters.set('tv', genre.tvId);
        const image = genre.image ? imageUrl(genre.image, 'w780') : '';
        const types = [genre.movieId ? 'Filmes' : '', genre.tvId ? 'Séries' : ''].filter(Boolean).join(' e ');
        return `<a class="category-card" href="#/categories/${genreSlug(genre.name)}?${parameters}" ${image ? `style="--category-image:url('${image}')"` : ''}>
          <div><h2>${escapeHtml(genre.name)}</h2><span class="category-types">${types}</span></div>
        </a>`;
      }).join('')}</div>
    </section>`;
}

function interleaveResults(movies, shows) {
  const mixed = [];
  const length = Math.max(movies.length, shows.length);
  for (let index = 0; index < length; index += 1) {
    if (movies[index]) mixed.push({ ...movies[index], media_type: 'movie' });
    if (shows[index]) mixed.push({ ...shows[index], media_type: 'tv' });
  }
  return mixed;
}

function feedHasMore(feed) {
  return ['movie', 'tv'].some((type) => feed[type].id && feed[type].page < feed[type].totalPages);
}

function setFeedStatus(markup) {
  const sentinel = document.querySelector('#feed-sentinel');
  if (sentinel) sentinel.innerHTML = markup;
}

async function loadCategoryPage() {
  const feed = state.categoryFeed;
  if (!feed || feed.loading || feed.requestId !== state.requestId || !feedHasMore(feed)) return;
  feed.loading = true;
  setFeedStatus('<span class="feed-loader"></span><span>Carregando mais títulos...</span>');

  const sources = ['movie', 'tv'].filter((type) => feed[type].id && feed[type].page < feed[type].totalPages);
  const requests = sources.map((type) => {
    const source = feed[type];
    const page = source.page + 1;
    return api(`/discover/${type}`, { with_genres: source.id, page, sort_by: 'popularity.desc', include_adult: false })
      .then((data) => ({ type, page, data }));
  });
  const settled = await Promise.allSettled(requests);
  if (feed !== state.categoryFeed || feed.requestId !== state.requestId) return;

  const batches = { movie: [], tv: [] };
  let failed = false;
  for (const result of settled) {
    if (result.status === 'rejected') {
      failed = true;
      continue;
    }
    const { type, page, data } = result.value;
    feed[type].page = page;
    feed[type].totalPages = Math.max(0, Number(data.total_pages) || 0);
    batches[type] = data.results || [];
  }

  const fresh = interleaveResults(batches.movie, batches.tv).filter((item) => {
    const key = `${item.media_type}-${item.id}`;
    if (feed.seen.has(key)) return false;
    feed.seen.add(key);
    return true;
  });
  const grid = document.querySelector('#category-results');
  if (grid && fresh.length) grid.insertAdjacentHTML('beforeend', fresh.map((item) => mediaCard(item, true)).join(''));
  feed.loading = false;

  if (failed) {
    state.categoryObserver?.disconnect();
    feed.observerPaused = true;
    setFeedStatus('<span>Não foi possível carregar todos os títulos.</span><button class="feed-retry" data-feed-retry>Tentar novamente</button>');
  } else if (feedHasMore(feed)) {
    setFeedStatus('<span>Continue rolando para ver mais</span>');
    if (feed.observerPaused) {
      const sentinel = document.querySelector('#feed-sentinel');
      if (sentinel) state.categoryObserver?.observe(sentinel);
      feed.observerPaused = false;
    }
  } else if (!feed.seen.size) {
    setFeedStatus('<div class="empty-state"><div class="state-icon">⌕</div><h2>Nenhum título encontrado</h2><p>Esta categoria ainda não possui filmes ou séries disponíveis.</p></div>');
  } else {
    setFeedStatus('<span>Você chegou ao fim desta categoria.</span>');
  }
}

async function renderCategory(slug, params, requestId) {
  setActiveNav('categories');
  let name = params.get('name') || '';
  let movieId = Number(params.get('movie')) || null;
  let tvId = Number(params.get('tv')) || null;
  if (!name || (!movieId && !tvId)) {
    const genres = await getGenres();
    const genre = genres.find((item) => genreSlug(item.name) === slug);
    if (!genre) throw new Error('Esta categoria não foi encontrada.');
    name = genre.name;
    movieId = genre.movieId;
    tvId = genre.tvId;
  }
  if (requestId !== state.requestId) return;
  setTitle(name);
  app.innerHTML = `
    <section class="page category-results-page">
      <a class="back-link" href="#/categories">← Voltar para Categorias</a>
      <div class="category-result-head"><div class="eyebrow">Categoria</div><h1>${escapeHtml(name)}</h1><p>${movieId && tvId ? 'Filmes e séries' : movieId ? 'Filmes' : 'Séries'}</p></div>
      <div class="media-grid" id="category-results"></div>
      <div class="feed-sentinel" id="feed-sentinel" aria-live="polite"></div>
    </section>`;

  state.categoryFeed = {
    requestId,
    loading: false,
    observerPaused: false,
    seen: new Set(),
    movie: { id: movieId, page: 0, totalPages: movieId ? 1 : 0 },
    tv: { id: tvId, page: 0, totalPages: tvId ? 1 : 0 },
  };
  const sentinel = document.querySelector('#feed-sentinel');
  state.categoryObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) loadCategoryPage();
  }, { rootMargin: '160px 0px' });
  state.categoryObserver.observe(sentinel);
  await loadCategoryPage();
}

async function renderSearch(query, requestId) {
  setActiveNav('');
  setTitle(query ? `Busca: ${query}` : 'Busca');
  searchInput.value = query;
  if (!query || query.length < 2) {
    app.innerHTML = `
      <section class="page empty-state">
        <div class="state-icon">⌕</div><h2>Encontre sua próxima história</h2>
        <p>Digite pelo menos dois caracteres para buscar filmes e séries no catálogo do TMDB.</p>
      </section>`;
    return;
  }
  const data = await api('/search/multi', { query, include_adult: false, page: 1 });
  if (requestId !== state.requestId) return;
  const items = (data.results || []).filter((item) => ['movie', 'tv'].includes(item.media_type));
  app.innerHTML = `
    <section class="page">
      <div class="page-heading">
        <div><div class="eyebrow">Resultados para</div><h1>“${escapeHtml(query)}”</h1></div>
        <span class="result-count">${items.length} ${items.length === 1 ? 'título encontrado' : 'títulos encontrados'}</span>
      </div>
      ${items.length ? `<div class="media-grid">${items.map(mediaCard).join('')}</div>` : `
        <div class="empty-state"><div class="state-icon">⌕</div><h2>Nenhum título encontrado</h2><p>Tente outro nome, confira a ortografia ou busque por termos mais curtos.</p></div>`}
    </section>`;
}

function detailMeta(item, type) {
  const rating = formatRating(item.vote_average);
  const runtime = type === 'movie' ? formatRuntime(item.runtime) : (item.number_of_seasons ? `${item.number_of_seasons} temporada${item.number_of_seasons > 1 ? 's' : ''}` : '');
  return `
    <div class="meta">
      <span>${escapeHtml(yearOf(item))}</span>
      ${runtime ? `<span>${escapeHtml(runtime)}</span>` : ''}
      ${item.status ? `<span>${escapeHtml(item.status)}</span>` : ''}
      ${rating ? `<span class="rating">${icons.star}${rating} / 10</span>` : ''}
    </div>`;
}

function detailHero(item, type) {
  const backdrop = imageUrl(item.backdrop_path, 'original') || imageUrl(item.poster_path, 'original');
  return `
    <section class="detail-hero">
      <div class="detail-backdrop" style="background-image:url('${backdrop}')"></div>
      <div class="detail-content">
        <div class="eyebrow">${type === 'movie' ? 'Filme' : 'Série'}</div>
        <h1>${escapeHtml(titleOf(item))}</h1>
        ${item.tagline ? `<p class="tagline">${escapeHtml(item.tagline)}</p>` : ''}
        ${detailMeta(item, type)}
        ${item.genres?.length ? `<div class="genre-list">${item.genres.map((genre) => `<span class="genre">${escapeHtml(genre.name)}</span>`).join('')}</div>` : ''}
        <p class="overview">${escapeHtml(item.overview || 'Sinopse indisponível em português.')}</p>
        <div class="actions"><button class="button button-violet" type="button" data-scroll-player>${icons.play} Assistir agora</button>${cfAccount.detailButtons()}</div>
      </div>
    </section>`;
}

function playerFrame(url, title) {
  return `<iframe src="${escapeHtml(url)}" title="Player de ${escapeHtml(title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="origin"></iframe>`;
}

function embedNotice() {
  return '<p class="embed-note">A presença do título no TMDB não garante sua disponibilidade no player. Por ser um conteúdo incorporado de outro domínio, o CHEFEFLIX não consegue confirmar com segurança se o vídeo interno carregou ou está disponível.</p>';
}

async function renderMovie(id, watch, requestId) {
  setActiveNav('movie');
  const movie = await api(`/movie/${id}`, { append_to_response: 'external_ids' });
  if (requestId !== state.requestId) return;
  setTitle(titleOf(movie));
  const tmdbUrl = `${EMBED_ROOT}/filme/${movie.id}`;
  const imdbId = movie.external_ids?.imdb_id;
  app.innerHTML = `
    ${detailHero(movie, 'movie')}
    <section class="watch-section" id="player">
      <button class="tv-mode-exit" type="button" data-tv-exit>Sair do Modo TV</button>
      <p class="tv-mode-tip">Espelhe a tela na TV e gire o aparelho para a horizontal</p>
      <div class="section-title"><div class="eyebrow">Sessão</div><h2>Assistir filme</h2><p>Escolha uma das fontes disponíveis para este título.</p></div>
      <div class="player-shell" data-player>
        ${playerFrame(tmdbUrl, titleOf(movie))}
        <div class="player-bar">
          <span class="player-status">Fonte selecionada: ID TMDB</span>
          <div class="source-buttons">
             <button class="source-button active" data-player-url="${tmdbUrl}" data-source="ID TMDB">TMDB</button>
             ${imdbId ? `<button class="source-button" data-player-url="${EMBED_ROOT}/filme/${escapeHtml(imdbId)}" data-source="ID IMDb">IMDb</button>` : ''}
             <button class="source-button tv-mode-button" type="button" data-tv-enter>Modo TV</button>
          </div>
        </div>
      </div>
      ${embedNotice()}
    </section>`;
  cfAccount.setDetail(movie, 'movie', 0, 0, watch);
  if (watch) requestAnimationFrame(() => document.querySelector('#player')?.scrollIntoView());
}

function seasonOptions(show, selected) {
  return (show.seasons || [])
    .filter((season) => season.season_number > 0)
    .map((season) => `<option value="${season.season_number}" ${season.season_number === selected ? 'selected' : ''}>${escapeHtml(season.name)} (${season.episode_count || 0})</option>`)
    .join('');
}

function episodeItems(episodes, selectedEpisode = null) {
  if (!episodes?.length) return '<div class="episode-loading">Nenhum episódio listado para esta temporada.</div>';
  return episodes.map((episode) => `
    <button class="episode-item ${episode.episode_number === selectedEpisode ? 'active' : ''}" data-episode="${episode.episode_number}" title="${escapeHtml(episode.name || `Episódio ${episode.episode_number}`)}">
      <span class="episode-number">E${String(episode.episode_number).padStart(2, '0')}</span>
      <span class="episode-name">${escapeHtml(episode.name || `Episódio ${episode.episode_number}`)}</span>
      <span class="episode-runtime">${episode.runtime ? `${episode.runtime} min` : ''}</span>
    </button>`).join('');
}

async function renderShow(id, watch, requestId) {
  setActiveNav('tv');
  const show = await api(`/tv/${id}`);
  if (requestId !== state.requestId) return;
  state.show = show;
  const resume = currentRoute().params;
  const desiredSeason = Number(resume.get('season'));
  const firstSeason = show.seasons?.some(s => s.season_number === desiredSeason && desiredSeason > 0) ? desiredSeason : show.seasons?.find((season) => season.season_number > 0)?.season_number;
  let season = null;
  if (firstSeason !== undefined) season = await api(`/tv/${id}/season/${firstSeason}`);
  if (requestId !== state.requestId) return;
  state.season = season;
  setTitle(titleOf(show));
  const desiredEpisode = Number(resume.get('episode'));
  const firstEpisode = season?.episodes?.some(e => e.episode_number === desiredEpisode && desiredEpisode > 0) ? desiredEpisode : season?.episodes?.[0]?.episode_number;
  const listUrl = firstSeason !== undefined && firstEpisode !== undefined
    ? `${EMBED_ROOT}/serie/${show.id}/${firstSeason}/${firstEpisode}`
    : 'about:blank';
  app.innerHTML = `
    ${detailHero(show, 'tv')}
    <section class="watch-section" id="player">
      <button class="tv-mode-exit" type="button" data-tv-exit>Sair do Modo TV</button>
      <p class="tv-mode-tip">Espelhe a tela na TV e gire o aparelho para a horizontal</p>
      <div class="section-title"><div class="eyebrow">Temporadas e episódios</div><h2>Escolha o que assistir</h2><p>Selecione uma temporada e um episódio para assistir.</p></div>
      <div class="episodes-layout">
        <aside class="episode-panel">
          <div class="season-control">
            <label for="season-select">Temporada</label>
            <select id="season-select" ${firstSeason === undefined ? 'disabled' : ''}>${seasonOptions(show, firstSeason)}</select>
          </div>
          <div class="episode-list" id="episode-list">${episodeItems(season?.episodes, firstEpisode)}</div>
        </aside>
        <div class="player-column">
          <div class="player-shell" data-player>
            ${playerFrame(listUrl, titleOf(show))}
            <div class="player-bar">
              <span class="player-status">${firstEpisode !== undefined ? `Temporada ${firstSeason}, episódio ${firstEpisode}` : 'Selecione um episódio'}</span>
              <div class="source-buttons"><button class="source-button active" data-player-url="${listUrl}" data-cf-reload-player data-source="Episódio selecionado" ${firstEpisode === undefined ? 'disabled' : ''}>Recarregar episódio</button><button class="source-button tv-mode-button" type="button" data-tv-enter>Modo TV</button></div>
            </div>
          </div>
          ${embedNotice()}
        </div>
      </div>
    </section>`;
  cfAccount.setDetail(show, 'tv', firstSeason, firstEpisode, watch);
  if (watch) requestAnimationFrame(() => document.querySelector('#player')?.scrollIntoView());
}

function renderAbout() {
  setActiveNav('about');
  setTitle('Sobre');
  app.innerHTML = `
    <section class="page about-page">
      <div class="about-wrap">
        <div class="eyebrow">Sobre o CHEFEFLIX</div>
        <h1>Cinema em todo lugar<span class="violet">.</span></h1>
        <div class="about-grid">
          <article class="about-card"><h2>Uma experiência direta</h2><p>O CHEFEFLIX organiza filmes e séries em uma interface simples, escura e cinematográfica. Pesquise um título, consulte informações e acesse as opções de reprodução incorporadas.</p></article>
          <article class="about-card"><div class="tmdb-wordmark">TMDB</div><p>Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB. Dados, sinopses, avaliações e imagens são fornecidos pelo The Movie Database.</p></article>
        </div>
      </div>
    </section>`;
}

async function updateSeason(seasonNumber) {
  const list = document.querySelector('#episode-list');
  if (!state.show || !list) return;
  list.innerHTML = '<div class="episode-loading">Carregando episódios...</div>';
  try {
    const season = await api(`/tv/${state.show.id}/season/${seasonNumber}`);
    state.season = season;
    list.innerHTML = episodeItems(season.episodes);
  } catch (error) {
    list.innerHTML = `<div class="episode-loading">${escapeHtml(error.message)}</div>`;
  }
}

function setPlayer(url, source) {
  const shell = document.querySelector('[data-player]');
  if (!shell) return;
  const frame = shell.querySelector('iframe');
  frame.src = url;
  shell.querySelector('.player-status').textContent = source;
  const reload = shell.querySelector('[data-cf-reload-player]');
  if (reload && url !== 'about:blank') { reload.dataset.playerUrl = url; reload.dataset.source = source; reload.disabled = false; }
  shell.querySelectorAll('[data-player-url]').forEach((button) => button.classList.toggle('active', button.dataset.playerUrl === url));
}

function exitTvMode(rewindHistory = false) {
  const tvMode = state.tvMode;
  if (!tvMode) return;
  state.tvMode = null;
  document.body.classList.remove('tv-mode');
  tvMode.section.classList.remove('tv-mode-stage');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (rewindHistory && history.state?.chefeflixTvMode) history.back();
}

const tvMobileQuery=window.matchMedia('(hover: none) and (pointer: coarse)');
function canUseTvMode(){return tvMobileQuery.matches;}
tvMobileQuery.addEventListener('change',()=>{if(!canUseTvMode()&&state.tvMode)exitTvMode(true);});

async function enterTvMode(button) {
  if (!canUseTvMode() || state.tvMode) return;
  const section = button.closest('.watch-section');
  if (!section?.querySelector('iframe')) return;
  state.tvMode = { section, fullscreenActive: false };
  document.body.classList.add('tv-mode');
  section.classList.add('tv-mode-stage');
  history.pushState({ ...history.state, chefeflixTvMode: true }, '', location.href);

  if (typeof section.requestFullscreen !== 'function') return;
  try {
    await section.requestFullscreen();
    if (state.tvMode?.section === section) state.tvMode.fullscreenActive = true;
  } catch {
    // The CSS layout remains active when fullscreen is blocked by the browser.
  }
}

function currentRoute() {
  const raw = location.hash.slice(1) || '/';
  const [path, queryString = ''] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(queryString) };
}

async function route() {
  closeTitlePreview(true);
  const requestId = ++state.requestId;
  const { parts, params } = currentRoute();
  const [section, value] = parts;
  exitTvMode(false);
  state.categoryObserver?.disconnect();
  state.categoryObserver = null;
  state.categoryFeed = null;
  state.browseObserver?.disconnect();
  state.browseObserver = null;
  state.browseFeed = null;
  state.homeObserver?.disconnect();
  state.homeObserver = null;
  state.homeFeed = null;
  state.show = null;
  state.season = null;
  cfAccount.clearDetail();
  header.classList.remove('menu-open');
  menuButton.setAttribute('aria-expanded', 'false');
  window.scrollTo({ top: 0 });
  loading();
  try {
    await cfAccount.ready;
    if(requestId!==state.requestId)return;
    const signedIn=cfAccount.isSignedIn();
    document.body.classList.toggle('cf-auth-gate',!signedIn);
    if(!signedIn){cfAccount.renderGate();app.focus({preventScroll:true});return;}
    if (!section) await renderHome(requestId);
    else if (section === 'search') await renderSearch(params.get('q')?.trim() || '', requestId);
    else if (section === 'browse' && ['movie', 'tv', 'trending'].includes(value)) await renderBrowse(value, requestId);
    else if (section === 'categories' && !value) await renderCategories(requestId);
    else if (section === 'categories' && value) await renderCategory(value, params, requestId);
    else if (section === 'movie' && /^\d+$/.test(value)) await renderMovie(value, params.get('watch') === '1', requestId);
    else if (section === 'tv' && /^\d+$/.test(value)) await renderShow(value, params.get('watch') === '1', requestId);
    else if (section === 'about') renderAbout();
    else if (section === 'account') await cfAccount.renderAccount();
    else if (section === 'watchlist') await cfAccount.renderWatchlist(requestId);
    else if (section === 'library') await cfAccount.renderLibrary();
    else if (section === 'admin') await cfAccount.renderAdmin();
    else throw new Error('A página que você procura não existe.');
  } catch (error) {
    if (requestId === state.requestId) renderError(error);
  }
  app.focus({ preventScroll: true });
}

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (query.length >= 2) location.hash = `#/search?q=${encodeURIComponent(query)}`;
});

menuButton.addEventListener('click', () => {
  const open = header.classList.toggle('menu-open');
  menuButton.setAttribute('aria-expanded', String(open));
  if (open) setTimeout(() => searchInput.focus(), 100);
});

document.addEventListener('click', (event) => {
  const retry = event.target.closest('[data-retry]');
  if (retry) route();

  const feedRetry = event.target.closest('[data-feed-retry]');
  if (feedRetry) loadCategoryPage();

  const browseRetry = event.target.closest('[data-browse-retry]');
  if (browseRetry) {
    state.browseObserver?.observe(document.querySelector('#browse-sentinel'));
    loadMoreBrowse();
  }

  const homeRetry = event.target.closest('[data-home-retry]');
  if (homeRetry) {
    state.homeObserver?.observe(document.querySelector('#home-catalog-sentinel'));
    loadMoreHome();
  }

  const source = event.target.closest('[data-player-url]');
  if (source && !source.disabled) { setPlayer(source.dataset.playerUrl, source.dataset.source); cfAccount.restartProgress(); cfAccount.record(); }

  const scrollPlayer = event.target.closest('[data-scroll-player]');
  if (scrollPlayer) { document.querySelector('#player')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); cfAccount.record(); }

  const tvEnter = event.target.closest('[data-tv-enter]');
  if (tvEnter) enterTvMode(tvEnter);

  const tvExit = event.target.closest('[data-tv-exit]');
  if (tvExit) exitTvMode(true);

  const episode = event.target.closest('[data-episode]');
  if (episode && state.show && state.season) {
    const seasonNumber = state.season.season_number;
    const episodeNumber = Number(episode.dataset.episode);
    const url = `${EMBED_ROOT}/serie/${state.show.id}/${seasonNumber}/${episodeNumber}`;
    setPlayer(url, `Temporada ${seasonNumber}, episódio ${episodeNumber}`);
    cfAccount.setDetail(state.show, 'tv', seasonNumber, episodeNumber, true);
    document.querySelectorAll('.episode-item').forEach((item) => item.classList.toggle('active', item === episode));
    if (window.innerWidth <= 820) document.querySelector('[data-player]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  if (event.target.closest('.mobile-menu a')) {
    header.classList.remove('menu-open');
    menuButton.setAttribute('aria-expanded', 'false');
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('#season-select')) updateSeason(Number(event.target.value));
});

window.addEventListener('scroll', () => header.classList.toggle('scrolled', window.scrollY > 24), { passive: true });
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.tvMode) exitTvMode(true);
});
window.addEventListener('popstate', () => {
  if (state.tvMode) exitTvMode(false);
});
document.addEventListener('fullscreenchange', () => {
  if (state.tvMode?.fullscreenActive && !document.fullscreenElement) exitTvMode(true);
});
function createChefeflixAccount(url, key) {
  let client, session = null, current = null, loadFailed = false, adminPage = 1, view = 'watching';
  let listFilter='all';
  let progress = null;
  let authMode = 'login';
  const progressLimit = 86400;
  const prerollMs = 30000;
  const esc = escapeHtml;
  const css = document.createElement('style');
  css.textContent = `.cf-account{max-width:1150px;margin:0 auto;padding:110px 24px 50px}.cf-account h1{font-size:clamp(28px,4vw,48px);margin:0 0 12px}.cf-account h2{margin:24px 0 12px}.cf-account p{color:#b7b9c3;line-height:1.6}.cf-box{background:#151821;border:1px solid #303441;border-radius:16px;padding:20px;margin:18px 0}.cf-form{display:grid;gap:12px;max-width:440px}.cf-form label{font-size:13px;font-weight:600;display:grid;gap:6px}.cf-form input{width:100%;border:1px solid #363b49;background:#0c0f17;color:#f8f8fc;padding:12px;border-radius:8px;font:inherit}.cf-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cf-msg{font-size:13px;margin-top:10px;color:#c4b5fd!important;min-height:1em}.cf-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.cf-tabs button.active{background:#7443e1;color:white}.cf-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:15px}.cf-card{min-width:0;background:#151821;border:1px solid #303441;border-radius:12px;overflow:hidden}.cf-card a{display:block}.cf-card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block}.cf-card-copy{padding:10px}.cf-card-copy strong{display:block;line-height:1.3}.cf-card-copy small{color:#a3a6b1;display:block;margin:6px 0}.cf-card .cf-row{padding:0 10px 10px}.cf-card button{font-size:12px;min-height:34px;border:1px solid #343a4b;background:#202431;color:#fff;border-radius:7px;padding:6px 9px;cursor:pointer}.cf-poster-null{aspect-ratio:2/3;background:#242732;display:grid;place-items:center;color:#a4a6b2}.cf-admin-users{display:grid;gap:12px}.cf-user{border:1px solid #303441;background:#151821;border-radius:12px;padding:16px;min-width:0}.cf-user strong{overflow-wrap:anywhere;display:block}.cf-user .cf-form{display:flex;align-items:end;flex-wrap:wrap;margin-top:12px}.cf-user .cf-form label{flex:1;min-width:180px}.cf-user .cf-form button{white-space:nowrap}.cf-home{margin:16px 0 34px}.cf-home .cf-list{grid-template-columns:repeat(auto-fill,minmax(138px,1fr))}.cf-detail-note{margin-top:10px!important}.cf-link{white-space:nowrap}.cf-muted{color:#b7b9c3;font-size:13px}@media(max-width:700px){.cf-account{padding:90px 16px 35px}.cf-list{grid-template-columns:repeat(2,minmax(0,1fr))}.cf-home .cf-list{grid-template-columns:repeat(2,minmax(0,1fr))}.cf-user .cf-form{display:grid}.cf-box{padding:15px}}`;
  css.textContent+=' .cf-progress{padding:14px;margin:12px 0;display:grid;gap:8px}.cf-progress strong{color:#d8c8ff;font-size:18px}.cf-progress input{max-width:100px;background:#0c0f17;color:white;padding:8px;border:1px solid #363b49;border-radius:6px}.cf-progress p{margin:0}.cf-progress small{color:#b7b9c3}.cf-progress label{display:flex;align-items:center;gap:6px}';
  css.textContent+=`
  body.cf-auth-gate{background:#080a0f;color:#f8f8fc}
  body.cf-auth-gate #site-header,body.cf-auth-gate .site-footer{display:none!important}
  body.cf-auth-gate #app{padding:0!important;margin:0!important;min-height:100dvh;max-width:none!important;width:100%}
  .cf-gate{min-height:100dvh;display:grid;grid-template-columns:minmax(0,1fr) minmax(380px,480px);align-items:center;gap:clamp(32px,7vw,110px);max-width:1200px;margin:auto;padding:clamp(28px,6vw,90px);position:relative;isolation:isolate}
  .cf-gate:before{content:'';position:fixed;inset:0;z-index:-1;background:radial-gradient(ellipse at 15% 35%,#372065 0,transparent 47%),radial-gradient(ellipse at 88% 85%,#201333 0,transparent 40%),#080a0f}
  .cf-gate-brand{display:inline-flex;align-items:center;gap:12px;font-weight:900;letter-spacing:.03em;font-size:clamp(34px,5vw,66px);line-height:1;color:white}
  .cf-gate-brand .brand-mark{width:44px;height:44px;flex:none}
  .cf-gate-intro h1{font-size:clamp(30px,4vw,56px);letter-spacing:-.04em;line-height:1.08;margin:32px 0 0;font-weight:750;color:white;max-width:540px}
  .cf-gate-panel{width:100%;box-sizing:border-box;border:1px solid #343044;background:#13131d;padding:clamp(24px,4vw,42px);border-radius:22px;box-shadow:0 24px 90px #0007}
  .cf-gate-panel h2{font-size:32px;letter-spacing:-.03em;margin:0 0 24px;line-height:1.2;color:#fff}
  .cf-gate-panel .cf-form{max-width:none;gap:19px}
  .cf-gate-panel .cf-form label{font-size:14px;color:#e2dded;gap:8px}
  .cf-gate-panel .cf-form input{font-size:16px;min-height:52px;border-radius:10px;background:#0d0e16;border-color:#393545}
  .cf-gate-panel .cf-form input:focus{outline:2px solid #9b72fd;outline-offset:1px}
  .cf-gate-panel .cf-form .button{min-height:54px;width:100%;justify-content:center;font-size:16px;margin-top:5px}
  .cf-gate-switch{margin:18px 0 0;color:#b7b4c1;font-size:14px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .cf-gate-switch button{background:none;border:0;color:#c4b5fd;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer;padding:8px 2px}
  .cf-gate-panel .cf-msg{min-height:0;margin:12px 0 0}.cf-gate-panel .cf-msg:empty{display:none}
  @media(max-width:760px){.cf-gate{grid-template-columns:minmax(0,1fr);align-content:center;gap:24px;padding:24px 18px;max-width:500px}.cf-gate-intro h1{font-size:24px;margin:16px 0 0;letter-spacing:-.02em}.cf-gate-brand{font-size:36px}.cf-gate-brand .brand-mark{width:34px;height:34px}.cf-gate-panel{border-radius:16px;padding:24px}.cf-gate-panel h2{font-size:28px;margin-bottom:20px}}
  `;

  css.textContent+=`
    .desktop-nav{gap:clamp(14px,1.8vw,30px)}
    @media(min-width:821px) and (max-width:1080px){.site-header{padding:0 18px;gap:12px}.desktop-nav{gap:12px;font-size:12px}.site-header .search-form{max-width:150px}}
    .cf-saved-page{padding:calc(var(--header-height,76px) + 45px) clamp(20px,5vw,76px) 64px;max-width:1680px;margin:auto;min-height:76vh}
    .cf-saved-head{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:30px}
    .cf-saved-head h1{font-size:clamp(34px,4.8vw,62px);font-weight:800;letter-spacing:-.05em;line-height:1.05;margin:0 0 10px;color:#fff}
    .cf-saved-head p{color:#aaa9b5;font-size:14px;margin:0}
    .cf-saved-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    .cf-saved-filter{border:1px solid #343441;border-radius:999px;padding:9px 17px;background:#151821;color:#d5d4df;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .cf-saved-filter[aria-pressed="true"]{background:#8b7cff;color:#0c0b12;border-color:#8b7cff}
    .cf-saved-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:clamp(11px,1.5vw,22px);align-items:start}
    .cf-saved-page .cf-card{position:relative;border:0;border-radius:12px;background:transparent;overflow:visible}
    .cf-saved-page .cf-card a{display:block;border-radius:11px;outline-offset:3px}
    .cf-saved-page .cf-card img,.cf-saved-page .cf-poster-null{border-radius:10px;background:#20212c;box-shadow:0 8px 24px #0003}
    .cf-saved-page .cf-card-copy{padding:11px 2px 2px}
    .cf-saved-page .cf-card-copy strong{font-size:15px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .cf-saved-page .cf-card-copy small{font-size:12px;color:#a3a5b5;margin:5px 0 3px}
    .cf-saved-page .cf-card .cf-row{padding:0;position:absolute;right:7px;top:7px}
    .cf-saved-page .cf-card button{border:1px solid #ffffff30;border-radius:8px;background:#090a10e8;color:#fff;padding:7px 10px;min-height:32px;font-size:11px}
    .cf-saved-page .cf-card button:hover{background:#302740}
    .cf-saved-page .cf-card a:hover img{filter:brightness(1.12)}
    .cf-saved-empty{min-height:280px;display:grid;justify-items:center;align-content:center;text-align:center;gap:14px;border:1px dashed #373346;border-radius:18px;background:#13131c;padding:24px}
    .cf-saved-empty h2{font-size:22px;line-height:1.2;margin:0;color:#fff}
    .cf-saved-empty p{color:#b8b7c2;margin:0;max-width:380px}
    @media(max-width:700px){.cf-saved-page{padding:calc(var(--header-height,66px) + 25px) 16px 48px}.cf-saved-head{display:grid;gap:18px;margin-bottom:20px}.cf-saved-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 12px}.cf-saved-page .cf-card-copy strong{font-size:14px}.cf-saved-filter{padding:8px 14px}.cf-saved-page .cf-card button{min-height:32px}}
  `;
  css.textContent+=`\n    body.tv-mode .watch-section [data-cf-progress]{display:none!important;}\n    [data-tv-enter]{display:none!important;}\n    @media (hover: none) and (pointer: coarse){[data-tv-enter]{display:inline-block!important;}}\n  `;
  document.head.append(css);
  const button = (label, attr='', primary=false) => `<button type="button" class="button ${primary?'button-violet':'button-secondary'}" ${attr}>${esc(label)}</button>`;
  const shell = (title, body) => `<section class="cf-account"><h1>${esc(title)}</h1>${body}<p class="cf-msg" data-cf-message role="status"></p></section>`;
  const link = (url, label) => `<a class="button button-violet" href="${url}">${esc(label)}</a>`;
  const admin = () => session?.user?.app_metadata?.chefeflix_role === 'admin';
  const itemKey = (m) => `${m.media_type}:${m.tmdb_id}:${m.season_number||0}:${m.episode_number||0}`;
  const own = () => session?.user?.id;
  const msg = (value, el) => { const out=el||document.querySelector('[data-cf-message]')||document.querySelector('[data-cf-detail-msg]'); if(out) out.textContent=value; };
  const fail = e => e?.message==='Invalid login credentials'?'E-mail ou senha incorretos.':(e?.message || 'Não foi possível concluir. Tente novamente.').slice(0,240);
  function refreshNav() {
    for(const nav of header.querySelectorAll('.desktop-nav, .mobile-menu nav')){
      let a=nav.querySelector('[data-cf-nav]');
      if(!a){a=document.createElement('a');a.href='#/account';a.dataset.cfNav='1';a.dataset.nav='account';a.className='cf-link';nav.append(a);}
      a.textContent=session?'Minha conta':'Entrar';
      let saved=nav.querySelector('[data-cf-saved-nav]');if(!saved){saved=document.createElement('a');saved.href='#/watchlist';saved.dataset.cfSavedNav='1';saved.dataset.nav='watchlist';saved.className='cf-link';saved.textContent='Minha Lista';nav.insertBefore(saved,a);}saved.hidden=!session;
    }
  }
  refreshNav();
  const ready = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm').then(async ({createClient}) => {
    client = createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    const initial=await client.auth.getSession();session=initial.data.session;
    client.auth.onAuthStateChange((event, next)=>{
      const previousUser=session?.user?.id;if(previousUser!==next?.user?.id) { progress=null; } session=next;
      setTimeout(()=>{refreshNav();if(previousUser&&!next)route();},0);
    });
    refreshNav();
  }).catch(()=>{loadFailed=true;});
  const requireClient=async()=>{await ready;if(loadFailed||!client)throw Error('Serviço de conta indisponível. Recarregue a página.');};
  const requireUser=async()=>{await requireClient();if(!own())throw Error('Entre na sua conta para continuar.');};
  const accountMenu=()=>`<div class="cf-row">${link('#/watchlist','Minha Lista')}${link('#/library','Histórico')}${admin()?link('#/admin','Painel admin'):''}${button('Sair','data-cf-logout')}</div>`;
  function renderGate() {
    document.body.classList.add('cf-auth-gate');setTitle(authMode==='signup'?'Criar conta':'Entrar');
    const signup=authMode==='signup';
    app.innerHTML=`<section class="cf-gate"><div class="cf-gate-intro"><div class="cf-gate-brand"><span class="brand-mark" aria-hidden="true"><i></i><b></b></span><span>CHEFEFLIX</span></div><h1>Seus filmes e séries, em um só lugar.</h1></div><div class="cf-gate-panel"><h2>${signup?'Crie sua conta':'Entrar'}</h2>${loadFailed?'<p>Não foi possível conectar. Recarregue a página para tentar novamente.</p><button class="button button-violet" type="button" data-cf-reload>Tentar novamente</button>':`<form class="cf-form" data-cf-form="${signup?'signup':'login'}">${signup?'<label>Nome de usuário<input name="username" required minlength="2" maxlength="50" autocomplete="nickname" placeholder="Seu nome de usuário"></label>':''}<label>E-mail<input name="email" required type="email" autocomplete="email" placeholder="Seu e-mail"></label><label>Senha<input name="password" required type="password" ${signup?'minlength="10" maxlength="72" autocomplete="new-password"':'autocomplete="current-password"'} placeholder="Sua senha"></label><button class="button button-violet" type="submit">${signup?'Criar conta':'Entrar'}</button></form><p class="cf-msg" data-cf-message role="status"></p><p class="cf-gate-switch">${signup?'Já tem uma conta?':'Ainda não tem conta?'} <button type="button" data-cf-auth-mode="${signup?'login':'signup'}">${signup?'Entrar':'Criar conta'}</button></p>`}</div></section>`;
  }
  function enterHome(){authMode='login';if(location.hash==='#/')route();else location.hash='#/';}
  async function renderAccount() {
    setActiveNav('account');setTitle('Minha conta');await ready;
    if(loadFailed){app.innerHTML=shell('Minha conta','<p>Serviço de conta indisponível. Recarregue a página.</p>');return;}
    if(session){
      app.innerHTML=shell('Minha conta',`<div class="cf-box"><p>Conectado como <strong>${esc(session.user.user_metadata?.username||session.user.email||'')}</strong></p>${accountMenu()}</div><div class="cf-box"><h2>Alterar minha senha</h2><form class="cf-form" data-cf-form="password"><label>Nova senha<input name="password" required type="password" minlength="10" maxlength="72" autocomplete="new-password"></label><label>Confirme a nova senha<input name="confirm" required type="password" minlength="10" maxlength="72" autocomplete="new-password"></label><button class="button button-violet" type="submit">Salvar senha</button></form></div>`);
    }else{
      renderGate();
    }
  }
  async function rows(table, status) {
    await requireUser();let query=client.from(table).select('*').eq('user_id',own()).order(table==='watchlist'?'created_at':'updated_at',{ascending:false}).limit(1000);
    if(status)query=query.eq('status',status);
    const {data,error}=await query;if(error)throw error;return data||[];
  }
  function card(r, kind) {
    const type=r.media_type==='tv'?'tv':'movie', id=Number(r.tmdb_id), season=Number(r.season_number||0), ep=Number(r.episode_number||0);
    const target=`#/${type}/${id}${kind!=='watchlist'?`?watch=1${type==='tv'?`&season=${season}&episode=${ep}`:''}`:''}`;
    const poster=/^\/[A-Za-z0-9._-]+$/.test(r.poster_path||'')?`<img src="${imageUrl(r.poster_path)}" alt="" loading="lazy">`:'<div class="cf-poster-null">CHEFEFLIX</div>';
    const label=type==='tv'?(ep?`Série · T${season}:E${ep}`:'Série'):'Filme';
    return `<article class="cf-card"><a href="${target}" data-cf-preview="${type}:${id}">${poster}<div class="cf-card-copy"><strong>${esc(r.title)}</strong><small>${label}${r.status==='watched'?' · Assistido':r.progress_seconds!=null?' · Parou aprox. '+formatProgress(r.progress_seconds):''}</small></div></a><div class="cf-row">${kind==='watchlist'?`<button type="button" data-cf-remove-list="${type}:${id}">Remover</button>`:`<button type="button" data-cf-change-status="${itemKey(r)}" data-status="${r.status==='watched'?'watching':'watched'}">${r.status==='watched'?'Marcar para continuar':'Marcar assistido'}</button><button type="button" data-cf-remove-history="${itemKey(r)}">Remover</button>`}</div></article>`;
  }
  function distinctShows(data){const seen=new Set();return data.filter(r=>{let k=r.media_type+':'+r.tmdb_id;if(seen.has(k))return false;seen.add(k);return true;});}
  async function renderWatchlist(requestId=state.requestId) {
    setActiveNav('watchlist');setTitle('Minha Lista');await ready;if(requestId!==state.requestId||!own())return;
    app.innerHTML=`<section class="cf-saved-page"><div class="cf-saved-head"><div><h1>Minha Lista</h1><p data-cf-list-count>Carregando títulos salvos…</p></div><div class="cf-saved-filters" aria-label="Filtrar títulos salvos">${[['all','Todos'],['movie','Filmes'],['tv','Séries']].map(([key,label])=>`<button class="cf-saved-filter" type="button" data-cf-list-filter="${key}" aria-pressed="${listFilter===key}">${label}</button>`).join('')}</div></div><div data-cf-saved-items><p>Carregando...</p></div><p class="cf-msg" data-cf-message role="status"></p></section>`;
    const holder=app.querySelector('[data-cf-saved-items]'), counter=app.querySelector('[data-cf-list-count]');
    try{const data=await rows('watchlist');if(!holder.isConnected||requestId!==state.requestId)return;const visible=data.filter(r=>listFilter==='all'||r.media_type===listFilter);counter.textContent=visible.length===1?'1 título salvo':visible.length+' títulos salvos';holder.innerHTML=visible.length?`<div class="cf-saved-grid">${visible.map(r=>card(r,'watchlist')).join('')}</div>`:`<div class="cf-saved-empty"><h2>${data.length?'Nenhum título nesse filtro':'Sua lista está vazia'}</h2><p>${data.length?'Escolha outro filtro para ver seus títulos.':'Adicione filmes e séries à sua lista para encontrá-los aqui quando quiser.'}</p>${data.length?'<button type="button" class="button button-secondary" data-cf-list-filter="all">Ver todos</button>':link('#/','Explorar catálogo')}</div>`;
    }catch(err){if(holder.isConnected){counter.textContent='Não foi possível carregar a lista';holder.textContent=fail(err);}}
  }
  async function renderLibrary() {
    setActiveNav('account');setTitle('Histórico');await ready;
    if(!session){app.innerHTML=shell('Minha lista',`<p>Entre para acessar seus títulos salvos.</p>${link('#/account','Entrar')}`);return;}
    app.innerHTML=shell('Histórico',`${accountMenu()}<div class="cf-tabs">${[['watching','Continuar assistindo'],['watched','Já assistidos']].map(([k,t])=>`<button class="button ${view===k?'button-violet active':'button-secondary'}" type="button" data-cf-tab="${k}">${t}</button>`).join('')}</div><div id="cf-library-items"><p>Carregando...</p></div>`);
    const panel=document.querySelector('#cf-library-items');try{const data=await rows(view==='watchlist'?'watchlist':'watch_history',view==='watchlist'?null:view);if(!panel.isConnected)return;panel.innerHTML=data.length?`<div class="cf-list">${data.map(r=>card(r,view)).join('')}</div>`:'<p>Você ainda não tem títulos nesta seção.</p>';}catch(e){if(panel.isConnected)panel.textContent=fail(e);}
  }
  async function mountHome(requestId) {
    await ready;if(!own()||requestId!==state.requestId)return;
    try{const [history,list]=await Promise.all([rows('watch_history','watching'),rows('watchlist')]);if(requestId!==state.requestId||!own())return;const target=app.querySelector('.home-rails');if(!target)return;const old=target.querySelector('.cf-home');old?.remove();if(!history.length&&!list.length)return;const section=document.createElement('div');section.className='cf-home';section.innerHTML=`${history.length?`<section class="rail"><div class="rail-head"><h2>Continuar assistindo</h2><a href="#/library" data-cf-home-tab="watching">Ver todos →</a></div><div class="cf-list">${distinctShows(history).slice(0,6).map(r=>card(r,'watching')).join('')}</div></section>`:''}${list.length?`<section class="rail"><div class="rail-head"><h2>Minha Lista</h2><a href="#/watchlist">Ver todos →</a></div><div class="cf-list">${list.slice(0,6).map(r=>card(r,'watchlist')).join('')}</div></section>`:''}`;target.prepend(section);}catch{}
  }
  const detailButtons=()=>`<button class="button button-secondary" type="button" data-cf-list>+ Minha Lista</button><button class="button button-secondary" type="button" data-cf-watched>Marcar como assistido</button><span class="cf-muted" data-cf-detail-msg role="status"></span>`;
  async function refreshDetail() {
    const target=current;await ready;if(!target||target!==current)return;
    const listBtn=app.querySelector('[data-cf-list]'),watchedBtn=app.querySelector('[data-cf-watched]');
    if(!own()){if(listBtn)listBtn.textContent='+ Minha Lista';return;}
    try{const a=await client.from('watchlist').select('tmdb_id').eq('user_id',own()).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id).maybeSingle();if(target!==current)return;if(listBtn&&!a.error)listBtn.textContent=a.data?'✓ Na Minha Lista':'+ Minha Lista';
      if(target.media_type==='tv'&&!target.episode_number){if(watchedBtn)watchedBtn.disabled=true;return;}if(watchedBtn)watchedBtn.disabled=false;
      const h=await client.from('watch_history').select('status').eq('user_id',own()).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id).eq('season_number',target.season_number).eq('episode_number',target.episode_number).maybeSingle();if(target!==current)return;if(watchedBtn&&!h.error){watchedBtn.dataset.status=h.data?.status||'';watchedBtn.textContent=h.data?.status==='watched'?'✓ Assistido':'Marcar como assistido';}
    }catch{}
  }
  // The external iframe has no documented playback events. Only estimate visible session time.
  function formatProgress(seconds){const v=Math.max(0,Math.floor(Number(seconds)||0));return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');}
  function progressNow(p){return Math.min(progressLimit, Math.max(0, Math.floor(p.seconds+(p.started==null?0:(performance.now()-p.started)/1000))));}
  function remainingAd(p,now=performance.now()){return Math.max(0,p.adRemaining-(p.adStarted==null?0:now-p.adStarted));}
  function advanceAd(p,now=performance.now()){if(p.adStarted==null||remainingAd(p,now)>0)return;const end=p.adStarted+p.adRemaining;p.adStarted=null;p.adRemaining=0;p.started=end;p.hasTime=true;}
  function cacheKey(p){return 'chefeflix-progress-v1:'+p.user+':'+itemKey(p.target);}
  function rememberProgress(p){if(!p.dirty)return;try{localStorage.setItem(cacheKey(p),JSON.stringify({seconds:progressNow(p),at:p.changed}));}catch{}}
  function paintProgress(p){if(progress!==p||!p.panel?.isConnected)return;const label=p.panel.querySelector('[data-cf-progress-label]');label.textContent=p.hasTime?'Você parou em aproximadamente '+formatProgress(progressNow(p)):'Nenhum minuto salvo';const btn=p.panel.querySelector('[data-cf-progress-toggle]');const active=p.started!=null||p.adStarted!=null;btn.textContent=active?'Pausar contagem':'Retomar contagem';const status=p.panel.querySelector('[data-cf-progress-state]');if(status)status.textContent=p.adStarted!=null?'Descontando anúncio: '+Math.ceil(remainingAd(p)/1000)+' s restantes':p.started!=null?'Estimando tempo de reprodução…':p.adRemaining>0?'Contagem pausada · anúncio: '+Math.ceil(p.adRemaining/1000)+' s restantes':'Contagem pausada';}
  function pauseProgress(p){p.requested=false;advanceAd(p);if(p.adStarted!=null){p.adRemaining=remainingAd(p);p.adStarted=null;}if(p.started!=null){p.seconds=progressNow(p);p.started=null;p.dirty=true;p.changed=new Date().toISOString();rememberProgress(p);}paintProgress(p);}
  function startProgress(p){if(!p||progress!==p||p.started!=null||p.adStarted!=null||document.hidden||p.finished)return;p.requested=true;if(p.adRemaining>0){p.adStarted=performance.now();}else{p.started=performance.now();p.hasTime=true;}paintProgress(p);}
  function restartProgress(){const p=progress;if(!p)return;pauseProgress(p);persistProgress(p);p.adRemaining=prerollMs;p.adStarted=null;p.requested=true;if(p.loaded)startProgress(p);paintProgress(p);}
  async function persistProgress(p){if(!p||!p.dirty||p.saving||p.user!==own())return;const seconds=progressNow(p),at=p.changed;rememberProgress(p);p.saving=true;try{
    const t=p.target, row={...t,user_id:p.user,status:'watching',updated_at:at,progress_seconds:seconds,progress_updated_at:at};
    const {error:insertError}=await client.from('watch_history').upsert(row,{onConflict:'user_id,media_type,tmdb_id,season_number,episode_number',ignoreDuplicates:true});if(insertError)throw insertError;
    const {error}=await client.from('watch_history').update({progress_seconds:seconds,progress_updated_at:at,updated_at:at}).eq('user_id',p.user).eq('media_type',t.media_type).eq('tmdb_id',t.tmdb_id).eq('season_number',t.season_number).eq('episode_number',t.episode_number).eq('status','watching').or('progress_updated_at.is.null,progress_updated_at.lte.'+at);if(error)throw error;
    if(p.changed===at){p.dirty=false;try{localStorage.removeItem(cacheKey(p));}catch{}}
  }catch(e){if(progress===p)msg('Minuto salvo neste aparelho; sincronização pendente.');}finally{p.saving=false;if(p.dirty&&p.changed!==at)persistProgress(p);}}
  async function mountProgress(target,track){await ready;if(!own()||target!==current||target.media_type==='tv'&&!target.episode_number)return;const player=app.querySelector('#player .player-shell');if(!player)return;
    if(app.querySelector('[data-cf-progress]'))app.querySelector('[data-cf-progress]').remove();
    const panel=document.createElement('div');panel.className='cf-progress cf-box';panel.dataset.cfProgress='1';panel.innerHTML='<strong data-cf-progress-label>Carregando ponto de parada…</strong><div class="cf-row"><button class="button button-secondary" type="button" data-cf-progress-toggle>Iniciar contagem</button><form class="cf-row" data-cf-progress-form><label>Minuto real <input name="minute" placeholder="42:15" pattern="[0-9]{1,4}:[0-5][0-9]" required inputmode="text" aria-label="Minuto e segundo"></label><button class="button button-violet" type="submit">Salvar minuto</button></form></div><small data-cf-progress-state></small><p class="cf-muted">Os primeiros 30 s da sessão não entram na estimativa. O player externo não informa play/pause: use Pausar contagem e Retomar contagem junto com os controles dele. Ajuste o minuto ao avançar ou voltar.</p>';player.before(panel);
    const p={target,user:own(),panel,seconds:0,started:null,adRemaining:prerollMs,adStarted:null,hasTime:false,changed:null,dirty:false,saving:false,finished:false,loaded:false,requested:track};progress=p;
    try{const {data,error}=await client.from('watch_history').select('progress_seconds,progress_updated_at,status').eq('user_id',p.user).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id).eq('season_number',target.season_number).eq('episode_number',target.episode_number).maybeSingle();if(error)throw error;if(progress!==p)return;
      p.finished=data?.status==='watched';if(data?.progress_seconds!=null){p.seconds=data.progress_seconds;p.hasTime=true;}
      let saved;try{saved=JSON.parse(localStorage.getItem(cacheKey(p))||'null');}catch{}if(!p.finished&&saved&&Number.isFinite(saved.seconds)&&saved.seconds>=0&&saved.seconds<=progressLimit&&(!data?.progress_updated_at||Date.parse(saved.at)>Date.parse(data.progress_updated_at))){p.seconds=saved.seconds;p.hasTime=true;p.changed=saved.at;p.dirty=true;persistProgress(p);}
      p.loaded=true;if(p.requested&&!p.finished)startProgress(p);
    }catch(e){msg(fail(e));}finally{paintProgress(p);}
    panel.querySelector('[data-cf-progress-toggle]').addEventListener('click',async()=>{if(progress!==p)return;if(p.started!=null||p.adStarted!=null){pauseProgress(p);await persistProgress(p);}else{if(p.finished){await record('watching',true);p.finished=false;}await record();startProgress(p);}});
    panel.querySelector('[data-cf-progress-form]').addEventListener('submit',async e=>{e.preventDefault();if(progress!==p)return;const value=new FormData(e.target).get('minute');const match=/^(\d{1,4}):([0-5]\d)$/.exec(value);if(!match)return;const seconds=Number(match[1])*60+Number(match[2]);if(seconds>progressLimit)return;pauseProgress(p);if(p.finished){await record('watching',true);p.finished=false;}p.seconds=seconds;p.adRemaining=0;p.adStarted=null;p.hasTime=true;p.dirty=true;p.changed=new Date().toISOString();paintProgress(p);await persistProgress(p);});
  }
  setInterval(()=>{const p=progress;if(!p||(p.started==null&&p.adStarted==null))return;if(document.hidden){pauseProgress(p);persistProgress(p);return;}advanceAd(p);paintProgress(p);if(p.started==null)return;p.dirty=true;p.changed=new Date().toISOString();rememberProgress(p);if(!p.lastSave||Date.now()-p.lastSave>=15000){p.lastSave=Date.now();persistProgress(p);}},1000);
  function saveOnExit(){const p=progress;if(!p)return;pauseProgress(p);if(!p.dirty||!session?.access_token)return;rememberProgress(p);const t=p.target,q=new URLSearchParams({user_id:'eq.'+p.user,media_type:'eq.'+t.media_type,tmdb_id:'eq.'+t.tmdb_id,season_number:'eq.'+t.season_number,episode_number:'eq.'+t.episode_number,status:'eq.watching',or:'(progress_updated_at.is.null,progress_updated_at.lte.'+p.changed+')'});fetch(url+'/rest/v1/watch_history?'+q,{method:'PATCH',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({progress_seconds:progressNow(p),progress_updated_at:p.changed,updated_at:p.changed}),keepalive:true}).catch(()=>{});}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveOnExit();});
  window.addEventListener('pagehide',saveOnExit);
  function setDetail(item,type,season=0,ep=0,track=false) {
    clearDetail();
    current={media_type:type,tmdb_id:Number(item.id),title:titleOf(item),poster_path:item.poster_path||null,season_number:Number(season)||0,episode_number:Number(ep)||0};refreshDetail();mountProgress(current,track);if(track)record();
  }
  function clearDetail(){if(progress){pauseProgress(progress);persistProgress(progress);progress=null;}current=null;}
  async function record(status='watching', explicit=false) {
    const target=current;if(!target||target.media_type==='tv'&&!target.episode_number)return;
    if(!explicit&&progress?.target===target){progress.requested=true;if(progress.loaded)startProgress(progress);}
    if(explicit&&status==='watched'&&progress){pauseProgress(progress);await persistProgress(progress);progress.finished=true;}else if(explicit&&status==='watching'&&progress){progress.finished=false;}
    try{await ready;if(!own()||target!==current)return;const row={...target,user_id:own(),status,updated_at:new Date().toISOString()};if(!explicit){const {error}=await client.from('watch_history').upsert(row,{onConflict:'user_id,media_type,tmdb_id,season_number,episode_number',ignoreDuplicates:true});if(error)throw error;
        const {error:touchError}=await client.from('watch_history').update({updated_at:row.updated_at}).eq('user_id',own()).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id).eq('season_number',target.season_number).eq('episode_number',target.episode_number).eq('status','watching');if(touchError)throw touchError;
      }else{const{error}=await client.from('watch_history').upsert(row,{onConflict:'user_id,media_type,tmdb_id,season_number,episode_number'});if(error)throw error;}if(current===target)refreshDetail();
    }catch(e){msg(fail(e));}
  }
  async function toggleList() {
    const target=current;if(!target)return;await ready;if(!own()){location.hash='#/account';return;}
    const r=await client.from('watchlist').select('tmdb_id').eq('user_id',own()).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id).maybeSingle();if(r.error)throw r.error;
    const result=r.data?await client.from('watchlist').delete().eq('user_id',own()).eq('media_type',target.media_type).eq('tmdb_id',target.tmdb_id):await client.from('watchlist').upsert({user_id:own(),media_type:target.media_type,tmdb_id:target.tmdb_id,title:target.title,poster_path:target.poster_path},{onConflict:'user_id,media_type,tmdb_id'});
    if(result.error)throw result.error;msg(r.data?'Removido da Minha Lista.':'Adicionado à Minha Lista.');refreshDetail();
  }
  async function adminRequest(body) {
    await requireUser();const auth=await client.auth.getSession();const token=auth.data.session?.access_token;if(!token)throw Error('Sessão expirada. Entre novamente.');
    const res=await fetch(url+'/functions/v1/chefeflix-admin',{method:'POST',headers:{apikey:key,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
    const result=await res.json().catch(()=>({error:'Serviço administrativo indisponível.'}));if(!res.ok)throw Error(result.error||'Acesso negado.');return result;
  }
  async function renderAdmin() {
    setActiveNav('account');setTitle('Painel admin');await ready;
    if(!session||!admin()){app.innerHTML=shell('Acesso restrito',`<p>Esta área é exclusiva do administrador.</p>${link('#/account','Voltar à conta')}`);return;}
    app.innerHTML=shell('Painel administrativo',`<p>Gerencie as contas cadastradas. As senhas são protegidas e não podem ser visualizadas; você pode definir uma nova senha.</p>${accountMenu()}<div id="cf-users" class="cf-admin-users"><p>Carregando usuários...</p></div>`);
    const panel=document.querySelector('#cf-users');try{const result=await adminRequest({action:'list',page:adminPage});if(!panel.isConnected)return;panel.innerHTML=`<h2>Usuários · página ${adminPage}</h2>${result.users.map(u=>`<article class="cf-user"><strong>${esc(u.email||'Sem e-mail')}</strong><p class="cf-muted">${u.role==='admin'?'Administrador':'Telespectador'} · Cadastro ${esc(new Date(u.created_at).toLocaleDateString('pt-BR'))} · Último acesso ${u.last_sign_in_at?esc(new Date(u.last_sign_in_at).toLocaleString('pt-BR')):'Nunca'}</p><form class="cf-form" data-cf-form="admin-reset" data-user="${esc(u.id)}"><label>Nova senha<input name="password" type="password" required minlength="10" maxlength="72" autocomplete="new-password"></label><button class="button button-violet" type="submit">Redefinir senha</button></form><p class="cf-msg" role="status"></p></article>`).join('')}<div class="cf-row">${adminPage>1?button('Anterior','data-cf-admin-page="-1"'):''}${result.next?button('Próxima','data-cf-admin-page="1"'):''}</div>`;}catch(e){if(panel.isConnected)panel.textContent=fail(e);}
  }
  async function handleForm(e) {
    const f=e.target.closest('form[data-cf-form]');if(!f)return;e.preventDefault();const submit=f.querySelector('button[type=submit]');if(submit.disabled)return;submit.disabled=true;
    const data=new FormData(f),password=String(data.get('password')||''), mode=f.dataset.cfForm, output=f.closest('.cf-user')?.querySelector('.cf-msg');
    try{await requireClient();let res;const email=String(data.get('email')||'').trim();
      if(mode==='login'){res=await client.auth.signInWithPassword({email,password});if(res.error)throw res.error;session=res.data.session;refreshNav();enterHome();}
      else if(mode==='signup'){const username=String(data.get('username')||'').trim();if(username.length<2||username.length>50)throw Error('Informe um nome de usuário entre 2 e 50 caracteres.');res=await client.auth.signUp({email,password,options:{data:{username}}});if(res.error)throw res.error;session=res.data.session;f.reset();if(session){refreshNav();enterHome();}else{authMode='login';renderGate();msg('Conta criada. Entre com seu e-mail e senha.');}}
      else if(mode==='password'){if(password!==String(data.get('confirm')))throw Error('As senhas não coincidem.');res=await client.auth.updateUser({password});if(res.error)throw res.error;f.reset();msg('Senha alterada.');}
      else if(mode==='admin-reset'){await adminRequest({action:'reset',userId:f.dataset.user,password});f.reset();msg('Senha redefinida com sucesso.',output);}
    }catch(err){msg(fail(err),output);}finally{submit.disabled=false;}
  }
  document.addEventListener('submit',handleForm);
  document.addEventListener('click',async e=>{
    const filter=e.target.closest('[data-cf-list-filter]');if(filter){const val=filter.dataset.cfListFilter;if(['all','movie','tv'].includes(val)){listFilter=val;await renderWatchlist();}return;}
    const authSwitch=e.target.closest('[data-cf-auth-mode]');if(authSwitch){authMode=authSwitch.dataset.cfAuthMode;renderGate();return;}
    if(e.target.closest('[data-cf-reload]')){location.reload();return;}
    const el=e.target.closest('[data-cf-list],[data-cf-watched],[data-cf-logout],[data-cf-tab],[data-cf-home-tab],[data-cf-remove-list],[data-cf-change-status],[data-cf-remove-history],[data-cf-admin-page]');if(!el)return;
    if(el.dataset.cfHomeTab){view=el.dataset.cfHomeTab;return;}
    if(el.disabled)return;el.disabled=true;
    try{
      if(el.hasAttribute('data-cf-list'))await toggleList();
      else if(el.hasAttribute('data-cf-watched')){await ready;if(!own()){location.hash='#/account';return;}await record(el.dataset.status==='watched'?'watching':'watched',true);}
      else if(el.hasAttribute('data-cf-logout')){if(progress){pauseProgress(progress);await persistProgress(progress);}await requireClient();const {error}=await client.auth.signOut();if(error)throw error;session=null;refreshNav();authMode='login';if(location.hash==='#/')route();else location.hash='#/';}
      else if(el.dataset.cfTab){view=el.dataset.cfTab;await renderLibrary();}
      else if(el.dataset.cfAdminPage){adminPage=Math.max(1,adminPage+Number(el.dataset.cfAdminPage));await renderAdmin();}
      else {await requireUser();const raw=el.dataset.cfRemoveList||el.dataset.cfChangeStatus||el.dataset.cfRemoveHistory;const [type,id,season,ep]=raw.split(':');let q=el.dataset.cfRemoveList?client.from('watchlist').delete():el.dataset.cfRemoveHistory?client.from('watch_history').delete():client.from('watch_history').update({status:el.dataset.status,updated_at:new Date().toISOString()});q=q.eq('user_id',own()).eq('media_type',type).eq('tmdb_id',Number(id));if(!el.dataset.cfRemoveList)q=q.eq('season_number',Number(season)).eq('episode_number',Number(ep));const{error}=await q;if(error)throw error;if(currentRoute().parts[0]==='watchlist')await renderWatchlist();else if(currentRoute().parts[0]==='library')await renderLibrary();else await mountHome(state.requestId);}
    }catch(error){msg(fail(error));}finally{el.disabled=false;}
  });
  return {ready,isSignedIn:()=>!!session,renderGate,renderAccount,renderWatchlist,renderLibrary,renderAdmin,mountHome,detailButtons,setDetail,clearDetail,record,restartProgress};
}
const cfAccount = createChefeflixAccount("https://zchpdmrlgmmfyocwvdmm.supabase.co", "sb_publishable_7XSuQhyZ5QS5OwzkNO9Ldw_3oz2OxgT");
window.addEventListener('hashchange', route);
route();
