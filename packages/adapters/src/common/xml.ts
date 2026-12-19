// A small XML reader for the feeds we read (DATEX II): elements with attributes and text, namespace prefixes dropped.
// Not a general parser: no DTDs, no entities beyond the five standard ones, CDATA kept as text.

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!(?:DOCTYPE)[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (let m: RegExpExecArray | null; (m = re.exec(xml)); ) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (m[3] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g))
        attrs[local(a[1])] = unescape(a[3] ?? a[4] ?? '');
      const node: XmlNode = { name: local(m[3]), attrs, children: [], text: '' };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.text += unescape(m[6]);
  }
  return root;
}

/** The first child with this name, following a path of names ('a/b/c'). */
export function child(n: XmlNode | undefined, path: string): XmlNode | undefined {
  let cur = n;
  for (const p of path.split('/')) cur = cur?.children.find((c) => c.name === p);
  return cur;
}

/** All descendants with this name, at any depth (not inside a match). */
export function findAll(n: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of n.children) {
    if (c.name === name) out.push(c);
    else findAll(c, name, out);
  }
  return out;
}

export const textOf = (n: XmlNode | undefined, path: string) => child(n, path)?.text.trim();
export const numberOf = (n: XmlNode | undefined, path: string) => {
  const t = textOf(n, path);
  return t === undefined || t === '' ? undefined : Number(t);
};
