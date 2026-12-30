// src/data/shopRules.ts → docs/data/shop-rules.json (사장님 PC의 bapsang-shop.ps1이 매일 내려받아 써요)
// 실행: node scripts/shop-rules.ts   (규칙을 고친 뒤 한 번 돌리고 커밋하면 다음 날 아침 수집부터 반영)
// 같이 하는 일: 품목마다 규칙이 있는지, 정규식이 맞는지, 헷갈리기 쉬운 상품 이름으로 시험
import { readFileSync, writeFileSync } from 'node:fs';
import { CATALOG } from '../src/data/catalog.ts';
import { BANCHAN_NOT, SHOP_BLOCK, SHOP_IMPORT_RE, SHOP_RULES } from '../src/data/shopRules.ts';

let bad = 0;
const fail = (m: string) => {
  console.error('✗ ' + m);
  bad++;
};

for (const c of CATALOG) if (!SHOP_RULES[c.id]) fail(`규칙 없음: ${c.id} ${c.name}`);
for (const id of Object.keys(SHOP_RULES)) if (!CATALOG.find((c) => c.id === id)) fail(`카탈로그에 없는 규칙: ${id}`);

for (const [id, r] of Object.entries(SHOP_RULES))
  for (const p of r.pin ?? []) if (!/^\d+$/.test(p)) fail(`고정 상품 번호는 숫자만: ${id} ${p}`);

const ok = (id: string, name: string) => {
  const r = SHOP_RULES[id];
  return (
    new RegExp(r.must, 'i').test(name) &&
    !(r.not && new RegExp(r.not, 'i').test(name)) &&
    !(r.kr && new RegExp(SHOP_IMPORT_RE, 'i').test(name))
  );
};

