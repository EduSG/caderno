import { describe, expect, it } from 'vitest';
import { lowlight } from './highlight';

/** classes de cada trecho de texto, na ordem */
function scopes(code: string) {
  const out: [string, string][] = [];
  const walk = (node: any, cls: string) => {
    if (node.type === 'text') return node.value.trim() && out.push([node.value, cls]);
    const own = node.properties?.className?.join(' ') ?? cls;
    node.children?.forEach((c: any) => walk(c, own));
  };
  walk(lowlight.highlight('go', code), '');
  return out;
}

describe('realce de Go', () => {
  it('marca chamadas, operadores e pontuação', () => {
    const s = scopes('for i := range 8 {\n\tgo worker(i, jobs)\n\tfmt.Println(len(x))\n}');
    const of = (t: string) => s.find(([v]) => v === t)?.[1];
    expect(of('for')).toBe('hljs-keyword');
    expect(of('worker')).toContain('hljs-title');
    expect(of('Println')).toContain('hljs-title');
    expect(of('len')).toBe('hljs-built_in');
    expect(of(':=')).toBe('hljs-operator');
    expect(of('{')).toBe('hljs-punctuation');
  });
  it('não confunde palavras-chave antes de parênteses com chamadas', () => {
    const s = scopes('if (a) { return (b) }\nf := func() {}');
    expect(s.find(([v]) => v === 'if')?.[1]).toBe('hljs-keyword');
    expect(s.find(([v]) => v === 'return')?.[1]).toBe('hljs-keyword');
    expect(s.find(([v]) => v === 'func')?.[1]).toBe('hljs-keyword');
  });
});
