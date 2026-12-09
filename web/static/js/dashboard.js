
// ═══════════════════════════════════════════════════════════

// 轨道之眼 OrbitEye — 仪表盘核心逻辑

// Extracted from dashboard.html

// ═══════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════
// CORE — 参考 DeepSpace-Survival-Simulator 的可靠模式
// ═══════════════════════════════════════════════════════════
const API_URL = (location.protocol==='file:')?'http://127.0.0.1:5500/api/space':'/api/space';
// 转义所有外部 API 数据后再拼进 innerHTML，避免存储型 XSS
function escapeHTML(v) {
  if (v === null || v === undefined) return '';
  const div = document.createElement('div');
  div.textContent = String(v);
  return div.innerHTML;
}
// 外链只允许 http/https，拦截 javascript:/data: 等危险协议
function safeUrl(u) {
  try {
    const url = new URL(String(u), location.href);
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '#';
  } catch (e) { return '#'; }
}
function showError(id, msg) {
const le = document.getElementById(id+'-loading');  if (le) { le.classList.remove('shimmer'); le.innerHTML = '<span class="r">X '+msg+'</span>'; }  
const ce = document.getElementById(id+'-content');  if (ce) ce.classList.add('hidden');}
function showContent(id) {  
const le = document.getElementById(id+'-loading');  if (le) le.classList.add('hidden');
const ce = document.getElementById(id+'-content');  if (ce) ce.classList.remove('hidden');}

// ── 数据来源统一标注 ─────────────────────────────
// 后端每个端点都返回 _source：live / demo / local / open-meteo / celestrak / NASA DONKI …
// 统一映射成四档：实时(live) · 归档(archive) · 演示(demo) · 推算(local)，写进面板标题栏的 src-tag
const SRC_KIND = {
  'live':'live', 'open-meteo':'live', 'celestrak':'live', 'NASA DONKI':'live', 'Solar-System-OpenData-API':'live',
  'archive':'archive',
  'demo':'demo', 'local_simulated_fallback':'demo',
  'local':'local', 'local-cache':'local', 'static':'local', 'celestrak-cache':'local'
};
const SRC_TXT = { live:'实时', archive:'归档', demo:'演示', local:'推算' };
function markSource(panelId, source){
  const panel = document.getElementById(panelId); if(!panel) return;
  const tag = panel.querySelector('.src-tag'); if(!tag) return;
  const kind = SRC_KIND[source] || 'local';
  // 保留数据源名称文本，仅移除旧的标注再写入（避免重复刷新叠加）
  tag.querySelectorAll('.origin').forEach(n=>n.remove());
  const dot = document.createElement('i');
  dot.className = 'origin origin--'+kind;
  dot.textContent = SRC_TXT[kind];
  dot.title = '数据来源：'+(source||'未知');
  tag.appendChild(dot);
}
// 合并型面板：取所有子来源里「最弱」的一档标注（demo > local > archive > live）
function markSourceWorst(panelId, sources){
  const order = { live:0, archive:1, local:2, demo:3 };
  let worst = 'live';
  sources.forEach(s=>{ const k = SRC_KIND[s]||'local'; if((order[k]??2) > (order[worst]??0)) worst = k; });
  markSource(panelId, SRC_KIND[worst] || 'local');
}

// demo 徽章按来源集合聚合；任一数据源恢复实时后自动撤销，避免单向常亮
const demoFlags = new Map();
function markDemo(key, isDemo){
  demoFlags.set(key, !!isDemo);
  const badge = document.getElementById('demo-badge');
  if(badge) badge.style.display = [...demoFlags.values()].some(Boolean) ? 'block' : 'none';
}

// ── 微动效：数值滚动入场（仅首次；后续刷新直接赋值，避免抖动）──
function countUp(el, target, suffix, decimals){
  if(!el) return;
  const num = parseFloat(target);
  const suf = suffix||'';
  const dec = decimals||0;
  const rm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if(!isFinite(num) || rm || typeof window.anime!=='function'){ el.textContent = target+suf; return; }
  if(el._cntDone){ el.textContent = target+suf; return; }
  el._cntDone = true;
  const state = { v: 0 };
  window.anime({ targets: state, v: num, duration: 1100, easing:'easeOutCubic',
    update: ()=>{ el.textContent = state.v.toFixed(dec)+suf; },
    complete: ()=>{ el.textContent = num.toFixed(dec)+suf; } });
}
// ── 数据可视化：月面照度 6 周曲线（真实星历 forecast 数据）──
function renderIllumChart(host, items){
  if(!host || !Array.isArray(items) || !items.length) return;
  const vals = items.map(e=>Math.max(0,Math.min(100,Number(e.illumination)||0)));
  const W=300,H=42,PAD=3;
  const x=i=> PAD + i*(W-2*PAD)/(Math.max(1,vals.length-1));
  const y=v=> H-PAD - (v/100)*(H-2*PAD);
  let line='M'+x(0).toFixed(1)+' '+y(vals[0]).toFixed(1);
  vals.forEach((v,i)=>{ if(i===0)return; line+=' L'+x(i).toFixed(1)+' '+y(v).toFixed(1); });
  const area=line+' L'+x(vals.length-1).toFixed(1)+' '+H+' L'+x(0).toFixed(1)+' '+H+' Z';
  const dots=vals.map((v,i)=>'<circle class="ic-dot" cx="'+x(i).toFixed(1)+'" cy="'+y(v).toFixed(1)+'" r="1.8"/>').join('');
  host.insertAdjacentHTML('beforeend',
    '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-hidden="true">'+
    '<defs><linearGradient id="icGrad" x1="0" y1="0" x2="0" y2="1">'+
    '<stop offset="0%" stop-color="#6cb6e8" stop-opacity=".45"/><stop offset="100%" stop-color="#6cb6e8" stop-opacity="0"/>'+
    '</linearGradient></defs>'+
    '<line class="ic-grid" x1="0" y1="'+(H/2)+'" x2="'+W+'" y2="'+(H/2)+'"/>'+
    '<path class="ic-area" d="'+area+'"/>'+
    '<path class="ic-line ic-draw" d="'+line+'"/>'+dots+'</svg>');
}