// [품목, 상품 이름, 통과해야 하나]
const CASES: [string, string, boolean][] = [
  ['clam', '냉동 중국산 피바지락 60/80, 500g, 10개, 1개', false], // 12/28
  ['clam', '고창 갯벌 참바지락, 해감완료, 2kg, 1개', true],
  ['pineapple', '감숙왕 파인애플, 1.1kg 내외, 1개', true], // 12/22: 과일 전체 목록도 보면서
  ['pineapple', '델몬트 파인애플 슬라이스 통조림, 836g, 1개', false],
  ['pineapple', '파인애플 망고 혼합 냉동과일, 1kg', false],
  ['baby-cabbage', '알배기 쌈배추, 직수입, 업소용, 식자재용, 10kg, 12통 내외, 1박스', false], // 12/18
  ['baby-cabbage', '국내산 특품 알배기 배추, 8kg, 12개입, 1박스', true],
  ['almond', 'HBAF 미니 군옥수수맛 아몬드, 20g, 15개', false], // 12/18
  ['almond', 'HBAF 아몬드 맛보기 세트, 40g, 10봉', false], // 12/18
  ['almond', '산과들에 생아몬드, 500g, 2봉, 1세트', true],
  ['brown-rice', '꼭곡 씻어나온 저당 국내산 현미, 1kg, 1개', false], // 12/18
  ['brown-rice', '유기농 현미, 4kg, 1개', true],
  ['orange', '네이블오렌지, 대과, 230g, 25과, 1개', true], // 12/18: 과일 전체 목록도 보면서
  ['orange', '제주 햇 노지감귤, 로얄과-소과, 9kg, 1개', false],
  ['beef-tenderloin', '한우 안심 양념구이, 300g', false], // 12/18: 소고기 전체 목록도 보면서 양념육은 계속 제외
  ['bell-pepper', '푸오리 디 부스타 구운 피망, 100g, 1개', false], // 12/08
  ['bell-pepper', '국내산 피망 반홍 혼합, 10kg, 1개', true],
  ['pork-belly', 'FlyFarm 보리먹인 숙성 흑돼지 벌집삼겹살, 1kg, 4개', false], // 12/08
  ['pork-belly', '보리먹인 한돈 삼겹살, 500g', true],
  ['us-beef', '수입 우육 5종세트, 안심 200g + 소갈비살 200g + 우삼겹 200g + 업진살 200g + 부채살 200g, 1세트', false], // 12/08
  ['us-beef', '미국산 소 갈비살, 200g, 5개', true],
  ['squid', '무라사키 대왕오징어 몸채, 2kg, 1개', false], // 12/08
  ['shrimp', '자연산 민물새우, 육수용, 400g, 4개', false], // 12/08
  ['shrimp', '국내산 김장용 생새우, 2kg, 1세트', true],
  ['mussel', '국내산 자숙 피홍합, 1kg, 1개', false], // 12/08
  ['mussel', '국내산 다듬이 피홍합 특품, 10kg, 1개', true],
  ['mixed-grain', '유기농 저당 10곡, 800g, 1개', false], // 12/04
  ['mixed-grain', '고대곡물 루피니빈, 1kg, 5개', false], // 12/07
  ['grape', '블랙사파이어 가지포도, 2kg, 1팩', false], // 12/07
  ['grape', '씨없는 블랙 사파이어포도, 2kg', false],
  ['grape', '조은하루 영동 거봉포도, 특품, 2~4송이, 2kg, 1박스', true],
  ['pork-belly', '대용량 대패 삼겹살, 1kg, 5팩', false], // 12/07
  ['pork-belly', '육중대 듀록 돼지 삼겹살, 500g, 4개', false],
  ['pork-belly', '한돈 대패 삼겹살, 1kg', true],
  ['pork-neck', '육즙 가득 한돈 목살, 500g', true], // 12/07
  ['pork-neck', '한돈 목살 양념구이, 500g', false], // 12/14: 돼지고기 전체 목록도 보면서 양념육은 계속 제외
  ['pork-neck', '국내산 한돈 목살 구이용, 1kg', true], // 12/14
  ['mixed-grain', '국산 혼합 17곡, 1kg, 2개', true],
  ['laver', '예맛 구운 감태김, 4g, 12봉, 2개', false], // 12/04
  ['laver', '예맛 두번 구운 김밥김, 66g, 10매, 3봉, 1개', true],
  ['pork-belly', '파파네정육점 벽돌 삼겹살, 4kg, 1개', false], // 12/04
  ['pork-belly', '한돈 벽돌 삼겹살, 2kg', true],
  ['rice', '닥터밀리브 국내산 100 저당쌀, 1kg, 1개', false], // 12/02
  ['rice', '햅쌀 백진주쌀, 10kg, 2박스', true], // 12/02
  ['rice', '전남 무안군 차좁쌀, 1kg, 1개', false], // 11/30
  ['rice', '여람농협 강원도 찰 옥수수쌀, 건조, 1kg, 2팩', false], // 11/30
  ['cabbage-head', '미니방울양배추, 200g, 1봉', false], // 11/30
  ['cabbage-head', '무안 깐 양배추, 2-3통, 3kg, 1개', true],
  ['red-pepper', '베트남고추 빨간고추, 100g, 1개', false], // 11/30
  ['red-pepper', '국내산 못난이 홍고추, 2kg, 1박스', true],
  ['shine-muscat', '써니돌체 레드 샤인 적샤인머스켓 적포도, 3-5수 내외, 2kg, 1박스', false], // 12/11
  ['shine-muscat', '샤인머스켓 생과, 로얄과, 3-5수, 2kg 내외, 1개', true],
  ['chicken', '페르디가오 닭정육 뼈없는 닭다리살, 2kg, 1팩', false], // 12/09: 브라질산
  ['chicken', '브라질산 냉동 닭다리살, 2kg', false],
  ['chicken', '국내산 신선 냉장 순살 닭다리살정육, 2kg, 1팩', true],
  ['pork-rib', '한돈 등갈비, 1kg, 1개', true], // 11/30: 0개라 넓힘
  ['pork-rib', '스페인산 냉동 등갈비, 2kg', false],
  ['pork-rib', '쪽갈비 냉동, 2kg', false],
  ['pork-rib', '바베큐 등갈비, 500g', false],
  ['dried-pepper', '영양 청결고추, 1kg', true], // 11/30
  ['dried-pepper', '국산 햇 고추 3근, 1박스', true],
  ['dried-pepper', '국내산 청양고추, 1kg, 1개', false],
  ['perilla', '시소잎 일본 깻잎, 10g, 3팩', false], // 11/23
  ['perilla', '국내산 깻잎, 1kg, 1박스', true],
  ['peanut', '그대로푸드 튀김땅콩 비너스땅콩, 1kg, 4개', false],
  ['peanut', '여주특산영농조합법인 여주 햇 볶은땅콩, 500g, 2개', true],
  ['spanish-mackerel', '삼치회, 600g, 1박스', false],
  ['spanish-mackerel', '국내산 저염 삼치, 중, 3팩', true],
  ['rice', '한국우리밀농협 우리밀 통밀쌀, 1kg, 2개', false], // 11/08
  ['pork-belly', '옛날 냉동 삼겹살, 1kg, 2개', false], // 11/20
  ['pork-belly', '미트포테이블 냉동 삼겹살, 1kg, 3개', false],
  ['pork-belly', '한돈 냉동 삼겹살 구이용, 1kg', true],
  ['pork-belly', '흑돼지 일품삼겹 구이용, 4kg, 1팩', true],
  ['anchovy', '고추장 찍어 먹는 멸치, 100g, 2팩', false],
  ['anchovy', '국내산 햇 고바멸치, 1.5kg, 1개', true],
  ['peanut', '볶은 땅콩 레드땅콩, 500g, 2봉', false], // 11/09
  ['peanut', '머거본 볶음땅콩, 300g, 6개', false],
  ['peanut', '여주산 국내산 볶은 땅콩, 500g, 1개', true],
  ['mackerel-fillet-kr', '단먹고 간편 순살 렌지고등어, 300g, 7쪽, 1팩', false],
  ['mackerel-fillet-kr', '안동맛자반 순살 간고등어, 80g, 10팩', true],
  ['red-pepper', '국내산 반홍 청양고추, 5kg, 1개', false],
  ['red-pepper', '국내산 홍고추, 5kg, 1개', true],
  ['rice', '칼로스쌀, 20kg, 1개', false],
  ['rice', '현대농산 한입만 백미 쌀, 상등급, 국내산, 10kg, 1개', true],
  ['red-bean', '삶은팥, 5kg, 1개', false],
  ['red-bean', '현대농산 국내산 팥 적두, 500g, 2개', true],
  ['pork-rib', '봄내푸드 춘천닭갈비, 500g, 2개', false],
  ['pork-rib', '한돈 돼지갈비 찜용, 1kg', true],
  ['lettuce', '국내산 청상추, 200g, 1봉', true],
  ['lettuce', '마른줄기 상추 궁채, 300g, 1개', false],
  ['lettuce', '모듬 쌈채소 (상추 깻잎 케일), 500g', false],
  ['soybean', '국산 백태 메주콩, 1kg', true],
  ['soybean', '제주 맑은콩나물, 무농약, 300g, 1개', false],
  ['soybean', '이진물산 26년산 볶은 땅콩, 500g', false],
  ['rice', '안성마춤농협 고시히카리쌀, 특등급, 10kg', true],
  ['rice', '새마을농산 귀리, 500g, 5봉', false],
  ['rice', '국내산 찹쌀, 4kg', false],
  ['tomato', '대저 짭짤이 토마토, 2kg', true],
  ['tomato', '포미 착즙 토마토주스, 750ml, 6개', false],
  ['tomato', '국내산 대추방울토마토, 750g', false],
  ['cherry-tomato', '국내산 대추방울토마토, 750g', true],
  ['cabbage', '해남 김장배추, 3포기, 1망', true],
  ['cabbage', '국내산 양배추, 800g-1kg, 1개', false],
  ['cabbage', '괴산군자농협 정품 절임배추, 20kg, 1개', false],
  ['cabbage', '중국산 배추, 1통', false],
  ['radish', '국내산 무, 1kg 내외, 1개', true],
  ['radish', '제주 월동무, 10kg', true],
  ['radish', '무농약 시금치, 300g', false],
  ['radish', '국내산 열무, 1kg', false],
  ['pear', '나주 신고배, 7.5kg, 14과', true],
  ['pear', '햇배추 2통', false],
  ['pear', '국산 배 5kg 선물용', true],
  ['pear', '무료배송 사과 3kg', false],
  ['sesame', '국산 볶음 참깨, 500g', true],
  ['sesame', '고궁 통참깨 참기름, 350ml, 4개', false],
  ['sesame', '중국산 볶음참깨, 1kg', false], // 11/18: 국산 품목 — 수입 표시 빼기
  ['sesame', '농부미학 국내산 생참깨, 1kg, 2개', true],
  ['abalone', '팡프레시 자숙 전복 슬라이스, 150g, 1개', false], // 11/18: 익힌 가공품
  ['abalone', '오아시스 완도자숙 손질전복, 대, 300g, 6미, 1개', false],
  ['abalone', '완도 활전복, 대, 71g, 10미, 1팩', true],
  ['clam', '자숙 피바지락, 껍질손질 완료, 육수 그대로 냉동, 500g, 1팩', false],
  ['clam', '남해 생물 왕바지락, 60미 내외, 1kg, 1개', true],
  ['walnut', '미토 호두아몬드 율무차, 18g, 50개입', false],
  ['walnut', '미국산 호두 분태, 1kg', true],
  ['avocado', '광천김 아보카도유김, 30g, 5캔', false],
  ['avocado', '하스 아보카도, 5입', true],
  ['shrimp', '신안 새우젓, 국산, 2kg, 1개', false],
  ['shrimp', '활 흰다리새우, 1kg', true],
  ['salted-shrimp', '신안 새우젓, 국산, 2kg, 1개', true],
  ['sea-salt', '청담채 괴산 국내산 천일염 90일배추 절임배추', false],
  ['sea-salt', '천연옹판타일염전 신안 천일염, 2025년산, 20kg', true],
  ['beef-tenderloin', '농협안심한우 꼬리잡뼈, 보신용, 4kg, 1', false],
  ['beef-tenderloin', '1++ 한우 안심 스테이크용, 300g', true],
  ['beef-sirloin', '한가득 소고기 한판 세트, 살치 200g', false],
  ['beef-sirloin', '한우 1등급 꽃등심, 300g', true],
  ['pork-rib', '푸드센터 소갈비살, 200g, 2팩', false],
  ['pork-rib', '한돈 찜갈비, 1kg', true],
  ['pork-rib', '한돈 돼지갈비찜 4구 선물세트, 한돈돼지갈비찜 500g, 4개입, 1세트', false],
  ['pork-rib', '한돈 돼지갈비 찜용, 1kg', true],
  ['young-cabbage', '고푸드 국내산 데친 얼갈이, 250g, 1개', false],
  ['young-cabbage', '무농약 얼갈이, 400g, 1개', true],
  ['pork-belly', '한돈 냉장 삼겹살 구이용, 500g', true],
  ['pork-belly', '스페인산 냉동 삼겹살, 1kg', false],
  ['imported-pork', '스페인산 냉동 삼겹살, 1kg', true],
  ['imported-pork', '한돈 냉장 삼겹살 구이용, 500g', false],
  ['chicken', '하림 생닭 10호, 1kg, 2팩', true],
  ['chicken', '닭가슴살 스테이크 100g, 10팩', false],
  ['apple', 'GAP 사과대추, 240g, 1개', false],
  ['apple', '아침애딴 경북 부사사과, 23-25과, 4kg', true],
  ['grape', '덴마크 테이크얼라이브 머스캣청포도+블러드오렌지', false],
  ['grape', '김천 캠벨얼리 포도, 2kg', true],
  ['orange', '덴마크 테이크얼라이브 머스캣청포도+블러드오렌지 주스', false],
  ['oyster', '통영 생굴, 1kg', true],
  ['oyster', '영광 법성포 굴비 10미', false],
  ['oyster', '이금기 굴소스, 510g', false],
  ['eggplant', '국내산 가지, 3입', true],
  ['eggplant', '여러가지 나물 세트', false],
  ['dried-pepper', '국산 햇 태양초 건고추, 1근', true],
  ['dried-pepper', '국산 태양초 고춧가루, 1kg', false],
  ['dried-pepper', '영양 햇 화건 건고추 꼭지제거, 600g', true],
  ['dried-pepper', '국산 건고추 고추부각, 200g', false],
  ['pepper-powder', '홍주부 국내산 고춧가루, 일반굵기, 보통매운맛', true],
  ['pepper-powder', '중국산 고춧가루, 1kg', false],
  ['egg', '무항생제 특란, 30구', true],
  ['egg', '맥반석 구운계란, 30구', false],
  ['milk', '서울우유 나100%우유, 1L', true],
  ['milk', '바나나맛 우유, 240ml', false],
  ['laver', '광천 김밥용김, 10매', true],
  ['laver', '광천김 고소한 아몬드를 넣은 김자반, 40g', false],
  ['laver', '광천김 재래 식탁김 조미김, 15g, 9봉', true],
  ['laver', '쌈싸먹는 곱창김, 7.2g, 20봉', true],
  ['laver', '광천김 아보카도유김, 30g, 5캔', true],
  ['laver', '김부각 스낵, 50g', false],
  ['us-beef', '미국산 소갈비살, 500g', true],
  ['us-beef', '한우 갈비살, 300g', false],
  ['mackerel-fillet-kr', '제주 순살 고등어, 1kg', true],
  ['mackerel-fillet-kr', '노르웨이 고등어 필렛, 1kg', false],
  ['mackerel-fillet-imp', '노르웨이 고등어 필렛, 1kg', true],
  ['mackerel', '노르웨이 고등어 필렛, 1kg', false],
  ['mackerel', '국내산 생물 고등어, 2마리', true],
  // 11/02 아침 점검: 국산 품목에 수입산
  ['mackerel', '수산잇츠 노르웨이 손질 고등어, 6~8팩, 1kg, 1개', false],
  ['mackerel', '북대서양 손질 고등어, 600g, 2개', false],
  ['mackerel', '국내산 자갈치 손질 고등어, 대, 2미, 650g, 1개', true],
  ['red-bean', '현대농산 수입 페루산 적두 팥, 2kg, 1개', false],
  ['red-bean', '현대농산 수입 적두 팥, 5kg, 1개', false],
  ['red-bean', '농부미학 국내산 적두 팥, 1kg, 1개', true],
  ['mung-bean', '현대농산 수입 깐녹두, 2kg, 1개', false],
  ['mung-bean', '현대농산 국내산 깐녹두, 500g, 2개', true],
  ['soybean', '수입 백태 메주콩, 5kg', false],
  ['red-pepper', '국내산 홍청양고추, 1kg, 1박스', true],
  ['red-pepper', '국내산 홍고추, 500g', true],
  ['red-pepper', '태양초 건고추, 600g', false],
  // 10/28 첫 실행 결과에서 걸러야 했던 실제 상품
  ['pork-neck', '바라던 이베리코 돼지고기 4종 세트', false],
  ['chicken', '대용량 냉동 닭 염통, 1kg', false],
  ['mango', '망고참외, 고당도, 2kg', false],
  ['mango', '베트남 골드망고 께오, 2kg', true],
  ['gulbi', '자갈치닷컴 민어굴비, 1.5kg', false],
  ['zucchini', '무농약 토핑 야채큐브 다진 애호박', false],
  ['hairtail', '국내산 냉동 마른갈치 풀치, 1kg', false],
  ['squid', '칼집 솔방울오징어, 200g', false],
  ['rice', '횡재미가 홍국강황쌀, 1kg', false],
  ['rice', '건강맞춤 국내산 상황버섯쌀, 1kg', false],
  ['rice', '서해대통 당진해 나루쌀 삼광미, 10kg', true],
  ['kelp', '완도산 쌈 다시마, 2kg', false],
  ['pork-shoulder', '고깃집왕건 호주산 소 앞다리살 우전각, 불고기용, 1kg', false],
  ['pork-shoulder', '한돈 앞다리살 수육용, 1kg', true],
  ['beef-brisket', '더예쁜한우 우삼겹 삼겹양지 구이용, 500g, 10개', false],
  ['soybean', '힘찬농부오달봉 매화콩(호랑이콩) 수입산, 500g', false],
  ['soybean', '이슬처럼 백태, 국산, 2025년산, 2kg, 1개', true],
  ['chicken', '고기중독 닭다리 북채, 1kg, 1팩', true],
  // 11/10: 생닭 부위도 넣음(통닭이 인기 목록에서 빠져 0개)
  ['chicken', '국내산 냉장 닭볶음탕용 절단육, 1kg, 1팩', true],
  ['chicken', '무항생제 닭날개 윙, 1kg, 1개', true],
  ['chicken', '국내산 닭다리살 정육, 냉장, 1kg', true],
  ['chicken', '닭가슴살 생 냉동, 2kg', false],
  ['chicken', '춘천 닭갈비 양념, 1kg', false],
  ['chicken', '오븐 닭다리 구이, 300g, 3팩', false],
  ['chicken', '닭발 편육, 500g', false],
  ['chicken', '동물복지 닭백숙용 통닭 11호, 1,000g, 1개', true],
  ['pork-rib', '한돈 돼지갈비 찜용, 냉장, 1kg', true], // 11/11: 정육 카테고리
  ['imported-pork', '스페인산 냉동 삼겹살, 1kg', true],
  ['pork-belly', '한돈 냉장 삼겹살 구이용, 500g', true],
  ['mackerel', '국내산 손질 고등어살, 특대, 170g, 1개', false],
  ['mackerel', '국내산 가시없는 고등어, 600g, 1개', false],
  ['mackerel', '오아시스 손질 푸른바다 고등어, 360g, 1개', true],
  ['squid', '국내산 손질 갑오징어, 400g, 2-3미, 1개', false],
  ['squid', '맛투데이 냉동 무늬 오징어회, 200g, 2개', false],
  ['squid', '국내산 손질오징어, 230g 이상, 1미', true],
  ['squid', '한잔푸드 국내산 동해안 활 오징어, 1kg, 1개', true],
  ['scallop', '물고기삼촌 자숙 가리비살, 1kg, 1개', false],
  ['grape', '씨없는 크림슨 적포도, 1kg, 1박스', false], // 12/01
  ['grape', '국내산 캠벨 포도, 2kg, 1박스', true],
  ['mussel', '통영 깐 홍합살, 급냉, 500g, 1팩', false], // 12/01
  ['dried-pepper', '국산 햇 건고추 고춧가루용, 3kg, 1개', true], // 12/01
  ['dried-pepper', '영양 태양초 고추가루용 마른고추, 600g', true],
  ['dried-pepper', '국산 태양초 고춧가루, 1kg, 1개', false],
  ['dried-pepper', '태양초 고추 분말, 500g', false],
  ['lettuce', '투뿔농부 로메인 상추, 4kg, 1박스', false],
  ['lettuce', '무농약 적상추, 120g, 1개', true],
  ['almond', '햇 아몬드슬라이스, 500g, 1개', false],
  ['almond', '서래푸드 구운 아몬드, 1kg, 1봉', true],
  // 10/29 아침 점검
  ['peanut', '신선맘 미국산 구운 땅콩, 3kg, 1개', false],
  ['peanut', '국내산 삶아먹는 햇땅콩, 1kg, 1개', true],
  ['almond', '산과들에 인절미아몬드, 20g, 50봉, 1세트', false],
  ['almond', '오븐에 구운 유기농 아몬드 크리스피, 60g, 1개', false],
  ['almond', '넌패럴 등급 볶은아몬드, 500g, 2봉', true],
  ['almond', 'HBAF 미니 4가지맛 시즈닝 아몬드 팩, 20g, 20개', false],
  ['almond', '웰넛 구운 아몬드, 500g, 2개', true],
  ['hairtail', '뚱띠 대서양 절단갈치, 1kg, 1개', false],
  ['hairtail', '제주 은갈치, 대, 350g, 1개', true],
  ['squid', '삼둥이수산 냉동 베이트 통오징어, 3kg, 10미, 1개', false],
  ['squid', '국내산 주문진 생물 오징어, 10마리, 1.2kg, 1박스', true],
  ['pork-shoulder', '농협안심한돈 혼합세트, 삼겹살 500g + 목살 500g + 앞다리살 500g, 1.5kg, 1박스', true],
  // 10/28 밤: 상품 없던 생선 — 찌개용·구이용 손질 생선은 넣고 완제품은 빼요
  ['pollack', '국내산 손질 동태 찌개용, 1kg', true],
  ['pollack', '얼큰 동태탕 밀키트, 800g', false],
  ['pollack', '덕장 황태채, 200g', false],
  ['saury', '국내산 꽁치 구이용, 1kg', true],
  ['saury', '동원 꽁치 통조림, 400g', false],
  ['imported-croaker', '중국산 조기 구이용, 1kg', true],
  ['imported-croaker', '영광 법성포 굴비 10미', false],
  // 10/30 아침 점검: 코팅·기능성 쌀, 조미 오징어 간식 빼기
  ['rice', '홍성 영양 클로렐라쌀, 1kg, 1개', false],
  ['rice', '황미로압구정 오분도미 황미쌀 당일도정, 1kg, 1팩', false],
  ['rice', '현대농산 국내산 백미, 5kg, 1개', true],
  ['dried-squid', '꼬막이네 곡물창고 쫄쫄이 오징어, 400g, 10개', false],
  ['dried-squid', '형기네 건오징어 몸통만, 4-5미, 150g, 1개', true],
  // 11/06 아침 점검: 돼지갈비에 소고기 세트, 팥에 캐나다산, 망고에 포포, 오징어에 초코오징어, 쌀·찹쌀에 찐쌀
  ['pork-rib', '배터지는 소고기 한판 세트, 등심살 300g + 살치살 200g + 부채살 200g + 갈비살 200g + 우삼겹 300g, 1.2kg, 1세트', false],
  ['pork-rib', '맛춤상회 소고기 모둠 200g 5팩 세트, 갈비살, 200g, 1개 + 토시살, 200g, 1개', false],
  ['pork-rib', '한돈 생갈비 구이용, 1kg, 1개', true],
  ['red-bean', '현대농산 캐나다산 적두 팥, 4kg, 1개', false],
  ['red-bean', '정선 토종 햇 적두 팥, 1kg, 1봉', true],
  ['mango', '포포나무 열매, 소, 망고 바나나맛, 1kg, 1박스', false],
  ['mango', '피치망고, 특대, 4kg, 1박스', true],
  ['squid', '땡큐파머스 초코오징어, 1kg, 1팩', false],
  ['squid', '손질 통오징어, 260g, 2미, 2개', true],
  ['rice', '영원농산 국내산 올벼쌀, 1kg, 1개', false],
  ['glutinous-rice', '힘찬농부오달봉 국산 찹쌀찐쌀, 500g, 1개', false],
  ['glutinous-rice', '현대농산 국내산 찹쌀, 5kg', true],
  ['walnut', '다맘 햇 호두, 캘리포니아산, 1kg, 1개', true],
  // 11/12 아침 점검: 감자에 히카마, 무에 수박무·자색무, 땅콩에 찹쌀땅콩(과자), 굴비에 찐보리굴비(조리품)
  ['potato', '경남 거창 무농약인증 히카마감자, 혼합과, 5kg, 1박스', false],
  ['potato', '수미감자, 3kg, 1박스', true],
  ['radish', '싱싱햇 무주 수박무 자색무 과일 동치미 햇 무, 3kg, 1박스', false],
  ['radish', '제주 월동무, 5kg, 1개', true],
  ['peanut', '산과들에 찹쌀땅콩, 800g, 3봉, 1세트', false],
  ['peanut', '대성농협 생알땅콩, 고소한, 1kg, 2개', true],
  ['gulbi', '찐보리굴비, 특대, 내장제거, 10팩, 1박스', false],
  ['gulbi', '해림참바다 영광 법성포 굴비, 30마리, 1.9kg', true],
  // 12/25 아침 점검: 멜론에 미국산 허니듀, 오징어에 오징어입(부속)
  ['melon', '허니듀 멜론, 고당도, 미국산, 2.2kg, 1개', false],
  ['melon', '싱싱햇 국내산 머스크멜론, 4kg, 2-4수, 1박스', true],
  ['squid', '건어물천국 쫄깃한 오징어입, 급냉, 1kg, 1개', false],
  ['squid', '손질 오징어, 4-6미, 600g, 1개', true],
  // 12/30 아침 점검: 생강에 건조 생강(가공)
  ['ginger', '국내산 건조 생강, 300g, 1개', false],
  ['ginger', '국내산 햇 흙생강, 1kg, 1개', true],
];
for (const [id, name, want] of CASES) {
  if (!SHOP_RULES[id]) continue;
  if (ok(id, name) !== want) fail(`${id}: "${name}" → ${want ? '통과해야 하는데 빠짐' : '빠져야 하는데 통과'}`);
}

