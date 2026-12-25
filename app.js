import { CATS, LIMIT, category, distText, isCafe, makeStore, meters } from './logic.js';
import { details, loadGoogle, makeMap, search } from './google.js';

const $ = (id) => document.getElementById(id);
const store = makeStore(localStorage);
const FOOD = '#c4360f', CAFE = '#74451f', INK = '#221c17';
const SEOUL = { lat: 37.5663, lng: 126.9779 };
const MORE = {
  한식: { query: '한식', type: 'korean_restaurant' }, 일식: { query: '일식', type: 'japanese_restaurant' },
  중식: { query: '중식', type: 'chinese_restaurant' }, 양식: { query: '양식', type: 'restaurant' },
};
const QUERY = { food: { query: '음식점', type: 'restaurant' }, cafe: { query: '카페', type: 'cafe' } };
const LIMIT_TEXT = `이번 달 무료 한도에 가까워져서 멈췄어요. 요금이 나오지 않도록 월 ${LIMIT}회까지만 불러와요.`;

// 가게 정보는 앱이 켜져 있는 동안만 메모리에 둡니다.
const known = new Map();
const blank = () => ({ at: null, ids: [], busy: false, error: '', more: {} });
const s = { tab: 'food', cat: '전체', sel: null, big: false, moved: false, me: null, located: true, authFailed: false,
  food: blank(), cafe: blank(), fav: { busy: false, error: '', failed: new Set() } };
let gmap = null;

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.filter((x) => x !== null && x !== false));
  return n;
}
const starIcon = () => {
  const t = document.createElement('template');
  t.innerHTML = '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2.8l2.85 5.9 6.45.88-4.7 4.52 1.15 6.45L12 17.45l-5.75 3.1 1.15-6.45-4.7-4.52 6.45-.88z"/></svg>';
  return t.content.firstChild;
};
const tint = (p) => isCafe(p) ? CAFE : FOOD;
const errorText = (e) => !navigator.onLine ? '인터넷 연결을 확인해 주세요.'
  : /RESOURCE_EXHAUSTED|quota/i.test(e) ? '구글에 정해 둔 하루 한도를 다 썼어요. 한국 시간 오후 4~5시쯤 다시 열려요.'
  : /PERMISSION_DENIED|REQUEST_DENIED|API key|not authorized|blocked/i.test(e) ? '구글이 요청을 거절했어요. API 키의 제한 설정과 Places API (New) 사용 설정을 확인해 주세요.'
  : '가게 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.';

function visible() {
  const favs = store.favs();
  let ids;
  if (s.tab === 'fav') ids = [...new Set(s.sel ? [...favs, s.sel] : favs)];
  else ids = [...new Set([...s[s.tab].ids, ...Object.values(s[s.tab].more).flat()])];
  let list = ids.map((id) => known.get(id)).filter(Boolean);
  if (s.tab === 'food') list = list.filter((p) => !isCafe(p) && (s.cat === '전체' || category(p) === s.cat || s.food.more[s.cat]?.includes(p.id)));
  list = list.map((p) => ({ ...p, m: s.me ? meters(s.me, p) : null }));
  const near = (a, b) => s.me ? a.m - b.m : 0;
  return list.sort(store.sort() === 'reviews' ? (a, b) => b.reviews - a.reviews || near(a, b) : near);
}

async function run(tab, moreCat) {
  const t = s[tab];
  if (t.busy || !gmap) return;
  if (!store.spend('search')) { t.error = LIMIT_TEXT; return render(); }
  const center = moreCat ? t.at : gmap.center();
  t.busy = true; t.error = '';
  if (!moreCat) s.moved = false;
  render();
  try {
    const found = await search({ ...(moreCat ? MORE[moreCat] : QUERY[tab]), center });
    found.forEach((p) => known.set(p.id, p));
    const ids = found.map((p) => p.id);
    if (moreCat) t.more[moreCat] = ids;
    else { t.at = center; t.ids = ids; t.more = {}; }
  } catch (e) {
    console.error(e);
    t.error = errorText(String(e?.code || '') + ' ' + String(e?.message || e));
  }
  t.busy = false;
  checkMoved();
  render();
}