// ── Navigation ──────────────────────────────────
let curPg = 0;
const tabs = document.querySelectorAll('.nav-t');
const pgs = document.querySelectorAll('.pg');
const ind = document.getElementById('nav-ind');
function moveNavInd(n){
  if(!ind || !tabs[n]) return;
  const t = tabs[n];
  ind.style.transform = 'translateY(' + (t.offsetTop + (t.offsetHeight - ind.offsetHeight) / 2) + 'px)';
  ind.style.background = 'var(--primary)';
  ind.style.boxShadow = '0 0 14px rgba(108,182,232,.35)';
}
function goPg(n){
  if (n === curPg || !pgs[n]) return;
  const prevPg = curPg;
  pgs[curPg].classList.remove('on');  pgs[n].classList.add('on');
  tabs.forEach(t => t.classList.remove('on'));  tabs[n].classList.add('on');
  moveNavInd(n);
  curPg = n;
  if (prevPg === 2 && window.TacticalGlobe) window.TacticalGlobe.pause();
  if (n === 0 && window._resumeGlobe) setTimeout(()=>window._resumeGlobe(), 120);
  if (n === 2 && window.TacticalGlobe) setTimeout(()=>window.TacticalGlobe.resume(), 60);
}
function openGlobeTool(tool){
  goPg(2);
  setTimeout(()=>{
    if(!window.TacticalGlobe) return;
    if(tool === 'measure') window.TacticalGlobe.openMeasure();
    else if(tool === 'calc') window.TacticalGlobe.openCalculator();
  }, 180);
}
window.openGlobeTool = openGlobeTool;
tabs.forEach(t => t.addEventListener('click', () => goPg(+t.dataset.pg)));
moveNavInd(0);
window.addEventListener('resize', () => moveNavInd(curPg));
document.addEventListener('keydown', e => {
  // 输入控件聚焦时不劫持按键（否则在下拉框选城市/行星按 1/2/3 会误切页）
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.key === '1') goPg(0);
    if (e.key === '2') goPg(1);
    if (e.key === '3') goPg(2);
  }
  // Ctrl/Cmd+R 交还浏览器原生刷新，不再劫持成数据刷新（用户预期是刷新整页）
});

// ── Workspace 分区切换：次要数据按主题收纳 ───────────────
(function initWorkspace(){
  const bar = document.querySelector('.ws-tabs');
  if (!bar) return;
  const tabs = Array.from(bar.querySelectorAll('.ws-tab'));
  const panes = Array.from(document.querySelectorAll('.ws-pane'));
  const ind = bar.querySelector('.ws-ind');
  function moveInd(tab){
    if (!ind) return;
    ind.style.width = tab.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + tab.offsetLeft + 'px)';
  }
  function activate(key, tab){
    tabs.forEach(t => { const on = t === tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    panes.forEach(p => p.classList.toggle('on', p.dataset.ws === key));
    moveInd(tab);
    // 分区切换后重算内部 3D / 图表尺寸（globe 常驻焦点区，此处主要是保险）
    if (window._resumeGlobe) setTimeout(() => window._resumeGlobe(), 60);
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => activate(t.dataset.ws, t));
    t.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      activate(next.dataset.ws, next);
      next.focus();
    });
  });
  // 初始定位指示条：等字体与布局就绪后再量，避免宽度抖动
  function place(){ const on = tabs.find(t => t.classList.contains('on')) || tabs[0]; if (on) moveInd(on); }
  if (document.readyState === 'complete') place(); else window.addEventListener('load', place);
  window.addEventListener('resize', () => { const on = tabs.find(t => t.classList.contains('on')); if (on) moveInd(on); });
})();

// ── Data fetching (copy reference pattern exactly) ──
async function fetchISS() {  try {    
const res = await fetch(API_URL+'/iss');
const d = await res.json();
document.getElementById('iss-lat').innerText = parseFloat(d.iss_position.latitude).toFixed(4);
document.getElementById('iss-lon').innerText = parseFloat(d.iss_position.longitude).toFixed(4);
document.getElementById('iss-time').innerText = new Date(d.timestamp*1000).toLocaleTimeString('zh-TW',{hour12:false});    if (d.macao_link) {      document.getElementById('mo-dist').innerText = d.macao_link.distance_km+' km';
document.getElementById('mo-link').innerText = d.macao_link.status==='IN_RANGE'?'ISS 在澳门附近':'ISS 距澳门较远';
const mp = document.getElementById('mo-panel');      if (d.macao_link.alarm) {        mp.style.borderColor = 'rgba(248,113,113,.4)';        mp.style.background = 'rgba(248,113,113,.04)';
document.getElementById('mo-link').style.cssText = 'color:#f87171;font-weight:bold';      } else {        mp.style.borderColor = 'rgba(56,189,248,.2)';        mp.style.background = 'rgba(56,189,248,.015)';
document.getElementById('mo-link').style.cssText = 'color:#7dd3fc;font-weight:normal';      }    }    if (d.pass_predictions?.length) {      
const n = d.pass_predictions[0];
document.getElementById('iss-pass').innerHTML = 'NEXT PASS: <span class="w">'+escapeHTML(n.start_in_minutes)+' min</span> ('+escapeHTML(n.duration_minutes)+' min)';
document.getElementById('iss-pass').classList.remove('hidden');    }    markDemo('iss', SRC_KIND[d._source]==='demo');    markSource('iss-panel', d._source);
markSource('globe-cell', d._source);
const issLat=parseFloat(d.iss_position.latitude), issLon=parseFloat(d.iss_position.longitude);
window._lastISS={lat:issLat,lon:issLon};
updGlobe(issLat,issLon,d.macao_link?.distance_km||0);
focusGlobeOnPoints(); // 若定位先于 ISS 到达，数据到位后补一次转向
showContent('iss');  } catch(e) {    
const ce = document.getElementById('iss-content');    if (ce && ce.classList.contains('hidden')) showError('iss','TELEMETRY LOST');  }}
async function fetchSpaceBody() {  try {    
const le = document.getElementById('space-loading');    le.innerHTML = 'TUNING…'; le.classList.add('shimmer'); le.classList.remove('hidden');
document.getElementById('space-content').classList.add('hidden');
const bt = document.getElementById('planet-select').value;
const res = await fetch(API_URL+'/space-body?type='+bt);
const d = await res.json();    if (d.imageUrl) {      document.getElementById('space-img').src = d.imageUrl;
document.getElementById('space-date').innerText = d.date||'--';
document.getElementById('space-cap').innerText = d.caption||'--';      markSource('space-panel', d._source);      showContent('space');    } else { showError('space','NO TEXTURE'); }  } catch(e) { showError('space','LINK EXPIRED'); }}
async function fetchWeather() {  try {    
const le = document.getElementById('weather-loading');    le.innerHTML = 'SYNCING…'; le.classList.add('shimmer'); le.classList.remove('hidden');
document.getElementById('weather-content').classList.add('hidden');
const ct = document.getElementById('city-select').value;
const res = await fetch(API_URL+'/weather?city='+encodeURIComponent(ct));
const d = await res.json();
document.getElementById('w-status').innerText = d.weather||'--';
countUp(document.getElementById('w-temp'), d.temp!==undefined?d.temp:'--', '', 0);
document.getElementById('w-aqi').innerText = d.aqi||'--';
document.getElementById('w-aqiname').innerText = '['+(d.aqi_name||'N/A')+']';
document.getElementById('w-wind').innerText = d.wind_dir?d.wind_dir+' '+d.wind_power+'级':'--';
document.getElementById('w-humid').innerText = d.humidity||'--';
const windBar = document.getElementById('w-wind-bar'); if (windBar) windBar.style.width = Math.min(100,Math.max(8,((parseInt(d.wind_power)||0)/12*100)))+'%';    markDemo('weather', SRC_KIND[d._source]==='demo');    markSource('weather-panel', d._source);    showContent('weather');  } catch(e) { showError('weather','OFFLINE'); }}