// 11/11: 토스쇼핑이 고기 카테고리 '생고기'를 '정육'으로 바꿔서 고기 품목이 선물세트만 남았음 →
// 가장 최근 shop.json의 카테고리 목록에 규칙 카테고리가 다 있는지 확인 (없으면 PC가 그 카테고리를 건너뜀)
try {
  const shop = JSON.parse(readFileSync(new URL('../docs/data/shop.json', import.meta.url), 'utf8'));
  const paths: string[] = (shop.categories ?? []).map((c: { path: string }) => c.path);
  if (paths.length > 100)
    for (const [id, r] of Object.entries(SHOP_RULES))
      for (const s of r.cats)
        if (!paths.some((p) => p === s || p.endsWith(' > ' + s))) fail(`토스쇼핑에 없는 카테고리: ${id} (${s})`);
} catch {
  console.warn('(shop.json 카테고리 목록을 못 읽어 카테고리 확인은 건너뜀)');
}

if (bad) {
  console.error(`\n문제 ${bad}개 — shop-rules.json을 만들지 않았어요.`);
  process.exit(1);
}

// 예전 앱(v0.4)용 순서: v0.4는 품목 이름이 들어간 상품을 묶음 순서대로 앞에서부터 보여줘요.
// 'A 이름으로 찾으면 B 상품도 걸리는' 경우(배추→양배추, 토마토→방울토마토, 새우→새우젓…) A 상품을 B보다 앞에 둬요.
const oldKey = (name: string) => name.replace(/\(.*\)/, '').replace(/^(한우|수입|돼지|국산)\s*/, '').trim();
const oldRe = (name: string) => {
  const k = oldKey(name);
  return k.length <= 1 ? new RegExp(`(^|[^가-힣])${k}([^가-힣]|$)`) : new RegExp(k.split(/\s+/).join('.*'));
};
const order: string[] = [];
const left = [...CATALOG];
while (left.length) {
  // 다른 남은 품목 중 나를 '먼저 와야 할' 품목이 없는 것부터
  const i = left.findIndex((b) => !left.some((a) => a !== b && oldRe(a.name).test(b.name) && !oldRe(b.name).test(a.name)));
  const [next] = left.splice(i < 0 ? 0 : i, 1);
  order.push(next.id);
}

