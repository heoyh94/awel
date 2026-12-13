#!/usr/bin/env node
// Awel 약관·정책 공개 사이트 생성기 (Node 기본 모듈만 사용, 설치 없음)
//
// 사용:
//   node build.mjs [--src <원본 폴더>] [--out <출력 폴더>] [--date YYYY-MM-DD] [--allow-blanks]
//
//   --src          원본 md 폴더. 기본값 C:\Users\user\orca\projects\랜덤치얼업\docs\legal
//   --out          출력 폴더. 기본값은 이 파일이 있는 폴더(= 사이트 루트)
//   --date         {effectiveDate} 를 채울 시행일 (예: 2026-12-16)
//   --allow-blanks 게시 검사에 걸려도 경고만 하고 페이지를 만든다(미리보기용)
//
// 게시 검사에 걸리면(--allow-blanks 없이) 목록을 출력하고 종료 코드 1, 아무 파일도 쓰지 않는다.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SRC = 'C:\\Users\\user\\orca\\projects\\랜덤치얼업\\docs\\legal';
const SUPPORT_EMAIL = 'awel.support@gmail.com';

// ---------------------------------------------------------------- 인자

function parseArgs(argv) {
  const o = { src: DEFAULT_SRC, out: HERE, date: '', allowBlanks: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--allow-blanks') o.allowBlanks = true;
    else if (a === '--src') o.src = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--date') o.date = argv[++i];
    else if (a.startsWith('--src=')) o.src = a.slice(6);
    else if (a.startsWith('--out=')) o.out = a.slice(6);
    else if (a.startsWith('--date=')) o.date = a.slice(7);
    else if (a.startsWith('--')) fail(`알 수 없는 인자: ${a}`);
    else rest.push(a);
  }
  if (rest.length) o.src = rest[0]; // 첫 위치 인자도 원본 경로로 받는다
  if (!o.src || !o.out) fail('경로 인자가 비어 있습니다.');
  if (o.date && !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) fail(`--date 는 YYYY-MM-DD 꼴이어야 합니다: ${o.date}`);
  o.src = resolve(o.src);
  o.out = resolve(o.out);
  return o;
}

function fail(msg) {
  console.error(`오류: ${msg}`);
  process.exit(2);
}

// ---------------------------------------------------------------- 문서 목록

// pair: 짝 문서(언어 전환 링크)의 원본 파일 이름. required: 없으면 오류.
const DOCS = [
  { src: 'privacy.md', out: 'privacy.html', lang: 'ko', pair: 'privacy.en.md', required: true },
  { src: 'terms.md', out: 'terms.html', lang: 'ko', pair: 'terms.en.md', required: true },
  { src: 'deletion.md', out: 'delete-account.html', lang: 'ko', pair: 'deletion.en.md', required: true },
  { src: 'privacy.en.md', out: 'privacy.en.html', lang: 'en', pair: 'privacy.md', required: true },
  { src: 'terms.en.md', out: 'terms.en.html', lang: 'en', pair: 'terms.md', required: true },
  { src: 'deletion.en.md', out: 'delete-account.en.html', lang: 'en', pair: 'deletion.md', required: false },
];

// ---------------------------------------------------------------- 게시 정리

const INTERNAL_QUOTE = /초안|영어본|한국어본|draft|English version|Korean version/i;
const TITLE_DRAFT = /\s*\((?:뼈대 초안|초안|skeleton draft|draft)\)/gi;
const BLANK_SECTION = /^##\s*(?:빈칸 목록|Blanks to fill|Blank list)/i;