// ── 各 API 拉取 ───────────────────────────────────────
async function fetchAPOD() {  try {    
const res = await fetch(API_URL+'/apod');
const d = await res.json();
document.getElementById('apod-title').innerText = d.title||'--';
document.getElementById('apod-expl').innerText = d.explanation||'--';
const img = document.getElementById('apod-img');    img.src = d.imageUrl||'';    markSource('apod-panel', d._source);    showContent('apod');  } catch(e) { showError('apod','APOD LOST'); }}
// [合并] 太空威胁: 太阳风暴 + 近地小行星
async function fetchThreats() {
  const le = document.getElementById("threat-loading");
  le.classList.remove("hidden"); le.classList.add("shimmer");
  document.getElementById("threat-content").classList.add("hidden");
  let ok = false; const threatSources = [];
  try {
    const r = await fetch(API_URL+"/solar-storm");
    const d = await r.json();
    document.getElementById("st-note-short").innerText = (d.note||"--").substring(0,80);
    document.getElementById("st-ins").innerText = d.instruments||"--";
    if (d.storm_active) { triggerStormAlert(true); } else { triggerStormAlert(false); }
    if (d._source) threatSources.push(d._source);
    ok = true;
  } catch(e) {}
  try {
    const r = await fetch(API_URL+"/neo");
    const d = await r.json();
    if (d._source) threatSources.push(d._source);
    const list = document.getElementById("neo-list"); list.innerHTML = "";
    const haz = (d.objects||[]).filter(o=>o.hazardous).length;
    const alert = document.getElementById("neo-alert");
    if (haz) { alert.innerHTML = "⚠ "+haz+"颗危险小行星"; alert.style.color="var(--danger)"; }
    else { alert.textContent = (d.count||0)+"颗近地天体, 全部安全"; alert.style.color="var(--dim)"; }
    (d.objects||[]).slice(0,6).forEach(o=>{
      list.innerHTML+="<div class=\"flex justify-between items-center bg-black/30 p-1.5 border border-[var(--border)] rounded text-[10px]\"><span class=\"text-white\">"+escapeHTML(o.name)+"</span><span class=\"text-gray-500\">"+escapeHTML(o.diameter_km)+"km</span><span class=\""+(o.hazardous?"text-red-400":"text-gray-400")+"\">"+escapeHTML(o.miss_distance_lunar)+"LD</span><span class=\"text-gray-600 text-[8px]\">"+escapeHTML(o.approach_date)+"</span></div>";
    });
    ok = true;
  } catch(e) {}
  if (ok) { if (threatSources.length) markSourceWorst('threat-panel', threatSources); showContent("threat"); } else showError("threat","OFFLINE");
}
async function fetchMarsWeather() {  try {
	const res = await fetch(API_URL+'/mars-weather');
	const d = await res.json();
	const list = document.getElementById('mars-sol-list');    list.innerHTML = '<div class="text-[10px] text-gray-500 mb-1">'+escapeHTML(d.station)+'</div>';    (d.sols||[]).forEach(s=>{      const windStr = (s.wind_mps != null) ? escapeHTML(s.wind_mps)+'m/s' : (escapeHTML(s.atmo_opacity)||'--');      list.innerHTML+=`<div class="flex justify-between bg-black/30 p-1.5 border border-[var(--border)] rounded">        <span class="text-red-400">Sol ${escapeHTML(s.sol)}</span><span class="text-white">${s.max_temp_c!=null?escapeHTML(s.max_temp_c)+'°C':'--'}</span><span class="text-blue-400">${s.min_temp_c!=null?escapeHTML(s.min_temp_c)+'°C':'--'}</span>        <span class="text-gray-500">${windStr}</span><span class="text-gray-600 text-[8px]">${escapeHTML(s.season)||'--'}</span></div>`;    });    markSource('mars-weather-panel', d._source);    showContent('mars-weather');  } catch(e) { showError('mars-weather','MARS LOST'); }}
