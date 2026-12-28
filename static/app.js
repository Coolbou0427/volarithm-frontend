const $ = (q) => document.querySelector(q);
const $$ = (q) => Array.from(document.querySelectorAll(q));
const tokenKey = 'authToken';
let isAdmin = false;
let currentUsername = '';
// Default to PST if not set
const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
let userTimezone = browserTimezone;
let marketLiveTimer = null;
let testPreviewDateTimer = null;
const MARKET_LIVE_REFRESH_MS = 30000;
const MARKET_SERIES_REFRESH_MS = 60000;
let marketEmbedInFlight = false;
let marketEmbedQueuedOptions = null;
let testFakeDataEnabled = true;
let marketSeriesCache = null;
let marketSeriesLastRefreshMs = 0;
let dailyPnlRequestId = 0;
let userStatsHasData = false;
let userStatsLastRefreshMs = 0;
let userStatsAccountName = null;
let userStatsRequestId = 0;
const USER_STATS_CACHE_MS = 15000;
let sessionAuthenticated = false;
let viewingAccountSelection = null;
let tradesRequestId = 0;
let currentActivityTrades = [];
let currentActivitySignature = '';
let currentActivityAccount = '';
let activityRefreshTimer = null;
let tradingScheduledState = null;

const appearanceKey='volarithm.appearance.v1';
const appearanceDefaults={layout:'experimental',mode:'system',palette:'harbor'};
function readAppearance(){
    try{
        const saved=JSON.parse(localStorage.getItem(appearanceKey)||'null')||{};
        return {
            layout:['original','experimental'].includes(saved.layout)?saved.layout:'experimental',
            mode:['system','light','dark'].includes(saved.mode)?saved.mode:'system',
            palette:['harbor','slate','sand'].includes(saved.palette)?saved.palette:'harbor',
        };
    }catch{return {...appearanceDefaults};}
}
let appearance=readAppearance();
// Discard retired options from previously saved preferences.
try {
    const saved=JSON.parse(localStorage.getItem(appearanceKey)||'null')||{};
    if ('motion' in saved || 'tradeMarkers' in saved) {
        delete saved.motion;
        delete saved.tradeMarkers;
        localStorage.setItem(appearanceKey,JSON.stringify(saved));
    }
} catch {}
function placeAdminCommands(){
    const target = appearance.layout === 'original'
        ? document.getElementById('admin-header-command-slot')
        : document.getElementById('admin-command-list');
    if (!target) return;
    ['refresh-stats-btn','shutdown-bot-btn'].forEach((id)=>{
        const button=document.getElementById(id);
        if (button && button.parentElement!==target) target.appendChild(button);
    });
}
function applyAboutCopy(){
    if(appearance.layout==='original') return;
    const copy={
        'about-title':'Simple Daily Bitcoin Strategy',
        'about-intro':'This bot trades on Polymarket. It buys and sells UP or DOWN shares during the day. The goal is steady, repeatable gains using a profitable strategy. This is not financial advice, profit is not guaranteed, and at the end of the day it is gambling.',
        'about-how-title':'How It Works',
        'about-how-copy':'The bot watches Bitcoin prices and trades using its strategy. It uses a fraction of each account balance, and confirmed trades appear in the account history.',
        'about-strategy-title':'Trading Strategy',
        'about-strategy-copy':'The strategy follows daily UP or DOWN markets for Bitcoin. It responds to price direction and volatility. Historic simulations are useful for research and do not predict future results.',
        'about-risk-title':'Risk Management',
        'about-risk-copy':'Positions use only a portion of the trading balance. Losses are possible, including loss of the amount invested. An account holder can pause trading from the Profile page.',
    };
    Object.entries(copy).forEach(([id,value])=>{
        const element=document.getElementById(id);
        if (element) element.textContent=value;
    });
    const signup=document.getElementById('cta-signup');
    const signin=document.getElementById('cta-login');
    if (signup) signup.textContent=appearance.layout==='original'?'Sign Up':'Create account';
    if (signin) signin.textContent=appearance.layout==='original'?'Sign In':'Sign in';
}
function applyAppearance(save=true){
    const root=document.documentElement;
    const previousLayout=root.dataset.layout || appearance.layout;
    const resolved=appearance.mode==='system'?(window.matchMedia?.('(prefers-color-scheme: light)').matches?'light':'dark'):appearance.mode;
    root.dataset.layout=appearance.layout; root.dataset.mode=resolved; root.dataset.modePreference=appearance.mode; root.dataset.palette=appearance.palette; root.dataset.corners='square';
    placeAdminCommands();
    applyAboutCopy();
    document.querySelectorAll('input[name="live-layout"]').forEach(input=>input.checked=input.value===appearance.layout);
    document.querySelectorAll('input[name="live-mode"]').forEach(input=>input.checked=input.value===appearance.mode);
    document.querySelectorAll('input[name="live-palette"]').forEach(input=>input.checked=input.value===appearance.palette);
    const summary=document.getElementById('appearance-summary');
    if(summary) summary.textContent=`${(appearance.layout==='experimental'?'New':'Original')} · ${appearance.palette[0].toUpperCase()+appearance.palette.slice(1)} · ${resolved[0].toUpperCase()+resolved.slice(1)}`;
    const button=document.getElementById('appearance-button');
    if(button) button.setAttribute('aria-label',`Appearance, ${appearance.layout==='experimental'?'New':'Original'}, ${appearance.palette}, ${resolved}`);
    const meta=document.querySelector('meta[name="theme-color"]'); if(meta) meta.content=getComputedStyle(root).getPropertyValue('--bg').trim()||'#0B111A';
    if(save){try{localStorage.setItem(appearanceKey,JSON.stringify(appearance));}catch{}}
    if(save && previousLayout!==appearance.layout) window.location.reload();
}
applyAppearance(false);
const appearanceDialog=document.getElementById('appearance-dialog');
document.getElementById('appearance-button')?.addEventListener('click',()=>appearanceDialog?.showModal());
appearanceDialog?.addEventListener('click',event=>{
    if (event.target === appearanceDialog) appearanceDialog.close();
});
document.getElementById('polymarket-embed-host')?.addEventListener('click',(event)=>{
    if (!event.target.closest('.market-retry')) return;
    stopMarketLiveUpdates();
    updatePolymarketEmbed({showLoading:true,setupLive:true,allowFastPath:false}).catch(()=>{});
});
document.querySelectorAll('input[name="live-layout"]').forEach(input=>input.addEventListener('change',()=>{appearance.layout=input.value;applyAppearance();}));
document.querySelectorAll('input[name="live-mode"]').forEach(input=>input.addEventListener('change',()=>{appearance.mode=input.value;applyAppearance();}));
document.querySelectorAll('input[name="live-palette"]').forEach(input=>input.addEventListener('change',()=>{appearance.palette=input.value;applyAppearance();}));
appearanceDialog?.querySelector('[data-close]')?.addEventListener('click',()=>appearanceDialog.close());
appearanceDialog?.addEventListener('keydown',event=>{
    if (event.key === 'Escape' && appearanceDialog.open){
        event.preventDefault();
        appearanceDialog.close();
    }
});
window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change',()=>{if(appearance.mode==='system')applyAppearance(false);});
// Close both dropdown menus (hamburger and user) and reset caret state
function closeMenus(){
    const userDrop = document.getElementById('user-menu-drop');
    const userWrap = document.getElementById('user-menu');
    const ham = document.getElementById('nav-hamburger');
    if (userDrop) userDrop.classList.add('hidden');
    if (userWrap) userWrap.classList.remove('open');
    document.getElementById('user-menu-btn')?.setAttribute('aria-expanded','false');
    if (ham) ham.classList.add('hidden');
}

// Toasts
function showToast(message, kind='success', ms=2400){
    const root = document.getElementById('toast-root');
    if (!root) { console.log(message); return; }
    const existing = Array.from(root.querySelectorAll('.toast'));
    const maxToasts = 3;
    while (existing.length >= maxToasts){
        const oldest = existing.shift();
        try { oldest.remove(); } catch(_) {}
    }
    const t = document.createElement('div');
    t.className = `toast toast-${kind}`;
    t.textContent = message;
    root.appendChild(t);
    const remove = ()=>{
        t.style.animation = 'toast-out .18s ease forwards';
        setTimeout(()=> t.remove(), 180);
    };
    setTimeout(remove, ms);
    t.addEventListener('click', remove);
}

// Timezone helpers
function tzParts(tz, date){
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit' });
    const parts = fmt.formatToParts(date).reduce((acc, p)=>{ acc[p.type]=p.value; return acc; }, {});
    return { year:+parts.year, month:+parts.month, day:+parts.day, hour:+parts.hour, minute:+parts.minute, second:+parts.second };
}
function tzOffsetMs(tz, date){
    // Offset between the same instant represented in tz vs UTC
    const p = tzParts(tz, date);
    const asLocal = Date.UTC(p.year, p.month-1, p.day, p.hour, p.minute, p.second);
    return asLocal - date.getTime();
}
function utcMsForWall(tz, year, monthIndex, day, hour=0, minute=0, second=0){
    // Find the UTC ms corresponding to given wall time in tz
    let utc = Date.UTC(year, monthIndex, day, hour, minute, second, 0);
    let off = tzOffsetMs(tz, new Date(utc));
    utc -= off;
    const off2 = tzOffsetMs(tz, new Date(utc));
    if (off2 !== off) utc -= (off2 - off);
    return utc;
}
function nineAmUtcToday(tz){
    const p = tzParts(tz, new Date());
    return utcMsForWall(tz, p.year, p.month-1, p.day, 9, 0, 0);
}
function nineAmUtcForDay(tz, dayStr){
    // dayStr: YYYY-MM-DD
    const [y,m,d] = dayStr.split('-').map(n=>+n);
    if (!y || !m || !d) return nineAmUtcToday(tz);
    return utcMsForWall(tz, y, m-1, d, 9, 0, 0);
}

function setToken(t) {
    if (t) localStorage.setItem(tokenKey, t); else localStorage.removeItem(tokenKey);
}
function getToken() { return localStorage.getItem(tokenKey); }
function authHeaders() { const t=getToken(); return t? { 'Authorization': 'Bearer '+t } : {}; }
function isAuthed(){ return !!getToken() || sessionAuthenticated; }
const authSyncChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('volarithm-auth') : null;
function handleExternalLogout(){
    sessionAuthenticated = false;
    setToken(null);
    stopMarketLiveUpdates();
    try { location.replace('/about'); } catch (_) { location.href = '/about'; }
}
if (authSyncChannel) {
    authSyncChannel.addEventListener('message', (event)=>{
        if (event?.data?.type === 'logout') handleExternalLogout();
    });
}
window.addEventListener('storage', (event)=>{
    if ((event.key === tokenKey && !event.newValue) || event.key === 'volarithm-auth-logout') {
        handleExternalLogout();
    }
});
async function doLogout(){
    try { await fetch('/api/logout', {method:'POST', headers:authHeaders()}); } catch (_) {}
    sessionAuthenticated = false;
    setToken(null);
    try { authSyncChannel?.postMessage({type:'logout'}); } catch (_) {}
    try { localStorage.setItem('volarithm-auth-logout', String(Date.now())); } catch (_) {}
    try { location.replace('/about'); } catch (_) { location.href = '/about'; }
}
function show(page) {
    const target = $(page);
    $$('.page').forEach(el => {
        const isTarget = !!target && el === target;
        if (isTarget) {
            el.classList.add('active');
        } else {
            el.classList.remove('active');
        }
        el.removeAttribute('data-loading');
    });
    const activeNavId = target?.id === 'page-user' ? 'nav-user' : target?.id === 'page-admin' ? 'nav-admin' : target?.id === 'page-test' ? (isAdmin&&location.pathname.toLowerCase().startsWith('/test')?'nav-test':'nav-user') : target?.id === 'page-home' ? 'nav-home' : '';
    ['nav-home','nav-user','nav-admin','nav-test'].forEach((id)=>{
        const link = document.getElementById(id);
        if (!link) return;
        const active = id === activeNavId;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });
}
// Simple routers for both path and hash (support deep links and older hashes)
function routeFromLocation(){
    const p = (location.pathname || '/').toLowerCase();
    if (!(p.startsWith('/user') || p.startsWith('/home'))) stopMarketLiveUpdates();
    if (p.startsWith('/admin')) { if (isAuthed() && isAdmin){ show('#page-admin'); loadAdmin(); } else { show('#page-home'); } closeMenus(); return; }
    if (p.startsWith('/test')) { if (isAuthed() && isAdmin){ show('#page-test'); renderTestPage(); } else { try{history.replaceState(null,'','/about')}catch(_){} show('#page-home'); } closeMenus(); return; }
    if (p.startsWith('/profile')) { if (isAuthed()){ loadProfile(); show('#page-profile'); } else { show('#page-home'); } closeMenus(); return; }
    if (p.startsWith('/user') || p.startsWith('/home')) {
        if (isAuthed()) {
            show('#page-user');
            loadUserData({preserve:true});
        } else if(p.startsWith('/home')){
            show('#page-test');
            renderTestPage();
        } else {
            try { history.replaceState(null, '', '/about'); } catch (_) {}
            show('#page-home');
        }
        closeMenus();
        return;
    }
    if (p.startsWith('/about')) { show('#page-home'); closeMenus(); return; }
    // Default routing: if authenticated, go to user page; otherwise home
    if (isAuthed()) {
        history.replaceState(null, '', '/user');
        show('#page-user');
        loadUserData({preserve:true});
    } else {
        show('#page-home');
    }
    closeMenus();
}
function routeFromHash(){
    const h = (location.hash || '').toLowerCase();
    if (!h) return false;
    if (!(h.startsWith('#/user') || h.startsWith('#/home'))) stopMarketLiveUpdates();
    if (h.startsWith('#/admin')) { if (isAuthed() && isAdmin){ show('#page-admin'); loadAdmin(); } else { show('#page-home'); } return true; }
    if (h.startsWith('#/profile')) { if (isAuthed()){ loadProfile(); show('#page-profile'); } else { show('#page-home'); } return true; }
    if (h.startsWith('#/user') || h.startsWith('#/home')) { if (isAuthed()){ show('#page-user'); loadUserData({preserve:true}); } else if(h.startsWith('#/home')){show('#page-test');renderTestPage()}else show('#page-home'); return true; }
    if (h.startsWith('#/about')) { show('#page-home'); return true; }
    return false;
}
window.addEventListener('popstate', ()=>{ routeFromLocation(); closeMenus(); });
window.addEventListener('hashchange', ()=>{ if (!routeFromHash()) routeFromLocation(); closeMenus(); });

// Navigation (SPA): prevent full loads and push state
$('#nav-home').addEventListener('click', (e)=>{ e.preventDefault(); try{ history.pushState({},'', '/about'); }catch(_){} routeFromLocation(); });
$('#nav-user').addEventListener('click', (e)=>{ e.preventDefault(); try{ history.pushState({},'', '/home'); }catch(_){} routeFromLocation(); });
$('#nav-admin').addEventListener('click', (e)=>{ e.preventDefault(); try{ history.pushState({},'', '/admin'); }catch(_){} routeFromLocation(); });
$('#nav-test')?.addEventListener('click',e=>{e.preventDefault();history.pushState({},'','/test');routeFromLocation()});

function isTestAccount(name){return String(name||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'')==='test'}
const testPreviewStats={total_profit:8.42,current_stake:24,current_position_cost:18.75,total_balance:126.42};
let testPreviewCache=null;
function syncTestFakeToggle(){
    const wrap=document.getElementById('test-fake-toggle-wrap'),input=document.getElementById('test-fake-toggle');
    const visible=isAdmin&&isTestAccount(document.getElementById('user-account')?.value);
    wrap?.classList.toggle('hidden',!visible);
    if(input)input.checked=testFakeDataEnabled;
}
document.getElementById('test-fake-toggle')?.addEventListener('change',event=>{
    testFakeDataEnabled=event.currentTarget.checked;
    const account=document.getElementById('user-account')?.value;
    if(!isAdmin||!isTestAccount(account))return;
    loadTrades(account);
    loadUserStats(account,{preserve:false,force:true});
    loadDailyPnl(account);
    updatePolymarketEmbed({showLoading:false,setupLive:true,allowFastPath:false});
});
function getTestPreviewData(openingDay=''){
    const now=Date.now(),timeZone=userTimezone||browserTimezone;
    const local=tzParts(timeZone,new Date(now));
    const currentDay=new Date(Date.UTC(local.year,local.month-1,local.day)).toISOString().slice(0,10);
    const today=new Date(`${openingDay || currentDay}T12:00:00Z`);
    const tomorrow=new Date(today.getTime()+86400000);
    const openMs=utcMsForWall(timeZone,today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate(),9);
    const closeMs=utcMsForWall(timeZone,tomorrow.getUTCFullYear(),tomorrow.getUTCMonth(),tomorrow.getUTCDate(),9);
    const date=`${today.getUTCFullYear()}-${String(today.getUTCMonth()+1).padStart(2,'0')}-${String(today.getUTCDate()).padStart(2,'0')}`;
    const cacheKey=`${timeZone}:${date}`;
    if(!openingDay&&testPreviewCache?.key===cacheKey)return testPreviewCache.data;
    const duration=closeMs-openMs;
    const clamp=n=>Math.max(0.08,Math.min(.92,n));
    let seed=Number(date.replaceAll('-',''));const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
    const points=[];let value=.50,velocity=0;
    for(let i=0;i<=720;i++){
        const t=openMs+duration*i/720;
        velocity=velocity*.72+(random()-.5)*.045;
        const wave=Math.sin(i/17)*.0014+Math.sin(i/43)*.0009;
        value=clamp(value+velocity*.13+wave);
        points.push({ts:new Date(t).toISOString(),up:value,usd:95000+(value-.5)*4800+Math.sin(i/50)*240});
    }
    // Six varied fills, including a tight pair to exercise label collisions and scrubbing.
    const fills=[
        [.15,'BUY_UP',8.5,.48], [.33,'SELL_UP',3,.57], [.337,'BUY_DOWN',6.25,.61],
        [.55,'SELL_DOWN',2.5,.68], [.73,'BUY_UP',5,.53], [.91,'SELL_UP',4,.62]
    ];
    const trades=fills.map(([fraction,event,size,price],index)=>({
        key:`test-preview-${date}-${index}`,ts:new Date(openMs+duration*fraction).toISOString(),event,size,price,
        notional:size*price,dry_run:true,market_close_date:tomorrow.toISOString().slice(0,10)
    })).sort((a,b)=>Date.parse(b.ts)-Date.parse(a.ts));
    const marketTitleDate=new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',timeZone}).format(new Date(closeMs));
    const active={date:tomorrow.toISOString().slice(0,10),active_date:shiftChartDay(currentDay,1),is_active:date===currentDay,open_utc:new Date(openMs).toISOString(),close_utc:new Date(closeMs).toISOString(),
        market:{question:`Bitcoin Up or Down on ${marketTitleDate}?`,slug:`bitcoin-up-or-down-test-${date}`,closed:date!==currentDay}};
    const endPoint=points.at(-1)?.up??.5;
    const data={date,openMs,closeMs,points,trades,active,prices:{up:{mid:endPoint},down:{mid:1-endPoint}},btcChange:{change:points.at(-1).usd-points[0].usd},stats:testPreviewStats,
        dailyPnl:[{date,net:8.42,pnl_pct:7.1,trades:trades.length,accounts:1}]};
    if(!openingDay)testPreviewCache={key:cacheKey,data};
    return data;
}
function startTestPreviewDateUpdates(){
    if(testPreviewDateTimer)return;
    testPreviewDateTimer=setInterval(()=>{
        if(!testPreviewCache)return;
        const previousDate=testPreviewCache.data.date;
        const demo=getTestPreviewData();
        if(demo.date===previousDate)return;
        if(document.querySelector('#page-test.active'))renderTestPage();
        const account=document.getElementById('user-account')?.value;
        if(isAdmin&&testFakeDataEnabled&&isTestAccount(account)&&document.querySelector('#page-user.active')){
            loadTrades(account);
            loadUserStats(account,{preserve:false,force:true});
            loadDailyPnl(account);
            updatePolymarketEmbed({showLoading:false,setupLive:true,allowFastPath:false});
        }
    },60000);
}
function renderDemoActivity(demo, page){
    const isTestPage=page==='test';
    const body=document.getElementById(isTestPage?'test-activity-list':'trades-body');
    const count=document.getElementById(isTestPage?'test-trade-count':'trade-count');
    const wrap=isTestPage?body?.closest('.activity-scroll'):document.getElementById('trades-wrap');
    const empty=isTestPage?null:document.getElementById('user-empty');
    const account=isTestPage?'test-preview':String(document.getElementById('user-account')?.value||'test');
    const signature=`test-preview:${demo.date}`;
    if(currentActivityAccount===account&&currentActivitySignature===signature&&body?.childElementCount){
        currentActivityTrades=demo.trades;
        return;
    }
    currentActivityAccount=account;
    currentActivitySignature=signature;
    currentActivityTrades=demo.trades;
    linkActivity(null);
    activityRows.clear();
    if(body) renderActivity(body,demo.trades);
    wrap?.classList.remove('hidden');
    empty?.classList.add('hidden');
    if(count) count.textContent=`${demo.trades.length} trades`;
    document.querySelector(`${isTestPage?'#page-test':'#page-user'} .ym-graph-stage`)?.dispatchEvent(new Event('tradeschange'));
}
function renderTestPage(){
    startTestPreviewDateUpdates();
    const demo=getTestPreviewData();
    renderDemoActivity(demo,'test');
    const mainLabelToggle=document.getElementById('show-trade-labels');
    const testLabelToggle=document.getElementById('test-show-trade-labels');
    if(testLabelToggle)testLabelToggle.checked=mainLabelToggle?.checked??true;
    renderDailyPnlRows($('#test-daily-pnl-list'),demo.dailyPnl);
    const host=$('#test-polymarket-host');
    loadSelectedChart(host,true);
}
function syncTradeLabelToggles(source){
    const checked=source.checked;
    for(const toggle of [document.getElementById('show-trade-labels'),document.getElementById('test-show-trade-labels')])if(toggle)toggle.checked=checked;
    document.getElementById('ym-graph-stage')?.dispatchEvent(new Event('tradeschange'));
    document.getElementById('test-ym-graph-stage')?.dispatchEvent(new Event('tradeschange'));
}
$('#test-show-trade-labels')?.addEventListener('change',event=>syncTradeLabelToggles(event.currentTarget));

// Auth dialog
const dlg = $('#dlg-auth');
function openAuth(mode) {
    console.log('Opening sign-up dialog');
    $('#auth-title').textContent = 'Sign Up';
    $('#auth-hint').textContent = '';
    $('#auth-form').reset();
    $('#pw-req').style.display = 'none';
    $$('#pw-req li').forEach(li=>li.classList.remove('ok'));
    $('#auth-submit').textContent = 'Sign Up';
    const pw = $('#auth-password');
    pw.setAttribute('autocomplete', 'new-password');
    pw.setAttribute('pattern', '(?=.*[A-Za-z])(?=.*\\d).{10,20}');
    dlg.dataset.mode = 'signup';
    console.log('About to show dialog');
    dlg.showModal();
    console.log('Dialog should be visible now');
}
$('#cta-login').onclick = ()=> {
console.log('Login button clicked');
location.href = '/login';
};
$('#cta-signup').onclick = ()=> {
console.log('Signup button clicked');
openAuth('signup');
};
$('#cta-signup-2')?.addEventListener('click', ()=>{
console.log('Signup button 2 clicked');
openAuth('signup');
});
$('#cta-learn-more')?.addEventListener('click', ()=>{
console.log('Learn more clicked');
const el = document.querySelector('.card h3');
if (el) el.scrollIntoView({ behavior: 'smooth' });
});

// User-menu dropdown behavior
(function initUserMenu(){
const btn = $('#user-menu-btn');
const drop = $('#user-menu-drop');
if (!btn || !drop) return;
btn.addEventListener('click', (e)=>{
    e.stopPropagation();
    drop.classList.toggle('hidden');
    // Toggle open class for caret rotation
    const wrap = document.getElementById('user-menu');
    const expanded = !drop.classList.contains('hidden');
    btn.setAttribute('aria-expanded',String(expanded));
    if (wrap){ wrap.classList.toggle('open', expanded); }
});
document.addEventListener('click', (e)=>{
    if (!drop.classList.contains('hidden')){
        if (!drop.contains(e.target) && !btn.contains(e.target)){
            drop.classList.add('hidden');
            const wrap = document.getElementById('user-menu');
            if (wrap){ wrap.classList.remove('open'); }
            btn.setAttribute('aria-expanded','false');
        }
    }
});
$('#menu-profile')?.addEventListener('click', ()=>{
    try{ history.pushState({},'', '/profile'); }catch(_){}
    routeFromLocation();
    drop.classList.add('hidden');
    const wrap = document.getElementById('user-menu');
    if (wrap){ wrap.classList.remove('open'); }
    btn.setAttribute('aria-expanded','false');
});
$('#menu-logout')?.addEventListener('click', ()=>{
    doLogout();
    drop.classList.add('hidden');
    const wrap = document.getElementById('user-menu');
    if (wrap){ wrap.classList.remove('open'); }
    btn.setAttribute('aria-expanded','false');
});
document.addEventListener('keydown',(event)=>{
    if (event.key !== 'Escape' || drop.classList.contains('hidden')) return;
    drop.classList.add('hidden');
    document.getElementById('user-menu')?.classList.remove('open');
    btn.setAttribute('aria-expanded','false');
});
})();