for (const id of Object.keys(SHOP_BLOCK)) if (!/^\d+$/.test(id)) fail(`block 번호는 숫자만: ${id}`);
for (const [n, want] of [
  ['반건조 명태(코다리), 40cm, 5마리', false],
  ['맛있는집밥 김치찜, 500g, 1개', false],
  ['꽈리고추 멸치볶음, 120g, 1개', true],
  ['맛꾼 메추리알 장조림, 1kg, 1개', true],
  ['이씨네김치 이씨네 전라도 포기김치, 5kg, 1개', true],
  ['푸드앳홈 명태회무침, 500g, 1개', true],
  ['푸드앳홈 새우젓, 1kg, 2개', false], // 11/09
  ['어촌명가 간장 깐새우장, 500g, 3개', true],
  ['한울 정성가득 비빔밥용 나물세트, 125g, 1개', false], // 11/12
  ['반찬세트 3종 양념깻잎 콩자반 고들빼기무침, 300g, 3개', true],
  ['임재창 명인 만능 된장 시래기 우거지, 140g, 1세트', false], // 12/07
  ['매콤순대 곱창볶음, 300g, 1개', false], // 11/19
  ['기절반찬 수제 진미채볶음 오징어채 무침, 300g, 2개', true],
  ['한춘섭 명장의 비법 만능시래기, 150g, 5개', false], // 11/20
  ['오아시스 모둠나물 3종, 국내산 100%, 300g, 1개', true],
  ['광천 새우추젓, 150g, 1개', false], // 11/30
  ['이장네 맵청이 청양고추 멸치 다대기, 500g, 2개', false], // 12/11: 양념
  ['이광석장인 양념깻잎, 1kg, 1팩', true],
] as [string, boolean][])
  if (!new RegExp(BANCHAN_NOT, 'i').test(n) !== want) fail(`반찬 시험 실패: ${n} (기대 ${want})`);

const out = {
  updatedAt: new Date().toISOString(),
  importRe: SHOP_IMPORT_RE,
  block: Object.keys(SHOP_BLOCK),
  banchanNot: BANCHAN_NOT,
  oldAppOrder: order,
  // 예전 앱이 품목을 찾는 정규식 (PC 스크립트가 실제 상품 이름으로 순서를 다시 맞출 때 씀)
  oldAppRe: Object.fromEntries(CATALOG.map((c) => [c.id, oldRe(c.name).source])),
  items: CATALOG.map((c) => ({ id: c.id, name: c.name, cat: c.cat, ...SHOP_RULES[c.id] })),
};
writeFileSync(new URL('../docs/data/shop-rules.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(`✓ 규칙 ${out.items.length}개, 시험 ${CASES.length}개 통과 → docs/data/shop-rules.json`);