async function fetchNews() {  try {    
const res = await fetch(API_URL+'/news');
const d = await res.json();
const list = document.getElementById('news-list');    list.innerHTML = '';    (d.articles||[]).slice(0,6).forEach(a=>{      list.innerHTML+=`<a href="${safeUrl(a.url)}" target="_blank" rel="noopener noreferrer" class="block bg-black/30 p-2 border border-[var(--border)] rounded hover:bg-black/50 transition">        <div class="text-[11px] text-white leading-tight">${escapeHTML(a.title)}</div>        <div class="flex justify-between mt-1 text-[8px]"><span class="text-sky-400">${escapeHTML(a.source)}</span><span class="text-gray-500">${escapeHTML(a.published)}</span></div></a>`;    });    markSource('news-panel', d._source);    showContent('news');  } catch(e) { showError('news','NEWS LOST'); }}
// [合并] 航天发射: SpaceX最新 + 即将发射
async function fetchLaunches() {
  const le = document.getElementById("launch-loading");
  le.classList.remove("hidden"); le.classList.add("shimmer");
  document.getElementById("launch-content").classList.add("hidden");
  let ok = false; const launchSources = [];
  try {
    const r = await fetch(API_URL+"/spacex");
    const d = await r.json();
    document.getElementById("sx-name").innerText = d.name||"--";
    document.getElementById("sx-date").innerText = d.date||"--";
    document.getElementById("sx-details").innerText = d.details||"--";
    markDemo('spacex', d._source==="demo");
    if (d._source) launchSources.push(d._source);
    ok = true;
  } catch(e) {}
  try {
    const r = await fetch(API_URL+"/launches");
    const d = await r.json();
    if (d._source) launchSources.push(d._source);
    const list = document.getElementById("launch-list"); list.innerHTML = "";
    (d.launches||[]).slice(0,6).forEach(l=>{
      list.innerHTML+="<div class=\"bg-black/30 p-1.5 border border-[var(--border)] rounded text-[10px]\"><div class=\"text-white font-bold\">"+escapeHTML(l.name)+"</div><div class=\"flex justify-between mt-0.5\"><span class=\"text-green-400\">"+escapeHTML(l.rocket)+"</span><span class=\"text-gray-500\">"+escapeHTML(l.window_start)+"</span></div></div>";
    });
    ok = true;
  } catch(e) {}
  if (ok) { if (launchSources.length) markSourceWorst('launch-panel', launchSources); showContent("launch"); } else showError("launch","OFFLINE");
}
async function fetchExoplanets() {  try {    
const res = await fetch(API_URL+'/exoplanets');
const d = await res.json();
const list = document.getElementById('exo-list');    list.innerHTML = '';    (d.planets||[]).slice(0,8).forEach(p=>{      
	list.innerHTML+=`<div class="flex justify-between items-center bg-black/30 p-1.5 border border-[var(--border)] rounded text-[10px]"><span class="text-white">${escapeHTML(p.name||'--')}</span><span class="text-gray-500">${escapeHTML(p.distance_ly||'--')} ly</span><span class="text-indigo-400">${escapeHTML(p.mass_earth||'--')} M⊕</span><span class="text-amber-400">${escapeHTML(p.radius_earth||'--')} R⊕</span><span class="text-gray-600 text-[8px]">${escapeHTML(p.orbit_days||'--')} d</span></div>`;    });    markSource('exo-panel', d._source);    showContent('exo');  } catch(e) { showError('exo','EXO LOST'); }}
async function fetchISSPassDetail() { try {
    const res = await fetch(API_URL+'/iss-pass-detail');
    const d = await res.json();
    document.getElementById('iss-pass-dist').innerText = (d.current_distance_km != null ? d.current_distance_km + ' km' : '--');
    const list = document.getElementById('iss-pass-list'); list.innerHTML = '';
    (d.next_passes||[]).forEach(p => {
      list.innerHTML+=`<div class="flex justify-between items-center bg-black/30 p-1 border border-[var(--border)] rounded text-[9px]"><span class="text-sky-400">${escapeHTML(p.start_time_hkt||'')}</span><span class="text-white">${escapeHTML(p.duration_minutes)}min</span><span class="text-gray-500">${escapeHTML(p.min_distance_km)}km</span></div>`;
    });
    document.getElementById('iss-pass-detail').classList.remove('hidden');
  } catch(e) { /* 静默降级 */ } }
// [合并] 天文观测: 观星预报 + 月相月历
async function fetchObserving() {
  const le = document.getElementById("obs-loading");
  le.classList.remove("hidden"); le.classList.add("shimmer");
  document.getElementById("obs-content").classList.add("hidden");
  let ok = false; const obsSources = [];
  try {
    const r = await fetch(API_URL+"/observing");
    const d = await r.json();
    if (d._source) obsSources.push(d._source);
    countUp(document.getElementById("obs-score"), d.observing_score, ' / 100', 0);
    const gb = document.getElementById("obs-grade-badge");
    gb.textContent = d.grade||"--";
    if ((d.grade||"").startsWith("A")) { gb.style.color="var(--good)"; gb.style.borderColor="rgba(52,211,153,.4)"; }
    else if ((d.grade||"").startsWith("B")) { gb.style.color="#fbbf24"; gb.style.borderColor="rgba(251,191,36,.4)"; }
    else { gb.style.color="var(--warn)"; gb.style.borderColor="rgba(248,113,113,.4)"; }
    document.getElementById("obs-moon-phase").innerText = d.moon_phase||"--";
    document.getElementById("obs-moon-illum").innerText = d.moon_illumination||"--";
    document.getElementById("obs-planets").innerText = (d.visible_planets||[]).join(" · ");
    document.getElementById("obs-tip").innerText = d.tip||"";
    ok = true;
  } catch(e) {}
  try {
    const r = await fetch(API_URL+"/moon-calendar");
    const d = await r.json();
    if (d._source) obsSources.push(d._source);
    const list = document.getElementById("mooncal-forecast"); list.innerHTML = "";
    const chartHost = document.getElementById('illum-chart');
    if(chartHost) chartHost.querySelectorAll('svg').forEach(s=>s.remove());
    (d.forecast||[]).forEach(e => {
      list.innerHTML+="<div><span class=\"text-white\">"+escapeHTML((e.date||'').slice(5))+"</span><br><span class=\"text-gray-400 text-[8px]\">"+escapeHTML(e.phase)+"</span><br><span class=\"text-gray-500 text-[8px]\">"+escapeHTML(e.illumination)+"%</span></div>";
    });
    renderIllumChart(chartHost, d.forecast||[]);
    ok = true;
  } catch(e) {}
  if (ok) { if (obsSources.length) markSourceWorst('obs-panel', obsSources); showContent("obs"); } else showError("obs","OFFLINE");
}
async function fetchHealth() { try {
    const res = await fetch(API_URL+'/health');
    const d = await res.json();
    const led = document.getElementById('health-led');
    const txt = document.getElementById('health-text');
    if (d.status==='ONLINE') {
      led.style.background='#34d399'; led.style.boxShadow='0 0 6px #34d399';
      txt.textContent = '全部在线';
      txt.style.color = 'var(--good)';
    } else {
      led.style.background='#f87171';
      txt.textContent = d.status||'异常';
    }
  } catch(e) {
    const led = document.getElementById('health-led');
    if (led) { led.style.background='#f87171'; led.style.boxShadow='none'; }
    const txt = document.getElementById('health-text');
    if (txt) { txt.textContent = '离线'; txt.style.color = 'var(--warn)'; }
  } }