async function loadFavs(retry) {
  const t = s.fav;
  if (t.busy || !gmap) return;
  if (retry) t.failed.clear();
  t.error = '';
  const ids = store.favs().filter((id) => !known.has(id) && !t.failed.has(id));
  if (!ids.length) return render();
  t.busy = true; render();
  await Promise.all(ids.map(async (id) => {
    if (!store.spend('details')) { t.failed.add(id); t.error = LIMIT_TEXT; return; }
    try { known.set(id, await details(id)); }
    catch (e) { console.error(e); t.failed.add(id); t.error ||= errorText(String(e?.code || '') + ' ' + String(e?.message || e)); }
  }));
  t.busy = false; render();
}

function go(tab) {
  s.tab = tab; s.sel = null; s.moved = false;
  render();
  if (!gmap) return;
  if (tab === 'fav') loadFavs();
  else if (!s[tab].at) run(tab);
  else gmap.pan(s[tab].at);
}

function pick(p) {
  s.sel = p.id; render();
  // 음식점과 카페에서 핀을 눌러 움직인 것은 "다시 검색" 대상이 아닙니다.
  const c = gmap.map.getBounds();
  if (!c || !c.contains(p) || s.tab === 'fav') gmap.pan(p);
}

function checkMoved() {
  if (s.tab === 'fav' || !gmap) return (s.moved = false);
  const at = s[s.tab].at, b = gmap.map.getBounds();
  if (!at) return (s.moved = !s[s.tab].busy);
  if (!b) return;
  const lat = b.getCenter().lat();
  const width = meters({ lat, lng: b.getSouthWest().lng() }, { lat, lng: b.getNorthEast().lng() });
  s.moved = meters(at, gmap.center()) > Math.max(80, width * 0.25);
}

function starButton(p, cls, label) {
  const on = store.favs().includes(p.id);
  return el('button', { type: 'button', className: cls, 'aria-pressed': on, 'aria-label': p.name + (on ? ' 즐겨찾기에서 빼기' : ' 즐겨찾기에 넣기'),
    onclick: () => { store.toggleFav(p.id); render(); } }, starIcon(), label ? (on ? '저장됨' : '즐겨찾기') : '');
}
const sub = (p) => [s.tab !== 'cafe' && (isCafe(p) ? '카페' : category(p) === '기타' ? p.typeName || '기타' : category(p)), `리뷰 ${p.reviews.toLocaleString('ko-KR')}개`].filter(Boolean).join(', ');

