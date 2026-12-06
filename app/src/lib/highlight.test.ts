import { describe, expect, it } from 'vitest';
import { lowlight } from './highlight';

/** classes de cada trecho de texto, na ordem */
function scopes(code: string, lang = 'go') {
  const out: [string, string][] = [];
  const walk = (node: any, cls: string) => {
    if (node.type === 'text') return node.value.trim() && out.push([node.value, cls]);
    const own = node.properties?.className?.join(' ') ?? cls;
    node.children?.forEach((c: any) => walk(c, own));
  };
  walk(lowlight.highlight(lang, code), '');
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

describe('realce de código de banco', () => {
  const query = `SELECT u.id, COUNT(*) FROM users u JOIN orders o ON o.user_id = u.id\nWHERE u.created_at > NOW() AND x::int <> $1\nCREATE INDEX idx ON users (lower(email)); -- fim`;
  for (const lang of ['sql', 'postgres', 'postgresql', 'pgsql', 'mysql', 'sqlite']) {
    it(`${lang}: palavras-chave, chamadas, operadores, parâmetros e tabela.coluna`, () => {
      const s = scopes(query, lang);
      const of = (t: string) => s.find(([v]) => v === t)?.[1] ?? '';
      expect(of('SELECT')).toBe('hljs-keyword');
      expect(of('NOW')).toContain('hljs-title');
      expect(of('lower')).toMatch(/hljs-(title|built_in)/);
      expect(of('u')).toBe('hljs-variable');
      expect(of('::')).toBe('hljs-operator');
      expect(of('$1')).toBe('hljs-meta');
      expect(of('-- fim')).toBe('hljs-comment');
      // tabela depois de ON não é chamada
      expect(s.filter(([v, c]) => v === 'users' && c.includes('title'))).toHaveLength(0);
    });
  }
  it('redis: comando, prompt, string e número', () => {
    const s = scopes('127.0.0.1:6379> SET user:1 "Edu" EX 60\nPUBLISH canal "oi"', 'redis');
    const of = (t: string) => s.find(([v]) => v === t)?.[1] ?? '';
    expect(of('127.0.0.1:6379>')).toBe('hljs-meta');
    expect(of('SET')).toBe('hljs-keyword');
    expect(of('PUBLISH')).toBe('hljs-keyword');
    expect(of('"Edu"')).toBe('hljs-string');
    expect(of('60')).toBe('hljs-number');
    expect(of('user:1')).toBe('');
  });
});