function refreshAll() { fetchISS(); fetchLaunches(); fetchSpaceBody(); fetchWeather(); fetchThreats(); fetchAPOD(); fetchMarsWeather(); fetchNews(); fetchExoplanets(); fetchObserving(); fetchHealth(); fetchISSPassDetail(); fetchSatSummary(); }
async function fetchSatSummary() {
  try {
    const el = document.getElementById('cmd-sat-cnt');
    if (!el) return;
    const r = await fetch(API_URL + '/satellites');
    const d = await r.json();
    if (d && d.total) el.textContent = d.total;
  } catch(e) {}
}

// ── 观测点定位：浏览器精确定位 → IP 兜底 → 澳门默认 ──
// OBS 是红点（用户所在地点）的唯一真相；绿点 ISS 走 real API，二者独立。
let OBS = {lat:22.1989, lon:113.5491, source:'default', label:'澳门（默认）'};
window._lastISS = null;
// 球面大圆距离（Haversine），用于「距观测点」真实公里数
function haversineKm(lat1,lon1,lat2,lon2){
  const R=6371, rad=Math.PI/180;
  const dLat=(lat2-lat1)*rad, dLon=(lon2-lon1)*rad;
  const a=Math.sin(dLat/2)**2 + Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(a)));
}
// 球面大圆插值（slerp）：让连线贴合地球，两端精确落在标记点上
function greatCirclePoints(a,b,r,segments){
  const dot=THREE.MathUtils.clamp(a.dot(b),-1,1), omega=Math.acos(dot), pts=[];
  if(omega<1e-4) return [a.clone().multiplyScalar(r), b.clone().multiplyScalar(r)];
  const so=Math.sin(omega);
  for(let i=0;i<=segments;i++){ const t=i/segments;
    pts.push(a.clone().multiplyScalar(Math.sin((1-t)*omega)/so)
      .add(b.clone().multiplyScalar(Math.sin(t*omega)/so)).normalize().multiplyScalar(r)); }
  return pts;
}
function applyObserver(){
  window._orbitEyeObserver = OBS;
  if(GR && GR.mg) GR.mg.position.copy(llv(OBS.lat,OBS.lon,1.44));
  const el=document.getElementById('obs-src'); if(el) el.textContent=OBS.label;
  if(window._lastISS) updGlobe(window._lastISS.lat,window._lastISS.lon);
  focusGlobeOnPoints();
}
// 首次定位成功后，把相机平滑转向「观测点与 ISS 的中点」，让红绿点都进入视野
let _globeFocused=false;
function focusGlobeOnPoints(){
  if(_globeFocused || !GR || !window._lastISS) return;
  if(OBS.source==='default') return; // 用默认澳门点时不抢用户手动视角
  _globeFocused=true;
  const {cam,ctrl}=GR;
  // 对准观测点本身：红点始终落在地球正中，绿点若在背面则透视显示在轮廓边缘（诚实反映真实方位）
  const a=llv(OBS.lat,OBS.lon,1).normalize();
  const mid=a.multiplyScalar(3.8);
  const from=cam.position.clone(), t0=performance.now(), dur=900;
  (function step(now){
    const k=Math.min(1,(now-t0)/dur), e=1-Math.pow(1-k,3);
    cam.position.copy(from.clone().lerp(mid,e)); ctrl.update();
    if(k<1) requestAnimationFrame(step);
  })(t0);
}
function initObserver(){
  if(navigator.geolocation){
    navigator.geolocation.getCurrentPosition(
      pos=>{ OBS={lat:pos.coords.latitude,lon:pos.coords.longitude,source:'gps',label:'设备定位'}; applyObserver(); },
      ()=>fetchIPLocation(),
      {enableHighAccuracy:false,timeout:8000,maximumAge:600000}
    );
  } else fetchIPLocation();
}
async function fetchIPLocation(){
  try{
    // 走同源后端（带缓存 + UA），避免直连免费 IP API 触发 429 / 跨域报错
    const r=await fetch(API_URL+'/geoip',{signal:AbortSignal.timeout(6000)});
    const d=await r.json();
    if(isFinite(d.latitude) && isFinite(d.longitude)){
      OBS={lat:d.latitude,lon:d.longitude,source:(d._source==='live'?'ip':'default'),label:(d.city||'IP 定位')};
      applyObserver(); return;
    }
  }catch(e){}
  applyObserver(); // 最终兜底：澳门默认
}

