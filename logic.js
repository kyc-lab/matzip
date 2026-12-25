// 화면과 무관한 계산과 저장. 구글 정책상 장기 저장은 장소 ID만 합니다.
export const LIMIT = 950; // 구글 무료 한도는 항목별 월 1,000회

const has = (...words) => (types) => types.some((t) => words.some((w) => t.includes(w)));
const RULES = [
  ['한식', has('korean')],
  ['일식', has('japanese', 'sushi', 'ramen', 'yakiniku', 'yakitori', 'tonkatsu')],
  ['중식', has('chinese', 'dim_sum', 'dumpling', 'cantonese')],
  ['양식', has('italian', 'french', 'pizza', 'american', 'steak', 'hamburger', 'spanish', 'mediterranean', 'european', 'greek', 'german', 'western', 'brunch', 'tapas', 'bistro')],
];
export const CATS = ['전체', ...RULES.map((r) => r[0]), '기타'];
const CAFE = ['cafe', 'coffee', 'tea_house', 'bakery', 'dessert', 'pastry', 'cake_shop', 'ice_cream', 'donut', 'confectionery'];

export const isCafe = (p) => p.primaryType
  ? CAFE.some((w) => p.primaryType.includes(w))
  : p.types.includes('cafe') && !p.types.includes('restaurant');

// 대표 분류를 먼저 보고, 없으면 나머지 분류를 봅니다.
export function category(p) {
  for (const types of [[p.primaryType || ''], p.types]) {
    const hit = RULES.find(([, match]) => match(types));
    if (hit) return hit[0];
  }
  return '기타';
}

export function meters(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
export const distText = (m) => m < 1000 ? Math.round(m / 10) * 10 + 'm' : (m / 1000).toFixed(1) + 'km';

// 구글 청구 기준인 미국 태평양 시간으로 달을 나눕니다.
export const billingMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now);

// github.io 주소는 다른 앱과 저장 공간을 함께 쓰므로 이름 앞에 matzip.을 붙입니다.
export function makeStore(storage) {
  const read = (k, d) => { try { return JSON.parse(storage.getItem('matzip.' + k)) ?? d; } catch { return d; } };
  const write = (k, v) => storage.setItem('matzip.' + k, JSON.stringify(v));
  const usage = () => {
    const u = read('usage', {}), month = billingMonth();
    return u.month === month ? u : { month, search: 0, details: 0 };
  };
  return {
    usage,
    // 호출 직전에 셉니다. 한도에 닿으면 false를 돌려주고 호출하지 않습니다.
    spend(kind) {
      const u = usage();
      if (u[kind] >= LIMIT) return false;
      write('usage', { ...u, [kind]: u[kind] + 1 });
      return true;
    },
    key: () => read('key', ''),
    setKey: (k) => write('key', k),
    sort: () => read('sort', 'near'),
    setSort: (v) => write('sort', v),
    favs: () => read('favs', []),
    toggleFav(id) {
      const f = read('favs', []);
      write('favs', f.includes(id) ? f.filter((x) => x !== id) : [...f, id]);
    },
  };
}
