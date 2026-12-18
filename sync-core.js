/* Pure functions shared by browser UI and Node tests. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SyncCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  'use strict';
  function parsePageUrl(value) {
    let url;
    try { url = new URL(String(value).trim()); } catch { throw new Error('请输入完整的 Confluence 页面 URL。'); }
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
      throw new Error('仅支持 http:// 或 https:// 的页面 URL，不允许在链接中包含账号密码。');
    }
    const m = url.pathname.match(/^(.*?)\/pages\/viewpage\.action\/?$/);
    if (!m) throw new Error('暂时仅支持 /pages/viewpage.action?pageId=数字 格式的页面 URL。');
    const pageId = url.searchParams.get('pageId');
    if (!/^[1-9]\d*$/.test(pageId || '')) throw new Error('URL 中缺少有效的 pageId。');
    const prefix = m[1] || '';
    const base = url.origin + prefix;
    const exactUrl = url.origin + url.pathname + '?pageId=' + pageId;
    return {pageId, origin:url.origin, base, exactUrl, endpoint:base+'/rest/api/content/'+pageId, prefix};
  }
  function requiredPage(data, pageId) {
    if (!data || String(data.id) !== String(pageId) || data.type !== 'page' ||
        !Number.isInteger(data.version?.number) || typeof data.title !== 'string' ||
        typeof data.body?.storage?.value !== 'string') {
      throw new Error('读取结果缺少页面 ID、标题、版本或 Storage 正文，无法安全同步。');
    }
    return {id:String(data.id),title:data.title,version:data.version.number, storage:data.body.storage.value};
  }
  function conflict(snapshot, newest) {
    if (String(newest.id) !== String(snapshot.id)) return '目标页面 ID 变化';
    if (newest.version !== snapshot.version) return '页面版本由 v'+snapshot.version+' 变化为 v'+newest.version;
    if (newest.title !== snapshot.title) return '页面标题已改变';
    if (newest.storage !== snapshot.storage) return '页面正文已变化（即使版本号相同）';
    return '';
  }
  function payload(snapshot, storage) {
    if (!snapshot?.id || !Number.isInteger(snapshot.version) || typeof storage !== 'string' || !storage.trim()) throw new Error('更新数据无效');
    return {
      id:snapshot.id, type:'page', title:snapshot.title,
      version:{number:snapshot.version+1},
      body:{storage:{value:storage,representation:'storage'}}
    };
  }
  function stripMarkdownFrontMatter(lines) {
    if (!lines.length || !/^---[ \t]*$/.test(lines[0])) return lines;
    let closing = -1;
    for (let i = 1; i < lines.length; i++) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) { closing = i; break; }
    }
    if (closing < 0) return lines;
    const metadata = lines.slice(1, closing);
    const hasYamlEntry = metadata.some(line =>
      /^\s*(?:[A-Za-z0-9_-][\w.-]*\s*:|["'][^"']+["']\s*:|-\s+\S|\?\s+\S)/.test(line)
    );
    return hasYamlEntry ? lines.slice(closing + 1) : lines;
  }
  function decodeMarkdownEntities(value) {
    const named = {
      amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ',
      copy:'©', reg:'®', ndash:'–', mdash:'—', hellip:'…',
      lsquo:'‘', rsquo:'’', ldquo:'“', rdquo:'”'
    };
    return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
      const key = entity.toLowerCase();
      if (key[0] !== '#') return Object.prototype.hasOwnProperty.call(named, key) ? named[key] : match;
      const hex = key.startsWith('#x');
      const point = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isInteger(point) || point < 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return match;
      try { return String.fromCodePoint(point); } catch { return match; }
    });
  }
  function plainMarkdownHeading(value) {
    let text = String(value || '').trim();
    text = text.replace(/!\[([^\]\n]*)\]\(\s*(?:<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g, '$1');
    text = text.replace(/\[([^\]\n]+)\]\(\s*(?:<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g, '$1');
    text = text.replace(/!\[([^\]\n]*)\]\[[^\]\n]*\]/g, '$1');
    text = text.replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, '$1');
    text = text.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, '$1');
    text = text.replace(/<\/?[A-Za-z][^>]*>/g, '');
    text = text.replace(/(\x60+)(.*?)\1/g, '$2');
    text = text.replace(/\\([\\\x60*_{}\[\]()#+.!<>|~-])/g, '$1');
    text = text.replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, strong, alternate) => strong || alternate || '');
    text = text.replace(/~~(.+?)~~/g, '$1');
    text = text.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1$2');
    text = text.replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1$2');
    return decodeMarkdownEntities(text).replace(/\s+/gu, ' ').trim();
  }
  function extractMarkdownHeadings(markdown) {
    const normalized = String(markdown || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = stripMarkdownFrontMatter(normalized.split('\n'));
    const headings = [];
    let fence = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (fence) {
        const close = new RegExp('^ {0,3}' + fence.char + '{' + fence.length + ',}\\s*
    return {
      kind:'Confluence page backup', exportedAt:new Date().toISOString(), pageUrl:details.exactUrl,
      pageId:snapshot.id,title:snapshot.title, version:snapshot.version,
      body:{storage:{representation:'storage',value:snapshot.storage}}
    };
  }
  function safeFilename(name) {
    return String(name||'page').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,65).trim()||'page';
  }
  // Wiki Markup can turn literal PLC indexing into Confluence page links,
  // including inside {{monospace}}. Do not rely on the escaped Wiki output:
  // select direct Storage XHTML for identifier[expression] outside code fences.
  function hasWikiSensitiveBrackets(markdown) {
    const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
    let fence = null;
    const expression = /[A-Za-z_$][A-Za-z0-9_.$]*\[[^\]\r\n]{1,160}\]/;
    for (const line of lines) {
      if (fence) {
        const close = new RegExp('^ {0,3}' + fence.char + '{' + fence.length + ',}\\s*$');
        if (close.test(line)) fence = null;
        continue;
      }
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (opening) {
        fence = { char: opening[1][0], length: opening[1].length };
        continue;
      }
      if (expression.test(line)) return true;
    }
    return false;
  }
  function selectConversionMode(markdown, requestedMode) {
    if (!['auto', 'server', 'local'].includes(requestedMode)) throw new Error('未知的 Storage 转换方式。');
    const needsLocal = hasWikiSensitiveBrackets(markdown);
    if (needsLocal && requestedMode === 'server') {
      throw new Error('文档包含 VARSTRUCT1.B[index] / STRING[80] 形式的方括号表达式；Confluence Wiki 转换可能错误生成页面链接。请改为「自动」或「仅本地 Storage」。');
    }
    return {
      mode: needsLocal ? 'local' : requestedMode,
      warning: needsLocal && requestedMode === 'auto'
        ? '检测到 PLC 数组/类型下标（例如 VARSTRUCT1.B[index]）。已跳过服务器 Wiki 解析，改为直接生成 Storage XHTML，避免代码中的 [index] 被转换为页面链接。请核对预览中的表格和格式。'
        : ''
    };
  }
  // Defensive check for Confluence versions whose wiki renderer still treats
  // literal PLC brackets as new-page links, even after Wiki escaping.
  // Detect only targets that actually occur in source as identifier[index].
  function unexpectedBracketLinks(markdown, storage) {
    const targets = new Set();
    for (const match of String(markdown).matchAll(/[A-Za-z_$][A-Za-z0-9_.$]*\[([^\]\r\n]{1,100})\]/g)) {
      targets.add(match[1]);
    }
    if (!targets.size) return [];
    const found = new Set();
    const content = String(storage);
    for (const match of content.matchAll(/\bri:content-title\s*=\s*["']([^"']+)["']/gi)) {
      if (targets.has(match[1])) found.add(match[1]);
    }
    for (const match of content.matchAll(/createpage\.action[^"'<>\s]*/gi)) {
      const title = match[0].replace(/&amp;/gi,'&').match(/[?&]title=([^&]+)/i)?.[1];
      if (!title) continue;
      try { const parsed = decodeURIComponent(title.replace(/\+/g,' ')); if(targets.has(parsed)) found.add(parsed); }
      catch { /* Invalid URL encoding does not authorize a write. */ }
    }
    return [...found];
  }
  return {parsePageUrl,requiredPage,conflict,payload,backupRecord,safeFilename,unexpectedBracketLinks,hasWikiSensitiveBrackets,selectConversionMode};
});
);
        if (close.test(line)) fence = null;
        continue;
      }
      const opening = line.match(/^ {0,3}(\x60{3,}|~{3,})\s*([^\r\n]*)$/);
      if (opening) { fence = { char: opening[1][0], length: opening[1].length }; continue; }
      const atx = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/);
      if (atx) {
        const text = plainMarkdownHeading(atx[2]);
        if (text) headings.push({ level: atx[1].length, text, line: i + 1 });
        continue;
      }
      if (line.trim() && i + 1 < lines.length &&
          /^ {0,3}(?:=+|-{3,})\s*$/.test(lines[i + 1]) &&
          !/^\s{0,24}(?:[-+*]|\d{1,9}[.)])[\t ]+/.test(line)) {
        const text = plainMarkdownHeading(line.trim());
        if (text) headings.push({ level: lines[i + 1].trim()[0] === '=' ? 1 : 2, text, line: i + 1 });
        i++;
      }
    }
    return headings;
  }
  function headingAnchorPart(value) {
    return String(value || '').replace(/\s/gu, '');
  }
  function buildHeadingLinks(pageUrl, pageTitle, headings) {
    const pagePart = headingAnchorPart(pageTitle);
    if (!pagePart) return [];
    const base = new URL(String(pageUrl));
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
      throw new Error('章节链接必须使用不含账号密码的 HTTP/HTTPS 页面 URL。');
    }
    const links = [];
    for (const heading of (Array.isArray(headings) ? headings : [])) {
      const text = String(heading?.text || '').trim();
      const headingPart = headingAnchorPart(text);
      if (!headingPart) continue;
      const anchor = pagePart + '-' + headingPart;
      const target = new URL(base.href);
      target.hash = anchor;
      links.push({level:Math.min(6,Math.max(1,Number(heading.level)||1)),text,line:Number(heading.line)||null,anchor,url:target.href});
    }
    const counts = new Map();
    for (const link of links) counts.set(link.anchor, (counts.get(link.anchor) || 0) + 1);
    return links.map(link => ({...link,duplicate:counts.get(link.anchor)>1}));
  }
  function backupRecord(details, snapshot) {
    return {
      kind:'Confluence page backup', exportedAt:new Date().toISOString(), pageUrl:details.exactUrl,
      pageId:snapshot.id,title:snapshot.title, version:snapshot.version,
      body:{storage:{representation:'storage',value:snapshot.storage}}
    };
  }
  function safeFilename(name) {
    return String(name||'page').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,65).trim()||'page';
  }
  // Wiki Markup can turn literal PLC indexing into Confluence page links,
  // including inside {{monospace}}. Do not rely on the escaped Wiki output:
  // select direct Storage XHTML for identifier[expression] outside code fences.
  function hasWikiSensitiveBrackets(markdown) {
    const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
    let fence = null;
    const expression = /[A-Za-z_$][A-Za-z0-9_.$]*\[[^\]\r\n]{1,160}\]/;
    for (const line of lines) {
      if (fence) {
        const close = new RegExp('^ {0,3}' + fence.char + '{' + fence.length + ',}\\s*$');
        if (close.test(line)) fence = null;
        continue;
      }
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (opening) {
        fence = { char: opening[1][0], length: opening[1].length };
        continue;
      }
      if (expression.test(line)) return true;
    }
    return false;
  }
  function selectConversionMode(markdown, requestedMode) {
    if (!['auto', 'server', 'local'].includes(requestedMode)) throw new Error('未知的 Storage 转换方式。');
    const needsLocal = hasWikiSensitiveBrackets(markdown);
    if (needsLocal && requestedMode === 'server') {
      throw new Error('文档包含 VARSTRUCT1.B[index] / STRING[80] 形式的方括号表达式；Confluence Wiki 转换可能错误生成页面链接。请改为「自动」或「仅本地 Storage」。');
    }
    return {
      mode: needsLocal ? 'local' : requestedMode,
      warning: needsLocal && requestedMode === 'auto'
        ? '检测到 PLC 数组/类型下标（例如 VARSTRUCT1.B[index]）。已跳过服务器 Wiki 解析，改为直接生成 Storage XHTML，避免代码中的 [index] 被转换为页面链接。请核对预览中的表格和格式。'
        : ''
    };
  }
  // Defensive check for Confluence versions whose wiki renderer still treats
  // literal PLC brackets as new-page links, even after Wiki escaping.
  // Detect only targets that actually occur in source as identifier[index].
  function unexpectedBracketLinks(markdown, storage) {
    const targets = new Set();
    for (const match of String(markdown).matchAll(/[A-Za-z_$][A-Za-z0-9_.$]*\[([^\]\r\n]{1,100})\]/g)) {
      targets.add(match[1]);
    }
    if (!targets.size) return [];
    const found = new Set();
    const content = String(storage);
    for (const match of content.matchAll(/\bri:content-title\s*=\s*["']([^"']+)["']/gi)) {
      if (targets.has(match[1])) found.add(match[1]);
    }
    for (const match of content.matchAll(/createpage\.action[^"'<>\s]*/gi)) {
      const title = match[0].replace(/&amp;/gi,'&').match(/[?&]title=([^&]+)/i)?.[1];
      if (!title) continue;
      try { const parsed = decodeURIComponent(title.replace(/\+/g,' ')); if(targets.has(parsed)) found.add(parsed); }
      catch { /* Invalid URL encoding does not authorize a write. */ }
    }
    return [...found];
  }
  return {parsePageUrl,requiredPage,conflict,payload,backupRecord,safeFilename,unexpectedBracketLinks,hasWikiSensitiveBrackets,selectConversionMode,extractMarkdownHeadings,buildHeadingLinks};
});