// ── 3D Globe ─────────────────────────────────────
let GR = null;
function llv(lat,lon,r) {  
const phi=(90-lat)*Math.PI/180, theta=(lon+180)*Math.PI/180, sp=Math.sin(phi);  return new THREE.Vector3(-r*sp*Math.cos(theta), r*Math.cos(phi), r*sp*Math.sin(theta));}
function initGlobe() {  
const ct = document.getElementById('globe-ct'), W=ct.clientWidth, H=ct.clientHeight;
const sc = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(45,W/H,.1,1000); cam.position.set(0,0,3.8);
const rn = new THREE.WebGLRenderer({antialias:true,alpha:true}); rn.setSize(W,H); rn.setPixelRatio(Math.min(devicePixelRatio,2));  ct.appendChild(rn.domElement);
const ctrl = new THREE.OrbitControls(cam,rn.domElement); ctrl.enableDamping=true; ctrl.autoRotate=false; ctrl.enablePan=false; ctrl.minDistance=2.5; ctrl.maxDistance=6; ctrl.target.set(0,0,0);
const sg = new THREE.SphereGeometry(8,64,64);
const sm = new THREE.ShaderMaterial({vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'precision highp float;varying vec3 p;float r(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,45.5432)))*43758.5453);}void main(){float b=smoothstep(.997,1.,r(floor(p*200.)));gl_FragColor=vec4(vec3(.5,.8,1.)*b,b);}',side:THREE.BackSide,transparent:true});  sc.add(new THREE.Mesh(sg,sm));
const eg = new THREE.SphereGeometry(1.4,64,64), em = new THREE.MeshPhongMaterial({color:0x113355,shininess:18,specular:0x3a5a7a});
const earth = new THREE.Mesh(eg,em); sc.add(earth);
// 接入本地已有的三张 NASA 真实纹理：颜色 + 法线(地貌凹凸) + 高光(海洋反光)。
// 之前只用了颜色贴图，法线/高光/云层都闲置 → 地球看着像平的塑料球。
const _tl = new THREE.TextureLoader();
_tl.load('/static/textures/earth_atmos_2048.jpg', tex => {em.map=tex;em.color.set(0xffffff);em.needsUpdate=true;}, undefined, ()=>{});
_tl.load('/static/textures/earth_normal_2048.jpg', tex => {em.normalMap=tex;em.normalScale=new THREE.Vector2(0.85,0.85);em.needsUpdate=true;}, undefined, ()=>{});
_tl.load('/static/textures/earth_specular_2048.jpg', tex => {em.specularMap=tex;em.needsUpdate=true;}, undefined, ()=>{});
const gg = new THREE.SphereGeometry(1.43,64,64);
const gm = new THREE.ShaderMaterial({vertexShader:'varying vec3 n;varying vec3 p;void main(){n=normalize(normalMatrix*normal);p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'precision highp float;varying vec3 n;varying vec3 p;void main(){float i=pow(.65-dot(n,vec3(0,0,1)),3.);gl_FragColor=vec4(0,.6,1.,1.)*i*.4;}',side:THREE.FrontSide,transparent:true,blending:THREE.AdditiveBlending});  sc.add(new THREE.Mesh(gg,gm));  sc.add(new THREE.AmbientLight(0x334466,1.2));
const sl = new THREE.DirectionalLight(0xffffff,2.2); sl.position.set(5,1,3); sc.add(sl);
// 云层独立成球，缓慢自转（比地表略快）。半径 1.412 夹在地表 1.4 与大气 1.43 之间。
const cloudMat=new THREE.MeshPhongMaterial({transparent:true,opacity:0.40,depthWrite:false});
const cloudMesh=new THREE.Mesh(new THREE.SphereGeometry(1.412,64,64),cloudMat);
cloudMesh.renderOrder=1;  // 在标记点(renderOrder=4)之下绘制，背面透视的红/绿点不被云层压暗
sc.add(cloudMesh);
_tl.load('/static/textures/earth_clouds_1024.png', tex => {cloudMat.map=tex;cloudMat.needsUpdate=true;}, undefined, ()=>{});
// 标记点关闭深度测试：背面的红/绿点也能透视看到，始终「方便查看」
const mg = new THREE.Group(); mg.position.copy(llv(OBS.lat,OBS.lon,1.44));
const mgDot=new THREE.Mesh(new THREE.SphereGeometry(.032,16,16),new THREE.MeshBasicMaterial({color:0xf87171,depthTest:false,transparent:true})); mgDot.renderOrder=4; mg.add(mgDot); sc.add(mg);
const ig = new THREE.Group();
const igDot=new THREE.Mesh(new THREE.SphereGeometry(.026,12,12),new THREE.MeshBasicMaterial({color:0x34d399,depthTest:false,transparent:true})); igDot.renderOrder=4; ig.add(igDot); sc.add(ig);
// 连线：贴球面的实体实线管（非 1px 细线），开启深度测试 → 背面弧段被地球自然遮挡，只留沿地球轮廓的实线圆弧
const al = new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({color:0x8fd4ff})); sc.add(al);
(function anim(){
  if(document.hidden || curPg!==0){ setTimeout(anim, 120); return; }
  requestAnimationFrame(anim); ctrl.update();
  // 云层缓慢自转：reduced-motion 下静止（无障碍）
  if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches) cloudMesh.rotation.y += 0.00022;
  rn.render(sc,cam);
})();
window._resumeGlobe = () => { if(!GR) return; const ct=document.getElementById('globe-ct'); const w=ct.clientWidth, h=ct.clientHeight; if(w<10||h<10){setTimeout(()=>window._resumeGlobe(),100);return;} GR.cam.aspect=w/h; GR.cam.updateProjectionMatrix(); GR.rn.setSize(w,h); };  
window.addEventListener('resize',()=>{
const w=ct.clientWidth,h=ct.clientHeight;cam.aspect=w/h;cam.updateProjectionMatrix();rn.setSize(w,h);});  GR = {sc,earth,mg,ig,al,cam,ctrl,rn,cloudMesh};}
function updGlobe(lat,lon,dist) {  if(!GR) return;
const {ig,al,mg} = GR;
// 绿点：ISS 实时经纬度，精确贴合球面（半径 1.44）
const ip = llv(lat,lon,1.44); ig.position.copy(ip);
// 红点：用户观测点，保持与初始化一致
if(mg) mg.position.copy(llv(OBS.lat,OBS.lon,1.44));
// 连线：大圆插值贴合球面，两端精确落在红/绿点；做成实体细管实线，背面段由地球遮挡，正面呈沿轮廓的圆弧
const mp=llv(OBS.lat,OBS.lon,1).normalize(), iu=ip.clone().normalize();
const pts=greatCirclePoints(mp,iu,1.445,96);
const curve=new THREE.CatmullRomCurve3(pts);
al.geometry.dispose(); al.geometry=new THREE.TubeGeometry(curve,96,0.006,6,false);
const gp=document.getElementById('gl-pos');
gp.textContent = lat.toFixed(2)+' deg, '+lon.toFixed(2)+' deg';
// 距离：以用户观测点为基准的球面大圆距离（替代原先写死的澳门距离）
const realDist = Math.round(haversineKm(OBS.lat,OBS.lon,lat,lon));
countUp(document.getElementById('gl-dst'), isFinite(realDist)?realDist:dist, ' km', 0);
updateGlobeHUD(lon);
// 重启脉冲动画（remove→reflow→add），仅在非 reduced-motion 下生效
if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
  gp.classList.remove('tel-pulse'); void gp.offsetWidth; gp.classList.add('tel-pulse');
}}
// ── 轨道测控 HUD 环：24 刻度静态生成 + ISS 经度驱动游标 ──
function initGlobeHUD(){
  const g = document.getElementById('gh-ticks'); if(!g) return;
  let s='';
  for(let i=0;i<24;i++){
    const a=(i*15-90)*Math.PI/180, maj=(i%6===0), r1=maj?78:82, r2=88;
    const x1=(100+r1*Math.cos(a)).toFixed(2), y1=(100+r1*Math.sin(a)).toFixed(2);
    const x2=(100+r2*Math.cos(a)).toFixed(2), y2=(100+r2*Math.sin(a)).toFixed(2);
    s+='<line class="gh-tick'+(maj?' maj':'')+'" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'"/>';
  }
  g.innerHTML=s;
}
function updateGlobeHUD(lon){
  const cell=document.getElementById('globe-cell'), cur=document.getElementById('gh-cursor');
  if(!cell||!cur||!isFinite(lon)) return;
  cell.style.setProperty('--iss-lon', lon.toFixed(2)+'deg');}