// Hamburger menu behavior (small screens)
(function initHamburger(){
const btn = document.getElementById('menu-btn');
const drop = document.getElementById('nav-hamburger');
const linkAbout = document.getElementById('menu-about');
const linkHome = document.getElementById('menu-home');
const linkAdmin = document.getElementById('menu-admin');
const linkTest = document.getElementById('menu-test');
if (!btn || !drop) return;
function close(){ drop.classList.add('hidden'); }
btn.addEventListener('click', (e)=>{ e.stopPropagation(); drop.classList.toggle('hidden'); });
document.addEventListener('click', (e)=>{ if (!drop.classList.contains('hidden') && !drop.contains(e.target) && e.target!==btn) close(); });
linkAbout?.addEventListener('click', (e)=>{ e.preventDefault?.(); try{ history.pushState({},'', '/about'); }catch(_){} close(); routeFromLocation(); });
linkHome?.addEventListener('click', (e)=>{ e.preventDefault?.(); try{ history.pushState({},'', '/home'); }catch(_){} close(); routeFromLocation(); });
linkAdmin?.addEventListener('click', (e)=>{ e.preventDefault?.(); try{ history.pushState({},'', '/admin'); }catch(_){} close(); routeFromLocation(); });
linkTest?.addEventListener('click',()=>close());

// Reflect nav visibility in hamburger - sync Home and Admin links
const navUser = document.getElementById('nav-user');
const navAdmin = document.getElementById('nav-admin');
const syncVis = ()=>{
    const homeHidden = navUser?.classList.contains('hidden');
    const adminHidden = navAdmin?.classList.contains('hidden');
    linkHome?.classList.toggle('hidden', !!homeHidden);
    linkAdmin?.classList.toggle('hidden', !!adminHidden);

    // Hide hamburger menu entirely if not authenticated (only About link would be visible)
    const shouldHideMenu = !isAuthed();
    btn.style.display = shouldHideMenu ? 'none' : 'block';
};

if (navUser){ const obsUser = new MutationObserver(syncVis); obsUser.observe(navUser, {attributes:true, attributeFilter:['class']}); }
if (navAdmin){ const obsAdmin = new MutationObserver(syncVis); obsAdmin.observe(navAdmin, {attributes:true, attributeFilter:['class']}); }
syncVis(); // Initial sync
})();

// Cancel closes dialog without triggering validation
$('#auth-cancel').onclick = ()=> { try{ dlg.close(); } catch(_){} };
// Support Esc key to close
dlg.addEventListener('cancel', (e)=>{ e.preventDefault(); try{ dlg.close(); }catch(_){} });
// Close only when clicking the backdrop (not while selecting inside the form)
// Robust backdrop close: only when the pointer started on the backdrop
let backdropDown = false;
dlg.addEventListener('mousedown', (e)=>{ backdropDown = (e.target === dlg); });
dlg.addEventListener('click', (e)=>{ if (e.target === dlg && backdropDown) { try{ dlg.close(); }catch(_){} } backdropDown=false; });

// Save credentials in supported browsers after sign-up. Login itself uses a
// normal browser form submission so native password managers can offer to save it.
async function storeLoginForAutofill(username, password){
try{
    if ('credentials' in navigator && window.PasswordCredential) {
        // Requires secure context (HTTPS) for most browsers
        const cred = new window.PasswordCredential({ id: username, name: username, password });
        await navigator.credentials.store(cred).catch(()=>{});
    }
}catch{}
}

$('#auth-form').addEventListener('submit', async (e)=>{
    const u = $('#auth-username').value.trim();
    const p = $('#auth-password').value;
    // Let login submit normally. This is important for browser password
    // managers, which generally do not offer to save credentials after fetch().
    if (dlg.dataset.mode !== 'signup') return;
    e.preventDefault();
    try {
        // client-side strong password check mirrors server rule
        const strong = /^(?=.*[A-Za-z])(?=.*\d).{10,20}$/.test(p);
        if (!strong) {
            $('#pw-req').style.display = 'block';
            const pw = $('#auth-password');
            pw.setCustomValidity('Password must be 10-20 characters and include letters and numbers.');
            pw.reportValidity();
            pw.focus();
            return;
        }
        $('#auth-password').setCustomValidity('');
            const r = await fetch('/api/signup', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:u,password:p,is_admin:false})});
            if (!r.ok) throw new Error((await r.json()).detail || 'signup failed');
            storeLoginForAutofill(u, p);
            location.href = '/login';
    } catch (err){ $('#auth-hint').textContent = err.message; }
});

// Auth password eye toggle
(function(){
const btn = document.getElementById('auth-password-toggle');
const inp = document.getElementById('auth-password');
if (btn && inp){
    const sync = ()=>{
        const isPw = inp.getAttribute('type') === 'password';
        btn.classList.toggle('is-revealed', !isPw);
        btn.title = isPw ? 'Show password' : 'Hide password';
        btn.setAttribute('aria-label', btn.title);
    };
    sync();
    btn.addEventListener('click', ()=>{
        const isPw = inp.getAttribute('type') === 'password';
        inp.setAttribute('type', isPw ? 'text' : 'password');
        sync();
    });
}
})();

// Dynamic password requirements visibility and checks
const pwInput = $('#auth-password');
pwInput.addEventListener('input', ()=>{
const v = pwInput.value || '';
const isSignup = (dlg.dataset.mode === 'signup');
const hasLen = v.length >= 10;
const hasMax = v.length <= 20;
const hasLet = /[A-Za-z]/.test(v);
const hasDig = /\d/.test(v);
// Only show requirements when signing up
$('#pw-req').style.display = (isSignup && v.length) ? 'block' : 'none';
if (isSignup){
    const set = (sel, ok)=>{ const el = $(`#pw-req li[data-rule="${sel}"]`); if (el) el.classList.toggle('ok', !!ok); };
    set('len', hasLen); set('max', hasMax); set('letters', hasLet); set('digits', hasDig);
    // Clear or set custom validity live (signup only)
    if (hasLen && hasMax && hasLet && hasDig) { pwInput.setCustomValidity(''); }
    else { pwInput.setCustomValidity('Password must be 10-20 characters and include letters and numbers.'); }
} else {
    // No custom validity for login mode
    pwInput.setCustomValidity('');
}
});

async function postLogin(){
    // Who am I
    const r = await fetch('/api/me', {headers: authHeaders()});
    if (!r.ok) { sessionAuthenticated = false; setToken(null); return; }
    const me = await r.json();
    sessionAuthenticated = true;
    isAdmin = !!me.is_admin;
    currentUsername = me.username || '';
    document.body.classList.add('authed');
    const uname = currentUsername || 'user';
    $('#user-menu-name').textContent = uname;
    $('#user-menu').classList.remove('hidden');
    // Keep the public strategy overview available after sign in.
    $('#nav-user').classList.remove('hidden');
    if (isAdmin) { $('#nav-admin').classList.remove('hidden'); $('#nav-test')?.classList.remove('hidden'); $('#menu-test')?.classList.remove('hidden'); }

    // Check bot status for non-admin users
    if (!isAdmin) {
        try {
            const botStatus = await fetch('/api/bot/status', {headers: authHeaders()});
            if (botStatus.ok) {
                const status = await botStatus.json();
                if (!status.running) {
                    // Redirect non-admin users to bot down page
                    show('#page-bot-down');
                    return;
                }
            }
        } catch (error) {
            console.error('Failed to check bot status:', error);
        }
    }

    // Use the viewer’s profile regardless of the selected account.
    userTimezone = browserTimezone;
    try{
        const pr = await fetch('/api/user/profile', {headers: authHeaders()});
        if (pr.ok){ const p = await pr.json(); if (p.timezone) userTimezone = new Intl.DateTimeFormat([], {timeZone:p.timezone}).resolvedOptions().timeZone; }
    }catch{}

    // After login, redirect root to user home page, but preserve intentional about page visits
    if (location.pathname === '/' || location.pathname === '') {
        try { history.replaceState({}, '', '/home'); } catch(e) { location.pathname = '/home'; }
    }

    // Show the correct page based on the new path
    routeFromLocation();

    if (isAdmin) loadAdmin();
}

async function refreshAdminStatus(){
    const indicator=document.getElementById('bot-status-indicator');
    if (!indicator) return;
    try{
        const [statusResponse,controlResponse]=await Promise.all([
            fetch('/api/bot/status',{headers:authHeaders()}),
            fetch('/api/control',{headers:authHeaders()}),
        ]);
        if (!statusResponse.ok || !controlResponse.ok) throw new Error('Status unavailable');
        const [status,control]=await Promise.all([statusResponse.json(),controlResponse.json()]);
        const label=control.pause_after_current_cycle
            ? 'Scheduled pause'
            : status.running ? 'Running' : 'Stopped';
        indicator.textContent=label;
        indicator.dataset.state=control.pause_after_current_cycle?'scheduled':status.running?'running':'stopped';
    }catch{
        indicator.textContent='Status unavailable';
        indicator.dataset.state='unavailable';
    }
}

// Minimal admin loader (fetches stats and populates prior-days table)
async function loadAdmin(){
    refreshAdminStatus();
    try{
        const r = await fetch('/api/history/daily', {headers: authHeaders()});
        const js = await r.json().catch(()=>({days:[]}));
        const body = $('#history-body'); if (!body) return; body.innerHTML='';
        const days = Array.isArray(js.days)? js.days: [];
        for (const d of days){
            const tr = document.createElement('tr');
            const td1 = document.createElement('td'); td1.textContent = d.date || '';
            const td2 = document.createElement('td');

            // Format P&L with color coding
            const pnl = Number(d.pnl_pct);
            if (!Number.isFinite(pnl)) {
                td2.textContent = 'N/A';
            } else {
                td2.textContent = pnl.toFixed(2) + '%';
            }
            if (Number.isFinite(pnl) && pnl > 0) {
                td2.style.color = '#4caf50'; // Green for profit
            } else if (Number.isFinite(pnl) && pnl < 0) {
                td2.style.color = '#f44336'; // Red for loss
            }

            tr.append(td1, td2); body.appendChild(tr);
        }
    }catch(e){ console.warn('loadAdmin failed', e); }
    initAdminControls(); // Initialize admin controls
    // Wire refresh-stats button once
    const rb = document.getElementById('refresh-stats-btn');
    if (rb && !rb.dataset.wired) {
        rb.dataset.wired = '1';
        rb.addEventListener('click', async ()=>{
            try{
                const r = await fetch('/api/stats/refresh', {headers: authHeaders()});
                if (!r.ok) throw new Error('refresh failed');
                const js = await r.json().catch(()=>({}));
                showToast('Stats refreshed.', 'success');
                // Also update the About page figures now
                try { await loadStats(); } catch {}
            }catch(err){ showToast(err.message||'Failed to refresh stats', 'error'); }
        });
    }
    await loadAdminTradingAccounts();
}