function detailView(p) {
  const place = [p.typeName, p.m !== null && `여기서 ${distText(p.m)}`].filter(Boolean).join(', ');
  const box = el('div', { className: 'detail' },
    el('div', { className: 'top' }, el('div', {}, el('h1', {}, p.name), el('div', { className: 'muted' }, place)),
      el('button', { type: 'button', className: 'close', 'aria-label': '닫고 목록으로', onclick: () => { s.sel = null; render(); } }, '×')),
    el('div', {}, el('span', { className: 'big-rate' }, p.rating ? p.rating.toFixed(1) : '없음'), `구글 리뷰 ${p.reviews.toLocaleString('ko-KR')}개`),
    p.closed && el('div', { className: 'muted' }, '구글에 휴업 또는 폐업으로 표시된 곳이에요.'),
    p.reviews < 50 && el('div', { className: 'muted' }, '리뷰가 적어서 평점이 정확하지 않을 수 있어요.'),
    el('div', { className: 'acts' }, starButton(p, 'wide', true),
      el('a', { className: 'wide', href: p.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${p.id}`, target: '_blank', rel: 'noopener' }, '구글맵에서 열기')),
    p.credits.length > 0 && el('div', { className: 'muted' }, '정보 제공: ' + p.credits.map((c) => c.provider).join(', ')));
  box.style.setProperty('--c', tint(p));
  return box;
}

const sortButton = (key, label) => el('button', { type: 'button', 'aria-pressed': store.sort() === key,
  onclick: () => { store.setSort(key); render(); } }, label);

function listView(list) {
  const fav = s.tab === 'fav', t = s[s.tab], filtered = s.tab === 'food' && s.cat !== '전체';
  const what = s.tab === 'food' ? (filtered ? s.cat : '음식점') : '카페';
  const near = !t.at || (s.me && meters(s.me, t.at) < 300) ? '내 근처 ' : '이 지역 ';
  const rows = el('div', { className: 'rows' });
  for (const p of list) {
    const row = el('div', { className: 'row' },
      el('button', { type: 'button', className: 'go', onclick: () => pick(p) },
        el('span', { className: 'rate' }, p.rating ? p.rating.toFixed(1) : '-'),
        el('span', { className: 'name' }, el('b', {}, p.name), el('span', { className: 'muted' }, sub(p))),
        p.m !== null && el('span', { className: 'dist' }, distText(p.m))),
      starButton(p, 'star'));
    row.style.setProperty('--c', tint(p));
    rows.append(row);
  }
  const msg = (text) => rows.append(el('div', { className: 'msg', role: 'status' }, text));
  const button = (text, onclick) => rows.append(el('button', { type: 'button', className: 'soft', onclick }, text));
  if (s.authFailed) msg('구글이 API 키를 받아들이지 않았어요. 아래 설정에서 키를 확인해 주세요.');
  else if (t.error) { msg(t.error); if (t.error !== LIMIT_TEXT) button('다시 시도', () => fav ? loadFavs(true) : run(s.tab)); }
  else if (t.busy || !gmap) msg(gmap ? '불러오는 중이에요.' : '지도와 내 위치를 불러오는 중이에요.');
  else if (!s.located && !fav && !t.at) msg('내 위치를 알 수 없어요. 폰 설정에서 위치 권한을 허용하거나, 지도를 옮긴 뒤 "이 지역 다시 검색"을 눌러 주세요.');
  else if (!list.length) msg(fav ? '아직 저장한 곳이 없어요. 마음에 드는 가게의 별을 눌러 보세요.' : '이 근처에는 조건에 맞는 곳이 없어요. 지도를 옮겨 다시 검색해 보세요.');
  if (!t.busy && !t.error && filtered && t.at && MORE[s.cat] && !t.more[s.cat]) button(s.cat + ' 더 찾기', () => run('food', s.cat));
  rows.append(el('div', { className: 'foot muted' }, (fav ? '' : '구글 평점 4.0 이상, ') + '정보 출처: Google Maps', el('button', { type: 'button', className: 'text', onclick: () => openSettings() }, '설정')));
  return [el('div', { className: 'head' },
    el('div', {}, el('h1', {}, (fav ? '즐겨찾기 ' : near + what + ' ') + list.length + '곳'),
      el('div', { className: 'sorts', role: 'group', 'aria-label': '정렬' }, sortButton('near', '가까운 순'), sortButton('reviews', '리뷰 많은 순'))),
    el('button', { type: 'button', className: 'text', onclick: () => { s.big = !s.big; render(); } }, s.big ? '지도 보기' : '목록 펼치기')), rows];
}

function render() {
  const list = visible(), favs = store.favs(), hit = list.find((p) => p.id === s.sel);
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === s.tab));
  $('cats').hidden = s.tab !== 'food';
  document.querySelectorAll('#cats button').forEach((b) => b.setAttribute('aria-pressed', b.textContent === s.cat));
  $('research').hidden = !s.moved || s.authFailed;
  const sheet = $('sheet'), scroll = sheet.querySelector('.rows')?.scrollTop || 0;
  if (sheet.dataset.view === 'list') sheet.dataset.scroll = scroll;
  sheet.className = hit ? '' : 'list' + (s.big ? ' big' : '');
  sheet.replaceChildren(...(hit ? [detailView(hit)] : listView(list)));
  const of = s.tab + s.cat + store.sort(), same = sheet.dataset.of === of;
  if (!hit && same) sheet.querySelector('.rows').scrollTop = sheet.dataset.scroll || 0;
  sheet.dataset.view = hit ? 'detail' : 'list';
  sheet.dataset.of = of;
  if (!gmap) return;
  const pins = list.map((p) => {
    const on = p.id === s.sel;
    const n = el('button', { type: 'button', className: 'pin', 'aria-label': `${p.name}, 평점 ${p.rating ?? '없음'}`, onclick: () => pick(p) },
      el('span', {}, (favs.includes(p.id) ? '★ ' : '') + (on ? p.name + ' ' : '') + (p.rating ? p.rating.toFixed(1) : '-')), el('i'));
    n.style.setProperty('--c', on ? INK : tint(p));
    n.style.zIndex = on ? 5 : 1;
    return { node: n, pos: { lat: p.lat, lng: p.lng } };
  });
  if (s.me) pins.unshift({ node: el('div', { className: 'me', role: 'img', 'aria-label': '내 위치' }), pos: s.me });
  gmap.show(pins);
}

function openSettings(error = '') {
  $('settings').hidden = false;
  $('keyInput').value = store.key();
  $('keyError').textContent = error;
  $('settingsClose').hidden = !store.key();
  const u = store.usage();
  $('usage').textContent = `이번 달 이 폰에서 쓴 횟수: 검색 ${u.search}회, 즐겨찾기 정보 ${u.details}회. 각각 ${LIMIT}회가 되면 앱이 스스로 멈춰요. 구글 무료 한도는 각각 1,000회예요.`;
}

const locate = () => new Promise((resolve) => {
  if (!navigator.geolocation) return resolve(null);
  navigator.geolocation.getCurrentPosition(({ coords: c }) => resolve({ lat: c.latitude, lng: c.longitude }), () => resolve(null),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
});
function follow() {
  navigator.geolocation?.watchPosition(({ coords: c }) => {
    const next = { lat: c.latitude, lng: c.longitude };
    if (s.me && meters(s.me, next) < 15) return;
    s.me = next; s.located = true; render();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
}

async function start() {
  render();
  try {
    const [, me] = await Promise.all([loadGoogle(store.key()), locate()]);
    s.me = me; s.located = !!me;
    gmap = makeMap($('map'), me || SEOUL);
    gmap.map.addListener('idle', () => { const was = s.moved; checkMoved(); if (was !== s.moved) render(); });
    if (s.authFailed) return render();
    if (s.tab === 'fav') loadFavs();
    else if (me) run(s.tab);
    else { s.moved = true; render(); }
    follow();
  } catch (e) {
    console.error(e);
    s[s.tab].error = '구글 지도를 불러오지 못했어요. 인터넷 연결을 확인하고 앱을 다시 열어 주세요.';
    render();
  }
}

window.gm_authFailure = () => { s.authFailed = true; render(); openSettings('구글이 이 키를 받아들이지 않았어요. 키, 웹사이트 제한, 결제 계정 연결을 확인해 주세요.'); };
$('cats').append(...CATS.map((c) => el('button', { type: 'button', onclick: () => { s.cat = c; s.sel = null; render(); } }, c)));
document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => go(b.dataset.tab); });
$('research').onclick = () => { s.sel = null; run(s.tab); };
$('home').onclick = async () => {
  if (!gmap) return;
  if (!s.me) { s.me = await locate(); s.located = !!s.me; render(); }
  if (s.me) gmap.pan(s.me);
};
$('settingsClose').onclick = () => { $('settings').hidden = true; };
$('keyForm').onsubmit = (e) => {
  e.preventDefault();
  const key = $('keyInput').value.trim();
  if (!/^[\w-]{30,}$/.test(key)) return ($('keyError').textContent = '키가 올바르지 않아요. 구글에서 키 전체를 복사해 붙여 넣어 주세요.');
  store.setKey(key);
  location.reload();
};
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
if (store.key()) start(); else { render(); openSettings(); }