initGlobeHUD();
function toast(msg,cls){
const t=document.getElementById('toast');t.textContent=msg;t.className=cls;t.classList.add('on');clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove('on'),3000);}

// ── 操作教程切换 ──
function toggleGuide(){  
const pn=document.getElementById('guide-panel'),btn=document.getElementById('guide-toggle');  if(!pn||!btn)return;
const showing=pn.classList.contains('show');  if(showing){pn.classList.remove('show');btn.classList.remove('on');btn.textContent='?';btn.setAttribute('aria-expanded','false');}  else{pn.classList.add('show');btn.classList.add('on');btn.textContent='×';btn.setAttribute('aria-expanded','true');}}
// ═══════════════════════════════════════════════════

// ═══════════════════════════════════════════════════
// STORM ALERT — dashboard 风暴警报联动
// ═══════════════════════════════════════════════════
let stormAlertAudio=null;
function triggerStormAlert(active){
  const panel = document.getElementById('threat-panel');
  if(panel) panel.classList.toggle('emergency', !!active);
  if(active){
    if(!stormAlertAudio)initStormAudio();
    if(stormAlertAudio&&stormAlertAudio.context.state==='suspended') stormAlertAudio.context.resume().catch(()=>{});
    if(stormAlertAudio)stormAlertAudio.play();
  }else{
    if(stormAlertAudio)stormAlertAudio.stop();
  }
}
function initStormAudio(){  try{    
const ctx=new(window.AudioContext||window.webkitAudioContext)();    stormAlertAudio={      context:ctx,osc:null,gain:null,playing:false,      play(){        if(this.playing)return;this.playing=true;
const now=ctx.currentTime;        
// 低频警报音 — 模拟基地应急警报        
const osc=ctx.createOscillator();osc.type='sawtooth';osc.frequency.setValueAtTime(80,now);
const gain=ctx.createGain();gain.gain.setValueAtTime(0,now);        
// 脉动警报: 0.6秒周期
for(let i=0;i<120;i++){          
const t=now+i*.6;          gain.gain.linearRampToValueAtTime(.12,t+.05);          gain.gain.linearRampToValueAtTime(.02,t+.3);          osc.frequency.setValueAtTime(80+Math.sin(i*.7)*15,t);        }        
const filter=ctx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=200;        osc.connect(filter);filter.connect(gain);gain.connect(ctx.destination);        osc.start(now);osc.stop(now+72);        this.osc=osc;this.gain=gain;        setTimeout(()=>{this.playing=false;},72000);      },      stop(){        try{this.osc?.stop();}catch(e){}        this.playing=false;      }    };  }catch(e){stormAlertAudio=null;}}

