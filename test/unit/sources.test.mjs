import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const { zipSync, strToU8 } = require('fflate');
const { extractArticle, parseRss, epubChapters, decode } = require('../../electron/lib/sources.js');
const { findSidecar, pickEmbedded, extractArgs } = require('../../electron/lib/subtitles.js');

const P1 = 'The city council approved a new plan for cycle lanes on Monday evening.';
const P2 = 'Supporters say the lanes will make the streets safer for children and older people.';
const P3 = 'Critics worry that shops will lose customers because there will be fewer parking spaces.';

const NEWS = `<!doctype html><html><head><title>Cycle lanes approved | Daily News</title>
<meta property="og:title" content="City approves new cycle lanes"><script>var ads = 1;</script><style>p{}</style></head>
<body><header><nav><a href="/">Home</a> <a href="/news">News</a></nav></header>
<aside class="sidebar"><p>Read our most popular stories of the week right here today.</p></aside>
<article><h1>City approves new cycle lanes</h1><p class="byline">By Anna Lee</p>
<p>${P1}</p><figure><figcaption>Photo: a bike lane</figcaption></figure><p>${P2}</p>
<div class="share-buttons"><p>Share this article with your friends on social media now.</p></div>
<p>${P3.replace("won't", 'will not')}</p><p><a href="/a">Related: more news about the city and its many plans</a></p></article>
<footer><p>Copyright 2026 Daily News. All rights reserved by the company.</p></footer></body></html>`;

const BLOG = `<html><head><title>My trip &amp; notes</title></head><body><div class="menu"><a href="#">A</a></div>
<main><h1>Three days in Lisbon</h1><p>We arrived in Lisbon on a sunny morning and took the old yellow tram to our hotel.</p>
<p>On the second day we walked along the river and ate grilled sardines at a tiny family restaurant.</p>
<p>Before we left, we watched the sunset from a viewpoint high above the red roofs of the city.</p></main></body></html>`;

const NOARTICLE = `<html><body><div id="content"><p>Learning a language takes time, but small daily habits make a real difference.</p>
<p>Try to listen to something in English every day, even if it is only for ten minutes.</p>
<p>Repeat short sentences out loud, because speaking helps you remember new words much better.</p>
<div class="comments"><p>Great post, thanks a lot for sharing these tips with all of us!</p></div></div></body></html>`;

test('网页正文：标题优先 og:title；去掉导航、侧栏、分享、页脚、署名和纯链接段落', () => {
  const a = extractArticle(NEWS, 'https://news.example.com/a');
  assert.equal(a.title, 'City approves new cycle lanes');
  assert.deepEqual(a.paragraphs, [P1, P2, P3]);
  assert.ok(a.words > 30);
});

test('网页正文：没有 <article> 时用 <main> 或整页；实体解码；评论区不要', () => {
  const b = extractArticle(BLOG);
  assert.equal(b.title, 'Three days in Lisbon');
  assert.equal(b.paragraphs.length, 3);
  const c = extractArticle(NOARTICLE, 'https://blog.example.com/tips');
  assert.equal(c.paragraphs.length, 3);
  assert.ok(!c.text.includes('Great post'));
  assert.equal(decode('Tom &amp; Jerry&#39;s &#x2014; &rsquo;'), "Tom & Jerry's — ’");
});

test('播客 RSS：只要带音频的条目，CDATA 标题能读出来', () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>English in 6 Minutes</title>
  <item><title><![CDATA[Why do we yawn?]]></title><pubDate>Thu, 12 Nov 2026</pubDate><itunes:duration>6:12</itunes:duration>
  <enclosure url="https://cdn.example.com/ep1.mp3?x=1&amp;y=2" type="audio/mpeg" length="1"/></item>
  <item><title>Video only</title><enclosure url="https://cdn.example.com/ep2.mp4" type="video/mp4"/></item>
  <item><title>No file</title></item></channel></rss>`;
  const r = parseRss(xml);
  assert.equal(r.title, 'English in 6 Minutes');
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0], {
    title: 'Why do we yawn?',
    audio: 'https://cdn.example.com/ep1.mp3?x=1&y=2',
    date: 'Thu, 12 Nov 2026',
    duration: '6:12',
  });
});

function makeEpub() {
  const ch = (t, n) =>
    `<html><head><title>${t}</title></head><body><h1>${t}</h1>${Array.from({ length: n }, (_, i) => `<p>This is sentence number ${i + 1} of the chapter called ${t}.</p>`).join('')}</body></html>`;
  return zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    'OEBPS/content.opf': strToU8(`<package><manifest>
      <item id="cover" href="cover.xhtml"/><item id="c2" href="text/two.xhtml"/><item id="c1" href="text/one.xhtml"/><item id="notes" href="notes.xhtml"/>
      </manifest><spine><itemref idref="cover"/><itemref idref="c1"/><itemref idref="c2"/><itemref idref="notes" linear="no"/></spine></package>`),
    'OEBPS/cover.xhtml': strToU8('<html><body><p>Cover</p></body></html>'),
    'OEBPS/text/one.xhtml': strToU8(ch('The Beginning', 5)),
    'OEBPS/text/two.xhtml': strToU8(ch('The Journey', 4)),
    'OEBPS/notes.xhtml': strToU8(ch('Notes', 9)),
  });
}

test('epub：按 spine 顺序读章节，跳过封面和 linear=no，章节名取标题', () => {
  const list = epubChapters(makeEpub());
  assert.deepEqual(
    list.map((c) => c.title),
    ['The Beginning', 'The Journey'],
  );
  assert.equal(list[0].text.split('\n\n').length, 5);
  assert.equal(list[1].href, 'OEBPS/text/two.xhtml');
  assert.throws(() => epubChapters(zipSync({ 'a.txt': strToU8('x') })), /不是有效的 epub/);
});

test('视频字幕：同名外挂字幕优先英文；内嵌字幕选英文文本轨，图形字幕不用', () => {
  assert.ok(findSidecar('/v/Movie.mkv', ['Movie.zh.srt', 'Movie.srt', 'Movie.en.srt']).endsWith('Movie.en.srt'));
  assert.equal(findSidecar('/v/Movie.mkv', ['movie.vtt', 'Other.srt']).endsWith('movie.vtt'), true);
  assert.equal(findSidecar('/v/Movie.mkv', ['Movie.zh.srt']), null);
  assert.deepEqual(
    pickEmbedded([
      { sub: 0, lang: 'chi', codec: 'subrip' },
      { sub: 1, lang: 'eng', codec: 'hdmv_pgs_subtitle' },
      { sub: 2, lang: 'eng', codec: 'ass' },
    ]),
    { sub: 2, lang: 'eng', codec: 'ass' },
  );
  assert.equal(pickEmbedded([{ sub: 0, lang: '', codec: 'mov_text' }]).sub, 0);
  assert.equal(pickEmbedded([{ sub: 0, lang: 'eng', codec: 'dvd_subtitle' }]), null);
  assert.deepEqual(extractArgs('a.mkv', 2, 'o.srt').slice(-5), ['-map', '0:s:2', '-f', 'srt', 'o.srt']);
});
