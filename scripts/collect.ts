// 매일 KAMIS 소매가격을 받아서 앱이 읽을 JSON을 만드는 수집기.
// 실행: KAMIS_CERT_KEY=... KAMIS_CERT_ID=... node scripts/collect.ts
// 결과: docs/data/latest.json, docs/data/hist/{지역}.json  (GitHub Pages로 공개)
//       data/snapshots/{날짜}.json                         (그래프용 기록)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { CATALOG, DEFAULT_RANK, DOMESTIC_RE, IMPORTED_RE, KAMIS_CATEGORY, REGIONS, SURVEY_CITIES, type CatalogEntry, type CategoryId } from '../src/data/catalog.ts';

const BASE = 'https://www.kamis.or.kr/service/price/xml.do';
const CATS = ['100', '200', '300', '400', '500', '600'];
const OUT = 'docs/data';
const SNAP = 'data/snapshots';
const HIST_DAYS = 60;
const PAST = 'data/past'; // 한 달 전·1년 전 비교용 (그래프에는 안 써요)

type Raw = Record<string, string | undefined>;
type Fields = { now?: number; d1?: number; w1?: number; w2?: number; m1?: number; y1?: number };
type Row = Fields & { cat: string; code: string; name: string; kind: string; kindName: string; rank: string; unit: string };
export type FetchRows = (region: string, cat: string, day: string) => Promise<Raw[] | null>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const num = (v?: string) => {
  if (v == null) return undefined;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

// 전국 = KAMIS가 직접 내는 '전체지역' 평균 (10/28: 예전엔 조사 도시 평균을 우리가 내서 KAMIS 평균과 3%쯤 달랐어요)
export const NATIONAL = 'nat';

// ── KAMIS 호출 ──
// 빈 응답이 어떤 모양으로 몇 번 왔는지 (로그용)
const emptySeen = new Map<string, number>();
const noteEmpty = (why: string) => emptySeen.set(why, (emptySeen.get(why) ?? 0) + 1);

export const kamisFetch: FetchRows = async (region, cat, day) => {
  const key = process.env.KAMIS_CERT_KEY;
  const id = process.env.KAMIS_CERT_ID;
  if (!key || !id) throw new Error('KAMIS_CERT_KEY / KAMIS_CERT_ID 가 없어요');
  const qs = new URLSearchParams({
    action: 'dailyPriceByCategoryList',
    p_product_cls_code: '01', // 01 = 소매
    ...(region === NATIONAL ? {} : { p_country_code: region }), // 지역코드를 빼면 KAMIS '전체지역'(전국 평균)
    p_regday: day,
    p_convert_kg_yn: 'N',
    p_item_category_code: cat,
    p_cert_key: key,
    p_cert_id: id,
    p_returntype: 'json',
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${BASE}?${qs}`, { signal: AbortSignal.timeout(45000) });
      const json = JSON.parse(await res.text());
      await sleep(1000);
      const d = json?.data;
      if (Array.isArray(d) && typeof d[0] === 'string') {
        // 오류코드 ("001" = 데이터 없음, 그 외는 인증 등 문제)
        if (d[0] === '001') {
          noteEmpty('코드 001');
          return [];
        }
        throw new Error(`KAMIS 오류코드 ${d[0]}`);
      }
      if (d?.error_code && d.error_code !== '000') throw new Error(`KAMIS 오류코드 ${d.error_code}`);
      const items = Array.isArray(d) ? d : Array.isArray(d?.item) ? d.item : d?.item ? [d.item] : [];
      // 12/18: KAMIS가 가격(data) 대신 서버 오류 안내({status, error, …})를 줄 때가 있어요 → '조사값 없음'이 아니라 실패로 보고 다시 받아요
      if (d === undefined) {
        noteEmpty(`서버 오류 안내 ${json?.status ?? ''} ${json?.errorCode ?? json?.error ?? ''}`.trim().slice(0, 80));
        await sleep(2000 * (attempt + 1));
        continue;
      }
      if (!items.length) noteEmpty(`빈 응답 ${JSON.stringify(d).slice(0, 60)}`);
      return items.filter((x: unknown) => typeof x === 'object');
    } catch (e) {
      if (String(e).includes('오류코드') && !String(e).includes('001')) throw e;
      // 연결 실패 등도 이유를 남겨요 (주소에 인증키가 있어 오류 종류만)
      const err = e as Error & { cause?: { code?: string } };
      noteEmpty(`실패 ${err.name} ${err.cause?.code ?? ''}`.trim());
      await sleep(2000 * (attempt + 1));
    }
  }
  return null;
};

// ── 응답 한 줄 → 가격들 (dayN 라벨이 있으면 라벨로, 없으면 기본 순서로) ──
const LABEL_KEY: [RegExp, keyof Fields][] = [
  [/당일/, 'now'],
  [/1일\s*전/, 'd1'],
  [/2주일?\s*전/, 'w2'],
  [/1주일?\s*전/, 'w1'],
  [/1개월\s*전/, 'm1'],
  [/1년\s*전/, 'y1'],
];
const DEFAULT_ORDER: (keyof Fields | null)[] = ['now', 'd1', 'w1', 'w2', 'm1', 'y1', null];

export function parseRow(r: Raw, cat: string): Row {
  const f: Fields = {};
  for (let n = 1; n <= 7; n++) {
    const label = r[`day${n}`];
    let key: keyof Fields | null = DEFAULT_ORDER[n - 1];
    if (label) {
      const hit = LABEL_KEY.find(([re]) => re.test(label));
      key = hit ? hit[1] : null;
    }
    if (key) f[key] = num(r[`dpr${n}`]);
  }
  return {
    ...f,
    cat,
    code: String(r.item_code ?? ''),
    name: String(r.item_name ?? ''),
    kind: String(r.kind_code ?? ''),
    kindName: String(r.kind_name ?? ''),
    rank: String(r.rank_code ?? ''),
    unit: String(r.unit ?? ''),
  };
}

// ── 여러 지역을 빠짐없이 받기 ──
// 12/18: 12/14부터 KAMIS가 조사값이 있는데도 빈 답을 자주 줘서(서울 103개 → 10개) 지역 시세가 많이 비었어요.
// 빈 답이 온 (지역, 부류)는 모아서 다시 받아요. 최근 기록에 한 번도 없던 조합(의정부 과일 등)은 원래 조사가 없는 것이라 다시 안 받아요.
const RETRY_WAIT = Number(process.env.RETRY_WAIT_MS ?? 4000);
const RETRY_ROUNDS = 8;
const deadline = Date.now() + 22 * 60000; // 작업 제한(30분) 안에 끝나게

function expectedPairs(): Set<string> {
  // KAMIS 품목번호 첫 자리 = 부류, 축산물만 네 자리(4301 소고기 등)라 500
  const catOf = new Map<string, string>(CATALOG.map((e) => [e.id, e.code.length === 4 ? '500' : `${e.code[0]}00`]));
  const out = new Set<string>();
  if (!existsSync(SNAP)) return out;
  for (const f of readdirSync(SNAP).filter((x) => x.endsWith('.json')).sort().slice(-20)) {
    const { q } = JSON.parse(readFileSync(`${SNAP}/${f}`, 'utf8')) as { q: Record<string, Record<string, number>> };
    for (const [rg, m] of Object.entries(q)) for (const id of Object.keys(m)) if (catOf.has(id)) out.add(`${rg}/${catOf.get(id)}`);
  }
  return out;
}

export async function pull(fetchRows: FetchRows, regions: string[], day: string): Promise<Map<string, Row[]>> {
  const got = new Map<string, Row[]>();
  const expected = expectedPairs();
  let todo = regions.flatMap((region) => CATS.map((cat) => ({ region, cat })));
  for (let round = 0; round <= RETRY_ROUNDS && todo.length; round++) {
    if (round) {
      if (Date.now() > deadline) break;
      console.log(`빈 답 ${todo.length}건 다시 받기 (${round}번째)`);
      await sleep(RETRY_WAIT);
    }
    const left: typeof todo = [];
    for (const t of todo) {
      if (round && Date.now() > deadline) {
        left.push(t);
        continue;
      }
      const raw = await fetchRows(t.region, t.cat, day);
      if (raw?.length) got.set(`${t.region}/${t.cat}`, raw.map((r) => parseRow(r, t.cat)));
      else if (raw === null || expected.has(`${t.region}/${t.cat}`)) left.push(t);
    }
    todo = left;
  }
  if (todo.length) console.log(`⚠ ${day} 끝내 못 받은 것 ${todo.length}건: ${todo.map((t) => `${t.region}/${t.cat}`).join(' ')}`);
  if (emptySeen.size) console.log('빈 응답 모양:', JSON.stringify([...emptySeen]));
  return new Map(regions.map((rg) => [rg, CATS.flatMap((cat) => got.get(`${rg}/${cat}`) ?? [])]));
}

// ── 오늘 조사된 날 찾기 (당일 가격이 아직 안 올라왔으면 하루씩 앞으로) ──
function kstDay(offset = 0) {
  return new Date(Date.now() + 9 * 3600000 - offset * 86400000).toISOString().slice(0, 10);
}
function isWeekday(day: string) {
  const w = new Date(day + 'T00:00:00Z').getUTCDay();
  return w !== 0 && w !== 6;
}

export async function findSurveyDay(fetchRows: FetchRows, start = kstDay()): Promise<string | null> {
  let checked = 0;
  for (let off = 0; off < 10 && checked < 4; off++) {
    const d = new Date(start + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - off);
    const day = d.toISOString().slice(0, 10);
    if (!isWeekday(day)) continue;
    checked++;
    let rows = (await fetchRows('1101', '200', day)) ?? [];
    for (let i = 0; i < 3 && !rows.length; i++) {
      await sleep(RETRY_WAIT); // 12/18: 있는 날인데도 빈 답이 올 때가 있어 다시 물어봐요
      rows = (await fetchRows('1101', '200', day)) ?? [];
    }
    const filled = rows.map((r) => parseRow(r, '200')).filter((r) => r.now).length;
    console.log('probe', day, `${filled}/${rows.length}`);
    if (rows.length && filled / rows.length >= 0.5) return day;
  }
  return null;
}

// ── 품목 고르기 ──
type Chosen = { entry: CatalogEntry & { auto?: boolean }; kind: string; kindName?: string; rank: string; unit: string };

function rankOrder(entry: CatalogEntry) {
  return [...(entry.rank ?? []), ...DEFAULT_RANK];
}

export function chooseItems(all: Map<string, Row[]>): Chosen[] {
  const rows = [...all.entries()].flatMap(([region, rs]) => rs.filter((r) => r.now).map((r) => ({ ...r, region })));
  const chosen: Chosen[] = [];
  const usedCodes = new Set<string>();

  for (const entry of CATALOG) {
    const sameCode = rows.filter((r) => r.code === entry.code);
    if (sameCode.length) usedCodes.add(entry.code); // 국산이 없어도 수입 품종이 '새 품목'으로 따로 붙지 않게
    let match = sameCode.filter((r) => entry.kind === '*' || r.kind === entry.kind);
    // 지정한 품종이 오늘 조사에 없으면(KAMIS 품종 코드가 바뀌는 등) 같은 품목의 다른 품종으로 대신해요
    let wantKind = entry.kind;
    if (!match.length && entry.kind !== '*' && sameCode.length) {
      console.log(`${entry.name}: 품종 ${entry.kind} 조사값이 없어 다른 품종으로 대신해요 (${[...new Set(sameCode.map((r) => `${r.kind} ${r.kindName}`))].join(', ')})`);
      // 11/18: 다른 품목이 따로 쓰는 품종은 빼요 (포도 캠벨이 없을 때 샤인머스켓으로 대신해 '샤인머스켓' 품목과 똑같이 나왔음)
      const claimed = new Set(CATALOG.filter((e) => e !== entry && e.code === entry.code && e.kind !== '*').map((e) => e.kind));
      match = sameCode.filter((r) => !claimed.has(r.kind));
      wantKind = '*';
    } else if (!sameCode.length) console.log(`${entry.name}: 오늘 KAMIS 조사값 없음 (품목 ${entry.code})`);
    // 국산만: 품목·품종 이름에 수입/중국산 등이 들어간 줄은 빼요
    if (entry.origin === 'kr') match = match.filter((r) => !IMPORTED_RE.test(`${r.name} ${r.kindName}`));
    if (!match.length) {
      if (entry.origin === 'kr' && sameCode.length) console.log(`${entry.name}: 국산 품종이 조사되지 않아 이번엔 빼요`);
      continue;
    }
    // 품종: 지정했으면 그것, '*'면 가장 많은 지역에서 조사된 것 (국산만이면 '국산'이라고 적힌 품종 우선)
    const kindCount = new Map<string, number>();
    match.forEach((r) => kindCount.set(r.kind, (kindCount.get(r.kind) ?? 0) + 1));
    const isKr = (k: string) => (entry.origin === 'kr' && match.some((r) => r.kind === k && DOMESTIC_RE.test(`${r.name} ${r.kindName}`)) ? 1 : 0);
    const kind =
      wantKind !== '*' ? wantKind : [...kindCount.entries()].sort((a, b) => isKr(b[0]) - isKr(a[0]) || b[1] - a[1])[0][0];
    const ofKind = match.filter((r) => r.kind === kind);
    const order = rankOrder(entry);
    const ranks = [...new Set(ofKind.map((r) => r.rank))].sort(
      (a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99),
    );
    const rank = ranks[0];
    const unit = ofKind.find((r) => r.rank === rank)?.unit ?? '';
    const kindName = ofKind[0]?.kindName || undefined;
    if (entry.origin === 'kr') console.log(`국산 ${entry.name}: 품종 ${kind} ${kindName ?? ''} / 등급 ${rank}`);
    chosen.push({ entry, kind, kindName, rank, unit });
  }

  // 목록에 없는 새 품목(제철 과일 등)은 5개 지역 이상 조사되면 자동으로 추가
  const extra = new Map<string, (Row & { region: string })[]>();
  rows.filter((r) => !usedCodes.has(r.code)).forEach((r) => {
    const k = `${r.code}-${r.kind}`;
    extra.set(k, [...(extra.get(k) ?? []), r]);
  });
  for (const [k, list] of extra) {
    if (new Set(list.map((r) => r.region)).size < 5) continue;
    const r0 = list[0];
    const cat: CategoryId = KAMIS_CATEGORY[r0.cat] ?? 'veg';
    const ranks = [...new Set(list.map((r) => r.rank))].sort(
      (a, b) => (DEFAULT_RANK.indexOf(a) + 1 || 99) - (DEFAULT_RANK.indexOf(b) + 1 || 99),
    );
    const sameName = [...extra.keys()].filter((x) => extra.get(x)![0].name === r0.name).length > 1;
    chosen.push({
      entry: {
        id: `auto-${k}`,
        name: sameName ? `${r0.name} ${r0.kindName.replace(/\(.*$/, '')}` : r0.name,
        emoji: { grain: '🌾', veg: '🥬', mush: '🍄', fruit: '🍑', meat: '🥩', fish: '🐟', spice: '🧂' }[cat],
        cat,
        code: r0.code,
        kind: r0.kind,
        auto: true,
      },
      kind: r0.kind,
      rank: ranks[0],
      unit: r0.unit,
    });
  }
  return chosen;
}

// ── 메인 ──
export async function collect(fetchRows: FetchRows, opts: { day?: string; now?: string } = {}) {
  const day = opts.day ?? (await findSurveyDay(fetchRows));
  if (!day) {
    console.log('조사된 날을 찾지 못했어요. 이번엔 건너뛰어요.');
    if (emptySeen.size) console.log('빈 응답 모양:', JSON.stringify([...emptySeen]));
    return null;
  }
  console.log('survey day', day);

  // KAMIS가 가끔 최신 조사일을 덜 채워 돌려줘서 더 옛날 날짜로 되돌아가는 일이 있어요(12/16→12/15).
  // 날짜를 직접 준 게 아니면, 이미 저장된 것보다 옛날 날짜로는 덮어쓰지 않아요.
  if (!opts.day) {
    try {
      const prevDay = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8')).date as string;
      if (prevDay && prevDay > day) {
        console.log(`찾은 조사일 ${day}이 저장된 ${prevDay}보다 옛날이에요. 기존 데이터를 그대로 둬요.`);
        return null;
      }
    } catch {}
  }

  const regionCodes = [...Object.keys(SURVEY_CITIES), NATIONAL];
  const byRegion = await pull(fetchRows, regionCodes, day);
  for (const [region, rows] of byRegion) console.log(region, rows.length);

  // 품종·등급 고르기는 도시별 조사 기준으로 (전국 평균 줄은 고를 때 빼요)
  const chosen = chooseItems(new Map([...byRegion].filter(([rg]) => rg !== NATIONAL)));
  const KEYS: (keyof Fields)[] = ['now', 'd1', 'w1', 'w2', 'm1', 'y1'];
  const q: Record<string, Record<string, (number | null)[]>> = {};

  for (const [region, rows] of byRegion) {
    q[region] = {};
    for (const c of chosen) {
      const r = rows.find((x) => x.code === c.entry.code && x.kind === c.kind && x.rank === c.rank && x.now);
      if (r) q[region][c.entry.id] = KEYS.map((k) => r[k] ?? null);
    }
  }

  // 같은 조사일을 앞서 받은 기록이 있으면, 이번에 비어 온 칸만 그 값으로 채워요 (12/18: 받을 때마다 다른 칸이 비어 와서)
  if (existsSync(`${SNAP}/${day}.json`)) {
    const same = (JSON.parse(readFileSync(`${SNAP}/${day}.json`, 'utf8')) as { q: Record<string, Record<string, number>> }).q;
    let old: { date?: string; q?: typeof q } = {};
    try {
      old = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8'));
    } catch {}
    const ids = new Set(chosen.map((c) => c.entry.id));
    let kept = 0;
    for (const region of regionCodes) {
      for (const [id, p] of Object.entries(same[region] ?? {})) {
        if (!ids.has(id) || q[region][id]) continue;
        const full = old.date === day ? old.q?.[region === NATIONAL ? 'all' : region]?.[id] : undefined;
        q[region][id] = full && full[0] === Math.round(p) ? KEYS.map((_, i) => full[i] ?? null) : KEYS.map((_, i) => (i ? null : p));
        kept++;
      }
    }
    if (kept) console.log(`같은 날 앞서 받은 값 ${kept}건을 이어 써요`);
  }

  // '1일 전' 가격이 비어 있으면 우리가 저장해 둔 직전 조사일 가격으로 채워요
  mkdirSync(SNAP, { recursive: true });
  const prevFile = readdirSync(SNAP)
    .filter((f) => f.endsWith('.json') && f.slice(0, 10) < day)
    .sort()
    .pop();
  if (prevFile) {
    const prev = JSON.parse(readFileSync(`${SNAP}/${prevFile}`, 'utf8')) as { q: Record<string, Record<string, number>> };
    let filled = 0;
    for (const region of regionCodes) {
      for (const [id, v] of Object.entries(q[region])) {
        const p = prev.q[region]?.[id];
        if (v[1] == null && p) {
          v[1] = p;
          filled++;
        }
      }
    }
    if (filled) console.log(`1일 전 가격 ${filled}건을 ${prevFile.slice(0, 10)} 기록으로 채웠어요`);
  }

  // 1개월 전 / 1년 전이 비어 있으면, 그 날짜에서 가장 가까운 조사일 기록으로 채워요 (앞뒤 4일 안)
  // 그런 기록이 아직 없으면 KAMIS에서 그날 가격을 직접 받아 data/past에 저장해 둬요
  mkdirSync(PAST, { recursive: true });
  const dirOf = (d: string) => (existsSync(`${SNAP}/${d}.json`) ? SNAP : PAST);
  const listDays = () =>
    [...readdirSync(SNAP), ...readdirSync(PAST)].filter((f) => f.endsWith('.json')).map((f) => f.slice(0, 10));
  const fetchPast = async (target: string) => {
    for (const off of [0, -1, 1, -2, 2, -3, 3]) {
      const d = new Date(target + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + off);
      const pd = d.toISOString().slice(0, 10);
      if (!isWeekday(pd)) continue;
      const probe = ((await fetchRows('1101', '200', pd)) ?? []).map((r) => parseRow(r, '200')).filter((r) => r.now);
      if (probe.length < 5) continue;
      const pq: Record<string, Record<string, number>> = {};
      for (const [region, rows] of await pull(fetchRows, regionCodes, pd)) {
        pq[region] = {};
        for (const c of chosen) {
          const r = rows.find((x) => x.code === c.entry.code && x.kind === c.kind && x.rank === c.rank && x.now);
          if (r?.now) pq[region][c.entry.id] = r.now;
        }
      }
      writeFileSync(`${PAST}/${pd}.json`, JSON.stringify({ date: pd, q: pq }));
      console.log(`비교용 과거 가격 저장: ${pd} (목표 ${target})`);
      return;
    }
  };
  // 예전 기록(전국 값을 따로 받기 전)에 KAMIS 전체지역 값이 없으면 그날 것을 받아 기록에 더해요
  const addNational = async (d: string) => {
    const file = `${dirOf(d)}/${d}.json`;
    const rec = JSON.parse(readFileSync(file, 'utf8')) as { date: string; q: Record<string, Record<string, number>> };
    if (rec.q[NATIONAL] && Object.keys(rec.q[NATIONAL]).length) return;
    let rows: Row[] = [];
    try {
      rows = (await pull(fetchRows, [NATIONAL], d)).get(NATIONAL) ?? [];
    } catch (e) {
      console.log('전국 과거 값 받기 실패', d, e);
      return;
    }
    const m: Record<string, number> = {};
    for (const c of chosen) {
      const r = rows.find((x) => x.code === c.entry.code && x.kind === c.kind && x.rank === c.rank && x.now);
      if (r?.now) m[c.entry.id] = r.now;
    }
    if (!Object.keys(m).length) return;
    rec.q[NATIONAL] = m;
    writeFileSync(file, JSON.stringify(rec));
    console.log(`전국 과거 값 추가: ${d} (${Object.keys(m).length}개)`);
  };
  let snapDays = listDays();
  const nearest = (target: string) => {
    const t = new Date(target + 'T00:00:00Z').getTime();
    let best: string | null = null;
    let bestGap = 4.5 * 86400000;
    for (const d of snapDays) {
      const gap = Math.abs(new Date(d + 'T00:00:00Z').getTime() - t);
      if (gap < bestGap) {
        best = d;
        bestGap = gap;
      }
    }
    return best;
  };
  const shift = (months: number, years: number) => {
    const d = new Date(day + 'T00:00:00Z');
    d.setUTCFullYear(d.getUTCFullYear() + years, d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  };
  for (const [idx, target] of [
    [4, shift(-1, 0)],
    [5, shift(0, -1)],
  ] as [number, string][]) {
    const missing = Object.values(q['1101'] ?? {}).filter((v) => v[idx] == null).length;
    if (missing > 5 && !nearest(target)) {
      try {
        await fetchPast(target);
      } catch (e) {
        console.log('과거 가격 받기 실패', target, e);
      }
      snapDays = listDays();
    }
    const near = nearest(target);
    if (!near || near === day) continue;
    await addNational(near);
    const snapQ = (JSON.parse(readFileSync(`${dirOf(near)}/${near}.json`, 'utf8')) as { q: Record<string, Record<string, number>> }).q;
    for (const region of regionCodes)
      for (const [id, v] of Object.entries(q[region])) if (v[idx] == null && snapQ[region]?.[id]) v[idx] = snapQ[region][id];
  }

  // 30일 평균 ("평소보다 싸요" 배지용, q의 7번째 값)
  // 오늘을 뺀 지난 30일의 날짜별 가격: 저장해 둔 조사일 기록 + KAMIS가 준 1주 전·2주 전·1개월 전 가격
  // 기록이 3개 이상이고 2주 넘게 걸쳐 있을 때만 계산해요
  const AVG_IDX = KEYS.length;
  const dayMs = (d: string) => new Date(d + 'T00:00:00Z').getTime();
  const ago = (n: number) => new Date(dayMs(day) - n * 86400000).toISOString().slice(0, 10);
  for (const d of [...new Set(listDays())].filter((d) => d < day && d >= ago(30))) await addNational(d);
  const recent = [...new Set(listDays())]
    .filter((d) => d < day && d >= ago(30))
    .map((d) => ({ d, q: (JSON.parse(readFileSync(`${dirOf(d)}/${d}.json`, 'utf8')) as { q: Record<string, Record<string, number>> }).q }));
  let avgCount = 0;
  for (const region of regionCodes) {
    for (const [id, v] of Object.entries(q[region])) {
      const pts = new Map<string, number>();
      for (const s of recent) if (s.q[region]?.[id]) pts.set(s.d, s.q[region][id]);
      for (const [i, d] of [[2, ago(7)], [3, ago(14)], [4, shift(-1, 0)]] as [number, string][]) {
        // 같은 날 기록이 이미 있으면(앞뒤 하루) 그걸 써요
        const near = [...pts.keys()].some((k) => Math.abs(dayMs(k) - dayMs(d)) <= 86400000);
        if (v[i] != null && !near) pts.set(d, v[i]!);
      }
      const ds = [...pts.keys()].sort();
      v[AVG_IDX] = null;
      if (pts.size >= 3 && dayMs(ds[ds.length - 1]) - dayMs(ds[0]) >= 14 * 86400000) {
        const xs = [...pts.values()];
        v[AVG_IDX] = Math.round(xs.reduce((a, b) => a + b, 0) / xs.length / 10) * 10;
        if (region === '1101') avgCount++;
      }
    }
  }
  console.log(`30일 평균: 서울 ${avgCount}개 품목 계산 (기록 ${recent.length}일 + KAMIS 1주·2주·1개월 전)`);

  // 경기·강원 등 묶음 지역 = 속한 조사 도시들의 평균
  // 전국 = KAMIS '전체지역' 값. 그 품목이 KAMIS 전국 값에 없을 때만 조사 도시 평균으로 대신해요
  let natUsed = 0;
  let natFallback = 0;
  for (const r of REGIONS) {
    if (!r.members) continue;
    q[r.id] = {};
    for (const c of chosen) {
      if (r.id === 'all') {
        const nv = q[NATIONAL]?.[c.entry.id];
        if (nv?.[0] != null) {
          q.all[c.entry.id] = nv.map((x) => (x == null ? null : Math.round(x)));
          natUsed++;
          continue;
        }
        natFallback++;
      }
      const vals = r.members.map((rg) => q[rg]?.[c.entry.id]).filter(Boolean) as (number | null)[][];
      if (!vals.length) continue;
      q[r.id][c.entry.id] = [...KEYS, 'avg30'].map((_, i) => {
        const xs = vals.map((v) => v[i]).filter((x): x is number => x != null);
        return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length / 10) * 10 : null;
      });
    }
  }

  console.log(`전국: KAMIS 전체지역 값 ${natUsed}개, 조사 도시 평균으로 대신 ${natFallback}개`);
  const cab = q.all.cabbage?.[0];
  if (cab) console.log(`확인용 전국 배추: ${cab}원`);

  const items = chosen
    .filter((c) => q.all[c.entry.id])
    .map((c) => ({
      id: c.entry.id,
      name: c.entry.name,
      unit: c.unit,
      emoji: c.entry.emoji,
      cat: c.entry.cat,
      ...(c.entry.season ? { season: c.entry.season } : {}),
      ...(c.entry.origin ? { origin: c.entry.origin } : {}),
      ...(c.kindName ? { kindName: c.kindName } : {}),
    }));

  // 아직 다 안 올라온 날이면 (이전보다 품목이 확 적으면) 덮어쓰지 않아요
  let prevCount = 0;
  try {
    prevCount = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8')).items.length;
  } catch {}
  if (items.length < 10 || items.length < prevCount * 0.6) {
    console.log(`${day} 가격이 아직 덜 올라왔어요 (${items.length}개 / 이전 ${prevCount}개). 기존 데이터를 그대로 둬요.`);
    return null;
  }

  const regions = REGIONS.filter((r) => Object.keys(q[r.id] ?? {}).length > 0);
  const latest = { date: day, fetchedAt: opts.now ?? new Date().toISOString(), isSample: false, regions, items, q };

  // 그래프용 기록 쌓기
  mkdirSync(SNAP, { recursive: true });
  const snap: Record<string, Record<string, number>> = {};
  for (const [rg, m] of Object.entries(q)) {
    snap[rg] = {};
    for (const [id, v] of Object.entries(m)) if (v[0] != null) snap[rg][id] = v[0];
  }
  writeFileSync(`${SNAP}/${day}.json`, JSON.stringify({ date: day, q: snap }));

  // 지역이 많이 비었는지 한눈에 (평소의 70%가 안 되면 ⚠)
  const cells = (m: Record<string, Record<string, unknown>>) => regionCodes.reduce((a, rg) => a + Object.keys(m[rg] ?? {}).length, 0);
  const usual = Math.max(0, ...recent.map((s) => cells(s.q)));
  const have = cells(snap);
  const thin = usual > 0 && have < usual * 0.7;
  console.log(`${thin ? '⚠ ' : ''}지역별 값 ${have}칸 (최근 많을 때 ${usual}칸)`);

  const files = readdirSync(SNAP).filter((f) => f.endsWith('.json')).sort().slice(-HIST_DAYS);
  const snaps = files.map((f) => JSON.parse(readFileSync(`${SNAP}/${f}`, 'utf8')) as { date: string; q: typeof snap });
  mkdirSync(`${OUT}/hist`, { recursive: true });
  for (const r of regions) {
    const points: Record<string, [string, number][]> = {};
    for (const s of snaps) {
      // 전국 그래프는 KAMIS 전체지역 기록으로 (있으면)
      const src = r.id === 'all' && s.q[NATIONAL] && Object.keys(s.q[NATIONAL]).length ? s.q[NATIONAL] : s.q[r.id];
      for (const [id, p] of Object.entries(src ?? {})) (points[id] ??= []).push([s.date, p]);
    }
    writeFileSync(`${OUT}/hist/${r.id}.json`, JSON.stringify({ region: r.id, points }));
  }

  // 앱에서 고르지 않는 조사 도시(청주 등)는 묶음 지역 계산에만 쓰고 파일에서는 빼요
  for (const code of regionCodes) if (!REGIONS.some((r) => r.id === code)) delete q[code];
  // 지난 날짜를 다시 받은 것이거나 새 조사일이 아직 많이 비었으면, 기록(스냅샷)만 쌓고 앱 화면 시세는 그대로 둬요
  let shown = '';
  try {
    shown = JSON.parse(readFileSync(`${OUT}/latest.json`, 'utf8')).date;
  } catch {}
  if (shown && (shown > day || (thin && shown !== day))) {
    console.log(`기록만 저장: ${day} (앱은 ${shown} 그대로)`);
    return latest;
  }
  writeFileSync(`${OUT}/latest.json`, JSON.stringify(latest));
  console.log(`done: ${day}, 품목 ${items.length}개, 지역 ${regions.length - 1}곳, 기록 ${snaps.length}일`);
  return latest;
}

// 직접 실행했을 때
if (import.meta.url === `file://${process.argv[1]}`) {
  const day = process.argv[2];
  if (!process.env.KAMIS_CERT_KEY || !process.env.KAMIS_CERT_ID) {
    console.log('KAMIS 인증키가 아직 없어요. Secrets에 KAMIS_CERT_KEY, KAMIS_CERT_ID를 넣으면 수집을 시작해요.');
    process.exit(0);
  }
  collect(kamisFetch, { day }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