// ── Init ────────────────────────────────────────
window.addEventListener('DOMContentLoaded',()=>{  
// ═══════════════════════════════════════════════════════  

//  启动画面 — animejs.com 风格：自描轨道 + 弹性逐字 + 鼠标互动  
// ═══════════════════════════════════════════════════════  
// ── 启动层：DIN 真实字形轮廓 + 5 层对称偏移单线，左→右鱼贯描边 ──
const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

(function initOrbitEyeStartupAnimation() {
  const stage  = document.getElementById('oe-stage');
  const overlay= document.getElementById('loading-overlay');
  const svg    = document.getElementById('orbiteye-wordmark');
  const barFill= document.getElementById('startup-bar-fill');
  const pctEl  = document.getElementById('startup-pct');
  const stateEl= document.getElementById('startup-status-text');
  const cornerPct = document.getElementById('oe-corner-pct');
  if (!stage || !overlay || !svg || !barFill || !pctEl) return;

  const STARTUP_DURATION = 3400;
  const lines = Array.from(svg.querySelectorAll('.oe-line'));
  let finished = false;

  // 等宽进度条 + 字面百分比 + 刻度游标共用同一个 0~1 进度
  function setProgress(ratio) {
    const v = Math.max(0, Math.min(1, ratio));
    barFill.style.transform = `scaleX(${v.toFixed(4)})`;
    const n = Math.round(v * 100);
    pctEl.textContent = String(n);
    if (cornerPct) cornerPct.textContent = String(n).padStart(3,'0');
    stage.style.setProperty('--oe-p', v.toFixed(4));
  }

  function completeStartup() {
    if (finished) return;
    finished = true;
    setProgress(1);
    svg.style.setProperty('--oe-glow-alpha', '0.24');
    if (stateEl) stateEl.textContent = '深空网络全部节点在线';
    finishStartup();
  }

  const statusSeq = [
    { t: 0,    msg: '正在校准字形轮廓…' },
    { t: 760,  msg: '正在建立 DSN 遥测链路…' },
    { t: 1520, msg: '正在同步星历与轨道数据…' },
    { t: 2260, msg: '正在校验观测阵列…' },
    { t: 2980, msg: '遥测数据流已就绪' }
  ];
  statusSeq.forEach(step => window.setTimeout(() => {
    if (!finished && stateEl) stateEl.textContent = step.msg;
  }, step.t));

  // 降低动态效果：直接呈现静态完成态
  if (reduceMotion) {
    lines.forEach(path => { path.style.strokeDasharray = 'none'; path.style.strokeDashoffset = '0'; });
    setProgress(1);
    svg.style.setProperty('--oe-glow-alpha', '0.24');
    window.setTimeout(completeStartup, 300);
    return;
  }

  // 每条轮廓按真实长度设 dash；延迟 = 字母序号(左→右) + 轮廓序号 + 层深
  const metrics = lines.map(path => {
    const L = Math.ceil(path.getTotalLength());
    path.style.strokeDasharray = String(L);
    path.style.strokeDashoffset = String(L);
    const g  = Number(path.dataset.g || 0);
    const ci = Number(path.dataset.c || 0);
    const ak = Math.abs(Number(path.dataset.k || 0));
    // 最后一笔约 3.0s 收束，留出约 0.4s 完整字形静止欣赏后再转场
    const delay = g * 215 + ci * 48 + (2 - ak) * 80;
    const duration = 560 + Math.min(L / 8, 440);
    return { path, L, delay, duration };
  });

  if (typeof window.anime === 'function') {
    metrics.forEach(({ path, L, delay, duration }) => {
      window.anime({ targets: path, strokeDashoffset: [L, 0], delay, duration,
        easing: 'cubicBezier(0.22, 0.88, 0.34, 1)' });
    });
    const glow = { a: 0.06 };
    window.anime({ targets: glow, a: 0.24, delay: 2550, duration: 600, easing: 'easeOutQuad',
      update: () => svg.style.setProperty('--oe-glow-alpha', glow.a.toFixed(3)) });
  } else {
    metrics.forEach(({ path, L, delay, duration }) => {
      path.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }],
        { delay, duration, easing: 'cubic-bezier(0.22,0.88,0.34,1)', fill: 'forwards' });
    });
  }

  const t0 = performance.now();
  function tick(now) {
    if (finished) return;
    const raw = Math.min(1, (now - t0) / STARTUP_DURATION);
    setProgress(1 - Math.pow(1 - raw, 1.35));
    if (raw < 1) window.requestAnimationFrame(tick);
    else completeStartup();
  }
  window.requestAnimationFrame(tick);
})();

// ── 收束转场：字标微上移 → 0.8s 遮罩淡出(.hidden) → 0.6s 恢复地球 ──
function finishStartup(){
  if(window.anime && !reduceMotion){
    anime({targets:'#oe-stage',translateY:[0,-14],scale:[1,.985],opacity:[1,0],duration:560,easing:'easeInOutQuad'});
  }
  setTimeout(()=>{
    const ov=document.getElementById('loading-overlay');
    if(ov)ov.classList.add('hidden');
    setTimeout(()=>{ if(window._resumeGlobe) window._resumeGlobe(); },600);
  },800);
}
try{initGlobe();}catch(e){}
initObserver();

refreshAll();
document.getElementById('city-select').addEventListener('change',fetchWeather);
document.getElementById('planet-select').addEventListener('change',fetchSpaceBody);
// 后台标签页暂停轮询；回到前台后由各自周期自然恢复
const whenVisible = fn => () => { if (!document.hidden) fn(); };
setInterval(whenVisible(fetchISS),10000);setInterval(whenVisible(fetchLaunches),120000);setInterval(whenVisible(fetchSpaceBody),300000);
setInterval(whenVisible(fetchThreats),180000);setInterval(whenVisible(fetchWeather),300000);
setInterval(whenVisible(fetchAPOD),3600000);setInterval(whenVisible(fetchMarsWeather),600000);setInterval(whenVisible(fetchNews),900000);
setInterval(whenVisible(fetchExoplanets),3600000);setInterval(whenVisible(fetchObserving),600000);setInterval(whenVisible(fetchHealth),30000);
setInterval(whenVisible(fetchISSPassDetail),300000);  setInterval(()=>{
const e=document.getElementById('clk');if(e)e.textContent=new Date().toLocaleTimeString('zh-TW',{hour12:false,timeZone:'Asia/Shanghai'});},1000);
document.querySelectorAll('.tilt').forEach(el=>{el.addEventListener('mousemove',e=>{
const r=el.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;el.style.transform='perspective(1200px) rotateY('+(x*2.5)+'deg) rotateX('+(-y*2.5)+'deg)';});el.addEventListener('mouseleave',()=>{el.style.transform='perspective(1200px) rotateY(0deg) rotateX(0deg)';});});});