function initAdminControls() {
    // Idempotent init: avoid attaching duplicate listeners on re-entry
    const adminRoot = document.getElementById('page-admin');
    if (adminRoot && adminRoot.dataset.inited === '1') return;
    if (adminRoot) adminRoot.dataset.inited = '1';
    const addButton = document.getElementById('admin-add-account');
    addButton?.addEventListener('click', ()=>document.getElementById('dlg-add-trading-account')?.showModal());
    const addForm = document.getElementById('add-trading-account-form');
    addForm?.addEventListener('submit', async (event)=>{
        event.preventDefault();
        const name = document.getElementById('new-trading-account-name')?.value.trim();
        const funder = document.getElementById('new-trading-account-funder')?.value.trim();
        const hint = document.getElementById('add-trading-account-hint');
        const submit = addForm.querySelector('[type="submit"]');
        if (!name || !funder) { if (hint) hint.textContent = 'Enter an account name and funder address.'; return; }
        if (submit) submit.disabled = true;
        if (hint) hint.textContent = '';
        try {
            const response = await fetch('/api/trading/accounts', {method:'POST', headers:{'Content-Type':'application/json', ...authHeaders()}, body:JSON.stringify({name, funder, enabled:false})});
            const result = await response.json().catch(()=>({}));
            if (!response.ok) throw new Error(result.detail || 'Could not add account');
            document.getElementById('dlg-add-trading-account')?.close();
            addForm.reset();
            showToast(`${name} added. Admin approval is still required.`, 'success');
            await loadAdminTradingAccounts();
        } catch (error) {
            if (hint) hint.textContent = error.message || 'Could not add account';
        } finally { if (submit) submit.disabled = false; }
    });

    const accountList = document.getElementById('trading-accounts-list');
    accountList?.addEventListener('click', (event)=>{
        const toggle = event.target.closest('.ta-account-details-toggle');
        if (!toggle || !accountList.contains(toggle)) return;
        const item = toggle.closest('.trading-account-item');
        const details = item?.querySelector('.ta-account-details');
        if (!details) return;
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', String(!expanded));
        details.hidden = expanded;
    });
    // Emergency Shutdown
    const shutdownBtn = $('#shutdown-bot-btn');
    const emergencyDlg = $('#dlg-emergency');
    if (shutdownBtn && emergencyDlg) {
        shutdownBtn.addEventListener('click', () => emergencyDlg.showModal());
        $('#emergency-cancel').addEventListener('click', () => emergencyDlg.close());
        $('#emergency-confirm').addEventListener('click', async () => {
            try {
                const r = await fetch('/api/bot/shutdown', { method: 'POST', headers: authHeaders() });
                if (!r.ok) throw new Error((await r.json()).detail || 'Failed to shutdown bot');
                showToast('Bot shutdown initiated.', 'success');
                emergencyDlg.close();
                await refreshAdminStatus();
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    }

    const pauseAfterCycleBtn = $('#pause-after-cycle-btn');
    if (pauseAfterCycleBtn) {
        pauseAfterCycleBtn.addEventListener('click', async ()=>{
            try {
                const r = await fetch('/api/bot/pause-after-cycle', {method:'POST', headers:authHeaders()});
                const js = await r.json().catch(()=>({}));
                if (!r.ok) throw new Error(js.detail || 'Could not schedule the pause');
                showToast('The current market cycle will finish, then trading will pause.', 'success', 4200);
                await refreshAdminStatus();
            } catch (err) {
                showToast(err.message || 'Could not schedule the pause', 'error');
            }
        });
    }

    const resumeTradingBtn = $('#resume-trading-btn');
    if (resumeTradingBtn) {
        resumeTradingBtn.addEventListener('click', async ()=>{
            try {
                const r = await fetch('/api/bot/resume-trading', {method:'POST', headers:authHeaders()});
                const js = await r.json().catch(()=>({}));
                if (!r.ok) throw new Error(js.detail || 'Could not resume trading');
                showToast('Trading is enabled for the next market cycle.', 'success');
                await refreshAdminStatus();
            } catch (err) {
                showToast(err.message || 'Could not resume trading', 'error');
            }
        });
    }

    // Segmented controls
    function initSegControl(groupId) {
        const group = $(groupId);
        if (!group) return;
        group.querySelectorAll('.seg-btn').forEach(btn=>btn.setAttribute('aria-pressed',btn.classList.contains('active')?'true':'false'));
        group.addEventListener('click', (e) => {
            if (e.target.classList.contains('seg-btn')) {
                $$(`${groupId} .seg-btn`).forEach(btn => {btn.classList.remove('active');btn.setAttribute('aria-pressed','false');});
                e.target.classList.add('active');
                e.target.setAttribute('aria-pressed','true');
            }
        });
    }
    initSegControl('#priority-group');
    initSegControl('#stake-group');

    // Helper to set active button by value
    function setSegActive(groupId, value){
        const group = $(groupId); if (!group) return;
        const btns = $$(groupId + ' .seg-btn');
        btns.forEach(b => {b.classList.remove('active');b.setAttribute('aria-pressed','false');});
        const match = btns.find(b => String(b.dataset.value) === String(value));
        if (match) {match.classList.add('active');match.setAttribute('aria-pressed','true');}
    }

    // Fetch current control state and reflect in UI (best-effort)
    (async () => {
        try {
            const cr = await fetch('/api/control', { headers: authHeaders() });
            if (cr.ok) {
                const cj = await cr.json();
                const pr = (cj.priority_side || '').toString().toUpperCase();
                // Use '' for default in UI group
                const prVal = (pr === 'UP' || pr === 'DOWN') ? pr : '';
                setSegActive('#priority-group', prVal);
                // Stake multiplier: coerce to canonical string values we expose
                const sm = (cj.stake_multiplier != null) ? String(cj.stake_multiplier) : '1';
                const allowed = new Set(['0.5','1','2']);
                setSegActive('#stake-group', allowed.has(sm) ? sm : '1');
                const indicator = $('#bot-status-indicator');
                if (indicator && cj.pause_after_current_cycle) {
                    indicator.textContent = 'Scheduled pause';
                }
            }
        } catch {}
    })();

    // Save Priority & Stake
    const saveControlBtn = $('#save-control');
    if (saveControlBtn) {
        saveControlBtn.addEventListener('click', async () => {
            // Determine selected values
            const priorityBtn = $('#priority-group .seg-btn.active');
            const stakeBtn = $('#stake-group .seg-btn.active');
            const priorityValue = priorityBtn ? priorityBtn.dataset.value : undefined;
            const stakeValue = stakeBtn ? stakeBtn.dataset.value : undefined;
            try {
                // Build payload strictly: include only fields the server expects, avoid empty strings
                const body = {};
                if (typeof priorityValue !== 'undefined') {
                    // Backend expects 'priority_side'; send '' to clear to default
                    body.priority_side = (priorityValue === '' ? '' : priorityValue);
                }
                if (typeof stakeValue !== 'undefined') {
                    const n = Number(stakeValue);
                    if (!Number.isNaN(n)) body.stake_multiplier = n;
                }
                // If no changes selected, still send an empty object which the API should accept; otherwise, it's a no-op
                const r = await fetch('/api/control', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', ...authHeaders() },
                    body: JSON.stringify(body)
                });
                if (!r.ok) {
                    const err = await r.json().catch(()=>({detail: 'Failed to save settings'}));
                    throw new Error(err.detail);
                }
                showToast('Bot control settings saved.', 'success');
            } catch (err) {
                showToast(err.message, 'error');
            }
        }, { once: false });
    }

    // Bot Commands
    const cmdToolbar = $('#page-admin .toolbar');
    if (cmdToolbar) {
        cmdToolbar.addEventListener('click', async (e) => {
            if (e.target.dataset.cmd) {
                const cmd = e.target.dataset.cmd;
                try {
                    // Backend expects /api/command with 'cmd' param; send as query
                    const r = await fetch(`/api/command?cmd=${encodeURIComponent(cmd)}`, {
                        method: 'POST',
                        headers: { ...authHeaders() }
                    });
                    if (!r.ok) {
                        const err = await r.json().catch(()=>({detail: `Command '${cmd}' failed`}));
                        throw new Error(err.detail);
                    }
                    const result = await r.json();
                    showToast(`Command '${cmd}' executed successfully.`, 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            }
        });
    }
}

function setMarketHostLoading(host){
    host.dataset.marketLoading = '1';
    host.dataset.marketLoadingStart = String(Date.now());
    host.setAttribute('aria-busy','true');
    host.innerHTML = `
        <div class="market-loading-skeleton" aria-hidden="true"></div>
        <div class="market-skel-card" aria-hidden="true">
            <div class="market-skel-row"><div class="market-skel-pill w-40"></div><div class="market-skel-pill w-12"></div></div>
            <div class="market-skel-pill w-28"></div>
            <div class="market-skel-graph"></div>
            <div class="market-skel-row"><div class="market-skel-pill w-16"></div><div class="market-skel-pill w-16"></div></div>
        </div>
        <span class="sr-only" role="status">Loading market chart</span>
    `;
}

async function ensureMarketLoaderVisible(host, showLoading, minMs = 550){
    if (!showLoading || !host) return;
    const started = Number(host.dataset.marketLoadingStart || 0);
    if (!Number.isFinite(started) || started <= 0) return;
    const elapsed = Date.now() - started;
    const wait = Math.max(0, minMs - elapsed);
    if (wait > 0){
        await new Promise((resolve)=> setTimeout(resolve, wait));
    }
}

function clearMarketLoadingState(host){
    if (!host) return;
    delete host.dataset.marketLoading;
    delete host.dataset.marketLoadingStart;
    host.setAttribute('aria-busy','false');
}

function withLatestCurrentPoint(series, cur){
    const points = Array.isArray(series?.points) ? series.points.slice() : [];
    const upRaw = toFiniteNumber(cur?.up?.mid ?? cur?.up?.ask ?? cur?.up?.bid);
    const downRaw = toFiniteNumber(cur?.down?.mid ?? cur?.down?.ask ?? cur?.down?.bid);
    let up = upRaw;
    let down = downRaw;
    if (up !== null && up > 1) up = up / 100;
    if (down !== null && down > 1) down = down / 100;
    // If one side is missing, derive complement from the other.
    if (up === null && down !== null) up = 1 - down;
    if (down === null && up !== null) down = 1 - up;
    // If still missing, don't inject a fake 0% point.
    if (up === null || down === null) return { points };
    const quoteTsRaw = cur?.ts;
    const quoteTs = toFiniteNumber(quoteTsRaw);
    const quoteDate = quoteTs !== null
        ? new Date(quoteTs < 1e12 ? quoteTs * 1000 : quoteTs)
        : (typeof quoteTsRaw === 'string' ? new Date(quoteTsRaw) : null);
    if (!quoteDate || !Number.isFinite(quoteDate.getTime())) return {points};
    points.push({
        ts: quoteDate.toISOString(),
        up,
        down,
    });
    return { points };
}

function toFiniteNumber(v){
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function normalizedMid(cur, side){
    const raw = toFiniteNumber(cur?.[side]?.mid ?? cur?.[side]?.ask ?? cur?.[side]?.bid);
    if (raw === null) return null;
    if (raw > 1) return raw / 100;
    return raw;
}

function currentLooksUsable(cur){
    const up = normalizedMid(cur, 'up');
    const down = normalizedMid(cur, 'down');
    return (up !== null && up >= 0 && up <= 1) || (down !== null && down >= 0 && down <= 1);
}

async function fetchPolymarketEventBySlug(slug) {
    const ctl = new AbortController();
    const timeout = setTimeout(()=> ctl.abort(), 8000);
    let res;
    try {
        // Route through backend to avoid browser CORS/rate-limit edge cases.
        res = await fetch(`/api/polymarket/current-by-slug?slug=${encodeURIComponent(slug)}`, {
            signal: ctl.signal,
            headers: authHeaders(),
        });
    } finally {
        clearTimeout(timeout);
    }
    if (!res.ok) throw new Error(`Gamma current fetch failed: ${res.status}`);
    return res.json();
}

function parseJsonArrayMaybe(v){
    if (Array.isArray(v)) return v;
    if (typeof v !== 'string') return null;
    try {
        const parsed = JSON.parse(v);
        return Array.isArray(parsed) ? parsed : null;
    } catch (_) {
        return null;
    }
}

function findGammaMarketBySlug(eventPayload, slug){
    if (!eventPayload || typeof eventPayload !== 'object') return null;
    const list = Array.isArray(eventPayload?.markets) ? eventPayload.markets : [];
    const target = String(slug || '').trim();
    if (!target) return null;
    const exact = list.find((m)=> String(m?.slug || '').trim() === target);
    if (exact) return exact;
    if (String(eventPayload?.market?.slug || '').trim() === target) return eventPayload.market;
    if (String(eventPayload?.slug || '').trim() === target && (eventPayload?.outcomes || eventPayload?.outcomePrices)) return eventPayload;
    return null;
}

function currentFromGammaEvent(eventPayload, slug){
    // Backend-normalized preferred payload.
    if (eventPayload?.current?.up?.mid != null) {
        return eventPayload.current;
    }
    const market = findGammaMarketBySlug(eventPayload, slug) || eventPayload?.market;
    if (!market) return null;

    const outcomes = parseJsonArrayMaybe(market?.outcomes) || [];
    const prices = parseJsonArrayMaybe(market?.outcomePrices) || [];
    if (prices.length < 2){
        const bid = toFiniteNumber(market?.bestBid);
        const ask = toFiniteNumber(market?.bestAsk);
        const last = toFiniteNumber(market?.lastTradePrice);
        const mid = (bid !== null && ask !== null) ? ((bid + ask) / 2) : (last ?? ask ?? bid);
        if (mid === null) return null;
        const upMid = mid > 1 ? (mid / 100) : mid;
        return { up: { mid: upMid }, down: { mid: 1 - upMid } };
    }

    const labels = outcomes.map((x)=> String(x || '').toLowerCase());
    let upIdx = labels.findIndex((x)=> x.includes('up'));
    if (upIdx < 0) upIdx = 0;
    const downIdx = upIdx === 0 ? 1 : 0;
    const up = toFiniteNumber(prices[upIdx]);
    const down = toFiniteNumber(prices[downIdx]);
    if (up === null || down === null) return null;
    return {
        up: { mid: up > 1 ? up / 100 : up },
        down: { mid: down > 1 ? down / 100 : down },
    };
}

function applyGammaEventToActive(active, gammaEvent, slug){
    const market = findGammaMarketBySlug(gammaEvent, slug);
    if (!market) return active;
    return {
        ...active,
        market: {
            ...(active?.market || {}),
            slug: market?.slug || active?.market?.slug || slug,
            title: market?.question || active?.market?.title,
            question: market?.question || active?.market?.question,
        },
    };
}

function preferBestCurrent(primaryCur, fallbackCur){
    const pUp = normalizedMid(primaryCur, 'up');
    const fUp = normalizedMid(fallbackCur, 'up');
    // If primary is missing or pinned at 0 while fallback has a real value, use fallback.
    if (fUp !== null && fUp > 0 && (pUp === null || pUp <= 0)) return fallbackCur;
    if (currentLooksUsable(primaryCur)) return primaryCur;
    if (currentLooksUsable(fallbackCur)) return fallbackCur;
    return primaryCur || fallbackCur || {};
}

function normalizeOutcomeLabel(v, i){
    const s = String(v || '').trim();
    if (!s) return i === 0 ? 'Yes' : (i === 1 ? 'No' : `Outcome ${i+1}`);
    return s;
}

function findPredictionOutcomes(payload){
    const seen = [];
    const queue = [payload];
    while (queue.length){
        const cur = queue.shift();
        if (!cur || typeof cur !== 'object') continue;
        if (Array.isArray(cur)){
            cur.forEach(v => queue.push(v));
            continue;
        }
        const keys = Object.keys(cur);
        const hasLabel = ('label' in cur) || ('name' in cur) || ('title' in cur);
        const hasProb = ('probability' in cur) || ('price' in cur) || ('lastPrice' in cur) || ('value' in cur);
        if (hasLabel && hasProb){
            const label = cur.label || cur.name || cur.title;
            const raw = cur.probability ?? cur.price ?? cur.lastPrice ?? cur.value;
            const num = Number(raw);
            if (Number.isFinite(num)){
                const pct = num > 1 ? num : (num * 100);
                seen.push({ label: String(label || ''), pct: Math.max(0, Math.min(100, pct)) });
            }
        }
        keys.forEach(k => queue.push(cur[k]));
    }
    const byLabel = new Map();
    for (const o of seen){
        const key = o.label.trim().toLowerCase();
        if (!key) continue;
        if (!byLabel.has(key)) byLabel.set(key, o);
    }
    return Array.from(byLabel.values()).slice(0, 2);
}

function renderPredictionMarketCard(host, slug, payload){
    const root = (payload && typeof payload === 'object') ? payload : {};
    const title = String(
        root?.event?.title ||
        root?.event?.name ||
        root?.title ||
        root?.name ||
        slug || 'Today\'s market'
    ).trim();
    const outcomes = findPredictionOutcomes(root);
    const rows = outcomes.length ? outcomes : [{label:'Yes', pct:50},{label:'No', pct:50}];
    const src = `https://polymarket.com/event/${encodeURIComponent(slug)}?utm_source=yahoo_finance&utm_medium=referral`;
    host.innerHTML = `
        <div class="yahoo-market-card">
            <div class="ym-head">
                <div class="ym-title">${title}</div>
                <a class="ym-link" href="${src}" target="_blank" rel="noopener">Powered by Polymarket</a>
            </div>
            <div class="ym-rows">
                ${rows.map((o, i)=>`
                    <div class="ym-row">
                        <div class="ym-row-top">
                            <span>${normalizeOutcomeLabel(o.label, i)}</span>
                            <span>${Number(o.pct).toFixed(1)}%</span>
                        </div>
                        <div class="ym-bar"><span style="width:${Math.max(0, Math.min(100, Number(o.pct)||0))}%"></span></div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
}

// Keep the preview switch outside the chart so live redraws preserve its state.
const tradeLabelToggle = document.getElementById('show-trade-labels');
tradeLabelToggle?.addEventListener('change',event=>syncTradeLabelToggles(event.currentTarget));

const chartStates = new WeakMap();
const chartSeries = new Map();
const btcCurrency = new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',maximumFractionDigits:0});
const chartDayLabel = new Intl.DateTimeFormat(undefined,{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
function shiftChartDay(date,offset){
    return new Date(Date.parse(date+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10);
}
function marketChartState(host){
    if(!chartStates.has(host)) chartStates.set(host,{selectedDate:null,mode:'polymarket',selectedTrade:null});
    return chartStates.get(host);
}
function chartIsDemo(host){
    return host.id==='test-polymarket-host' || (isAdmin && testFakeDataEnabled && isTestAccount($('#user-account')?.value));
}
function useSelectedChart(host){
    const state=marketChartState(host);
    return Boolean(state.selectedDate || state.mode==='bitcoin' || chartIsDemo(host));
}
function renderChartControls(host,active){
    const state=marketChartState(host);
    const shell=host.parentElement;
    if(!state.datePicker){
        shell.classList.add('market-chart-layout');
        const header=document.createElement('div');
        header.className='market-session-controls';
        header.innerHTML='<select aria-label="Market day" tabindex="-1"></select><input type="date" aria-label="Market opening date" tabindex="-1" class="market-calendar-anchor">';
        const footer=document.createElement('div');
        footer.className='market-series-switch';
        footer.setAttribute('role','group');
        footer.setAttribute('aria-label','Chart type');
        footer.innerHTML='<button type="button" data-series="polymarket">Polymarket</button><button type="button" data-series="bitcoin">Bitcoin</button>';
        state.datePicker=header.querySelector('select');
        state.calendar=header.querySelector('input');
        state.rebuildDays=enhanceSelect(state.datePicker);
        const dropdown=header.querySelector('.app-select');
        const trigger=dropdown.querySelector('button');
        state.trigger=trigger;
        state.seriesButtons=[...footer.querySelectorAll('button')];
        state.datePicker.onchange=()=>{
            const date=state.datePicker.value;
            if(date!=='calendar') return selectChartDay(host,date || null);
            // Keep the selected market if the calendar is dismissed.
            state.datePicker.value=state.selectedDate || '';
            const calendar=state.calendar;
            calendar.value=shiftChartDay(state.selectedDate || state.activeDate,-1);
            queueMicrotask(()=>{
                try {
                    if(calendar.showPicker){
                        calendar.showPicker();
                        return;
                    }
                } catch { /* Fall back to editing the date in the same space. */ }
                calendar.classList.remove('market-calendar-anchor');
                dropdown.hidden=true;
                calendar.focus();
            });
        };
        const closeCalendar=()=>{
            state.calendar.classList.add('market-calendar-anchor');
            dropdown.hidden=false;
        };
        state.calendar.onblur=closeCalendar;
        state.calendar.onkeydown=event=>{
            if(event.key==='Escape'){closeCalendar();trigger.focus();}
        };
        state.calendar.onchange=()=>{
            const date=state.calendar.value;
            if(!date || !state.calendar.validity.valid) return;
            closeCalendar();
            trigger.focus();
            selectChartDay(host,shiftChartDay(date,1));
        };
        if(host.id==='test-polymarket-host'){
            host.addEventListener('click',event=>{
                if(event.target.closest('.market-retry')) loadSelectedChart(host,true);
            });
        }
        for(const button of state.seriesButtons){
            button.onclick=()=>{
                if(state.mode===button.dataset.series) return;
                state.mode=button.dataset.series;
                selectChartDay(host,state.selectedDate,state.selectedTrade);
            };
        }
        const heading=shell.parentElement.querySelector('.market-heading-row h3');
        heading.classList.add('market-heading-label');
        heading.textContent='Market chart';
        heading.after(header);
        shell.append(footer);
    }
    state.activeDate=active?.active_date || (active?.is_active!==false ? active?.date : null) || state.activeDate;
    // A live refresh must not replace the menu while someone is using it.
    const dayKey=`${state.activeDate}/${state.selectedDate}`;
    if(state.dayKey!==dayKey){
        state.dayKey=dayKey;
        const days=state.activeDate ? Array.from({length:7},(_,i)=>shiftChartDay(state.activeDate,-i-1)) : [];
        if(state.selectedDate && !days.includes(state.selectedDate)) days.push(state.selectedDate);
        const options=[new Option('Today’s market','')];
        if(state.activeDate){
            state.calendar.max=shiftChartDay(state.activeDate,-1);
            options.push(new Option('Choose opening date…','calendar'));
        }
        for(const date of days){
            const open=new Date(shiftChartDay(date,-1)+'T12:00:00Z');
            const close=new Date(date+'T12:00:00Z');
            options.push(new Option(chartDayLabel.formatRange(open,close),date));
        }
        state.datePicker.replaceChildren(...options);
        state.datePicker.value=state.selectedDate || '';
        state.rebuildDays();
        state.trigger.setAttribute('aria-label',`Market day, ${state.datePicker.selectedOptions[0].textContent}`);
    }
    for(const button of state.seriesButtons) button.setAttribute('aria-pressed',String(state.mode===button.dataset.series));
}
async function selectChartDay(host,date,tradeKey=null){
    if(!host) return;
    const state=marketChartState(host);
    state.selectedDate=date && date!==state.activeDate ? date : null;
    state.selectedTrade=tradeKey;
    state.controller?.abort();
    renderChartControls(host);
    if(host.id==='test-polymarket-host' || useSelectedChart(host)){
        if(host.id==='polymarket-embed-host') stopMarketLiveUpdates();
        return loadSelectedChart(host,true);
    }
    return updateLegacyPolymarketEmbed({showLoading:true});
}
async function sessionSeries(active,mode,request){
    const key=`${active.date}:${mode}`;
    const cached=chartSeries.get(key);
    if(cached && cached.live===active.is_active &&
        Date.now()-cached.at < (active.is_active ? MARKET_LIVE_REFRESH_MS/2 : 300000)) return cached.series;
    const path=mode==='bitcoin'?'market/btc-day':'prices/day';
    const series=await request(`/api/${path}?date=${encodeURIComponent(active.date)}`);
    if(series.date!==active.date) throw new Error('Wrong market day');
    if(series.points?.length){
        chartSeries.set(key,{series,at:Date.now(),live:active.is_active});
        if(chartSeries.size>24) chartSeries.delete(chartSeries.keys().next().value);
    }
    return series;
}
function closingOdds(series){
    const end=series.points?.at(-1);
    return {up:{mid:end?.up},down:{mid:end?.down}};
}
async function chartComparison(active,bitcoin,request){
    if(bitcoin){
        if(active.is_active){
            const quote=await request('/api/prices/current').catch(()=>null);
            if(quote?.date===active.date && currentLooksUsable(quote)) return quote;
        }
        return closingOdds(await sessionSeries(active,'polymarket',request));
    }
    const history=await sessionSeries(active,'bitcoin',request);
    const first=history.points?.[0], last=history.points?.at(-1);
    // A partial history may start late or end early. Only compare actual session endpoints.
    if(!Number.isFinite(first?.usd) || !Number.isFinite(last?.usd) ||
        Date.parse(first.ts)!==Date.parse(history.open_utc) ||
        Date.parse(last.ts)!==Date.parse(history.close_utc)) return null;
    return {change:last.usd-first.usd};
}
async function loadSelectedChart(host,showLoading=false){
    if(!host) return;
    const state=marketChartState(host);
    const {selectedDate,mode}=state;
    const isTest=host.id==='test-polymarket-host';
    const demoMode=chartIsDemo(host);
    const account=isTest?'test-preview':$('#user-account')?.value;
    const scope=JSON.stringify([demoMode,account,selectedDate,mode]);
    if(!showLoading && state.controller && state.scope===scope) return;
    state.controller?.abort();
    const controller=new AbortController();
    state.controller=controller;
    state.scope=scope;
    const {signal}=controller;
    const bitcoin=mode==='bitcoin';
    const request=async(url)=>{
        const result=await fetch(url,{headers:authHeaders(),signal,cache:'no-store'});
        if(!result.ok) throw new Error(`Market request failed (${result.status})`);
        return result.json();
    };
    if(showLoading){
        renderChartControls(host);
        setMarketHostLoading(host);
    }
    try{
        let active,series,prices,btcChange,trades,comparison;
        let fillsUnavailable=false;
        if(demoMode){
            const demo=getTestPreviewData(selectedDate ? shiftChartDay(selectedDate,-1) : '');
            active=demo.active;
            series={points:demo.points,source:bitcoin?'Demo BTC/USD':null};
            prices=demo.prices;
            btcChange=demo.btcChange;
            trades=demo.trades;
            renderDemoActivity(demo,isTest?'test':'user');
        }else{
            active=await request('/api/active-market'+(selectedDate ? '?date='+encodeURIComponent(selectedDate) : '')).catch(error=>{
                if(!bitcoin || signal.aborted) throw error;
                const et=tzParts('America/New_York',new Date());
                const today=new Date(Date.UTC(et.year,et.month-1,et.day)).toISOString().slice(0,10);
                const activeDate=shiftChartDay(today,et.hour>=12 ? 1 : 0);
                const date=selectedDate || activeDate;
                return {date,active_date:activeDate,is_active:date===activeDate,market:{title:'Bitcoin spot price'}};
            });
            // The secondary price feed can be slow or offline. Let the main plot render independently.
            comparison=chartComparison(active,bitcoin,request).catch(()=>null);
            series=await sessionSeries(active,mode,request);
            if(!bitcoin) prices=closingOdds(series);
            active={...active,open_utc:series.open_utc || active.open_utc,close_utc:series.close_utc || active.close_utc};
            if(!bitcoin) active.market={...active.market,historySource:series.history_source};
            try{
                trades=await loadChartTradeSession(active.date,signal);
            }catch(error){
                if(signal.aborted) throw error;
                trades=[];
                fillsUnavailable=true;
            }
        }
        if(signal.aborted || demoMode!==chartIsDemo(host) || (!isTest && account!==$('#user-account')?.value)) return;
        renderChartControls(host,active);
        if(!series.points?.length) throw new Error('No market history available');
        const slug=active.market?.slug;
        if(!slug && !bitcoin) throw new Error('No market history available');
        renderLocalGraphCard(host,slug,active,series,prices,btcChange,active.is_active,{
            selectedChart:true,bitcoin,trades,comparison,fullMarketWindow:demoMode || !active.is_active,
            stageId:isTest?'test-ym-graph-stage':undefined,
            labelToggle:document.getElementById(isTest?'test-show-trade-labels':'show-trade-labels')
        });
        if(fillsUnavailable){
            const status=document.createElement('p');
            status.className='market-trade-status';
            status.setAttribute('role','status');
            status.textContent='Trade markers are temporarily unavailable.';
            host.append(status);
        }
    }catch(error){
        if(!signal.aborted) setMarketError(host,error.message==='No market history available' ? error.message : 'Chart data is temporarily unavailable.');
    }finally{
        if(state.controller===controller){
            state.controller=null;
            clearMarketLoadingState(host);
            if(!signal.aborted && !selectedDate && !isTest && !marketLiveTimer && $('#page-user')?.classList.contains('active')){
                marketLiveTimer=setInterval(()=>updateLegacyPolymarketEmbed({showLoading:false,setupLive:false}),MARKET_LIVE_REFRESH_MS);
            }
        }
    }
}

function renderLocalGraphCard(host, slug, active, daySeries, prices, btcChange, livePrice=true, options={}){
    if(!options.selectedChart && useSelectedChart(host)) return;
    renderChartControls(host,active);
    const bitcoin=options.bitcoin;
    const originalLayout = document.documentElement.dataset.layout === 'original';
    const title = bitcoin
        ? 'Bitcoin · USD'
        : String(active?.market?.question || active?.market?.title || slug || 'Daily market').trim();
    const marketUrl = slug ? `https://polymarket.com/event/${encodeURIComponent(slug)}` : 'https://polymarket.com';
    function chancePercent(quote){
        const down=normalizedMid(quote,'down');
        const up=normalizedMid(quote,'up') ?? (down===null ? null : 1-down);
        return up!==null && up>=0 && up<=1 ? up*100 : null;
    }
    const upPct=chancePercent(prices);
    if (!bitcoin && upPct===null) {
        throw new Error('Missing or invalid up.mid price');
    }
    function renderComparison(target,quote){
        if(bitcoin){
            const chance=chancePercent(quote);
            target.textContent=chance===null ? 'UP —' : `${chance.toFixed(0)}% chance`;
            target.setAttribute('aria-label',chance===null ? 'UP probability unavailable' : `${chance.toFixed(0)}% chance of UP on Polymarket`);
            return;
        }
        const move=quote?.market_date && quote.market_date!==active.date ? null : toFiniteNumber(quote?.change);
        if(move===null){
            target.textContent='BTC —';
            target.setAttribute('aria-label','Bitcoin change unavailable');
            return;
        }
        const amount=btcCurrency.format(Math.abs(move));
        target.classList.toggle('neg',move<0);
        target.classList.toggle('pos',move>0);
        target.setAttribute('aria-label',`Bitcoin ${move<0?'down':move>0?'up':'unchanged'} ${amount}`);
        if(originalLayout || !move){
            target.textContent=`BTC ${move<0?'-':move>0?'+':''}${amount}`;
        }else{
            target.innerHTML='<span class="ym-btc-label" aria-hidden="true">BTC</span><svg class="ym-btc-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5.5 8.5 10 4l4.5 4.5" /></svg>';
            target.append(amount);
        }
    }

    const pts = Array.isArray(daySeries?.points) ? daySeries.points : [];
    const safeTitle = title.replace(/[&<>"']/g, (char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const nowMs = Date.now();
    const requestedCloseMs=Date.parse(active?.close_utc||active?.market?.close_utc);
    const pointCutoff=options.fullMarketWindow&&Number.isFinite(requestedCloseMs)?requestedCloseMs:nowMs;
    const normalized = pts
        .map((p)=>{
            const ts = String(p?.ts || '');
            const t = Date.parse(ts);
            if(bitcoin) return {ts,t,up:toFiniteNumber(p?.usd)};
            const upRaw = toFiniteNumber(p?.up);
            const downRaw = toFiniteNumber(p?.down);
            let up = upRaw;
            if (up === null && downRaw !== null){
                const downNorm = downRaw > 1 ? (downRaw / 100) : downRaw;
                up = 1 - downNorm;
            }
            if (up !== null && up > 1) up = up / 100;
            return { ts, up, t };
        })
        .filter((p)=>Number.isFinite(p.up))
        .filter((p)=>Number.isFinite(p.t))
        .filter((p)=>p.t <= (pointCutoff + 60 * 1000))
        .sort((a,b)=>a.t-b.t);

    const W = 980;
    const H = 228;
    const PAD_T = 12;
    const PAD_B = 26;
    const PAD_L = 8;
    const PAD_R = bitcoin ? 80 : 58;
    const experimentalChart = document.documentElement.dataset.layout === 'experimental';
    const btcValues=bitcoin ? normalized.map(point=>point.up) : [];
    const low=btcValues.length ? Math.min(...btcValues) : 0;
    const high=btcValues.length ? Math.max(...btcValues) : 100;
    const step=bitcoin ? 10**Math.floor(Math.log10(Math.max(20,(high-low)/3))) : 25;
    const minY = bitcoin ? Math.floor(low/step)*step-step : 0;
    const maxY = bitcoin ? Math.ceil(high/step)*step+step : 100;
    const n = normalized.length;
    const pctValue = (v)=> {
        const p = Number(v);
        if(bitcoin) return p;
        if (!Number.isFinite(p)) return 0;
        return Math.max(0, Math.min(100, p > 1 ? p : (p * 100)));
    };
    const toY = (v)=> {
        const clamped = pctValue(v);
        const t = (clamped - minY) / (maxY - minY);
        return Math.round(PAD_T + (1 - t) * (H - PAD_T - PAD_B));
    };

    // Resolve the two noons separately. A market crossing DST can last 23 or 25 hours.
    const timeZone = userTimezone;
    const eastern = 'America/New_York';
    const marketDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(active?.date || '');
    const localNow = tzParts(eastern,new Date(nowMs));
    const [year,month,day] = marketDate ? marketDate.slice(1).map(Number)
        : [localNow.year,localNow.month,localNow.day + (localNow.hour >= 12 ? 1 : 0)];
    const suppliedOpen = Date.parse(active?.open_utc || active?.market?.open_utc);
    const suppliedClose = requestedCloseMs;
    const openMs = Number.isFinite(suppliedOpen) ? suppliedOpen : utcMsForWall(eastern,year,month-1,day-1,12);
    const closeMs = Number.isFinite(suppliedClose) ? suppliedClose : utcMsForWall(eastern,year,month-1,day,12);
    const footerTime = new Intl.DateTimeFormat([], {timeZone,hour:'numeric',minute:'2-digit',timeZoneName:'short'});

    function rangeBounds(){
        // Deliberately end at "now", not the scheduled market close.  The
        // visible range expands through the day while retaining its 9 AM PT
        // (noon ET) market-open anchor.
        return { startMs: openMs, endMs: options.fullMarketWindow ? closeMs : Math.min(nowMs,closeMs) };
    }

    function pointsForRange(){
        if (!n){
            const b = rangeBounds();
            return { points: [], ...b };
        }
        const b = rangeBounds();
        const window = normalized.filter((p)=>p.t >= b.startMs && p.t <= (b.endMs + 60 * 1000));
        return { points: window, ...b };
    }

    const axisTime = new Intl.DateTimeFormat([], {timeZone,hour:'numeric',minute:'2-digit'});
    function labelFor(ts){ return axisTime.format(ts).replace(':00',''); }

    const hoverFormatter = new Intl.DateTimeFormat([], {timeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
    function hoverTime(ts){ return hoverFormatter.format(ts); }

    function chartMarkup(data, bounds){
        const m = data.length;
        const startMs = Number(bounds?.startMs || Date.now() - 3600000);
        const endMs = Math.max(startMs + 1000, Number(bounds?.endMs || Date.now()));
        const xForTs = (ts)=>{
            const t = Math.max(startMs, Math.min(endMs, Number(ts) || startMs));
            const ratio = (t - startMs) / Math.max(1, endMs - startMs);
            return PAD_L + ratio * (W - PAD_L - PAD_R);
        };
        const gapLimit = daySeries.source==='Demo BTC/USD' ? 130000 : 90000;
        const path = m ? data.map((p, i)=>`${i===0 || (bitcoin && p.t-data[i-1].t>gapLimit)?'M':'L'}${xForTs(p.t)},${toY(p.up)}`).join(' ') : '';
        const lastX = m ? xForTs(data[m - 1].t) : xForTs(endMs);
        const lastY = m ? toY(data[m - 1].up) : toY(upPct);
        const yTicks = bitcoin ? Array.from({length:5},(_,i)=>maxY-i*(maxY-minY)/4) : experimentalChart ? [100,75,50,25,0] : [100,80,60,40,20,0];
        const tickValue=value=>bitcoin ? btcCurrency.format(value) : value+'%';
        const gridMarkup = yTicks.map((value)=>`<line x1="${PAD_L}" y1="${toY(value)}" x2="${W-PAD_R}" y2="${toY(value)}" class="ym-grid${experimentalChart&&value===50?' ym-grid-mid':''}"></line>`).join('');
        const svgYLabels = experimentalChart ? '' : yTicks.map((value)=>`<text x="${W-PAD_R+8}" y="${toY(value)+4}" class="ym-ylabel">${tickValue(value)}</text>`).join('');
        const htmlYLabels = experimentalChart ? `<div class="ym-ylabels" aria-hidden="true">${yTicks.map((value)=>`<span style="top:${(toY(value)/H)*100}%">${tickValue(value)}</span>`).join('')}</div>` : '';
        const tickRatios = [0, .375, .75, 1];
        const ticks = tickRatios.map((r)=>{
            const ts = startMs + r * (endMs - startMs);
            return r === 1 && active?.is_active !== false && !options.fullMarketWindow ? 'Now' : labelFor(ts);
        });
        return `
            <div class="ym-graph-stage" id="${options.stageId || 'ym-graph-stage'}">
                <svg class="ym-graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="${bitcoin?'Bitcoin spot price graph':'Market probability graph'}">
                    ${gridMarkup}
                    ${path ? `<path d="${path}" class="ym-line up"></path>` : ''}
                    ${svgYLabels}
                </svg>
                ${m ? `<span class="ym-current-point" aria-hidden="true" style="left:${(lastX/W)*100}%;top:${(lastY/H)*100}%"></span>` : ''}
                <div class="ym-trades"></div>
                ${htmlYLabels}
                <div class="ym-hover-line hidden" id="ym-hover-line"></div>
                <div class="ym-hover-dot hidden" id="ym-hover-dot"></div>
                <div class="ym-tooltip hidden" id="ym-tooltip"></div>
                ${m ? '' : `<div class="ym-chart-empty">${livePrice ? 'Price history unavailable · latest quote shown above' : 'No price history is available yet'}</div>`}
            </div>
            <div class="ym-xlabels">
                ${experimentalChart ? ticks.map((tick,i)=>`<span style="left:${tickRatios[i]*100}%">${tick}</span>`).join('') : ticks.map((tick)=>`<span>${tick}</span>`).join('')}
            </div>
            <div class="ym-market-foot"><span>${bitcoin ? 'Bitcoin spot · USD'+(daySeries.coverage==='partial'?' · Partial history':'') : active?.market?.historySource === 'local' && normalized.length ? `Partial history since ${footerTime.format(normalized[0].t)}` : active?.market?.historySource === 'polymarket-stale' ? 'History refresh delayed · showing saved observations' : `Daily market · closes ${footerTime.format(closeMs)}`}</span><span class="ym-market-state">${active?.is_active===false || active?.market?.closed ? 'Market closed' : 'Market open'}</span></div>
        `;
    }

    const sourceLink = host.closest('.market-panel')?.querySelector('.market-source') || document.querySelector('.market-source');
    if (sourceLink){ sourceLink.href = marketUrl; sourceLink.textContent = 'View on Polymarket ↗'; }
    host.innerHTML = `
        <div class="yahoo-market-card yahoo-graph-card">
            <div class="ym-market-title-row">
                <span class="ym-bitcoin" aria-hidden="true">₿</span>
                <a class="ym-market-title" href="${marketUrl}" target="_blank" rel="noopener">${safeTitle}</a>
            </div>
            <div class="ym-topline">
                <div class="ym-legend">
                    <span class="ym-dot"></span>
                    <span class="ym-main" id="ym-main"></span>
                    <span class="ym-delta hidden" id="ym-delta"></span>
                </div>
                <span class="ym-comparison ${bitcoin?'ym-up-chance':'ym-btc-move'}"></span>
            </div>
            <div class="ym-graph-wrap" id="ym-graph-wrap"></div>
        </div>
    `;

    const graphWrap = host.querySelector('#ym-graph-wrap');
    const main = host.querySelector('#ym-main');
    const deltaEl = host.querySelector('#ym-delta');
    const comparison=host.querySelector('.ym-comparison');
    if(options.comparison){
        options.comparison.then(quote=>{
            if(host.contains(comparison)) renderComparison(comparison,quote);
        });
    }else{
        renderComparison(comparison,bitcoin?prices:btcChange);
    }

    function bindHover(data, bounds){
        const stage = graphWrap?.querySelector(`#${options.stageId || 'ym-graph-stage'}`);
        const line = graphWrap?.querySelector('#ym-hover-line');
        const dot = graphWrap?.querySelector('#ym-hover-dot');
        const tip = graphWrap?.querySelector('#ym-tooltip');
        if (!stage || !line || !dot || !tip || !data.length) return;

        const startMs = Number(bounds?.startMs || Date.now() - 3600000);
        const endMs = Math.max(startMs + 1000, Number(bounds?.endMs || Date.now()));
        const overlay = stage.querySelector('.ym-trades');
        const sessionDay = new Date(startMs).toISOString().slice(0,10);
        const xRatio = t => (PAD_L + (t-startMs)/(endMs-startMs)*(W-PAD_L-PAD_R))/W;
        const markers = new Map();
        const fillTime = new Intl.DateTimeFormat([],{
            timeZone,timeZoneName:'short',month:'short',day:'numeric',
            hour:'numeric',minute:'2-digit',second:'2-digit'
        });
        let selected = null;
        // Always anchor to the displayed UP curve, including fills of DOWN shares.
        function drawTrades(){
            if (!stage.isConnected) return;
            const previous = marketChartState(host).selectedTrade || linkedTradeKey;
            hideHover();
            overlay.replaceChildren();
            markers.clear();
            const width = stage.clientWidth;
            if (!width) return;
            let i = 0;
            for (const trade of [...(options.trades || currentActivityTrades)].sort((a,b)=>Date.parse(a.ts)-Date.parse(b.ts))){
                const t = Date.parse(trade.ts);
                if (!Number.isFinite(t) || t < startMs || t > endMs || t >= closeMs) continue;
                const match = /^(BUY|SELL)_(UP|DOWN)$/i.exec(trade.event);
                if (!match) continue;
                const side = match[2].toUpperCase();
                const token = side === 'UP' ? active.up_id : active.down_id;
                if (token && trade.token_id && String(token) !== String(trade.token_id)) continue;
                if (trade.market_slug && trade.market_slug !== slug) continue;
                if (trade.session_anchor && trade.session_anchor !== sessionDay) continue;
                while (i+1 < data.length && data[i+1].t <= t) i++;
                const a = data[i], b = data[i+1] || a;
                if(bitcoin && (t<a.t || (a===b && t>a.t) || (b.t-a.t>(daySeries.source==='Demo BTC/USD' ? 130000 : 90000) && t!==a.t))) continue;
                const fraction = b.t === a.t ? 0 : Math.max(0,(t-a.t)/(b.t-a.t));
                const y = (toY(a.up) + fraction * (toY(b.up)-toY(a.up)))/H;
                const x = xRatio(t);
                const display = tradeDisplay(trade);
                const pin = document.createElement('span');
                pin.className = 'ym-fill ' + display.action;
                pin.style.left = x*100 + '%';
                pin.style.top = y*100 + '%';
                overlay.append(pin);
                markers.set(trade.key,{trade,display,x,y,pin,side});
            }
            positionLabels([...markers.values()],width,stage.clientHeight);
            if (markers.has(previous)) showTrade(markers.get(previous),false);
        }
        // Spread only the labels. A leader connects each label to its true
        // execution time, even if several fills landed on the same pixel.
        function positionLabels(items,width,height){
            if (!items.length) return;
            const available = Math.max(1,width - 35);
            const labels = options.labelToggle?.checked ?? tradeLabelToggle?.checked ?? true;
            // In dots-only mode give overlapping trades small adjacent scrub
            // targets without leaving the full label hit areas on the plot.
            const slot = Math.min(labels ? 52 : 14,available/items.length);
            const packs = [];
            let cluster;
            for (const item of items){
                const px = item.x*width;
                // Only count overlapping pins together. An unrelated label
                // nudged aside by a cluster is still an independent trade.
                if (!cluster || px-cluster.start > 12) cluster = {start:px,count:0};
                item.cluster = cluster;
                item.index = cluster.count++;

                const pack = {items:[item],sum:px};
                for (;;) {
                    const count = pack.items.length;
                    const span = count === 1 && slot >= 48 ? 82 : slot*count;
                    pack.left = Math.max(0,Math.min(available-span,pack.sum/count-span/2));
                    pack.right = pack.left+span;
                    const last = packs.at(-1);
                    if (!last || last.right <= pack.left) break;
                    packs.pop();
                    pack.sum += last.sum;
                    pack.items.unshift(...last.items);
                }
                packs.push(pack);
            }
            for (const pack of packs){
                const count = pack.items.length;
                const step = (pack.right-pack.left)/count;
                if (!labels){
                    pack.items.forEach((item,i)=>{
                        item.cx = pack.left + (i+.5)*step;
                        item.cy = item.y*height;
                        item.step = step;
                        bindTradeFocus(item.pin,item);
                    });
                    continue;
                }
                let high = Math.min(...pack.items.map(m=>m.y))*height;
                let low = Math.max(...pack.items.map(m=>m.y))*height;
                for (const point of data){
                    const px = xRatio(point.t)*width;
                    if (px < pack.left || px > pack.right) continue;
                    const py = toY(point.up)/H*height;
                    high = Math.min(high,py);
                    low = Math.max(low,py);
                }
                const offset = count > 1 ? 42 : 26;
                const below = high < offset+14 && height-low > high;
                const cy = Math.max(13,Math.min(height-13,below ? low+offset : high-offset));
                pack.items.forEach((item,i)=>{
                    const {display,side,x,y} = item;
                    const cx = pack.left + (i+.5)*step;
                    const verb = display.action === 'buy' ? 'Buy' : 'Sell';
                    const arrow = side === 'UP' ? '↑' : '↓';
                    const label = step >= 80 ? display.label : step >= 45 ? verb+' '+arrow : step >= 30 ? verb[0]+arrow : step >= 18 ? arrow : '';
                    const tag = tradeText('ym-fill-label '+display.action,label);
                    bindTradeFocus(tag,item);
                    tag.style.left = cx+'px';
                    tag.style.top = cy+'px';
                    if (step >= 80) tag.classList.add('full');
                    else tag.style.width = Math.max(1,step-(step < 18 ? 1 : 6))+'px';
                    const leader = document.createElement('span');
                    leader.className = 'ym-leader '+display.action;
                    const dx = cx - x*width, dy = cy - y*height;
                    leader.style.left = x*width+'px';
                    leader.style.top = y*height+'px';
                    leader.style.width = Math.hypot(dx,dy)+'px';
                    leader.style.transform = 'rotate('+Math.atan2(dy,dx)+'rad)';
                    overlay.append(leader,tag);
                    Object.assign(item,{cx,cy,tag,leader,step,below});
                });
            }
        }
        function bindTradeFocus(target,item){
            const {display,trade} = item;
            target.tabIndex = 0;
            target.setAttribute('role','img');
            target.setAttribute('aria-label',[display.label,fillTime.format(new Date(trade.ts)),display.quantity,display.amount].join(', '));
            target.addEventListener('focus',()=>showTrade(item));
            target.addEventListener('blur',hideHover);
        }
        function clearTrade(){
            selected?.pin.classList.remove('linked');
            selected?.tag?.classList.remove('linked');
            selected?.leader?.classList.remove('linked');
            selected = null;
            linkActivity(null);
        }
        function showTrade(item,reveal=true){
            if (item === selected) return;
            clearTrade();
            selected = item;
            const {trade,display,pin,tag,leader,index,cluster,cy,y,below} = item;
            pin.classList.add('linked');
            linkActivity(trade.key,reveal);
            line.classList.add('hidden');
            dot.classList.add('hidden');
            if (!tag){
                tip.classList.add('hidden');
                return;
            }
            tag.classList.add('linked');
            leader.classList.add('linked');
            const time = (trade.time_source === 'recorded' ? 'Recorded ' : '') + fillTime.format(new Date(trade.ts));
            tip.replaceChildren(tradeText('fill-action ' + display.action,display.label),
                tradeText('fill-position',cluster.count > 1 ? (index+1) + ' of ' + cluster.count : ''),
                tradeText('fill-time',time),
                tradeText('fill-quantity',display.quantity),tradeText('fill-total',display.amount));
            if (currentActivityAccount === '*' && trade.account) tip.append(tradeText('fill-owner',trade.account));
            tip.classList.add('ym-fill-details');
            tip.classList.remove('hidden');
            const w = stage.clientWidth, h = stage.clientHeight, height = tip.offsetHeight;
            const half = tip.offsetWidth / 2 + 4;
            // The label can move away from its pin in a cluster. Anchor to the pin.
            const center = Math.max(half, Math.min(w - half, item.x * w));
            const aboveY = Math.min(cy - 20, y * h - 14) - height;
            const belowY = Math.max(cy + 20, y * h + 14);
            const occupied = [];
            for (const marker of markers.values()){
                const pinX = marker.x * w, pinY = marker.y * h;
                const radius = marker.tag ? marker.tag.offsetWidth / 2 : 0;
                // Include the entire connector between a spread label and its pin.
                if (Math.max(pinX + 8, marker.cx + radius) < center - half ||
                    Math.min(pinX - 8, marker.cx - radius) > center + half) continue;
                occupied.push({
                    top: Math.min(marker.cy - 12, pinY - 8) - 6,
                    bottom: Math.max(marker.cy + 12, pinY + 8) + 6
                });
            }
            const preferred = below ? belowY : aboveY;
            const candidates = [aboveY, belowY, 4, h - height - 4];
            let bestTop = 4, bestScore = Infinity;
            for (const candidate of candidates){
                const top = Math.max(4, Math.min(h - height - 4, candidate));
                const overlap = occupied.reduce((sum, area) => sum +
                    Math.max(0, Math.min(top + height, area.bottom) - Math.max(top, area.top)), 0);
                const score = overlap * h + Math.abs(top - preferred);
                if (score < bestScore){
                    bestScore = score;
                    bestTop = top;
                }
            }
            tip.style.left = center + 'px';
            tip.style.top = bestTop + 'px';
            tip.style.bottom = 'auto';
        }
        function hitTrade(cursor,py,rect){
            // Adjacent hover zones meet halfway between labels. Handle touch
            // coordinates directly because a captured pointer keeps its target.
            let lane = null, nearest = null, distance = 9;
            let connector = null, bestSquared = 7*7;
            for (const item of markers.values()){
                const dx = Math.abs(cursor-item.cx);
                const pinX = item.x*rect.width, pinY = item.y*rect.height;
                if (item.leader){
                    // Pick the nearest segment where several slanted leaders converge.
                    const vx = item.cx-pinX, vy = item.cy-pinY;
                    const t = Math.max(0,Math.min(1,((cursor-pinX)*vx+(py-pinY)*vy)/(vx*vx+vy*vy || 1)));
                    const squared = (cursor-pinX-t*vx)**2 + (py-pinY-t*vy)**2;
                    if (squared < bestSquared){connector = item; bestSquared = squared;}
                }
                if (dx <= item.step/2){
                    if (Math.abs(py-item.cy) <= (item.tag ? 12 : 18)) return item;
                    if (item.cluster.count > 1 && py >= Math.min(item.cy,pinY)-18 && py <= Math.max(item.cy,pinY)+18) lane = item;
                }
                const d = Math.abs(cursor-item.x*rect.width);
                if (d < distance){nearest = item; distance = d;}
            }
            if (connector && (!lane || distance > 5 || Math.abs(py-lane.y*rect.height) > 6)) return connector;
            if (nearest?.cluster.count === 1 && Math.abs(py-nearest.y*rect.height) < 12) return nearest;
            return lane || nearest;
        }
        let pointerFrame = 0;
        let pendingPointer = null;
        let activePointerType = 'mouse';
        let touchHoverTimer = 0;
        const hideHover = ()=>{
            if (stage.isConnected) clearTrade();
            if (pointerFrame) cancelAnimationFrame(pointerFrame);
            pointerFrame = 0;
            pendingPointer = null;
            if (touchHoverTimer) clearTimeout(touchHoverTimer);
            touchHoverTimer = 0;
            line.classList.add('hidden');
            dot.classList.add('hidden');
            tip.classList.add('hidden');
        };
        const drawHover = ()=>{
            pointerFrame = 0;
            if (!pendingPointer) return;
            const {clientX,clientY}=pendingPointer;
            const rect = stage.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const cursor = clientX-rect.left;
            const hit = hitTrade(cursor,clientY-rect.top,rect);
            if (hit) return showTrade(hit);
            if (selected) clearTrade();
            tip.classList.remove('ym-fill-details');
            tip.style.bottom = 'auto';
            const plotLeft = (PAD_L / W) * rect.width;
            const plotRight = ((W - PAD_R) / W) * rect.width;
            const x = Math.max(plotLeft, Math.min(plotRight, clientX - rect.left));
            const ratio = (x - plotLeft) / Math.max(1, plotRight - plotLeft);
            const targetTs = startMs + ratio * (endMs - startMs);
            let low=0,high=data.length-1;
            while(low<high){const mid=(low+high)>>1;if(data[mid].t<targetTs)low=mid+1;else high=mid;}
            const nearest=low>0&&Math.abs(data[low-1].t-targetTs)<=Math.abs(data[low].t-targetTs)?low-1:low;
            const p = data[nearest];
            const px = plotLeft + ((p.t-startMs)/Math.max(1,endMs-startMs))*(plotRight-plotLeft);
            const py = (toY(p.up) / H) * rect.height;
            const upValue = pctValue(p.up);
            const stamp = hoverTime(p.t);

            line.style.left = `${px}px`;
            dot.style.left = `${px}px`;
            dot.style.top = `${py}px`;
            const halfWidth = Math.min(116,rect.width/2);
            tip.textContent = `${stamp}  ${bitcoin ? btcCurrency.format(upValue) : upValue.toFixed(2)+'%'}`;
            tip.style.left = `${Math.max(halfWidth,Math.min(rect.width-halfWidth,px))}px`;
            tip.style.transform = 'translateX(-50%)';
            tip.style.top = `8px`;

            line.classList.remove('hidden');
            dot.classList.remove('hidden');
            tip.classList.remove('hidden');
        };
        const queueHover = (evt)=>{
            activePointerType = evt.pointerType || 'mouse';
            if (touchHoverTimer) clearTimeout(touchHoverTimer);
            touchHoverTimer = 0;
            pendingPointer={clientX:evt.clientX,clientY:evt.clientY};
            if(!pointerFrame) pointerFrame=requestAnimationFrame(drawHover);
        };
        stage.addEventListener('tradeschange', drawTrades);
        new ResizeObserver(drawTrades).observe(stage);
        stage.addEventListener('activityfocus',event=>{
            if (touchHoverTimer) clearTimeout(touchHoverTimer);
            const item = markers.get(event.detail);
            if (item) showTrade(item,false);
            else hideHover();
        });
        stage.addEventListener('pointerdown',queueHover,{passive:true});
        stage.addEventListener('pointermove', queueHover, {passive:true});
        stage.addEventListener('pointerenter', queueHover, {passive:true});
        stage.addEventListener('pointerup', ()=>{
            if (activePointerType === 'touch') touchHoverTimer = setTimeout(hideHover, 3000);
        });
        stage.addEventListener('pointerleave', ()=>{
            if (activePointerType === 'touch') {
                // Mobile browsers can leave the graph's hit area briefly while
                // a finger is scrubbing or the page is handing off a scroll.
                if (!touchHoverTimer) touchHoverTimer = setTimeout(hideHover, 650);
                return;
            }
            hideHover();
        });
        stage.addEventListener('pointercancel', ()=>{
            if (activePointerType === 'touch') {
                touchHoverTimer = setTimeout(hideHover, 650);
                return;
            }
            hideHover();
        });
    }

    const renderGraph = ()=>{
        const ranged = pointsForRange();
        const data = ranged.points;
        const last = data.length ? pctValue(data[data.length-1].up) : upPct;
        const openingPoint = data.length > 1 && data[0].t <= ranged.startMs + 2 * 60 * 1000 ? data[0] : null;
        const dlt = openingPoint ? last - pctValue(openingPoint.up) : null;
        if (main) main.textContent = bitcoin ? (data.length ? btcCurrency.format(last) : 'Price unavailable') : originalLayout ? `Up ${last.toFixed(0)}% chance` : `${last.toFixed(0)}% chance`;
        if (deltaEl){
            deltaEl.textContent = dlt === null ? '' : experimentalChart ? `${dlt < 0 ? '↘' : '↗'} ${dlt >= 0 ? '+' : ''}${dlt.toFixed(1)}%` : originalLayout ? `${dlt >= 0 ? '+' : ''}${dlt.toFixed(1)}%` : `${dlt >= 0 ? '+' : ''}${dlt.toFixed(1)} pp since open`;
            if(dlt!==null) deltaEl.setAttribute('aria-label',`${Math.abs(dlt).toFixed(1)} percentage point ${dlt<0?'decrease':'increase'} since market open`);
            if(bitcoin && dlt!==null){
                deltaEl.textContent=`${dlt<0?'−':'+'}${btcCurrency.format(Math.abs(dlt))}`;
                deltaEl.setAttribute('aria-label',`${btcCurrency.format(Math.abs(dlt))} ${dlt<0?'decrease':'increase'} since market open`);
            }
            deltaEl.classList.toggle('hidden', dlt === null);
            deltaEl.classList.toggle('pos', dlt !== null && dlt >= 0);
            deltaEl.classList.toggle('neg', dlt !== null && dlt < 0);
        }
        if (graphWrap) {
            graphWrap.innerHTML = chartMarkup(data, ranged);
            bindHover(data, ranged);
        }
    };
    renderGraph();
}

function stopMarketLiveUpdates(){
    if (marketLiveTimer){
        clearInterval(marketLiveTimer);
        marketLiveTimer = null;
    }
}

document.addEventListener('visibilitychange', ()=>{
    if (document.visibilityState !== 'visible' || !document.getElementById('page-user')?.classList.contains('active')) return;
    updateLegacyPolymarketEmbed({showLoading:false,setupLive:true,allowFastPath:true}).catch(()=>{});
});

async function fetchLocalMarketSeries(active, slug){
    const activeDate = String(active?.date || '');
    const optionalFetch=(url,timeoutMs)=>{
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),timeoutMs);
        return fetch(url,{headers:authHeaders(),signal:controller.signal,cache:'no-store'}).catch(()=>null).finally(()=>clearTimeout(timeout));
    };
    const dayPromise=optionalFetch(`/api/prices/day?date=${encodeURIComponent(activeDate)}`,12000);
    const gammaPromise=fetchPolymarketEventBySlug(slug).catch(()=>null);
    const btcPromise=optionalFetch('/api/market/btc-change',4500);
    const curResp=await optionalFetch('/api/prices/current',4500);
    const current=curResp?.ok?await curResp.json().catch(()=>({})):{};
    const quickCur=preferBestCurrent(current,null);
    if(currentLooksUsable(quickCur)){
        const quoteActive=applyGammaEventToActive(active,null,slug);
        const host=document.getElementById('polymarket-embed-host');
        if(host && !useSelectedChart(host) && host.dataset.marketLoading !== '1'){renderLocalGraphCard(host,slug,quoteActive,marketSeriesCache?.merged || {points:[]},quickCur,marketSeriesCache?.btcChange,true);clearMarketLoadingState(host);}
    }
    const [dayResp,gammaEvent,btcChangeResp]=await Promise.all([dayPromise,gammaPromise,btcPromise]);
    const day=dayResp?.ok?await dayResp.json().catch(()=>({})):{};
    const merged={
        points:Array.isArray(day?.points)?day.points:[],
        history_source:day?.history_source||'local',
        open_utc:day?.open_utc||active?.open_utc||null,
    };
    const gammaCur = currentFromGammaEvent(gammaEvent, slug);
    const bestCur = preferBestCurrent(current, gammaCur);
    const hasLivePrice = currentLooksUsable(bestCur);
    let displayPrice = bestCur;
    if (!hasLivePrice){
        const points = merged.points;
        const last = [...points].reverse().find((point)=>toFiniteNumber(point?.up) !== null || toFiniteNumber(point?.down) !== null);
        if (!last) throw new Error('No current quote or recorded market prices are available');
        let up = toFiniteNumber(last.up);
        let down = toFiniteNumber(last.down);
        if (up !== null && up > 1) up /= 100;
        if (down !== null && down > 1) down /= 100;
        if (up === null && down !== null) up = 1 - down;
        if (down === null && up !== null) down = 1 - up;
        displayPrice = {up:{mid:up}, down:{mid:down}};
    }
    const activeWithGamma = applyGammaEventToActive(active, gammaEvent, slug);
    activeWithGamma.open_utc = day?.open_utc || activeWithGamma.open_utc;
    activeWithGamma.close_utc = day?.close_utc || activeWithGamma.close_utc;
    activeWithGamma.market = {...(activeWithGamma.market || {}), historySource: day?.history_source || 'local'};
    const btcChange = btcChangeResp?.ok ? await btcChangeResp.json().catch(()=>null) : null;
    return { merged, cur: displayPrice, hasLivePrice, active: activeWithGamma, btcChange };
}

function formatMarketDate(value){
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
}

function renderPolymarketFallback(host, active){
    renderOfficialPolymarketEmbed(host, active);
}

        // Custom prediction-market card first; plain Polymarket embed is last-resort fallback.
async function updateLegacyPolymarketEmbed(opts = {}) {
    const showLoading = opts.showLoading !== false;
    const setupLive = opts.setupLive !== false;
    const allowFastPath = opts.allowFastPath !== false;
    const chartHost=document.getElementById('polymarket-embed-host');
    if(chartHost && useSelectedChart(chartHost)) return loadSelectedChart(chartHost,showLoading);
    if(chartHost) marketChartState(chartHost).controller?.abort();
    if (marketEmbedInFlight && !showLoading){
        marketEmbedQueuedOptions=opts;
        return;
    }
    marketEmbedInFlight = true;
    try {
        const host = document.getElementById('polymarket-embed-host');
        if (!host) return;
        host.style.width = '100%';
        host.style.maxWidth = '100%';
        host.style.height = 'auto';
        host.style.minHeight = '0';
        host.style.display = 'block';
        host.style.position = 'relative';
        host.style.overflow = 'visible';
        host.style.margin = '0 auto';
        host.style.backgroundColor = 'transparent';
        host.style.borderRadius = '8px';

        if (showLoading){
            setMarketHostLoading(host);
        } else {
            clearMarketLoadingState(host);
        }

        const seriesStale = !marketSeriesLastRefreshMs || (Date.now() - marketSeriesLastRefreshMs >= MARKET_SERIES_REFRESH_MS);
        if (!showLoading && !setupLive && allowFastPath && !seriesStale && marketSeriesCache?.active && marketSeriesCache?.slug && marketSeriesCache?.merged){
            const activeCheck=await fetch('/api/active-market',{headers:authHeaders()}).catch(()=>null);
            const activeNow=activeCheck?.ok?await activeCheck.json().catch(()=>null):null;
            if (activeNow?.date===marketSeriesCache.active?.date && activeNow?.market?.slug===marketSeriesCache.slug){
            const curResp = await fetch('/api/prices/current', { headers: authHeaders() });
            if (curResp.ok){
                const cur = await curResp.json().catch(()=>({}));
                if (currentLooksUsable(cur)) {
                    const liveSeries = withLatestCurrentPoint(marketSeriesCache.merged, cur);
                    const btcChangeResp = await fetch('/api/market/btc-change', { headers: authHeaders(), cache:'no-store' }).catch(() => null);
                    if (btcChangeResp?.ok) {
                        marketSeriesCache.btcChange = await btcChangeResp.json().catch(() => marketSeriesCache.btcChange);
                    }
                    renderLocalGraphCard(host, marketSeriesCache.slug, marketSeriesCache.active, liveSeries, cur, marketSeriesCache.btcChange);
                    return;
                }
            }
            }
        }

        const activeResp = await fetch('/api/active-market', { headers: authHeaders() });
        if(useSelectedChart(host)) return;
        if (!activeResp.ok){
            await ensureMarketLoaderVisible(host, showLoading);
            if(useSelectedChart(host)) return;
            setMarketError(host, 'Market data is temporarily unavailable.');
            clearMarketLoadingState(host);
            return;
        }
        const active = await activeResp.json();
        if(useSelectedChart(host)) return;
        renderChartControls(host,active);
        const slug = active?.market?.slug;
        if (!slug){
            await ensureMarketLoaderVisible(host, showLoading);
            if(useSelectedChart(host)) return;
            setMarketError(host, 'Today’s market could not be identified.');
            clearMarketLoadingState(host);
            return;
        }

        let renderedYahoo = false;
        let localRenderError = null;

        if (!renderedYahoo){
            try{
                const local = await fetchLocalMarketSeries(active, slug);
                if (local){
                    await ensureMarketLoaderVisible(host, showLoading);
                    if(useSelectedChart(host)) return;
                    marketSeriesCache = { active: local.active || active, slug, merged: local.merged, btcChange: local.btcChange };
                    marketSeriesLastRefreshMs = Date.now();
                    const liveSeries = local.hasLivePrice ? withLatestCurrentPoint(local.merged, local.cur) : local.merged;
                    renderLocalGraphCard(host, slug, local.active || active, liveSeries, local.cur, local.btcChange, local.hasLivePrice);
                    clearMarketLoadingState(host);
                    if (setupLive){
                        stopMarketLiveUpdates();
                        marketLiveTimer = setInterval(()=>{
                            updateLegacyPolymarketEmbed({ showLoading:false, setupLive:false }).catch(()=>{});
                        }, Math.max(1000, MARKET_LIVE_REFRESH_MS));
                    }
                    renderedYahoo = true;
                }
            } catch (err) {
                localRenderError = err;
            }
        }

        if (!renderedYahoo){
            await ensureMarketLoaderVisible(host, showLoading);
            if(useSelectedChart(host)) return;
            try {
                await renderPolymarketFallback(host, active);
            } catch (fallbackErr) {
                const reason = localRenderError?.message || fallbackErr?.message || 'Unknown error';
                setMarketError(host, reason, slug);
            } finally {
                clearMarketLoadingState(host);
            }
        }
    } catch (error) {
        console.error('Failed to load market card:', error);
        const host = document.getElementById('polymarket-embed-host');
        if (host && !useSelectedChart(host)){
            await ensureMarketLoaderVisible(host, showLoading);
            if(useSelectedChart(host)) return;
            setMarketError(host, 'Market data is temporarily unavailable.');
            clearMarketLoadingState(host);
        }
    } finally {
        marketEmbedInFlight = false;
        const queuedOptions=marketEmbedQueuedOptions;
        marketEmbedQueuedOptions=null;
        if(queuedOptions)queueMicrotask(()=>updateLegacyPolymarketEmbed(queuedOptions).catch(()=>{}));
        if (chartHost && setupLive && !marketLiveTimer && !marketChartState(chartHost).selectedDate && document.getElementById('page-user')?.classList.contains('active')){
            marketLiveTimer = setInterval(()=>updateLegacyPolymarketEmbed({showLoading:false,setupLive:false}).catch(()=>{}), Math.max(1000,MARKET_LIVE_REFRESH_MS));
        }
    }
}

function setMarketError(host, message, slug=''){
    if (!host) return;
    const panel = document.createElement('div');
    panel.className = 'market-error';
    const copy = document.createElement('p');
    copy.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'market-error-actions';
    const retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'btn outline market-retry'; retry.textContent = 'Retry';
    actions.append(retry);
    if (slug){
        const link = document.createElement('a');
        link.className = 'btn'; link.href = `https://polymarket.com/event/${encodeURIComponent(slug)}`;
        link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Open market'; actions.append(link);
    }
    panel.append(copy,actions);
    host.replaceChildren(panel);
}

function renderOfficialPolymarketEmbed(host, active){
    const slug = String(active?.market?.slug || '').trim();
    if (!slug) throw new Error('Active market slug unavailable');
    const title = String(
        active?.market?.question ||
        active?.market?.title ||
        'BTC Up or Down Daily'
    ).trim();
    const marketUrl = `https://polymarket.com/event/${encodeURIComponent(slug)}`;
    const sourceLink = document.querySelector('.market-source');
    if (sourceLink){ sourceLink.href = marketUrl; sourceLink.textContent = 'View on Polymarket ↗'; }
    const embedUrl = new URL('https://embed.polymarket.com/market');
    embedUrl.searchParams.set('market', slug);
    embedUrl.searchParams.set('theme', document.documentElement.dataset.mode === 'light' ? 'light' : 'dark');
    embedUrl.searchParams.set('liveactivity', 'true');
    embedUrl.searchParams.set('volume', 'false');
    embedUrl.searchParams.set('buttons', 'false');
    embedUrl.searchParams.set('border', 'false');
    const embedWidth = Math.round(Math.min(1000, Math.max(280, host.clientWidth || 600)));
    const embedHeight = 300;
    embedUrl.searchParams.set('width', String(embedWidth));
    embedUrl.searchParams.set('height', String(embedHeight));

    const figure = document.createElement('figure');
    figure.className = 'polymarket-embed official-polymarket-embed';
    figure.id = `polymarket-${slug}`;
    figure.setAttribute('aria-label', `Polymarket prediction market: ${title}`);
    figure.setAttribute('itemscope', '');
    figure.setAttribute('itemtype', 'https://schema.org/WebPage');
    figure.style.setProperty('--embed-height', `${embedHeight}px`);

    const iframe = document.createElement('iframe');
    iframe.title = `${title} — Polymarket Prediction Market`;
    iframe.src = embedUrl.toString();
    iframe.width = String(embedWidth);
    iframe.height = String(embedHeight);
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowtransparency', 'true');
    iframe.setAttribute('loading', 'eager');
    iframe.setAttribute('scrolling', 'no');
    iframe.style.display = 'block';
    iframe.style.width = '100%';
    iframe.style.maxWidth = '100%';
    iframe.style.height = `${embedHeight}px`;
    iframe.style.border = '0';



    const caption = document.createElement('figcaption');
    caption.className = 'sr-only';
    caption.textContent = `${title}. View full market and trade on Polymarket.`;

    figure.append(iframe, caption);
    host.replaceChildren(figure);

    let structured = document.getElementById('polymarket-market-structured-data');
    if (!structured){
        structured = document.createElement('script');
        structured.id = 'polymarket-market-structured-data';
        structured.type = 'application/ld+json';
        document.head.appendChild(structured);
    }
    structured.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: title,
        description: `Prediction market: ${title} on Polymarket.`,
        url: marketUrl,
        publisher: {
            '@type': 'Organization',
            name: 'Polymarket',
            url: 'https://polymarket.com',
        },
    });
}

async function updatePolymarketEmbed(opts = {}) {
    return updateLegacyPolymarketEmbed(opts);
}

// User page
async function loadUserData(opts = {}){
    startActivityAutoRefresh();
    const preserve = opts.preserve === true && userStatsHasData;
    // Set loading state to prevent layout shifts
    const userPage = document.getElementById('page-user');
    if (userPage && !preserve) {
        userPage.setAttribute('data-loading', 'true');
    }
    stopMarketLiveUpdates();

    try {
        // Start status and market embed in parallel so neither blocks the other.
        // Admin status data starts immediately for the remembered account, which
        // prevents a previous account's numbers from flashing during navigation.
        const rememberedAccount = isAdmin ? getRememberedViewingAccount() : null;
        const rememberedStatsAccount = rememberedAccount;
        const statsPromise = isAdmin && rememberedStatsAccount
            ? loadUserStats(rememberedStatsAccount, {preserve:true, force:true})
            : (isAdmin ? Promise.resolve() : loadUserStats(null, {preserve}));
        const dailyPromise = isAdmin && rememberedAccount
            ? loadDailyPnl(rememberedAccount)
            : (isAdmin ? Promise.resolve() : loadDailyPnl(null));
        const marketHost = document.getElementById('polymarket-embed-host');
        const keepMarketVisible = !!(marketHost && marketHost.childElementCount);
        const embedPromise = updatePolymarketEmbed({showLoading: !keepMarketVisible, setupLive:true, allowFastPath:true});

        const toolbar = document.getElementById('account-toolbar');
        const sel = document.getElementById('user-account');

        if (!isAdmin){
            // Hide account selector for regular users
            if (toolbar) toolbar.classList.add('hidden');
            // Load this user's trades concurrently as well
            const tradesPromise = currentUsername ? loadTrades(currentUsername) : Promise.resolve();
            await Promise.allSettled([statsPromise, embedPromise, tradesPromise, dailyPromise]);
            return;
        }

        // Admin view: allow selecting any account or All
        const r = await fetch('/api/accounts', {headers: authHeaders()});
        if (!r.ok) { await Promise.allSettled([statsPromise, embedPromise]); return; }
        const js = await r.json();
        if (toolbar) toolbar.classList.remove('hidden');
        if (sel){
            sel.innerHTML='';
            const optAll=document.createElement('option'); optAll.value='*'; optAll.textContent='All accounts'; sel.appendChild(optAll);
            // Get admin users - hard-coded based on users.json
            const adminUsers = new Set(['Jaxon', 'somerichfish']);

            const labelForAccount = (name)=>{
                if (!name) return name;
                const isFounder = /^founders?$/i.test(name);
                if (isFounder) {
                    return 'Founders';
                }
                if (adminUsers.has(name)) {
                    return `${name} - Admin`;
                }
                return name;
            };

            // The API already returns the configured admin order. Keep that
            // order intact and hide non-trading audit data from this selector.
            const homepageHiddenAccounts = new Set(['mlresearchdevelopment', 'founderslaunch']);
            const uniqueAccounts = [...new Set(js.accounts||[])]
                .filter(a => {
                    if (!a) return false;
                    const normalized = String(a).toLowerCase().replace(/[^a-z0-9]/g, '');
                    return !['chartcache', 'performanceaudit'].includes(normalized)
                        && !homepageHiddenAccounts.has(normalized);
                });

        uniqueAccounts.forEach(a=>{
            const opt=document.createElement('option');
            opt.value=a;
            opt.textContent=labelForAccount(a);
            sel.appendChild(opt);
        });
        initUserAccountMenu();
        if (sel.options.length){
            const preferred = Array.from(sel.options).find((opt)=> opt.value === rememberedAccount)
                || Array.from(sel.options).find((opt)=> opt.value === currentUsername)
                || sel.options[1]
                || sel.options[0];
            sel.value = preferred.value;
            rememberViewingAccount(sel.value);
            syncUserAccountMenuFromSelect();
            syncTestFakeToggle();
            const selectedAccountNeedsLoad = sel.value !== rememberedAccount;
            const selectedStatsPromise = selectedAccountNeedsLoad
                ? loadUserStats(sel.value, {preserve:false, force:true})
                : statsPromise;
            const selectedDailyPromise = selectedAccountNeedsLoad
                ? loadDailyPnl(sel.value)
                : dailyPromise;
            await Promise.allSettled([
                loadTrades(sel.value),
                selectedStatsPromise,
                selectedDailyPromise,
            ]);
        } else {
            syncUserAccountMenuFromSelect();
        }
        sel.onchange = ()=>{
            rememberViewingAccount(sel.value);
            syncUserAccountMenuFromSelect();
            syncTestFakeToggle();
            loadTrades(sel.value);
            loadUserStats(sel.value, {preserve:false, force:true});
            loadDailyPnl(sel.value);
            updatePolymarketEmbed({showLoading:false,setupLive:true,allowFastPath:true});
        };
    }
    // Ensure the parallel tasks finish before we complete load
    await Promise.allSettled([statsPromise, embedPromise]);
    if(isAdmin&&isTestAccount(sel?.value))await updatePolymarketEmbed({showLoading:false,setupLive:true,allowFastPath:false});


    } catch (error) {
        console.error('Error loading user data:', error);
    } finally {
        // Remove loading state
        if (userPage) {
            userPage.removeAttribute('data-loading');
        }
    }
}

async function loadUserStats(accountName = null, opts = {}) {
    const requestedAccount = String(accountName || currentUsername || '').trim();
    const preserve = opts.preserve === true && userStatsHasData && userStatsAccountName === requestedAccount;
    const force = opts.force === true;
    if (!force && userStatsHasData && userStatsAccountName === requestedAccount && (Date.now() - userStatsLastRefreshMs) < USER_STATS_CACHE_MS) return;
    const requestId = ++userStatsRequestId;
    const totalProfitElement = document.getElementById('user-total-profit');
    const currentStakeElement = document.getElementById('user-current-stake');
    const marketExposureElement = document.getElementById('user-market-exposure');
    const safeBalanceElement = document.getElementById('user-safe-balance');
    // Kept as null placeholders while loading older cached markup; the status
    // slot is now represented by the account's actual market exposure.
    const statusIndicator = null;
    const statusText = null;
    const botStatus = null;

    console.log('[loadUserStats] called');
    if (!preserve) [totalProfitElement, currentStakeElement, marketExposureElement, safeBalanceElement]
        .forEach((el)=>{
            if (!el) return;
            el.classList.add('loading-text');
            el.textContent = '';
            el.setAttribute('aria-label', 'Loading');
        });

    try {
        console.log('[loadUserStats] Fetching account summary...');
        let summary = {};

        // The summary is account-scoped for admins and includes the selected
        // account's pause state. Ignore responses superseded by a newer choice.
        try {
            if (isTestAccount(requestedAccount) && isAdmin && testFakeDataEnabled) {
                summary={...testPreviewStats};
            } else if (requestedAccount === '*') {
                const [accountsResponse, tradingResponse] = await Promise.all([
                    fetch('/api/accounts', {headers:authHeaders()}),
                    fetch('/api/trading/accounts', {headers:authHeaders()}),
                ]);
                if (!accountsResponse.ok || !tradingResponse.ok) throw new Error('Could not load all account summaries');
                const [accountsData, tradingData] = await Promise.all([accountsResponse.json(), tradingResponse.json()]);
                const excludedSummaryAccounts = new Set(['chart_cache','performance_audit','test','founders_launch','ml_research_development']);
                const names = [...new Set((accountsData.accounts || []).filter((name)=>name && !excludedSummaryAccounts.has(String(name).toLowerCase())))];
                const enabledNames = new Set((tradingData.accounts || []).filter((acct)=>acct && acct.enabled === true).map((acct)=>String(acct.name || '')));
                const summaries = await Promise.all(names.map(async (name)=>{
                    const response = await fetch(`/api/user/summary?account=${encodeURIComponent(name)}`, {headers:authHeaders()});
                    if (!response.ok) throw new Error(`Could not load summary for ${name}`);
                    return {name, data:await response.json()};
                }));
                if (requestId !== userStatsRequestId) return;
                const sum = (read)=>summaries.reduce((total,row)=>{
                    const value=Number(read(row.data));
                    return total+(Number.isFinite(value)?value:0);
                },0);
                summary = {
                    total_profit:sum((item)=>item.total_profit),
                    current_stake:summaries.reduce((total,row)=>{
                        if (!enabledNames.has(row.name)) return total;
                        const value=Number(row.data.current_stake);
                        return total+(Number.isFinite(value)?value:0);
                    },0),
                    current_position_cost:sum((item)=>item.current_position_cost),
                    total_balance:sum((item)=>item.total_balance ?? item.safe_balance ?? item.holdings_value),
                };
            } else {
                const summaryUrl = requestedAccount ? `/api/user/summary?account=${encodeURIComponent(requestedAccount)}` : '/api/user/summary';
                const summaryResponse = await fetch(summaryUrl, { headers: authHeaders() });
                if (!summaryResponse.ok) throw new Error(`Summary API failed: ${summaryResponse.status}`);
                summary = await summaryResponse.json();
            }
            if (requestId !== userStatsRequestId) return;
            console.log('[loadUserStats] Summary loaded:', summary);
            // Update total profit
            if (totalProfitElement && summary.total_profit !== undefined) {
                const profit = parseFloat(summary.total_profit) || 0;
                totalProfitElement.textContent = `$${profit.toFixed(2)}`;
                totalProfitElement.removeAttribute('aria-label');
                totalProfitElement.classList.remove('positive', 'negative');
                totalProfitElement.classList.add(profit >= 0 ? 'positive' : 'negative');
                console.log('[loadUserStats] Profit updated:', profit);
            }
            // Display the persisted noon-to-noon budget, not position market value.
            if (currentStakeElement) {
                const rawStake = Number(summary.current_stake ?? 0);
                const currentStake = Number.isFinite(rawStake) ? rawStake : 0;
                currentStakeElement.textContent = `$${currentStake.toFixed(2)}`;
                currentStakeElement.removeAttribute('aria-label');
                console.log('[loadUserStats] Stake updated:', currentStake);
            }
            if (marketExposureElement) {
                const rawExposure = Number(summary.current_position_cost ?? 0);
                const exposure = Number.isFinite(rawExposure) ? rawExposure : 0;
                marketExposureElement.textContent = `$${exposure.toFixed(2)}`;
                marketExposureElement.removeAttribute('aria-label');
            }
            if (safeBalanceElement) {
                const raw = Number(summary.total_balance ?? summary.safe_balance ?? summary.holdings_value ?? 0);
                const safeBal = Number.isFinite(raw) ? raw : 0;
                safeBalanceElement.textContent = `$${safeBal.toFixed(2)}`;
                safeBalanceElement.removeAttribute('aria-label');
            }
            [totalProfitElement, currentStakeElement, marketExposureElement, safeBalanceElement]
                .forEach((el)=> el && el.classList.remove('loading-text'));
        } catch (e) {
            console.warn('Summary load failed or incomplete:', e);
            throw e;
        }

        if (requestId !== userStatsRequestId) return;
        // Update trading status based on the selected account's pause setting.
        if (statusIndicator && statusText) {
            const isPaused = summary.paused === true;
            console.log('[loadUserStats] Account paused status:', isPaused);
            statusIndicator.style.display = '';
            statusIndicator.textContent = '●';

            if (isPaused) {
                statusIndicator.className = 'status-indicator paused';
                statusText.textContent = 'Paused';
                statusText.removeAttribute('aria-label');
                statusText.classList.remove('loading-inline');
                if (botStatus) {
                    botStatus.classList.remove('loading-text');
                }
                console.log('[loadUserStats] Status set to Paused');
            } else {
                statusIndicator.className = 'status-indicator running';
                statusText.textContent = 'Active';
                statusText.removeAttribute('aria-label');
                statusText.classList.remove('loading-inline');
                if (botStatus) {
                    botStatus.classList.remove('loading-text');
                }
                console.log('[loadUserStats] Status set to Active');
            }
        } else {
            // Trading status has been replaced by Market Exposure.
        }

        userStatsHasData = true;
        userStatsLastRefreshMs = Date.now();
        userStatsAccountName = requestedAccount;

    } catch (error) {
        console.error('[loadUserStats] Error loading user stats:', error);

        // Set fallback values with proper error handling
        if (!preserve && totalProfitElement) totalProfitElement.textContent = '$0.00';
        if (!preserve && currentStakeElement) currentStakeElement.textContent = '$0.00';
        if (!preserve && marketExposureElement) marketExposureElement.textContent = '$0.00';
        if (!preserve && safeBalanceElement) safeBalanceElement.textContent = '$0.00';
        if (totalProfitElement) totalProfitElement.removeAttribute('aria-label');
        if (currentStakeElement) currentStakeElement.removeAttribute('aria-label');
        if (marketExposureElement) marketExposureElement.removeAttribute('aria-label');
        if (safeBalanceElement) safeBalanceElement.removeAttribute('aria-label');
        if (statusText) {
            statusText.removeAttribute('aria-label');
            statusText.classList.remove('loading-inline');
        }
        if (statusIndicator) statusIndicator.style.display = '';
        if (botStatus) {
            botStatus.classList.remove('loading-text');
        }
        [totalProfitElement, currentStakeElement, marketExposureElement, safeBalanceElement]
            .forEach((el)=> el && el.classList.remove('loading-text'));

        // Keep default "Active" status on error
        console.log('[loadUserStats] Keeping default Active status due to error');
    }
}

function mapEvent(ev){
    const e = String(ev||'').toUpperCase();
    if (e.includes('BUY') && e.includes('UP')) return 'buy up';
    if (e.includes('BUY') && e.includes('DOWN')) return 'buy down';
    if (e.includes('SELL') && e.includes('UP')) return 'sell up';
    if (e.includes('SELL') && e.includes('DOWN')) return 'sell down';
    if (e.includes('WIN')) return 'win';
    if (e.includes('LOSE') || e.includes('LOSS')) return 'lose';
    return e.replaceAll('_',' ').toLowerCase();
}
const activityRows = new Map();
let linkedTradeKey = null;
const shareFormat = new Intl.NumberFormat(undefined,{maximumFractionDigits:8});
const priceFormat = new Intl.NumberFormat(undefined,{maximumFractionDigits:5});
const cashFormat = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});

function tradeDisplay(trade){
    const match = /^(BUY|SELL)_(UP|DOWN)$/i.exec(trade.event);
    const action = match ? match[1].toLowerCase() : '';
    const label = match ? (action === 'buy' ? 'Buy ' : 'Sell ') + match[2].toUpperCase() : mapEvent(trade.event);
    const size = Number(trade.size);
    const price = Number(trade.price);
    const cash = toFiniteNumber(trade.notional) ?? (size * price);
    const quantity = Number.isFinite(size) && Number.isFinite(price)
        ? shareFormat.format(size) + (size === 1 ? ' share × ' : ' shares × ') + priceFormat.format(price*100) + '¢'
        : '';
    return {action,label,quantity,amount:Number.isFinite(cash) ? cashFormat.format(cash) : '—'};
}

function tradeText(className,text){
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
}

function linkActivity(key, reveal=false){
    if (key === linkedTradeKey) return;
    activityRows.get(linkedTradeKey)?.classList.remove('linked');
    linkedTradeKey = key;
    const row = activityRows.get(key);
    if (!row) return;
    row.classList.add('linked');
    if (!reveal || !row.classList.contains('activity-row')) return;
    const wrap = row.closest('.activity-scroll');
    if (!wrap) return;
    const box = wrap.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (bounds.top < box.top || bounds.bottom > box.bottom) {
        wrap.scrollTop += bounds.top - box.top - (box.height - bounds.height)/2;
    }
}

function renderActivity(body, trades){
    const timeZone = userTimezone || 'America/Los_Angeles';
    const day = new Intl.DateTimeFormat(undefined,{timeZone,month:'short',day:'numeric',year:'numeric'});
    const clock = new Intl.DateTimeFormat(undefined,{timeZone,hour:'numeric',minute:'2-digit',second:'2-digit'});
    const dated = new Intl.DateTimeFormat(undefined,{timeZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
    const today = day.format(new Date());
    const compact = body.classList.contains('activity-list');
    const fragment = document.createDocumentFragment();
    for (const trade of trades){
        const date = new Date(trade.ts);
        const time = !Number.isFinite(date.getTime()) ? 'Time unknown' :
            (day.format(date) === today ? clock : dated).format(date);
        const row = document.createElement(compact ? 'li' : 'tr');
        activityRows.set(trade.key,row);
        row.dataset.tradeKey = trade.key;
        if (compact){
            const {action,label,amount,quantity} = tradeDisplay(trade);
            row.className = 'activity-row ' + action;
            row.tabIndex = 0;
            row.append(tradeText('action',label),tradeText('amount',amount),
                tradeText('time',time),tradeText('quantity',quantity));
            if (currentActivityAccount === '*' && trade.account) row.append(tradeText('owner',trade.account));
        } else {
            row.tabIndex = 0;
            const event = mapEvent(trade.event);
            const cells = [time,event,(Number(trade.size)||0).toFixed(4),
                (Number(trade.price)||0).toFixed(trade.dry_run ? 3 : 2),
                (Number(trade.size||0)*Number(trade.price||0)).toFixed(2)];
            cells.forEach((value,i)=>{
                const cell = document.createElement('td');
                if (i === 1) cell.append(tradeText('trade-event trade-event-' + event.replaceAll(' ','-'),value));
                else cell.textContent = value;
                row.append(cell);
            });
        }
        fragment.append(row);
    }
    body.replaceChildren(fragment);
}

function pointFromActivity(key,page){
    const stage = document.querySelector(`${page || '#page-user'} .ym-graph-stage`);
    stage?.dispatchEvent(new CustomEvent('activityfocus',{detail:key}));
}
document.querySelectorAll('#trades-body,.activity-list').forEach(activityList=>{
    const page=activityList.closest('#page-test')?'#page-test':'#page-user';
    activityList.addEventListener('pointerover',event=>{
        const row = event.target.closest('.activity-row,tr[data-trade-key]');
        if (row && !row.contains(event.relatedTarget)) pointFromActivity(row.dataset.tradeKey,page);
    });
    activityList.addEventListener('pointerleave',()=>pointFromActivity(null,page));
    activityList.addEventListener('focusin',event=>pointFromActivity(event.target.closest('.activity-row,tr[data-trade-key]')?.dataset.tradeKey,page));
    activityList.addEventListener('focusout',()=>pointFromActivity(null,page));
    const openTradeFromRow=row=>{
        if(!row) return;
        const trade=currentActivityTrades.find(item=>item.key===row.dataset.tradeKey);
        const date=trade?.market_date||trade?.market_close_date;
        const host=document.querySelector(`${page} .polymarket-chart-frame`);
        if(!trade||!date||!host) return;
        const open=()=>selectChartDay(host,date,trade.key);
        open();
        const chart=host.closest('.market-embed-shell');
        if(chart){
            const rect=chart.getBoundingClientRect();
            if(rect.top<0||rect.bottom>window.innerHeight) chart.scrollIntoView({behavior:'smooth',block:'center'});
        }
    };
    activityList.addEventListener('click',event=>openTradeFromRow(event.target.closest('.activity-row,tr[data-trade-key]')));
    activityList.addEventListener('keydown',event=>{
        const row=event.target.closest('.activity-row,tr[data-trade-key]');
        if((event.key==='Enter'||event.key===' ')&&row){
            event.preventDefault();
            openTradeFromRow(row);
        }
    });
});
document.addEventListener('keydown',event=>{
    if (event.key === 'Escape') pointFromActivity(null,document.querySelector('#page-test.active')?'#page-test':'#page-user');
});

async function loadChartTradeSession(marketDate,signal){
    const account=$('#user-account')?.value;
    const scope=isAdmin&&account==='*'?'all':String(isAdmin?account:currentUsername||'');
    if(!scope) throw new Error('No account is selected for chart trades');
    const endpoint=scope==='all'?'/api/trades/all':`/api/account/${encodeURIComponent(scope)}/trades`;
    const trades=[];
    let cursor=null;
    do{
        const params=new URLSearchParams({market_date:marketDate});
        if(cursor) params.set('cursor',cursor);
        const response=await fetch(`${endpoint}?${params.toString()}`,{headers:authHeaders(),signal,cache:'no-store'});
        if(!response.ok) throw new Error(`Could not load chart trades (${response.status})`);
        const payload=await response.json();
        if(Array.isArray(payload.trades)) trades.push(...payload.trades);
        cursor=payload.next_cursor||null;
    }while(cursor&&!signal?.aborted);
    for(const trade of trades) trade.key=trade.fill_id||JSON.stringify([trade.account,trade.ts,trade.event,trade.order_id,trade.size,trade.price]);
    return trades;
}

async function loadTrades(name){
    const requestId = ++tradesRequestId;
    if(isAdmin&&isTestAccount(name)&&testFakeDataEnabled){
        startTestPreviewDateUpdates();
        const host=document.getElementById('polymarket-embed-host');
        const selectedDate=host?marketChartState(host).selectedDate:null;
        const demo=getTestPreviewData(selectedDate?shiftChartDay(selectedDate,-1):'');
        renderDemoActivity(demo,'user');
        return;
    }
    if (name !== currentActivityAccount) {
        currentActivityAccount = name;
        currentActivitySignature = '';
        currentActivityTrades = [];
        linkActivity(null);
        activityRows.clear();
        document.getElementById('trades-body')?.replaceChildren();
        document.getElementById('ym-graph-stage')?.dispatchEvent(new Event('tradeschange'));
        document.getElementById('trades-wrap')?.classList.add('hidden');
        document.getElementById('user-empty')?.classList.add('hidden');
        const count = document.getElementById('trade-count');
        if (count) count.textContent = 'Loading activity';
    }
    let js;
    try {
        const response = name === '*' && isAdmin
            ? await fetch('/api/trades/all', {headers: authHeaders()})
            : await fetch(`/api/account/${encodeURIComponent(name)}/trades`, {headers: authHeaders()});
        if (!response.ok) throw new Error('Could not load activity');
        js = await response.json();
    } catch (error) {
        if (requestId !== tradesRequestId) return;
        const count = document.getElementById('trade-count');
        if (currentActivityAccount === name && currentActivitySignature) {
            if (count) count.title = 'Activity refresh delayed; showing the last loaded trades.';
        } else {
            currentActivityAccount=name;
            currentActivityTrades=[];
            currentActivitySignature='';
            if (count) count.textContent = 'Activity unavailable';
            document.getElementById('trades-wrap')?.classList.add('hidden');
            const empty=document.getElementById('user-empty');
            if (empty) {
                empty.classList.remove('hidden');
                empty.querySelector('.empty-title').textContent='Activity unavailable';
                empty.querySelector('.empty-desc').textContent='Your activity could not be loaded. Please try again.';
            }
        }
        return;
    }
    if (requestId !== tradesRequestId) return;
    const count = document.getElementById('trade-count');
    const body = $('#trades-body');
    const wrap = document.getElementById('trades-wrap');
    const empty = document.getElementById('user-empty');
    const arr = Array.isArray(js.trades) ? js.trades : [];
    arr.sort((a,b)=>{
        const ta = new Date(a.ts||0).getTime();
        const tb = new Date(b.ts||0).getTime();
        return tb - ta;
    });
    const occurrences = new Map();
    for (const trade of arr){
        const identity = JSON.stringify([trade.account,trade.execution_event_id ||
            [trade.market_slug,trade.token_id,trade.ts,trade.event,trade.order_id,trade.size,trade.price]]);
        const occurrence = occurrences.get(identity) || 0;
        occurrences.set(identity,occurrence+1);
        trade.key = trade.fill_id || identity + ':' + occurrence;
    }
    const signature = userTimezone + JSON.stringify(arr.map(r=>[r.key,r.ts,r.event,r.size,r.price,r.notional,r.token_id,r.market_slug,r.session_anchor,r.time_source,r.dry_run]));
    count?.removeAttribute('title');
    if (signature === currentActivitySignature) return;
    currentActivityTrades = arr;
    currentActivitySignature = signature;
    if (count) count.textContent = arr.length + (arr.length === 1 ? ' trade' : ' trades');
    const emptyTitle = empty?.querySelector('.empty-title');
    const emptyDesc = empty?.querySelector('.empty-desc');
    if (emptyTitle) emptyTitle.textContent = 'No trades to show yet';
    if (emptyDesc) emptyDesc.textContent = 'When the bot makes trades, they will appear here. Check back soon.';
    const scroll = activityRows.size ? wrap.scrollTop : 0;
    activityRows.clear();
    renderActivity(body,arr);
    wrap.classList.toggle('hidden',!arr.length);
    empty?.classList.toggle('hidden',!!arr.length);
    wrap.scrollTop = scroll;
    document.getElementById('ym-graph-stage')?.dispatchEvent(new Event('tradeschange'));
}
function ensureUserChart(){
    if (userChart) return userChart;
    const ctx = $('#userChart');
    if (!ctx){ return null; }
    // x-axis starts at 9:00 AM in selected timezone
    const start9 = nineAmUtcToday(userTimezone);
    userChart = new Chart(ctx, {
        type:'line',
        data:{ datasets:[
            {
                label:'UP %',
                data:[],
                borderColor:'#ffa726',
                backgroundColor:'transparent',
                tension:0,
                stepped:true,
                fill:false,
                spanGaps:true,
                pointRadius: function(context) {
                    // Show points only at hour marks (minute 0)
                    if (!context.parsed || !context.parsed.x) return 0;
                    const date = new Date(context.parsed.x);
                    return date.getMinutes() === 0 ? 4 : 0;
                },
                pointHoverRadius:8,
                pointHitRadius:15,
                pointStyle:'circle'
            }
        ]},
        options:{
            plugins:{legend:{display:true}},
            parsing:false,
            scales:{
                x:{
                    type:'time',
                    time:{ unit:'hour', displayFormats:{ minute:'h:mm a', hour:'h a' } },
                    min: start9,
                    max: start9 + 24*60*60*1000,
                    ticks:{ maxRotation:0, autoSkip:true, source:'auto' }
                },
                y:{ beginAtZero:true, min:0, max:100, ticks:{ callback:(v)=> v+"%" } }
            }
        }
    });
    try{ userChart.update(); }catch(_){ }
    return userChart;
}
    async function startUserLive(){
        const c = ensureUserChart(); if (!c) return;
        if (userLiveTimer) clearInterval(userLiveTimer);
        const tick = async ()=>{
            try{
                const pr = await fetch('/api/prices/current', {headers: authHeaders()});
                const su = await fetch('/api/user/summary', {headers: authHeaders()});
                if (pr.ok){ const p = await pr.json();
                    $('#today-date').textContent = 'date: ' + p.date;
                    const t = Date.now();
                    const up = +(p.up.mid||p.up.ask||p.up.bid||0);
                    const dn = +(p.down.mid||p.down.ask||p.down.bid||0);
                    const y = computeUpPct(up, dn);
                    if (y!=null){
                        const ds = userChart.data.datasets[0];
                        ds.data.push({x:t, y});
                        if (ds.data.length>120) ds.data.splice(0, ds.data.length-120);
                        userChart.update('none');
                    }
                }
                if (su.ok){ const s = await su.json();
                    const up_sz = +(s.positions.UP.size||0);
                    const up_val = +(s.mark.UP||0);
                    $('#today-up').textContent = `UP: ${up_sz.toFixed(4)} ($${up_val.toFixed(2)})`;
                }
            }catch{}
        };
        tick();
        userLiveTimer = setInterval(tick, 58000);
    }

// Removed day-picker and live button code (no longer part of the UI)

// Logs stream
async function streamLogs(){
    const res = await fetch('/api/logs/stream', {headers: authHeaders()});
    if (!res.ok) return;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    async function pump(){
        const {value, done} = await reader.read();
        if (done) return;
        $('#logs').textContent += dec.decode(value);
        $('#logs').scrollTop = $('#logs').scrollHeight;
        pump();
    }
    pump();
}

// Initial state: avoid flash by routing synchronously before any async fetch
(async function initRoute(){
try { await postLogin(); } catch(e) {}
// Correctly route based on the initial path, which might have been updated by postLogin
if (!routeFromHash()) {
    routeFromLocation();
}
document.body.setAttribute('data-js-ready','1');
})();

// Profile: load/save
// 3-letter DST-aware abbreviations (US) mapped to IANA for storage
const US_TZ_ABBR_TO_IANA = {
    // Base labels only; UI shows PST/MST/CST/EST, DST auto-applies based on IANA
    'PST': 'America/Los_Angeles',
    'MST': 'America/Denver',
    'CST': 'America/Chicago',
    'EST': 'America/New_York'
};
function zoneAbbreviation(timeZone){
    return new Intl.DateTimeFormat('en-US',{timeZone,timeZoneName:'short'})
        .formatToParts(new Date()).find(part=>part.type === 'timeZoneName').value;
}
function bindListboxKeyboard(button, menu, closeMenu){
    if (!button || !menu || button.dataset.keyboardBound === '1') return;
    button.dataset.keyboardBound = '1';
    const options = ()=>Array.from(menu.querySelectorAll('[role="option"]:not(:disabled)'));
    const focusSelected = ()=>{
        const items = options();
        (items.find(item=>item.getAttribute('aria-selected') === 'true') || items[0])?.focus();
    };
    button.addEventListener('keydown', (event)=>{
        if (!['ArrowDown','ArrowUp','Enter',' '].includes(event.key)) return;
        event.preventDefault();
        if (menu.classList.contains('hidden')) button.click();
        focusSelected();
    });
    menu.addEventListener('keydown', (event)=>{
        const items = options();
        const index = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp'){
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            items[(index + direction + items.length) % items.length]?.focus();
        } else if (event.key === 'Home') { event.preventDefault(); items[0]?.focus(); }
        else if (event.key === 'End') { event.preventDefault(); items.at(-1)?.focus(); }
        else if (event.key === 'Escape') { event.preventDefault(); closeMenu(); button.focus(); }
        else if (event.key === 'Tab') closeMenu();
    });
}

const newProfileLayout = document.documentElement.dataset.layout === 'experimental';

function populateTimezones(){
    const sel = $('#pf-timezone'); if (!sel) return;
    const menu = $('#pf-timezone-menu');
    sel.innerHTML = '';
    if (menu) menu.innerHTML = '';
    const names = { PST:'Pacific', MST:'Mountain', CST:'Central', EST:'Eastern' };
    Object.keys(US_TZ_ABBR_TO_IANA).forEach(ab=>{
        const short = zoneAbbreviation(US_TZ_ABBR_TO_IANA[ab]);
        const name = newProfileLayout ? names[ab] + ' time (' + short + ')' : short;
        const opt=document.createElement('option'); opt.value=ab; opt.textContent=name; sel.appendChild(opt);
        if (menu){
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'tz-option';
            btn.dataset.value = ab;
            btn.setAttribute('role', 'option');
            btn.textContent = name;
            btn.addEventListener('click', ()=>{
                setTimezoneUIValue(ab);
                closeTimezoneMenu();
            });
            menu.appendChild(btn);
        }
    });
}

function setTimezoneUIValue(value){
    const val = String(value || 'PST');
    const sel = $('#pf-timezone');
    if (sel && sel.value !== val){
        sel.value = val;
        sel.dispatchEvent(new Event('change',{bubbles:true}));
    }
    const label = $('#pf-timezone-btn-label');
    if (label) label.textContent = sel?.selectedOptions[0]?.textContent || val;
    $$('#pf-timezone-menu .tz-option').forEach((el)=>{
        el.classList.toggle('active', el.dataset.value === val);
        el.setAttribute('aria-selected', el.dataset.value === val ? 'true' : 'false');
    });
}

function closeTimezoneMenu(){
    const menu = $('#pf-timezone-menu');
    const btn = $('#pf-timezone-btn');
    if (menu) menu.classList.add('hidden');
    if (btn){
        btn.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
    }
}

function initTimezoneMenu(){
    const btn = $('#pf-timezone-btn');
    const menu = $('#pf-timezone-menu');
    if (!btn || !menu || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    bindListboxKeyboard(btn, menu, closeTimezoneMenu);
    btn.addEventListener('click', (e)=>{
        e.preventDefault();
        const open = menu.classList.contains('hidden');
        if (open){
            menu.classList.remove('hidden');
            btn.classList.add('open');
            btn.setAttribute('aria-expanded', 'true');
        } else {
            closeTimezoneMenu();
        }
    });
    document.addEventListener('click', (e)=>{
        if (menu.classList.contains('hidden')) return;
        if (!menu.contains(e.target) && !btn.contains(e.target)){
            closeTimezoneMenu();
        }
    });
}
populateTimezones();
initTimezoneMenu();
setTimezoneUIValue('PST');

function setProfileUsername(name){
    $('#pf-username-view').textContent = name;
    const initial = $('#pf-initial');
    if (initial) initial.textContent = Array.from(name.trim())[0]?.toUpperCase() || '–';
}

async function loadProfile(){
    const r = await fetch('/api/user/profile', {headers: authHeaders()});
    if (!r.ok) return;
    const js = await r.json();
    const uname = js.username || '';
    setProfileUsername(uname);
    const base = Object.keys(US_TZ_ABBR_TO_IANA).find(key=>US_TZ_ABBR_TO_IANA[key] === (js.timezone || userTimezone));
    setTimezoneUIValue(base || 'PST');
    await loadMyTradingAccount();
    await loadProfileDeleteButton();
}

let tradingAccounts = [];
let myTradingAccount = null;
let adminDraggingAccountEl = null;
let adminLastDragClientY = null;
let adminDeleteTargetName = '';

function viewingAccountStorageKey(){
    return currentUsername ? `volarithm-viewing-account:${currentUsername}` : 'volarithm-viewing-account';
}

function getRememberedViewingAccount(){
    try { sessionStorage.removeItem(viewingAccountStorageKey()); } catch (_) {}
    return viewingAccountSelection;
}

function rememberViewingAccount(value){
    const next = String(value || '*');
    viewingAccountSelection = next;
    try { sessionStorage.removeItem(viewingAccountStorageKey()); } catch (_) {}
}

function setUserAccountUIValue(value){
    const sel = document.getElementById('user-account');
    const label = document.getElementById('user-account-btn-label');
    const menu = document.getElementById('user-account-menu');
    const v = String(value ?? '');
    if (sel) sel.value = v;
    if (label && sel){
        const opt = Array.from(sel.options).find(o => o.value === v);
        label.textContent = opt ? opt.textContent : 'All accounts';
    }
    if (menu){
        Array.from(menu.querySelectorAll('.tz-option')).forEach((el)=>{
            const active = el.dataset.value === v;
            el.classList.toggle('active', active);
            el.setAttribute('aria-selected', active ? 'true' : 'false');
        });
    }
}

function closeUserAccountMenu(){
    const menu = document.getElementById('user-account-menu');
    const btn = document.getElementById('user-account-btn');
    if (menu) menu.classList.add('hidden');
    if (btn){
        btn.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
    }
}

function syncUserAccountMenuFromSelect(){
    const sel = document.getElementById('user-account');
    const menu = document.getElementById('user-account-menu');
    if (!sel || !menu) return;
    menu.innerHTML = '';
    Array.from(sel.options).forEach((opt)=>{
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tz-option';
        btn.dataset.value = opt.value;
        btn.setAttribute('role', 'option');
        btn.textContent = opt.textContent || opt.value;
        btn.addEventListener('click', ()=>{
            setUserAccountUIValue(opt.value);
            closeUserAccountMenu();
            sel.dispatchEvent(new Event('change', {bubbles:true}));
        });
        menu.appendChild(btn);
    });
    setUserAccountUIValue(sel.value || '*');
}

function initUserAccountMenu(){
    const btn = document.getElementById('user-account-btn');
    const menu = document.getElementById('user-account-menu');
    if (!btn || !menu || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    bindListboxKeyboard(btn, menu, closeUserAccountMenu);
    btn.addEventListener('click', (e)=>{
        e.preventDefault();
        const open = menu.classList.contains('hidden');
        if (open){
            menu.classList.remove('hidden');
            menu.classList.remove('open-up');
            const rect = btn.getBoundingClientRect();
            const menuHeight = Math.min(menu.scrollHeight, 320);
            const below = window.innerHeight - rect.bottom - 12;
            if (below < menuHeight && rect.top > below) menu.classList.add('open-up');
            btn.classList.add('open');
            btn.setAttribute('aria-expanded', 'true');
        } else {
            closeUserAccountMenu();
        }
    });
    document.addEventListener('click', (e)=>{
        if (menu.classList.contains('hidden')) return;
        if (!menu.contains(e.target) && !btn.contains(e.target)){
            closeUserAccountMenu();
        }
    });
}

function fmtMetaDate(value){
    if (!value) return 'n/a';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString();
}

function walletAddressPreview(value){
    const address=String(value || '').trim();
    return /^0x[a-f\d]{40}$/i.test(address) ? `0x…${address.slice(-4)}` : (address ? 'Address unavailable' : 'Not connected');
}

function safeTxServiceHostsForChain(chainIdDec){
    const map = {
        1: ['https://safe-transaction-mainnet.safe.global'],
        10: ['https://safe-transaction-optimism.safe.global'],
        56: ['https://safe-transaction-bsc.safe.global'],
        100: ['https://safe-transaction-gnosis-chain.safe.global'],
        137: ['https://safe-transaction-polygon.safe.global'],
        42161: ['https://safe-transaction-arbitrum.safe.global'],
        43114: ['https://safe-transaction-avalanche.safe.global'],
        8453: ['https://safe-transaction-base.safe.global'],
    };
    const preferred = map[chainIdDec] || [];
    const all = Array.from(new Set(Object.values(map).flat()));
    return [...preferred, ...all.filter(h => !preferred.includes(h))];
}

async function detectSafesForOwner(owner, chainIdHex){
    const ownerAddr = String(owner || '').trim();
    if (!ownerAddr) return [];
    const chainIdDec = Number.parseInt(String(chainIdHex || '0x89'), 16) || 137;
    const r = await fetch(`/api/wallet/safes?owner=${encodeURIComponent(ownerAddr)}&chain_id=${encodeURIComponent(String(chainIdDec))}`, {
        headers: authHeaders(),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){
        const detail = js?.detail || `HTTP ${r.status}`;
        throw new Error(`Safe lookup failed: ${detail}`);
    }
    const raw = Array.isArray(js?.safes) ? js.safes : [];
    const safes = raw
        .map((s)=> typeof s === 'string' ? s : (s && typeof s === 'object' ? (s.address || s.value || '') : ''))
        .map((s)=> String(s || '').trim())
        .filter(Boolean);
    if (!safes.length && Array.isArray(js?.checked_chains)){
        throw new Error(`No Safe detected (checked chains: ${js.checked_chains.join(', ')})`);
    }
    return safes;
}

async function requestWalletAccount({ forcePrompt = false } = {}){
    // Best-effort: force a fresh MetaMask permission prompt for eth_accounts.
    if (forcePrompt){
        try {
            await window.ethereum.request({
                method: 'wallet_revokePermissions',
                params: [{ eth_accounts: {} }],
            });
        } catch (_) {}
    }
    try {
        await window.ethereum.request({
            method: 'wallet_requestPermissions',
            params: [{ eth_accounts: {} }],
        });
    } catch (_) {}
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    if (!Array.isArray(accounts) || !accounts.length || !accounts[0]){
        throw new Error('No wallet account returned.');
    }
    return String(accounts[0]);
}

async function connectWalletAddress({ requireSafe = true, forcePrompt = false, allowSavedSafeFallback = true } = {}){
    if (!window.ethereum || !window.ethereum.request){
        throw new Error('No wallet found. Install MetaMask or a compatible wallet.');
    }
    const eoa = await requestWalletAccount({ forcePrompt });
    const chainId = await window.ethereum.request({ method: 'eth_chainId' }).catch(()=>'0x89');
    let safes = [];
    try{
        safes = await detectSafesForOwner(eoa, chainId);
    } catch (err) {
        if (requireSafe) throw err;
        safes = [];
    }
    let safe = safes.length ? String(safes[0]) : null;
    if (!safe && allowSavedSafeFallback){
        // Fallback: use already-saved safe for this user if present.
        try{
            const existing = await fetch('/api/user/trading-account', { headers: authHeaders() });
            if (existing.ok){
                const js = await existing.json().catch(()=>({}));
                const acct = js?.account || {};
                const savedSafe = String(acct.safe_address || '').trim();
                const savedOwner = String(acct.wallet_owner || '').trim();
                if (savedSafe && (!savedOwner || savedOwner.toLowerCase() === eoa.toLowerCase())){
                    safe = savedSafe;
                }
            }
        } catch (_) {}
    }
    if (requireSafe && !safe){
        throw new Error('No Safe detected for this wallet on supported chains. Select a wallet that owns a Safe.');
    }
    return { eoa, funder: safe || eoa, safe, safes, chainId };
}

async function updateMyTradingAccountRequest(body){
    let last = null;
    for (const method of ['POST', 'PATCH', 'PUT']){
        const r = await fetch('/api/user/trading-account', {
            method,
            headers: {'Content-Type':'application/json', ...authHeaders()},
            body: JSON.stringify(body),
        });
        if (r.status === 405){
            last = r;
            continue;
        }
        return r;
    }
    return last;
}

function profileFunderValue(){
    // Backend funder should remain Safe/proxy address.
    const el = $('#pf-tr-safe');
    return (el?.dataset?.value || '').trim();
}

function profileWalletOwnerValue(){
    const el = $('#pf-tr-funder');
    return (el?.dataset?.value || '').trim();
}

function profileSafeValue(){
    const el = $('#pf-tr-safe');
    return (el?.dataset?.value || '').trim();
}

function renderDailyPnlRows(list,days,historyIncomplete=false){
    if(!list)return;
    list.setAttribute('aria-busy','false');
    if(!days?.length){
        list.innerHTML='<div class="daily-pnl-empty-state" role="status"><div class="empty-icon" aria-hidden="true">&#128196;</div><div class="empty-title">No finalized sessions yet</div><div class="empty-desc">Completed results will appear after a session is settled.</div></div>';
        if(historyIncomplete) list.insertAdjacentHTML('beforeend','<div class="daily-pnl-empty">Some older results cannot be verified from the saved records.</div>');
        return;
    }
    const rows = days.map((day)=>{
            const net = Number(day?.net) || 0;
            const pnlPct = typeof day?.pnl_pct === 'number' ? day.pnl_pct : NaN;
            const row = document.createElement('div');
            row.className = `daily-pnl-row ${net > 0 ? 'positive' : (net < 0 ? 'negative' : '')}`;
            row.setAttribute('role', 'listitem');

            const dayLabel = document.createElement('span');
            dayLabel.className = 'daily-pnl-day';
            dayLabel.textContent = formatMarketDate(day?.date || '');

            const detail = document.createElement('span');
            detail.className = 'daily-pnl-detail';
            const accountScope = Number(day?.accounts) > 1 ? ` · ${day.accounts} accounts` : '';
            detail.textContent = `${Number(day?.trades) || 0} trades${accountScope}`;

            const result = document.createElement('span');
            result.className = 'daily-pnl-result';
            result.textContent = `${net >= 0 ? '+' : '-'}$${Math.abs(net).toFixed(2)}`;

            const returnValue = document.createElement('span');
            returnValue.className = 'daily-pnl-return';
            returnValue.textContent = Number.isFinite(pnlPct) ? `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%` : 'No paired exit';

            const copy = document.createElement('div');
            copy.className = 'daily-pnl-copy';
            copy.append(dayLabel, detail);
            const numbers = document.createElement('div');
            numbers.className = 'daily-pnl-numbers';
            numbers.append(result, returnValue);
            row.append(copy, numbers);
            return row;
        });
    if(historyIncomplete){
        const note=document.createElement('div');
        note.className='daily-pnl-empty';
        note.textContent='Some older results cannot be verified from the saved records.';
        rows.push(note);
    }
    list.replaceChildren(...rows);
}

async function loadDailyPnl(accountName = null,listId='daily-pnl-list'){
    const list = document.getElementById(listId);
    if (!list) return;
    const requestId = ++dailyPnlRequestId;
    if(isTestAccount(accountName)&&isAdmin&&testFakeDataEnabled&&listId==='daily-pnl-list'){
        renderDailyPnlRows(list,getTestPreviewData().dailyPnl);
        return;
    }
    const hasExistingContent = !!list.firstElementChild;
    list.setAttribute('aria-busy','true');
    if (!hasExistingContent) {
        const skeletonRows = Array.from({length:4},()=>'<div class="daily-pnl-skeleton-row" aria-hidden="true"><div class="daily-pnl-skeleton-copy"><span class="daily-pnl-shimmer daily-pnl-shimmer-date"></span><span class="daily-pnl-shimmer daily-pnl-shimmer-detail"></span></div><div class="daily-pnl-skeleton-numbers"><span class="daily-pnl-shimmer daily-pnl-shimmer-result"></span><span class="daily-pnl-shimmer daily-pnl-shimmer-return"></span></div></div>').join('');
        list.innerHTML = `<div class="daily-pnl-loading" role="status" aria-label="Loading daily P&amp;L">${skeletonRows}<span class="sr-only">Loading finalized daily results</span></div>`;
    }
    try{
        const params = new URLSearchParams();
        if (isAdmin && accountName) params.set('account', accountName);
        const suffix = params.size ? `?${params.toString()}` : '';
        const response = await fetch(`/api/history/daily${suffix}`, {headers: authHeaders()});
        if (!response.ok) throw new Error('Could not load daily P&L');
        const payload = await response.json().catch(()=>({}));
        if (requestId !== dailyPnlRequestId) return;
        renderDailyPnlRows(list,Array.isArray(payload?.days)?payload.days:[],payload?.history_incomplete===true);
    }catch(error){
        if (requestId !== dailyPnlRequestId) return;
        list.setAttribute('aria-busy','false');
        list.innerHTML = '<div class="daily-pnl-empty">Daily P&amp;L is unavailable right now.</div>';
    }
}

function enhanceSelect(select){
    if (!select || select.dataset.enhancedSelect === '1') return;
    select.dataset.enhancedSelect = '1';
    select.classList.add('sr-only-select');

    const shell = document.createElement('div');
    shell.className = 'app-select';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'app-select-btn';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    const label = select.labels?.[0]?.textContent?.trim() || select.getAttribute('aria-label');
    if (label) button.setAttribute('aria-label', label);
    const valueLabel = document.createElement('span');
    valueLabel.className = 'app-select-value';
    const caret = document.createElementNS('http://www.w3.org/2000/svg','svg');
    caret.setAttribute('viewBox','0 0 12 8');
    caret.classList.add('dropdown-chevron');
    caret.setAttribute('aria-hidden', 'true');
    caret.innerHTML='<path d="m1 1 5 5 5-5" />';
    button.append(valueLabel, caret);
    const menu = document.createElement('div');
    menu.className = 'app-select-menu hidden';
    menu.setAttribute('role', 'listbox');
    shell.append(button, menu);
    select.parentNode.insertBefore(shell, select);
    shell.appendChild(select);

    const close = (restoreFocus=false)=>{
        menu.classList.add('hidden');
        menu.classList.remove('opens-up');
        button.classList.remove('open');
        button.setAttribute('aria-expanded', 'false');
        if (restoreFocus) button.focus();
    };
    const sync = ()=>{
        const selected = select.options[select.selectedIndex] || select.options[0];
        valueLabel.textContent = selected?.textContent || '';
        Array.from(menu.children).forEach((item)=>{
            const active = item.dataset.value === select.value;
            item.classList.toggle('active', active);
            item.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        button.disabled = select.disabled;
    };
    const rebuild = ()=>{
        menu.innerHTML = '';
        Array.from(select.options).forEach((option)=>{
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'app-select-option';
            item.dataset.value = option.value;
            item.setAttribute('role', 'option');
            item.textContent = option.textContent;
            item.disabled = option.disabled;
            item.addEventListener('click', ()=>{
                select.value = option.value;
                select.dispatchEvent(new Event('change', {bubbles:true}));
                sync();
                close(true);
            });
            menu.appendChild(item);
        });
        sync();
    };
    const open = ()=>{
        document.querySelectorAll('.app-select-menu:not(.hidden)').forEach((other)=>other.classList.add('hidden'));
        document.querySelectorAll('.app-select-btn.open').forEach((other)=>{
            other.classList.remove('open');
            other.setAttribute('aria-expanded', 'false');
        });
        menu.classList.remove('hidden');
        const roomBelow = window.innerHeight - button.getBoundingClientRect().bottom;
        menu.classList.toggle('opens-up', roomBelow < Math.min(menu.scrollHeight, 320) + 18);
        button.classList.add('open');
        button.setAttribute('aria-expanded', 'true');
    };
    button.addEventListener('click', (event)=>{
        event.preventDefault();
        event.stopPropagation();
        menu.classList.contains('hidden') ? open() : close();
    });
    button.addEventListener('keydown', (event)=>{
        if (['ArrowDown','ArrowUp','Enter',' '].includes(event.key)){
            event.preventDefault();
            if (menu.classList.contains('hidden')) open();
            const options = Array.from(menu.querySelectorAll('.app-select-option:not(:disabled)'));
            (options[select.selectedIndex] || options[0])?.focus();
        }
    });
    menu.addEventListener('keydown', (event)=>{
        const options = Array.from(menu.querySelectorAll('.app-select-option:not(:disabled)'));
        const index = options.indexOf(document.activeElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp'){
            event.preventDefault();
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            options[(index + delta + options.length) % options.length]?.focus();
        } else if (event.key === 'Home') { event.preventDefault(); options[0]?.focus(); }
        else if (event.key === 'End') { event.preventDefault(); options.at(-1)?.focus(); }
        else if (event.key === 'Escape') { event.preventDefault(); close(true); }
        else if (event.key === 'Tab') close();
    });
    if (!document.documentElement.dataset.appSelectGlobalHandlers){
        document.documentElement.dataset.appSelectGlobalHandlers = '1';
        document.addEventListener('click', (event)=>{
            if (event.target.closest('.app-select')) return;
            document.querySelectorAll('.app-select-menu:not(.hidden)').forEach((menu)=>menu.classList.add('hidden'));
            document.querySelectorAll('.app-select-btn.open').forEach((btn)=>{
                btn.classList.remove('open');
                btn.setAttribute('aria-expanded', 'false');
            });
        });
    }
    select.addEventListener('change', sync);
    select._syncEnhancedSelect = sync;
    rebuild();
    return rebuild;
}

enhanceSelect(document.getElementById('pf-tr-auth-mode'));

function profileAuthModeValue(){
    const mode = String($('#pf-tr-auth-mode')?.value || 'session_key').trim();
    return mode === 'private_key' ? 'private_key' : 'session_key';
}

function updateProfileAuthModeUi(acct = myTradingAccount){
    const privateMode = profileAuthModeValue() === 'private_key';
    const pkWrap = $('#pf-tr-private-key-wrap');
    const pkActions = $('.profile-private-key-actions');
    const trBtn = $('#pf-tr-generate-trading');
    const feeBtn = $('#pf-tr-generate-fee');
    const hasKey = !!acct?.has_private_key;
    if (pkWrap) pkWrap.classList.toggle('hidden', !privateMode || hasKey);
    if (pkActions) pkActions.classList.toggle('hidden', !privateMode || (newProfileLayout && !hasKey));
    if (trBtn) trBtn.disabled = privateMode;
    if (feeBtn) feeBtn.disabled = privateMode;
    const ind = $('#pf-tr-private-key-indicator');
    if (ind){
        ind.textContent = hasKey ? 'Private key configured' : 'No private key configured';
        ind.className = `key-indicator${hasKey ? ' ok' : ''}`;
    }
    const clearBtn = $('#pf-tr-clear-private-key');
    if (clearBtn) clearBtn.disabled = !hasKey;
    renderProfileTradingMeta(acct);
}

function updateProfileTradingToggleUi(){
    const input = $('#pf-tr-enabled');
    const label = $('#pf-tr-enabled-label');
    if (!input || !label) return;
    const awaitingApproval = !myTradingAccount?.admin_enabled && !isAdmin;
    label.textContent = awaitingApproval ? 'Awaiting admin approval' : input.checked ? 'Enabled' : 'Paused';
    label.classList.toggle('is-paused', !input.checked && !awaitingApproval);
    label.classList.toggle('is-pending', awaitingApproval);
}

function setReadonlyAddressField(id, value){
    const el = $(id);
    if (!el) return;
    const v = String(value || '').trim();
    el.dataset.value = v;
    const preview = /^0x[a-f\d]{40}$/i.test(v) ? `0x...${v.slice(-4)}` : (v ? 'Address unavailable' : 'Not set');
    el.textContent = preview;
    el.title = '';
    el.setAttribute('aria-label', v ? `Wallet address ${preview}` : 'Wallet not connected');
}

async function persistProfileFunderIfPresent(extraBody = {}){
    const funder = profileFunderValue();
    const walletOwner = profileWalletOwnerValue();
    const safeAddress = profileSafeValue();
    if (!funder && !walletOwner && !safeAddress && !extraBody.wallet_owner && !extraBody.safe_address) return { ok: true };
    const body = { ...extraBody };
    if (funder) body.funder = funder;
    if (walletOwner && body.wallet_owner == null) body.wallet_owner = walletOwner;
    if (safeAddress && body.safe_address == null) body.safe_address = safeAddress;
    const r = await updateMyTradingAccountRequest(body);
    const js = await r.json().catch(()=>({}));
    if (!r.ok) return { ok: false, detail: js.detail || 'Failed to save funder' };
    return { ok: true };
}

function renderProfileSessionKeys(acct){
    const privateMode = profileAuthModeValue() === 'private_key';
    $('#pf-tr-meta').textContent = !acct ? 'Save your settings to create a trading account.'
        : privateMode ? 'To set up these keys, select Session keys as your signing method.'
        : 'Manage the keys used to sign orders and pay fees.';
    for (const type of ['trading', 'fee']){
        const present = !!acct?.['has_' + type + '_session_key'];
        const expired = present && acct[type + '_key_expired'];
        const optional = type === 'fee' && acct?.requires_fee_key === false;
        const indicator = $('#pf-tr-' + type + '-indicator');
        indicator.textContent = expired ? 'Expired' : present ? 'Configured' : optional ? 'Not required' : 'Not set';
        indicator.className = 'key-indicator' + (expired ? ' expired' : present ? ' ok' : '');
        const expiry = acct?.[type + '_session_expires_at'];
        const date = new Date(expiry);
        $('#pf-tr-' + type + '-expiry').textContent = present && expiry && !Number.isNaN(date.getTime())
            ? (expired ? '' : 'Expires ') + date.toLocaleString('en-US', {
                timeZone: userTimezone, month:'short', day:'numeric', year:'numeric',
                hour:'numeric', minute:'2-digit', timeZoneName:'short'
            }) : '';
        $('#pf-tr-clear-' + type).disabled = !present;
    }
}

function renderProfileTradingMeta(acct){
    if (newProfileLayout) return renderProfileSessionKeys(acct);
    const meta = $('#pf-tr-meta');
    const trInd = $('#pf-tr-trading-indicator');
    const feeInd = $('#pf-tr-fee-indicator');
    if (!meta) return;
    if (!acct){
        if (trInd) { trInd.textContent = 'Trading key not set'; trInd.className = 'key-indicator'; }
        if (feeInd) { feeInd.textContent = 'Fee key not set'; feeInd.className = 'key-indicator'; }
        meta.innerHTML = '<span>No trading account found yet. Save settings to create one.</span>';
        return;
    }
    if (trInd) {
        if (acct.auth_mode === 'private_key'){
            trInd.textContent = acct.has_private_key ? 'Private key active' : 'Private key not set';
            trInd.className = `key-indicator${acct.has_private_key ? ' ok' : ''}`;
        } else {
            trInd.textContent = !acct.has_trading_session_key ? 'Trading key not set' : acct.trading_key_expired ? 'Trading key expired' : 'Trading key set';
            trInd.className = `key-indicator${!acct.has_trading_session_key ? '' : acct.trading_key_expired ? ' expired' : ' ok'}`;
        }
    }
    if (feeInd) {
        if (acct.auth_mode === 'private_key'){
            feeInd.textContent = 'Fee uses private key';
            feeInd.className = `key-indicator${acct.has_private_key ? ' ok' : ''}`;
        } else {
            feeInd.textContent = !acct.has_fee_session_key ? 'Fee key not set' : acct.fee_key_expired ? 'Fee key expired' : 'Fee key set';
            feeInd.className = `key-indicator${!acct.has_fee_session_key ? '' : acct.fee_key_expired ? ' expired' : ' ok'}`;
        }
    }
    meta.innerHTML = `
        <span>Auth Mode: ${acct.auth_mode === 'private_key' ? 'Wallet Private Key' : 'Session Keys'}</span>
        <span>Trading Expires: ${acct.auth_mode === 'private_key' ? 'n/a' : fmtMetaDate(acct.trading_session_expires_at)}</span>
        <span>Fee Expires: ${acct.auth_mode === 'private_key' ? 'n/a' : fmtMetaDate(acct.fee_session_expires_at)}</span>
    `;
}

async function loadMyTradingAccount(){
    const r = await fetch('/api/user/trading-account', {headers: authHeaders()});
    if (!r.ok){
        renderProfileTradingMeta(null);
        return;
    }
    const js = await r.json();
    const acct = js.account || null;
    myTradingAccount = acct;

    // Profile toggle is user-level enable; admin-level enable is separate.
    const userEnabled = !!(acct?.user_enabled ?? false);
    const adminEnabled = !!(acct?.admin_enabled ?? false);
    const requiresFeeKey = !!(acct?.requires_fee_key ?? true);
    const pfEnabled = $('#pf-tr-enabled');
    if (pfEnabled){
        pfEnabled.disabled = !adminEnabled && !isAdmin;
        pfEnabled.checked = userEnabled && !(newProfileLayout && pfEnabled.disabled);
        pfEnabled.setAttribute('aria-describedby', 'pf-tr-enabled-label');
        pfEnabled.title = pfEnabled.disabled ? 'Waiting for an administrator to approve this account' : '';
        updateProfileTradingToggleUi();
    }
    // Keep local copy so save validation can use server-side privilege rules.
    if (myTradingAccount) myTradingAccount.requires_fee_key = requiresFeeKey;
    if (myTradingAccount) myTradingAccount.admin_enabled = adminEnabled;
    const authMode = $('#pf-tr-auth-mode');
    if (authMode){
        authMode.value = acct?.auth_mode === 'private_key' ? 'private_key' : 'session_key';
        authMode._syncEnhancedSelect?.();
    }
    const pkInput = $('#pf-tr-private-key');
    if (pkInput){
        pkInput.value = '';
        pkInput.placeholder = 'Enter private key';
    }
    setReadonlyAddressField('#pf-tr-funder', acct?.wallet_owner || '');
    setReadonlyAddressField('#pf-tr-safe', acct?.safe_address || '');
    setProfileClean();
    updateProfileAuthModeUi(acct);
}

async function loadAdminTradingAccounts(){
    const card = $('#trading-accounts-card');
    if (!card) return;
    if (!isAdmin){
        card.classList.add('hidden');
        return;
    }

    const [r, controlResponse] = await Promise.all([
        fetch('/api/trading/accounts', {headers: authHeaders()}),
        fetch('/api/control', {headers: authHeaders()}).catch(()=>null),
    ]);
    if (controlResponse?.ok) tradingScheduledState = await controlResponse.json().catch(()=>null);
    else tradingScheduledState = null;
    if (!r.ok){
        card.classList.remove('hidden');
        $('#trading-accounts-list').innerHTML = '<p class="inline-hint">Failed to load trading accounts.</p>';
        return;
    }

    card.classList.remove('hidden');
    const js = await r.json();
    tradingAccounts = Array.isArray(js.accounts) ? js.accounts.slice() : [];
    tradingAccounts.sort((a,b)=> (Number(b.priority)||0) - (Number(a.priority)||0));
    renderTradingAccounts();
}

function renderTradingAccounts(){
    const root = $('#trading-accounts-list');
    if (!root) return;
    root.innerHTML = '';
    if (!tradingAccounts.length){
        root.innerHTML = '<p class="inline-hint">No trading accounts configured.</p>';
        return;
    }

    tradingAccounts.forEach((acct, index)=>{
        const privileged = !!(acct.is_admin_or_founders || String(acct.name || '').toLowerCase() === 'founders');
        const safeHtml = (value)=>String(value ?? '').replace(/[&<>"']/g, (char)=>({
            '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
        })[char]);
        const safeName = safeHtml(acct.name || 'Account');
        const safeFunder = safeHtml(acct.funder || '');
        const tradingExpiry = acct.trading_session_expires_at ? ` · Expires ${safeHtml(fmtMetaDate(acct.trading_session_expires_at))}` : '';
        const feeExpiry = acct.fee_session_expires_at ? ` · Expires ${safeHtml(fmtMetaDate(acct.fee_session_expires_at))}` : '';
        const keyStatusHtml = privileged
            ? `<div class="ta-key-rows"><div class="ta-key-row"><span class="key-indicator${!acct.has_trading_session_key ? '' : acct.trading_key_expired ? ' expired' : ' ok'}">${!acct.has_trading_session_key ? 'Trading key not set' : acct.trading_key_expired ? 'Trading key expired' : 'Trading key set'}${tradingExpiry}</span><button class="btn outline ta-clear-trading" type="button">Revoke</button></div></div>`
            : `<div class="ta-key-rows">
                    <div class="ta-key-row"><span class="key-indicator${!acct.has_trading_session_key ? '' : acct.trading_key_expired ? ' expired' : ' ok'}">${!acct.has_trading_session_key ? 'Trading key not set' : acct.trading_key_expired ? 'Trading key expired' : 'Trading key set'}${tradingExpiry}</span><button class="btn outline ta-clear-trading" type="button">Revoke</button></div>
                    <div class="ta-key-row"><span class="key-indicator${!acct.has_fee_session_key ? '' : acct.fee_key_expired ? ' expired' : ' ok'}">${!acct.has_fee_session_key ? 'Fee key not set' : acct.fee_key_expired ? 'Fee key expired' : 'Fee key set'}${feeExpiry}</span><button class="btn outline ta-clear-fee" type="button">Revoke</button></div>
               </div>`;
        const el = document.createElement('article');
        el.className = 'trading-account-item';
        el.dataset.name = acct.name;
        el.dataset.privileged = privileged ? '1' : '0';
        const sigType = Number.isInteger(Number(acct.signature_type)) ? Number(acct.signature_type) : 2;
        const hasUserRecord = !!acct.has_user_record;
        const userEnabled = !!acct.user_enabled;
        const isScheduledPause = !!tradingScheduledState?.pause_after_current_cycle
            && Object.prototype.hasOwnProperty.call(tradingScheduledState?.paused_account_admin_states || {}, acct.name);
        const adminEnabled = isScheduledPause
            ? !!tradingScheduledState.paused_account_admin_states[acct.name]
            : !!acct.admin_enabled;
        const effectiveEnabled = !!acct.enabled;
        const statusLabel = isScheduledPause && adminEnabled ? 'Scheduled pause' : !adminEnabled ? 'Needs admin approval' : effectiveEnabled ? 'Ready' : 'Paused by user';
        const statusClass = isScheduledPause && adminEnabled ? 'is-paused' : !adminEnabled ? 'is-pending' : effectiveEnabled ? 'is-live' : 'is-paused';
        el.innerHTML = `
            <div class="trading-account-head">
                <div class="ta-account-identity">
                    <span class="ta-avatar" aria-hidden="true">${safeHtml(String(acct.name || '?').trim().charAt(0).toUpperCase())}</span>
                <div><strong>${safeName}</strong><span class="ta-account-subtitle">${userEnabled ? 'Trading enabled' : 'Trading paused'} · ${safeFunder ? 'Wallet connected' : 'Wallet not connected'}</span></div>
                </div>
                <div class="ta-head-actions">
                    <span class="ta-state-chip ${statusClass}">${statusLabel}</span>
                    <button class="ta-drag-handle" type="button" aria-label="Drag to reorder"><span aria-hidden="true">⠿</span> Reorder</button>
                </div>
            </div>
            <button class="ta-account-details-toggle" type="button" aria-expanded="false" aria-controls="ta-account-details-${index}">
                <span>Account details</span><svg class="dropdown-chevron ta-account-chevron" viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5"/></svg>
            </button>
            <div class="ta-account-details" id="ta-account-details-${index}" hidden>
            <div class="ta-account-body">
                <section class="ta-access-panel">
                    <div class="ta-section-heading"><span>Trading access</span><small>User: ${userEnabled ? 'enabled' : 'paused'}</small></div>
                    <div class="ta-enabled-switch-row">
                        <label class="switch ta-switch admin-switch">
                            <input type="checkbox" class="ta-admin-enabled" ${adminEnabled ? 'checked' : ''} ${isScheduledPause ? 'disabled title="Approval is locked while the scheduled global pause is active"' : ''} />
                            <span class="slider"></span>
                        </label>
                        <div><strong>Admin permission</strong><small>${adminEnabled ? 'Approved for trading' : 'Needs admin approval'}</small></div>
                    </div>
                    <label class="ta-admin-role">
                        <input type="checkbox" class="ta-is-admin" ${acct.is_admin ? 'checked' : ''} ${hasUserRecord ? '' : 'disabled'} />
                        <span class="ta-role-check" aria-hidden="true"></span>
                        <span class="ta-role-copy"><strong>Admin account</strong><small>${hasUserRecord ? 'Management access' : 'No linked user record'}</small></span>
                    </label>
                </section>
                <section class="ta-wallet-panel">
                    <div class="ta-section-heading"><span>Funder</span><small>Connected execution wallet</small></div>
                    <div class="ta-wallet-row">
                        <div class="ta-funder ta-funder-readonly" aria-label="Wallet ${walletAddressPreview(acct.funder || '')}">${walletAddressPreview(acct.funder || '')}</div>
                        <button class="btn outline ta-connect-wallet" type="button">Connect Wallet</button>
                    </div>
                    <label class="ta-signature-field"><span class="ta-field-label">Signature Type</span>
                        <select class="input ta-signature-type">
                            <option value="0" ${sigType === 0 ? 'selected' : ''}>EOA Wallet (0)</option>
                            <option value="1" ${sigType === 1 ? 'selected' : ''}>Legacy Mode (1)</option>
                            <option value="2" ${sigType === 2 ? 'selected' : ''}>Browser Safe (2)</option>
                        </select>
                    </label>
                </section>
            </div>
            <div class="ta-key-panel"><div class="ta-key-summary">${keyStatusHtml}</div></div>
            <div class="ta-account-actions">
                <button class="btn emergency ta-delete-account" type="button">Delete Account</button>
                <button class="btn primary ta-save short" type="button">Save Account</button>
            </div>
            </div>
        `;

        wireTradingAccountDnD(el);
        wireTradingAccountActions(el, acct);
        root.appendChild(el);
        enhanceSelect(el.querySelector('.ta-signature-type'));
    });
}

async function saveTradingAccountOrder(root){
    const ordered_names = Array.from(root.querySelectorAll('.trading-account-item')).map(el => el.dataset.name).filter(Boolean);
    const r = await fetch('/api/trading/accounts/reorder', {
        method: 'POST',
        headers: {'Content-Type':'application/json', ...authHeaders()},
        body: JSON.stringify({ordered_names}),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to save account order', 'error', 3200); return false; }
    return true;
}

function wireTradingAccountDnD(el){
    const root = $('#trading-accounts-list');
    const handle = el.querySelector('.ta-drag-handle');
    if (!root || !handle) return;

    el.setAttribute('draggable', 'false');
    let dragArmed = false;
    handle.addEventListener('mousedown', ()=>{
        dragArmed = true;
        el.setAttribute('draggable', 'true');
    });
    handle.addEventListener('mouseup', ()=>{
        if (!adminDraggingAccountEl){
            dragArmed = false;
            el.setAttribute('draggable', 'false');
        }
    });

    el.addEventListener('dragstart', (e)=>{
        if (!dragArmed){
            e.preventDefault();
            return;
        }
        adminDraggingAccountEl = el;
        adminLastDragClientY = Number.isFinite(e.clientY) ? e.clientY : null;
        dragArmed = false;
        el.classList.add('dragging-live');
        document.body.classList.add('no-select');
        if (e.dataTransfer){
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', el.dataset.name || '');
        }
    });

    el.addEventListener('dragend', async ()=>{
        dragArmed = false;
        el.setAttribute('draggable', 'false');
        if (!adminDraggingAccountEl) return;
        adminDraggingAccountEl = null;
        adminLastDragClientY = null;
        el.classList.remove('dragging-live');
        document.body.classList.remove('no-select');
        const names = Array.from(root.querySelectorAll('.trading-account-item')).map(n => n.dataset.name);
        tradingAccounts.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
        const ok = await saveTradingAccountOrder(root);
        if (ok) showToast('Account order saved', 'success', 1800);
    });

    if (root.dataset.dndBound === '1') return;
    root.dataset.dndBound = '1';

    root.addEventListener('dragover', (e)=>{
        const draggingEl = adminDraggingAccountEl;
        if (!draggingEl) return;
        e.preventDefault();
        const edge = 120;
        let dy = 0;
        if (e.clientY < edge) dy = -14;
        else if (e.clientY > (window.innerHeight - edge)) dy = 14;
        if (dy) window.scrollBy(0, dy);
        const target = e.target.closest('.trading-account-item');
        if (!target || target === draggingEl) return;
        const rect = target.getBoundingClientRect();
        const y = Number(e.clientY || 0);
        const prevY = adminLastDragClientY;
        const movingUp = Number.isFinite(prevY) && y < prevY;
        const movingDown = Number.isFinite(prevY) && y > prevY;
        adminLastDragClientY = y;
        let before;
        if (movingUp) before = (y <= (rect.bottom - 2));
        else if (movingDown) before = (y < (rect.top + 2));
        else before = (y < rect.top + (rect.height / 2));
        if (before) root.insertBefore(draggingEl, target);
        else root.insertBefore(draggingEl, target.nextSibling);
    });
}

function wireTradingAccountActions(el, acct){
    el.querySelector('.ta-connect-wallet')?.addEventListener('click', async ()=>{
        try{
            const wallet = await connectWalletAddress();
            const field = el.querySelector('.ta-funder-readonly');
            acct.funder = wallet.funder || '';
            if (field){
                field.textContent = walletAddressPreview(acct.funder);
                field.setAttribute('aria-label', `Wallet ${walletAddressPreview(acct.funder)}`);
            }
            // Clear session keys — they belong to the previous wallet
            await Promise.allSettled([
                fetch(`/api/trading/accounts/${encodeURIComponent(acct.name)}/session-keys/trading`, { method: 'DELETE', headers: authHeaders() }),
                fetch(`/api/trading/accounts/${encodeURIComponent(acct.name)}/session-keys/fee`,     { method: 'DELETE', headers: authHeaders() }),
            ]);
            await loadAdminTradingAccounts();
            showToast(`Wallet connected. Session keys cleared — please regenerate them.`, 'warning', 4000);
        } catch (err) {
            showToast(err.message || 'Wallet connection failed', 'error', 3200);
        }
    });

    el.querySelector('.ta-save')?.addEventListener('click', async ()=>{
        const sigRaw = el.querySelector('.ta-signature-type')?.value;
        const sigVal = Number(sigRaw);
        const funderVal = String(acct.funder || '').trim();
        const adminRoleEl = el.querySelector('.ta-is-admin');
        const body = { signature_type: Number.isInteger(sigVal) ? sigVal : 2 };
        if (!tradingScheduledState?.pause_after_current_cycle) {
            body.enabled = !!el.querySelector('.ta-admin-enabled')?.checked;
        }
        if (adminRoleEl && !adminRoleEl.disabled){
            body.is_admin = !!adminRoleEl.checked;
        }
        if (funderVal) body.funder = funderVal;
        const r = await fetch(`/api/trading/accounts/${encodeURIComponent(acct.name)}`, {
            method: 'PATCH',
            headers: {'Content-Type':'application/json', ...authHeaders()},
            body: JSON.stringify(body),
        });
        const js = await r.json().catch(()=>({}));
        if (!r.ok){ showToast(js.detail || 'Failed to save account', 'error', 3200); return; }
        showToast(`Saved ${acct.name}`, 'success');
        await loadAdminTradingAccounts();
    });

    el.querySelector('.ta-clear-trading')?.addEventListener('click', async ()=>{
        const r = await fetch(`/api/trading/accounts/${encodeURIComponent(acct.name)}/session-keys/trading`, {
            method: 'DELETE',
            headers: authHeaders(),
        });
        const js = await r.json().catch(()=>({}));
        if (!r.ok){ showToast(js.detail || 'Failed to clear trading key', 'error', 3200); return; }
        showToast(`Trading key cleared: ${acct.name}`, 'success');
        await loadAdminTradingAccounts();
    });

    el.querySelector('.ta-clear-fee')?.addEventListener('click', async ()=>{
        const r = await fetch(`/api/trading/accounts/${encodeURIComponent(acct.name)}/session-keys/fee`, {
            method: 'DELETE',
            headers: authHeaders(),
        });
        const js = await r.json().catch(()=>({}));
        if (!r.ok){ showToast(js.detail || 'Failed to clear fee key', 'error', 3200); return; }
        showToast(`Fee key cleared: ${acct.name}`, 'success');
        await loadAdminTradingAccounts();
    });

    el.querySelector('.ta-delete-account')?.addEventListener('click', ()=>{
        const dlg = $('#dlg-admin-delete');
        if (!dlg) return;
        adminDeleteTargetName = acct.name || '';
        $('#admin-delete-target').textContent = `Account: ${adminDeleteTargetName}`;
        $('#admin-delete-hint').textContent = '';
        dlg.showModal();
    });
}

// Username edit via dialog
const dlgU = $('#dlg-uname');
let unameCheckTimer = null;
let unameCheckSeq = 0;

function setUnameHint(msg, color=''){
    const hint = $('#uname-hint');
    if (!hint) return;
    hint.textContent = msg || '';
    hint.style.color = color || '';
}

function setUnameSubmitDisabled(disabled){
    const btn = $('#uname-submit');
    if (!btn) return;
    btn.disabled = !!disabled;
}

async function validateUsernameLive(value){
    const candidate = String(value || '').trim();
    const current = String($('#pf-username-view')?.textContent || '').trim();
    if (!candidate){
        setUnameHint('Username must be at least 8 characters', '#ef4444');
        setUnameSubmitDisabled(true);
        return false;
    }
    if (candidate.length < 8){
        setUnameHint('Username must be at least 8 characters', '#ef4444');
        setUnameSubmitDisabled(true);
        return false;
    }
    if (!/^[A-Za-z0-9_]+$/.test(candidate)){
        setUnameHint('Username can only use letters, numbers, and underscores', '#ef4444');
        setUnameSubmitDisabled(true);
        return false;
    }
    if (candidate.toLowerCase() === current.toLowerCase()){
        setUnameHint('', '');
        setUnameSubmitDisabled(false);
        return true;
    }

    const seq = ++unameCheckSeq;
    setUnameHint('', '');
    setUnameSubmitDisabled(true);
    try{
        let r = await fetch(`/api/username-availability?username=${encodeURIComponent(candidate)}`, {
            headers: authHeaders(),
        });
        let js = await r.json().catch(()=>({}));
        // Compatibility fallback if server is still on previous route.
        if (r.status === 404){
            r = await fetch(`/api/user/username-availability?username=${encodeURIComponent(candidate)}`, {
                headers: authHeaders(),
            });
            js = await r.json().catch(()=>({}));
        }
        if (seq !== unameCheckSeq) return false;
        if (!r.ok){
            const detail = String(js.detail || '');
            const normalized = (detail === 'Not Found' || !detail)
                ? 'Username check service unavailable. Restart server and try again.'
                : detail;
            setUnameHint(normalized, '#ef4444');
            setUnameSubmitDisabled(true);
            return false;
        }
        if (js.available){
            if (js.is_current){
                setUnameHint('', '');
            } else {
                setUnameHint('Username available', '#22c55e');
            }
            setUnameSubmitDisabled(false);
            return true;
        }
        setUnameHint(String(js.reason || 'Username unavailable'), '#ef4444');
        setUnameSubmitDisabled(true);
        return false;
    } catch (_err){
        if (seq !== unameCheckSeq) return false;
        setUnameHint('Username check service unavailable. Try again.', '#ef4444');
        setUnameSubmitDisabled(true);
        return false;
    }
}

$('#pf-edit-username')?.addEventListener('click', ()=>{
    const input = $('#dlg-uname-input');
    input.value = $('#pf-username-view').textContent || '';
    setUnameHint('', '');
    setUnameSubmitDisabled(false);
    if (unameCheckTimer) clearTimeout(unameCheckTimer);
    unameCheckTimer = setTimeout(()=>{ validateUsernameLive(input.value); }, 0);
    dlgU.showModal();
});
$('#uname-cancel')?.addEventListener('click', ()=>{ try{ dlgU.close(); }catch(_){} });
$('#dlg-uname-input')?.addEventListener('input', (e)=>{
    if (unameCheckTimer) clearTimeout(unameCheckTimer);
    setUnameHint('', '');
    setUnameSubmitDisabled(true);
    unameCheckTimer = setTimeout(()=>{
        validateUsernameLive(e.target.value);
    }, 250);
});
$('#uname-submit')?.addEventListener('click', async (e)=>{
    e.preventDefault();
    const new_username = ($('#dlg-uname-input').value||'').trim();
    const okToSubmit = await validateUsernameLive(new_username);
    if (!okToSubmit){
        return;
    }
    const r = await fetch('/api/user/profile', {method:'POST', headers:{'Content-Type':'application/json', ...authHeaders()}, body: JSON.stringify({new_username})});
    const js = await r.json().catch(()=>({}));
    if (r.ok){
        $('#user-menu-name').textContent = new_username;
        setProfileUsername(new_username);
        setUnameHint('', '');
        setTimeout(()=>{ try{ dlgU.close(); }catch(_){} }, 200);
    } else {
        const detail = String(js.detail || 'Failed to update username');
        setUnameHint(detail, '#ef4444');
        setUnameSubmitDisabled(true);
    }
});
// Persistent Profile save bar and leave guards.
let profileSavedSnapshot = '';
let profileSaveBusy = false;
const profileUnsavedBar = $('#profile-unsaved-bar');
function profileDraft(){
    return JSON.stringify({
        timezone: $('#pf-timezone')?.value || '',
        enabled: !!$('#pf-tr-enabled')?.checked,
        authMode: profileAuthModeValue(),
        privateKey: ($('#pf-tr-private-key')?.value || '').trim(),
        funder: profileWalletOwnerValue(),
        safe: profileSafeValue(),
    });
}
function refreshProfileDirty(){
    if (!profileUnsavedBar || !profileSavedSnapshot) return;
    profileUnsavedBar.classList.toggle('hidden',profileDraft() === profileSavedSnapshot);
}
function setProfileClean(){
    profileSavedSnapshot=profileDraft();
    refreshProfileDirty();
}
for (const selector of ['#pf-timezone','#pf-tr-enabled','#pf-tr-auth-mode','#pf-tr-private-key']){
    $(selector)?.addEventListener('input',refreshProfileDirty);
    $(selector)?.addEventListener('change',refreshProfileDirty);
}
profileUnsavedBar?.querySelector('#profile-discard-changes')?.addEventListener('click',async()=>{
    await loadProfile();
});
async function saveProfileDraft(){
    if (profileSaveBusy || !profileUnsavedBar || profileUnsavedBar.classList.contains('hidden')) return true;
    profileSaveBusy=true;
    const button=$('#profile-save-changes');
    if(button) button.disabled=true;
    try{
        const timezone=US_TZ_ABBR_TO_IANA[$('#pf-timezone').value]||userTimezone;
        const profileResponse=await fetch('/api/user/profile',{method:'POST',headers:{'Content-Type':'application/json',...authHeaders()},body:JSON.stringify({timezone})});
        if(!profileResponse.ok){
            const error=await profileResponse.json().catch(()=>({}));
            showToast(error.detail||'Could not save profile settings','error',3500);
            return false;
        }
        userTimezone=timezone;
        const authMode=profileAuthModeValue();
        const privateKey=($('#pf-tr-private-key')?.value||'').trim();
        const body={auth_mode:authMode};
        // A locked switch shows effective access, not the user's stored preference.
        const tradingSwitch = $('#pf-tr-enabled');
        if (tradingSwitch && (!newProfileLayout || !tradingSwitch.disabled)) body.enabled = tradingSwitch.checked;
        const owner=profileWalletOwnerValue(), safe=profileSafeValue();
        if(authMode==='private_key'&&privateKey) body.private_key=privateKey;
        if(owner) body.wallet_owner=owner;
        if(authMode==='private_key'){if(safe) body.funder=safe;}
        else if(safe) body.safe_address=safe;
        else if(!owner) body.clear_funder=true;
        if(body.enabled){
            if(!myTradingAccount?.admin_enabled){showToast('This account must be enabled first on the Admin page','error',3500);return false;}
            if(authMode==='private_key'&& !privateKey && !myTradingAccount?.has_private_key){showToast('Wallet private key is required before enabling trading','error',3500);return false;}
            if(authMode==='session_key'&&(!myTradingAccount?.has_trading_session_key||((myTradingAccount?.requires_fee_key??true)&&!myTradingAccount?.has_fee_session_key))){showToast('Required session keys are missing or expired','error',3500);return false;}
        }
        const response=await updateMyTradingAccountRequest(body);
        if(!response.ok){const error=await response.json().catch(()=>({}));showToast(error.detail||'Could not save trading settings','error',3500);return false;}
        await loadMyTradingAccount();
        setProfileClean();
        showToast('Profile settings saved','success');
        return true;
    }catch(error){showToast(error.message||'Could not save profile settings','error',3500);return false;}
    finally{profileSaveBusy=false;if(button)button.disabled=false;}
}
$('#profile-save-changes')?.addEventListener('click',saveProfileDraft);
$('#pf-settings-form')?.addEventListener('submit',async event=>{event.preventDefault();await saveProfileDraft();});

function confirmProfileLeave(){
    if(!profileUnsavedBar||profileUnsavedBar.classList.contains('hidden')) return true;
    return window.confirm('You have unsaved profile changes. Leave this page and discard them?');
}
document.addEventListener('click',event=>{
    const link=event.target.closest('a[href]');
    if(!link||!$('#page-profile')?.classList.contains('active')) return;
    if(!confirmProfileLeave()){event.preventDefault();event.stopImmediatePropagation();return;}
    setProfileClean();
},true);
window.addEventListener('beforeunload',event=>{
    if(profileUnsavedBar&&!profileUnsavedBar.classList.contains('hidden')){
        event.preventDefault();
        event.returnValue='';
    }
});
$('#pf-tr-auth-mode')?.addEventListener('change', ()=>{
    updateProfileAuthModeUi(myTradingAccount);
    refreshProfileDirty();
});

$('#pf-tr-enabled')?.addEventListener('change', async ()=>{
    updateProfileTradingToggleUi();
    if (!$('#pf-tr-enabled')?.checked) return;
    if (!myTradingAccount?.admin_enabled && isAdmin){
        const response = await updateMyTradingAccountRequest({enabled:true});
        if (!response.ok){
            const data = await response.json().catch(()=>({}));
            showToast(data.detail || 'Could not approve trading for this account', 'error', 3200);
            await loadMyTradingAccount();
            return;
        }
        await loadMyTradingAccount();
    }
});

$('#pf-tr-connect-wallet')?.addEventListener('click', async ()=>{
    try{
        const privateMode = profileAuthModeValue() === 'private_key';
        const wallet = await connectWalletAddress({ requireSafe: !privateMode, forcePrompt: true, allowSavedSafeFallback: !privateMode });
        setReadonlyAddressField('#pf-tr-funder', wallet.eoa || '');
        setReadonlyAddressField('#pf-tr-safe', wallet.safe || '');
        const saved = await persistProfileFunderIfPresent({
            wallet_owner: wallet.eoa,
            safe_address: wallet.safe || wallet.funder,
            auth_mode: privateMode ? 'private_key' : 'session_key',
        });
        if (!saved.ok){
            showToast(saved.detail || 'Wallet connected but failed to save funder', 'error', 3200);
            return;
        }
        // Clear session keys — they belong to the previous wallet
        if (!privateMode){
            await Promise.allSettled([
            fetch('/api/user/trading-account/session-keys/trading', { method: 'DELETE', headers: authHeaders() }),
            fetch('/api/user/trading-account/session-keys/fee',     { method: 'DELETE', headers: authHeaders() }),
            ]);
        }
        await loadMyTradingAccount();
        if (privateMode){
            showToast('Wallet connected. Add the matching private key, then save.', 'success', 4000);
            return;
        }
        showToast(`Wallet connected. Session keys cleared — please regenerate them.`, 'warning', 4000);
    } catch (err) {
        showToast(err.message || 'Wallet connection failed', 'error', 3200);
    }
});

$('#pf-tr-clear-funder')?.addEventListener('click', async ()=>{
    setReadonlyAddressField('#pf-tr-funder', '');
    setReadonlyAddressField('#pf-tr-safe', '');
    refreshProfileDirty();
});

$('#pf-tr-clear-private-key')?.addEventListener('click', async ()=>{
    const r = await updateMyTradingAccountRequest({ clear_private_key: true });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to clear private key', 'error', 3200); return; }
    const input = $('#pf-tr-private-key');
    if (input) input.value = '';
    showToast('Private key cleared', 'success');
    await loadMyTradingAccount();
});

$('#pf-tr-generate-trading')?.addEventListener('click', async ()=>{
    const saved = await persistProfileFunderIfPresent();
    if (!saved.ok){ showToast(saved.detail || 'Failed to save funder', 'error', 3200); return; }
    const r = await fetch('/api/user/trading-account/session-keys/trading/generate', {
        method: 'POST',
        headers: authHeaders(),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to set trading key', 'error', 3200); return; }
    showToast('Trading session key updated', 'success');
    await loadMyTradingAccount();
});

$('#pf-tr-generate-fee')?.addEventListener('click', async ()=>{
    const saved = await persistProfileFunderIfPresent();
    if (!saved.ok){ showToast(saved.detail || 'Failed to save funder', 'error', 3200); return; }
    const r = await fetch('/api/user/trading-account/session-keys/fee/generate', {
        method: 'POST',
        headers: authHeaders(),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to set fee key', 'error', 3200); return; }
    showToast('Fee session key updated', 'success');
    await loadMyTradingAccount();
});

$('#pf-tr-clear-trading')?.addEventListener('click', async ()=>{
    const r = await fetch('/api/user/trading-account/session-keys/trading', {
        method: 'DELETE',
        headers: authHeaders(),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to clear trading key', 'error', 3200); return; }
    showToast('Trading session key cleared', 'success');
    await loadMyTradingAccount();
});

$('#pf-tr-clear-fee')?.addEventListener('click', async ()=>{
    const r = await fetch('/api/user/trading-account/session-keys/fee', {
        method: 'DELETE',
        headers: authHeaders(),
    });
    const js = await r.json().catch(()=>({}));
    if (!r.ok){ showToast(js.detail || 'Failed to clear fee key', 'error', 3200); return; }
    showToast('Fee session key cleared', 'success');
    await loadMyTradingAccount();
});

// Change password dialog wiring
const dlgPass = $('#dlg-pass');
$('#pf-open-pass')?.addEventListener('click', ()=>{ $('#pass-hint').textContent=''; $('#dlg-old').value=''; $('#dlg-new').value=''; $('#dlg-pw-req').style.display='none'; dlgPass.showModal(); });
$('#pass-cancel')?.addEventListener('click', ()=>{ try{ dlgPass.close(); }catch(_){} });
const pwDlgInput = $('#dlg-new');
pwDlgInput?.addEventListener('input', ()=>{
    const v = pwDlgInput.value||''; const hasLen=v.length>=10, hasMax=v.length<=20, hasLet=/[A-Za-z]/.test(v), hasDig=/\d/.test(v);
    $('#dlg-pw-req').style.display = v.length? 'block':'none';
    const set=(s,o)=>{const el=$(`#dlg-pw-req li[data-rule="${s}"]`); if (el) el.classList.toggle('ok',!!o)}; set('len',hasLen); set('max',hasMax); set('letters',hasLet); set('digits',hasDig);
});
$('#pass-submit')?.addEventListener('click', async (e)=>{
    e.preventDefault();
    const old_password = ($('#dlg-old').value||''); const new_password = ($('#dlg-new').value||'');
    if (!old_password || !new_password) { $('#pass-hint').textContent='Please enter both current and new password.'; return; }
    const strong=/^(?=.*[A-Za-z])(?=.*\d).{10,20}$/.test(new_password); if(!strong){ $('#pass-hint').textContent='New password does not meet requirements (10-20 chars, letters and numbers).'; return; }
    const r = await fetch('/api/user/profile', {method:'POST', headers:{'Content-Type':'application/json', ...authHeaders()}, body: JSON.stringify({old_password,new_password})});
    const js = await r.json().catch(()=>({}));
    if (r.ok){ $('#pass-hint').textContent='Password changed.'; setTimeout(()=>{ try{ dlgPass.close(); }catch(_){} }, 300); }
    else{ $('#pass-hint').textContent= js.detail || 'Failed to change password.'; }
});

// Toggle eye buttons (change password dialog)
function wireToggle(btnSel, inputSel){
    const b = document.querySelector(btnSel); const i = document.querySelector(inputSel);
    if (!b || !i) return;
    const sync = ()=>{
        const isPw = i.getAttribute('type') === 'password';
        b.classList.toggle('is-revealed', !isPw);
        b.title = isPw ? 'Show password' : 'Hide password';
        b.setAttribute('aria-label', b.title);
    };
    sync();
    b.addEventListener('click', ()=>{
        const isPw = i.getAttribute('type') === 'password';
        i.setAttribute('type', isPw ? 'text' : 'password');
        sync();
    });
}
wireToggle('#dlg-old-toggle', '#dlg-old');
wireToggle('#dlg-new-toggle', '#dlg-new');

// Delete account functionality
async function loadProfileDeleteButton(){
    // Hide delete card for admin users
    const r = await fetch('/api/me', {headers: authHeaders()});
    if (r.ok) {
        const me = await r.json();
        const deleteCard = $('#delete-account-card');
        if (me.is_admin) {
            deleteCard.style.display = 'none';
        } else {
            deleteCard.style.display = 'block';
        }
    }
}

$('#pf-delete-account')?.addEventListener('click', ()=>{
    const dlgDelete = $('#dlg-delete-account');
    $('#delete-hint').textContent = '';
    $('#delete-confirm-username').value = '';
    $('#delete-confirm').disabled = true;
    dlgDelete.showModal();
});

$('#delete-cancel')?.addEventListener('click', ()=>{
    try{ $('#dlg-delete-account').close(); } catch(_){}
});

$('#delete-confirm-username')?.addEventListener('input', ()=>{
    const currentUsername = $('#pf-username-view').textContent || '';
    const enteredUsername = $('#delete-confirm-username').value || '';
    const confirmBtn = $('#delete-confirm');
    confirmBtn.disabled = (enteredUsername !== currentUsername);
});

$('#delete-confirm')?.addEventListener('click', async (e)=>{
    e.preventDefault();
    const currentUsername = $('#pf-username-view').textContent || '';
    const enteredUsername = $('#delete-confirm-username').value || '';

    if (enteredUsername !== currentUsername) {
        $('#delete-hint').textContent = 'Username does not match.';
        return;
    }

    try {
        $('#dlg-delete-account').close();
        const response = await fetch('/api/user/delete', {method:'DELETE', headers: authHeaders()});
        if (response.ok) {
            alert('Account deleted successfully. You will be logged out.');
            doLogout();
        } else {
            const error = await response.json().catch(()=>({}));
            alert('Failed to delete account: ' + (error.detail || 'Unknown error'));
        }
    } catch (error) {
        alert('Error: ' + error.message);
    }
});

// Add backdrop close functionality for delete account dialog
const dlgDeleteAccount = $('#dlg-delete-account');
let deleteBackdropDown = false;
dlgDeleteAccount.addEventListener('mousedown', (e)=>{ deleteBackdropDown = (e.target === dlgDeleteAccount); });
dlgDeleteAccount.addEventListener('click', (e)=>{ if (e.target === dlgDeleteAccount && deleteBackdropDown) { try{ dlgDeleteAccount.close(); }catch(_){} } deleteBackdropDown=false; });
dlgDeleteAccount.addEventListener('cancel', (e)=>{ e.preventDefault(); try{ dlgDeleteAccount.close(); }catch(_){} });

// Admin delete-trading-account dialog
$('#admin-delete-cancel')?.addEventListener('click', ()=>{
    adminDeleteTargetName = '';
    try{ $('#dlg-admin-delete').close(); } catch(_){}
});

$('#admin-delete-confirm')?.addEventListener('click', async (e)=>{
    e.preventDefault();
    const target = String(adminDeleteTargetName || '').trim();
    if (!target){
        $('#admin-delete-hint').textContent = 'No account selected.';
        return;
    }
    try{
        const dlg = $('#dlg-admin-delete');
        if (dlg) dlg.close();
        const r = await fetch(`/api/trading/accounts/${encodeURIComponent(target)}`, {
            method: 'DELETE',
            headers: authHeaders(),
        });
        const js = await r.json().catch(()=>({}));
        if (!r.ok){
            showToast(js.detail || 'Failed to delete account', 'error', 3200);
            return;
        }
        showToast(`Deleted ${target}`, 'success');
        adminDeleteTargetName = '';
        await loadAdminTradingAccounts();
    } catch (err){
        showToast(err.message || 'Failed to delete account', 'error', 3200);
    }
});

const dlgAdminDelete = $('#dlg-admin-delete');
if (dlgAdminDelete){
    let adminDeleteBackdropDown = false;
    dlgAdminDelete.addEventListener('mousedown', (e)=>{ adminDeleteBackdropDown = (e.target === dlgAdminDelete); });
    dlgAdminDelete.addEventListener('click', (e)=>{ if (e.target === dlgAdminDelete && adminDeleteBackdropDown) { try{ dlgAdminDelete.close(); }catch(_){} } adminDeleteBackdropDown=false; });
    dlgAdminDelete.addEventListener('cancel', (e)=>{ e.preventDefault(); try{ dlgAdminDelete.close(); }catch(_){} });
}

// Load real statistics for about page
let aboutStatsRefreshTimer = null;
async function loadStats() {
    const fields=[['st-days','days_running'],['st-profit','total_profit'],['st-users','users']];
    try {
        const response = await fetch('/api/stats');
        if (!response.ok) throw new Error(`Stats request failed (${response.status})`);
        const stats = await response.json();
        if (aboutStatsRefreshTimer) clearTimeout(aboutStatsRefreshTimer);
        const nextRefresh = Date.parse(stats.next_refresh_at || '');
        if (Number.isFinite(nextRefresh)) {
            aboutStatsRefreshTimer = setTimeout(()=>loadStats(), Math.max(1000, nextRefresh - Date.now() + 1000));
        }
        for (const [id,key] of fields){
            const el=document.getElementById(id);
            if (!el) continue;
            if (stats[key] !== undefined && stats[key] !== null){
                el.textContent=String(stats[key]);
            }else if (el.classList.contains('loading-text')){
                el.textContent='Unavailable';
            }
            el.classList.remove('loading-text');
            el.removeAttribute('aria-label');
        }
    } catch (error) {
        console.error('Failed to load stats:', error);
        for (const [id] of fields){
            const el=document.getElementById(id);
            if (el?.classList.contains('loading-text')){
                el.textContent='Unavailable';
                el.classList.remove('loading-text');
                el.removeAttribute('aria-label');
            }
        }
    }
}

// About stats refresh at noon Pacific; signed-in account stats stay live.
function startStatsAutoRefresh() {
    setInterval(() => {
        if (!isAuthed()) return;
        const selected = document.getElementById('user-account')?.value;
        const accountName = isAdmin && selected ? selected : null;
        loadUserStats(accountName, {preserve:true, force:true});
    }, 30000);
}

function startActivityAutoRefresh() {
    if (activityRefreshTimer) return;
    const refresh = ()=>{
        const userPage=document.getElementById('page-user');
        if (!isAuthed() || document.visibilityState !== 'visible' || !userPage?.classList.contains('active')) return;
        const selected=document.getElementById('user-account')?.value;
        const accountName=isAdmin && selected ? selected : currentUsername;
        if (accountName) loadTrades(accountName);
    };
    activityRefreshTimer=setInterval(refresh,15000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
}

// Load stats on page load - just do a simple update
loadStats();

// Start auto-refresh
startStatsAutoRefresh();