/** 원본 텍스트 -> [{ text, n }] (n = 원본 줄 번호). 정리 규칙 1~4 적용. */
function clean(raw, file, warnings) {
  const all = raw.replace(/^\uFEFF/, '').split(/\r?\n/).map((text, i) => ({ text, n: i + 1 }));

  // 규칙 1: <!-- 내부 메모 --> 줄부터 끝까지 버림. 다른 한 줄 주석은 그 줄만 버림.
  let lines = [];
  for (const l of all) {
    const t = l.text.trim();
    if (/^<!--\s*(?:내부 메모|internal note)/i.test(t)) break;
    if (/^<!--.*-->$/.test(t)) {
      warnings.push(`${file}:${l.n} 한 줄 HTML 주석을 버렸습니다.`);
      continue;
    }
    lines.push(l);
  }

  // 규칙 2: "## 빈칸 목록" 절을 다음 "## " 제목 전까지(또는 끝까지) 버림.
  const kept = [];
  let skipping = false;
  for (const l of lines) {
    if (/^##\s/.test(l.text)) skipping = BLANK_SECTION.test(l.text);
    if (!skipping) kept.push(l);
  }
  lines = kept;

  // 규칙 3: 첫 "## " 앞의 > 인용 중 내부 안내 줄을 버림.
  const firstH2 = lines.findIndex((l) => /^##\s/.test(l.text));
  const topEnd = firstH2 === -1 ? lines.length : firstH2;
  lines = lines.filter((l, i) => !(i < topEnd && /^\s*>/.test(l.text) && INTERNAL_QUOTE.test(l.text)));

  // 규칙 4: 제목의 초안 표기를 뺌.
  lines = lines.map((l) => (/^#{1,6}\s/.test(l.text) ? { ...l, text: l.text.replace(TITLE_DRAFT, '') } : l));

  // 빈칸 절을 버리고 남은 문서 끝의 빈 줄·가로줄을 정리.
  while (lines.length && (lines[lines.length - 1].text.trim() === '' || /^-{3,}$/.test(lines[lines.length - 1].text.trim()))) {
    lines.pop();
  }
  return lines;
}

/** 규칙 5 용 날짜 채우기. */
function fillDate(lines, date) {
  if (!date) return lines;
  return lines.map((l) => ({ ...l, text: l.text.replaceAll('{effectiveDate}', date) }));
}

const CHECKS = [
  { kind: '빈칸 {이름}', re: /\{[A-Za-z][A-Za-z0-9_]*\}/g },
  { kind: '확인 필요', re: /확인 필요/g },
  { kind: '초안', re: /초안/g },
  { kind: 'TODO', re: /TODO/g },
  { kind: 'draft', re: /draft/gi },
  // 영어본에서 "확인 필요" 에 해당하는 표기. 명세의 목록에 더한 검사.
  { kind: 'to be confirmed', re: /to be confirmed/gi },
  { kind: 'TBD', re: /\bTBD\b/g },
];

function publishCheck(lines) {
  const hits = [];
  for (const l of lines) {
    for (const c of CHECKS) {
      const m = l.text.match(c.re);
      if (m) hits.push({ n: l.n, kind: c.kind, count: m.length, text: l.text.trim() });
    }
  }
  return hits;
}

// ---------------------------------------------------------------- 마크다운 변환

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function safeUrl(u) {
  return /^(https?:\/\/|mailto:|\/|\.\/|\.\.\/|#|[\w.-]+\.html?(#.*)?$)/i.test(u) ? u : null;
}

/** 인라인: 코드, 링크, 맨 주소, 굵게. 나머지는 이스케이프. */
function inline(src, allowLinks = true) {
  const slots = [];
  const put = (html) => {
    slots.push(html);
    return `\u0000${slots.length - 1}\u0000`;
  };
  let s = src;

  // `코드`
  s = s.replace(/`([^`\n]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`));

  if (allowLinks) {
    // [글](주소)
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (whole, text, url) => {
      const u = safeUrl(url);
      if (!u) return whole;
      return put(`<a href="${esc(u)}">${inline(text, false)}</a>`);
    });
    // 맨 주소
    s = s.replace(/https?:\/\/[^\s<>\u0000]+/g, (url) => {
      const m = url.match(/[.,;:!?)\]'"]+$/);
      const tail = m ? m[0] : '';
      const body = tail ? url.slice(0, -tail.length) : url;
      return put(`<a href="${esc(body)}">${esc(body)}</a>`) + tail;
    });
  }

  s = esc(s);
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');

  // 슬롯 복원(중첩 대비 반복)
  let guard = 0;
  while (/\u0000\d+\u0000/.test(s) && guard++ < 10) {
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
  }
  return s;
}

const RE_HEADING = /^(#{1,3})\s+(.*?)\s*#*\s*$/;
const RE_HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const RE_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function renderTable(rows) {
  let header = null;
  let body = rows;
  if (rows.length >= 2 && RE_TABLE_SEP.test(rows[1])) {
    header = splitRow(rows[0]);
    body = rows.slice(2);
  }
  const cols = header ? header.length : Math.max(...body.map((r) => splitRow(r).length));
  const cells = (r, tag) => {
    const c = splitRow(r);
    while (c.length < cols) c.push('');
    return `<tr>${c.slice(0, cols).map((x) => `<${tag}>${inline(x)}</${tag}>`).join('')}</tr>`;
  };
  let h = '<div class="table"><table>';
  if (header) {
    const hc = header.slice();
    h += `<thead><tr>${hc.map((x) => `<th>${inline(x)}</th>`).join('')}</tr></thead>`;
  }
  h += `<tbody>${body.map((r) => cells(r, 'td')).join('')}</tbody></table></div>`;
  return h;
}

function buildList(items, st, indent) {
  const first = items[st.i];
  const tag = first.ordered ? 'ol' : 'ul';
  const startNo = first.ordered ? parseInt(first.marker, 10) : 1;
  let out = `<${tag}${first.ordered && startNo !== 1 ? ` start="${startNo}"` : ''}>`;
  while (st.i < items.length && items[st.i].indent >= indent) {
    if (items[st.i].indent === first.indent && items[st.i].ordered !== first.ordered) break; // 목록 종류가 바뀌면 새 목록
    const it = items[st.i++];
    let li = inline(it.text);
    if (st.i < items.length && items[st.i].indent > it.indent) li += buildList(items, st, items[st.i].indent);
    out += `<li>${li}</li>`;
  }
  return out + `</${tag}>`;
}

function isBlockStart(line) {
  const t = line.trim();
  return RE_HEADING.test(t) || RE_HR.test(line) || /^>/.test(t) || /^\|/.test(t) || RE_ITEM.test(line);
}

/** 마크다운(줄 배열) -> HTML. 첫 # 제목 텍스트를 title 로 돌려줌. */
function mdToHtml(mdLines, meta = {}) {
  const out = [];
  let i = 0;
  const n = mdLines.length;
  while (i < n) {
    const line = mdLines[i];
    const t = line.trim();
    if (t === '') { i++; continue; }

    const h = t.match(RE_HEADING);
    if (h && !/^\s/.test(line)) {
      const level = h[1].length;
      if (level === 1 && meta.title === undefined) meta.title = h[2].replace(/\*\*|`/g, '');
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }
    if (RE_HR.test(line)) { out.push('<hr>'); i++; continue; }

    if (/^>/.test(t)) {
      const q = [];
      while (i < n && /^\s*>/.test(mdLines[i])) q.push(mdLines[i++].trim().replace(/^>\s?/, ''));
      out.push(`<blockquote>${mdToHtml(q)}</blockquote>`);
      continue;
    }

    if (t.startsWith('|')) {
      const rows = [];
      while (i < n && mdLines[i].trim().startsWith('|')) rows.push(mdLines[i++]);
      out.push(renderTable(rows));
      continue;
    }

    if (RE_ITEM.test(line)) {
      const items = [];
      while (i < n) {
        const l = mdLines[i];
        const m = l.match(RE_ITEM);
        if (m && !RE_HR.test(l)) {
          items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), marker: m[2], text: m[3] });
          i++;
        } else if (l.trim() === '') {
          let j = i;
          while (j < n && mdLines[j].trim() === '') j++;
          if (j < n && RE_ITEM.test(mdLines[j]) && !RE_HR.test(mdLines[j])) i = j;
          else break;
        } else if (/^\s+\S/.test(l) && items.length) {
          items[items.length - 1].text += ' ' + l.trim(); // 이어지는 줄
          i++;
        } else break;
      }
      const st = { i: 0 };
      while (st.i < items.length) out.push(buildList(items, st, items[st.i].indent));
      continue;
    }

    // 문단
    const p = [];
    while (i < n && mdLines[i].trim() !== '' && (p.length === 0 || !isBlockStart(mdLines[i]))) p.push(mdLines[i++].trim());
    out.push(`<p>${inline(p.join(' '))}</p>`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- 페이지 틀

const CSS = `:root { --bg: #fffaf2; --ink: #2a2420; --soft: #6b625b; --line: #e7dccd; --accent: #a86a12; --card: #ffffff; }
@media (prefers-color-scheme: dark) { :root { --bg: #1b1815; --ink: #f1ebe3; --soft: #b3a99e; --line: #3a342e; --accent: #f2b45a; --card: #24201c; } }
* { box-sizing: border-box; } html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.75 -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", "Malgun Gothic", sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
main { max-width: 760px; margin: 0 auto; padding: 28px 20px 80px; }
h1 { font-size: 1.6rem; line-height: 1.35; margin: 0 0 8px; }
h2 { font-size: 1.25rem; margin: 44px 0 12px; padding-top: 20px; border-top: 1px solid var(--line); }
h3 { font-size: 1.05rem; margin: 28px 0 8px; }
a { color: var(--accent); } hr { border: 0; border-top: 1px solid var(--line); margin: 32px 0; }
ul, ol { padding-left: 1.4em; } li + li { margin-top: 4px; }
blockquote { margin: 16px 0; padding: 12px 16px; background: var(--card); border-left: 3px solid var(--accent); border-radius: 6px; color: var(--soft); }
.table { overflow-x: auto; margin: 16px 0; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }
table { border-collapse: collapse; width: 100%; min-width: 520px; font-size: .95rem; } th, td { padding: 10px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
code { font-size: .92em; background: var(--card); border: 1px solid var(--line); border-radius: 4px; padding: 1px 5px; }
.lang { text-align: right; font-size: .9rem; margin: 0 0 12px; }
.foot { margin-top: 56px; padding-top: 20px; border-top: 1px solid var(--line); color: var(--soft); font-size: .92rem; }
.foot p { margin: 6px 0; }
.sub { color: var(--soft); margin: 0 0 8px; }
.docs { list-style: none; padding-left: 0; }
.docs li { margin: 0; } .docs li + li { margin-top: 8px; }
.docs a { display: block; padding: 12px 16px; background: var(--card); border: 1px solid var(--line); border-radius: 8px; text-decoration: none; }`;

const UI = {
  ko: { switchLabel: 'English', switchLang: 'en', back: '← 목록', contact: '문의' },
  en: { switchLabel: '한국어', switchLang: 'ko', back: '← All documents', contact: 'Contact' },
};

function page({ lang, title, body, switchHref, backHref = 'index.html' }) {
  const ui = UI[lang];
  const sw = switchHref
    ? `<p class="lang"><a href="${esc(switchHref)}" hreflang="${ui.switchLang}" lang="${ui.switchLang}">${ui.switchLabel}</a></p>\n`
    : '';
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${CSS}
</style>
</head>
<body>
<main>
${sw}${body}
<div class="foot">
${backHref ? `<p><a href="${backHref}">${ui.back}</a></p>\n` : ''}<p>${ui.contact}: <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a></p>
</div>
</main>
</body>
</html>
`;
}

function indexPage(built) {
  const group = (lang, heading) => {
    const items = built.filter((d) => d.lang === lang);
    if (!items.length) return '';
    return `<h2 lang="${lang}">${heading}</h2>
<ul class="docs" lang="${lang}">
${items.map((d) => `<li><a href="${d.out}">${esc(d.title.replace(/\s*[—-]\s*Awel\s*$/, ''))}</a></li>`).join('\n')}
</ul>`;
  };
  const body = `<h1>Awel</h1>
<p class="sub">약관과 정책 · Terms and policies</p>
${group('ko', '한국어')}
${group('en', 'English')}`;
  return page({ lang: 'ko', title: 'Awel — 약관·정책 / Terms and policies', body, switchHref: null, backHref: null });
}

// ---------------------------------------------------------------- 실행

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const warnings = [];
  const loaded = [];
  const allHits = [];

  if (!existsSync(opt.src)) fail(`원본 폴더가 없습니다: ${opt.src}`);

  for (const d of DOCS) {
    const p = join(opt.src, d.src);
    if (!existsSync(p)) {
      if (d.required) fail(`원본 파일이 없습니다: ${p}`);
      warnings.push(`${d.src} 가 없어 건너뜁니다(${d.out} 은 만들지 않음).`);
      continue;
    }
    const lines = fillDate(clean(readFileSync(p, 'utf8'), d.src, warnings), opt.date);
    const hits = publishCheck(lines);
    for (const h of hits) allHits.push({ file: d.src, ...h });
    const meta = {};
    const body = mdToHtml(lines.map((l) => l.text), meta);
    loaded.push({ ...d, title: meta.title ?? d.src, body });
  }

  // 게시 검사 보고
  if (allHits.length) {
    console.log(`게시 검사: 빈칸·초안 표시 ${allHits.reduce((a, h) => a + h.count, 0)}개 (${allHits.length}줄)`);
    for (const h of allHits) {
      const snip = h.text.length > 90 ? h.text.slice(0, 90) + '…' : h.text;
      console.log(`  ${h.file}:${h.n}  [${h.kind}] ${snip}`);
    }
    console.log('파일별 개수(표시 횟수):');
    const byFile = {};
    for (const h of allHits) {
      byFile[h.file] ??= {};
      byFile[h.file][h.kind] = (byFile[h.file][h.kind] ?? 0) + h.count;
    }
    for (const [f, k] of Object.entries(byFile)) {
      console.log(`  ${f}: ${Object.entries(k).map(([a, b]) => `${a} ${b}`).join(', ')}`);
    }
  } else {
    console.log('게시 검사: 통과 (빈칸·초안 표시 없음)');
  }
  if (!opt.date) console.log('참고: --date 가 없어 {effectiveDate} 는 빈칸으로 둡니다.');
  for (const w of warnings) console.warn(`경고: ${w}`);

  if (allHits.length && !opt.allowBlanks) {
    console.error('\n게시할 수 없습니다. 원본의 빈칸을 채우거나, 미리보기만 하려면 --allow-blanks 를 주세요. (아무 파일도 쓰지 않았습니다)');
    process.exit(1);
  }
  if (allHits.length) console.warn('경고: --allow-blanks 로 만든 미리보기입니다. 이 상태로는 게시하지 마세요.');

  // 쓰기
  const byOut = new Set(loaded.map((d) => d.src));
  for (const d of loaded) {
    const pairLoaded = byOut.has(d.pair) ? loaded.find((x) => x.src === d.pair) : null;
    const html = page({ lang: d.lang, title: d.title, body: d.body, switchHref: pairLoaded ? pairLoaded.out : null });
    writeFileSync(join(opt.out, d.out), html, 'utf8');
    console.log(`만듦: ${d.out}`);
  }
  writeFileSync(join(opt.out, 'index.html'), indexPage(loaded), 'utf8');
  console.log('만듦: index.html');
  writeFileSync(join(opt.out, '.nojekyll'), '', 'utf8');
  console.log('만듦: .nojekyll');
}

main();
