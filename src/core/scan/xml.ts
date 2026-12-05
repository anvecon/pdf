/**
 * Minimal XML reader for eSCL documents: elements, attributes and text only.
 *
 * Namespace prefixes are not resolved; every element keeps its qualified name
 * and is matched by its local name (the part after the colon), so `scan:`,
 * `pwg:`, any other prefix or a default namespace all read the same. This is
 * enough for eSCL, whose element local names are unique within their parent.
 */

export interface XmlElement {
  /** Local name, without prefix. */
  name: string;
  /** Qualified name as written (e.g. `scan:ColorMode`). */
  qname: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Concatenated, trimmed character data directly inside this element. */
  text: string;
}

export class XmlParseError extends Error {
  constructor(message: string) {
    super(`xml: ${message}`);
    this.name = 'XmlParseError';
  }
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, ent: string) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[ent] ?? m;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => `&${({ '<': 'lt', '>': 'gt', '&': 'amp', '"': 'quot', "'": 'apos' } as Record<string, string>)[c]};`);
}

function localName(qname: string): string {
  const i = qname.indexOf(':');
  return i < 0 ? qname : qname.slice(i + 1);
}

const NAME_RE = /^[^\s/>=]+/;
const ATTR_RE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function parseTag(inner: string): { qname: string; attrs: Record<string, string> } {
  const m = NAME_RE.exec(inner);
  if (!m) throw new XmlParseError('missing element name');
  const qname = m[0];
  const attrs: Record<string, string> = {};
  ATTR_RE.lastIndex = qname.length;
  for (let a = ATTR_RE.exec(inner); a; a = ATTR_RE.exec(inner)) {
    attrs[a[1] as string] = decodeEntities(a[3] ?? a[4] ?? '');
  }
  return { qname, attrs };
}

/** Index of the `>` that closes a tag starting at `from`, skipping quoted attribute values. */
function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '>') {
      return i;
    }
  }
  return -1;
}

/** Parses a document and returns its root element. Throws {@link XmlParseError} on malformed input. */
export function parseXml(xml: string): XmlElement {
  const stack: XmlElement[] = [];
  const texts: string[][] = [];
  let root: XmlElement | null = null;
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;

  const addText = (s: string): void => {
    const t = texts[texts.length - 1];
    if (t) t.push(s);
    else if (s.trim()) throw new XmlParseError('text outside the root element');
  };

  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      addText(decodeEntities(xml.slice(i)));
      break;
    }
    if (lt > i) addText(decodeEntities(xml.slice(i, lt)));

    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end < 0) throw new XmlParseError('unterminated processing instruction');
      i = end + 2;
    } else if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end < 0) throw new XmlParseError('unterminated comment');
      i = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) throw new XmlParseError('unterminated CDATA section');
      addText(xml.slice(lt + 9, end));
      i = end + 3;
    } else if (xml.startsWith('<!', lt)) {
      // DOCTYPE (with an optional internal subset in brackets).
      let depth = 0;
      let j = lt + 2;
      for (; j < xml.length; j++) {
        const c = xml[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      if (j >= xml.length) throw new XmlParseError('unterminated declaration');
      i = j + 1;
    } else if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt);
      if (end < 0) throw new XmlParseError('unterminated end tag');
      const qname = xml.slice(lt + 2, end).trim();
      const el = stack.pop();
      const t = texts.pop();
      if (!el || !t) throw new XmlParseError(`unexpected end tag </${qname}>`);
      if (el.qname !== qname) throw new XmlParseError(`end tag </${qname}> does not match <${el.qname}>`);
      el.text = t.join('').trim();
      i = end + 1;
    } else {
      const end = tagEnd(xml, lt + 1);
      if (end < 0) throw new XmlParseError('unterminated start tag');
      let inner = xml.slice(lt + 1, end);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);
      const { qname, attrs } = parseTag(inner);
      const el: XmlElement = { name: localName(qname), qname, attrs, children: [], text: '' };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(el);
      else if (root) throw new XmlParseError('more than one root element');
      else root = el;
      if (!selfClosing) {
        stack.push(el);
        texts.push([]);
      }
      i = end + 1;
    }
  }
  if (stack.length) throw new XmlParseError(`unclosed element <${stack[stack.length - 1]?.qname}>`);
  if (!root) throw new XmlParseError('no root element');
  return root;
}

/** First direct child with the given local name. */
export function child(el: XmlElement | undefined, name: string): XmlElement | undefined {
  return el?.children.find((c) => c.name === name);
}

/** All direct children with the given local name. */
export function childrenNamed(el: XmlElement | undefined, name: string): XmlElement[] {
  return el ? el.children.filter((c) => c.name === name) : [];
}

/** Follows a path of local names through first-matching children. */
export function path(el: XmlElement | undefined, ...names: string[]): XmlElement | undefined {
  let cur = el;
  for (const n of names) cur = child(cur, n);
  return cur;
}

/** Text of the first direct child with the given local name (undefined if missing or empty). */
export function childText(el: XmlElement | undefined, name: string): string | undefined {
  const t = child(el, name)?.text;
  return t ? t : undefined;
}

/** Integer value of a child element (undefined if missing or not a number). */
export function childInt(el: XmlElement | undefined, name: string): number | undefined {
  const t = childText(el, name);
  if (t === undefined) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

/** All descendants (depth-first) with the given local name. */
export function descendants(el: XmlElement | undefined, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (e: XmlElement): void => {
    for (const c of e.children) {
      if (c.name === name) out.push(c);
      walk(c);
    }
  };
  if (el) walk(el);
  return out;
}
