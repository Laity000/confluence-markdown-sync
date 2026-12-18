'use strict';
const assert = require('node:assert/strict');
const sync = require('./sync-core.js');
function test(name, fn) { fn(); process.stdout.write('PASS ' + name + '\n'); }

test('extracts ATX headings and strips common inline Markdown formatting', () => {
  const md = [
    '# 一级标题 ###',
    '## **二级 标题**',
    '### [接口设计](https://example.test/docs) 与 \x60VARSTRUCT1.B[index]\x60',
    '#### A &amp; B',
  ].join('\n');
  assert.deepEqual(sync.extractMarkdownHeadings(md).map(h => [h.level, h.text]), [
    [1, '一级标题'], [2, '二级 标题'], [3, '接口设计 与 VARSTRUCT1.B[index]'], [4, 'A & B']
  ]);
});
test('extracts Setext headings and ignores YAML front matter', () => {
  const md = ['---','title: Example','# front matter is not a heading','---','','Setext 一级','=====','','Setext 二级','----------'].join('\n');
  assert.deepEqual(sync.extractMarkdownHeadings(md).map(h => [h.level, h.text]), [[1,'Setext 一级'],[2,'Setext 二级']]);
});
test('does not treat headings inside backtick or tilde fences as chapters', () => {
  const md = ['# 正常标题','\x60\x60\x60markdown','## 代码块中的标题','\x60\x60\x60','~~~text','# 另一个伪标题','~~~','## 后续标题'].join('\n');
  assert.deepEqual(sync.extractMarkdownHeadings(md).map(h => h.text), ['正常标题','后续标题']);
});
test('builds the Confluence 6.x page-title-heading anchor URL', () => {
  const pageUrl='http://10.25.7.13:8090/pages/viewpage.action?pageId=71270846';
  const links=sync.buildHeadingLinks(pageUrl,'LG关于Debug转化LLDB接口的说明',[{level:2,text:'相关说明',line:3}]);
  assert.equal(links.length,1);
  assert.equal(links[0].anchor,'LG关于Debug转化LLDB接口的说明-相关说明');
  assert.equal(decodeURIComponent(new URL(links[0].url).hash.slice(1)),links[0].anchor);
  assert.equal(new URL(links[0].url).searchParams.get('pageId'),'71270846');
  assert.equal(links[0].level,2);
  assert.equal(links[0].duplicate,false);
});
test('removes whitespace from page and heading parts and preserves case', () => {
  const links=sync.buildHeadingLinks('https://example.test/confluence/pages/viewpage.action?pageId=42','My Page',[{level:1,text:'Debug Guide'},{level:2,text:'debug Guide'}]);
  assert.equal(links[0].anchor,'MyPage-DebugGuide');
  assert.equal(links[1].anchor,'MyPage-debugGuide');
  assert.notEqual(links[0].url,links[1].url);
});
test('flags duplicate heading anchors without guessing numeric suffixes', () => {
  const links=sync.buildHeadingLinks('http://example.test/pages/viewpage.action?pageId=7','Test Page',[{level:2,text:'Repeated Heading'},{level:3,text:'Repeated Heading'}]);
  assert.deepEqual(links.map(link=>link.duplicate),[true,true]);
  assert.equal(links[0].anchor,links[1].anchor);
  assert.equal(links[0].url,links[1].url);
});
test('does not create links when there are no headings or no page title', () => {
  assert.deepEqual(sync.buildHeadingLinks('http://example.test/pages/viewpage.action?pageId=7','Title',[]),[]);
  assert.deepEqual(sync.buildHeadingLinks('http://example.test/pages/viewpage.action?pageId=7',' ',[{level:1,text:'Chapter'}]),[]);
});
test('rejects unsafe page URLs', () => {
  assert.throws(()=>sync.buildHeadingLinks('javascript:alert(1)','Title',[{level:1,text:'Chapter'}]));
});
test('extracts H1-H6 headings from Confluence Storage XHTML', () => {
  const storage = [
    '<h1>第一章 <strong>研究背景</strong></h1>',
    '<h2>1.1 目标 &amp; 范围</h2>',
    '<h3>代码 <code>VARSTRUCT1.B[index]</code></h3>',
    '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[<h2>代码块中的伪标题</h2>]]></ac:plain-text-body></ac:structured-macro>',
    '<p>普通段落不应成为章节</p>',
    '<h6>附录 &mdash; 说明</h6>'
  ].join('');
  assert.deepEqual(sync.extractStorageHeadings(storage), [
    {level:1,text:'第一章 研究背景'},
    {level:2,text:'1.1 目标 & 范围'},
    {level:3,text:'代码 VARSTRUCT1.B[index]'},
    {level:6,text:'附录 — 说明'}
  ]);
});
test('ignores empty headings and returns an empty list for empty Storage', () => {
  assert.deepEqual(sync.extractStorageHeadings('<h1> </h1><h2></h2><p>text</p>'), []);
  assert.deepEqual(sync.extractStorageHeadings(''), []);
});
test('builds a nested heading tree for collapsible chapter navigation', () => {
  const tree=sync.buildHeadingTree([
    {level:1,text:'第一章',url:'u1'},
    {level:2,text:'1.1 背景',url:'u2'},
    {level:3,text:'1.1.1 现状',url:'u3'},
    {level:2,text:'1.2 目标',url:'u4'},
    {level:1,text:'第二章',url:'u5'},
    {level:3,text:'2.0 跳级标题',url:'u6'},
    {level:2,text:'2.1 回退层级',url:'u7'}
  ]);
  assert.deepEqual(tree.map(node=>node.text),['第一章','第二章']);
  assert.deepEqual(tree[0].children.map(node=>node.text),['1.1 背景','1.2 目标']);
  assert.deepEqual(tree[0].children[0].children.map(node=>node.text),['1.1.1 现状']);
  assert.deepEqual(tree[1].children.map(node=>node.text),['2.0 跳级标题','2.1 回退层级']);
  assert.deepEqual(tree[1].children[0].children,[]);
  assert.equal(tree[0].url,'u1');
});
test('heading tree handles non-H1 roots and ignores invalid headings', () => {
  const tree=sync.buildHeadingTree([
    {level:3,text:'Root H3'},
    {level:4,text:'Child H4'},
    {level:2,text:'Root H2'},
    {level:7,text:'Invalid'},
    {level:3,text:'Child H3'},
    {level:1,text:'   '}
  ]);
  assert.deepEqual(tree.map(node=>node.text),['Root H3','Root H2']);
  assert.deepEqual(tree[0].children.map(node=>node.text),['Child H4']);
  assert.deepEqual(tree[1].children.map(node=>node.text),['Child H3']);
  assert.deepEqual(sync.buildHeadingTree(null),[]);
});
console.log('PASS Confluence chapter anchor link regression tests');
