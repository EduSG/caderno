import { describe, expect, it } from 'vitest';
import { DOLLAR, POWER } from './formatting';
import { markdownToDoc } from '../lib/obsidian';
import { getSchema } from '@tiptap/core';
import { textExtensions } from './extensions';

describe('regras de digitação', () => {
  it('potência só com base colada e fechada por espaço', () => {
    expect('x^2 '.match(POWER)?.slice(1)).toEqual(['x', '2']);
    expect('2^-1 '.match(POWER)?.[2]).toBe('-1');
    expect('e^{i pi} '.match(POWER)?.[2]).toBe('{i pi}');
    expect('n^(k+1) '.match(POWER)?.[2]).toBe('(k+1)');
    expect('a ^ b '.match(POWER)).toBeNull();
    expect('x^2'.match(POWER)).toBeNull();
  });
  it('fórmula entre cifrões, mas não dinheiro', () => {
    expect('veja $\\log_2 n$'.match(DOLLAR)?.[1]).toBe('\\log_2 n');
    expect('$x$'.match(DOLLAR)?.[1]).toBe('x');
    expect('custa R$ 10 e R$'.match(DOLLAR)).toBeNull();
    expect('US$5 ou US$'.match(DOLLAR)).toBeNull();
    expect('$x $'.match(DOLLAR)).toBeNull();
  });
});

describe('markdown com matemática e marcas', () => {
  const schema = getSchema(textExtensions());
  const inlineOf = (md: string) => {
    const doc = markdownToDoc(md);
    schema.nodeFromJSON(doc).check();
    return (doc.content[0] as any).content;
  };

  it('fórmulas em linha e em destaque', () => {
    const doc = markdownToDoc('Busca binária é $O(\\log n)$ e custa R$ 10.\n\n$$\n\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\n$$\n\nFim $$a^2$$.');
    schema.nodeFromJSON(doc).check();
    expect(doc.content.map((n: any) => n.type)).toEqual(['paragraph', 'blockMath', 'paragraph']);
    expect((doc.content[0] as any).content[1]).toEqual({ type: 'inlineMath', attrs: { latex: 'O(\\log n)' } });
    expect((doc.content[0] as any).content[2].text).toBe(' e custa R$ 10.');
    expect((doc.content[1] as any).attrs.latex).toBe('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
    expect((doc.content[2] as any).content[1]).toEqual({ type: 'inlineMath', attrs: { latex: 'a^2' } });
  });

  it('marca-texto, potência, índice e sublinhado', () => {
    const nodes = inlineOf('==importante **mesmo**== e 2<sup>10</sup>, H<sub>2</sub>O, <u>sub</u>');
    const marks = (i: number) => nodes[i].marks?.map((m: any) => m.type);
    expect(nodes[0]).toMatchObject({ text: 'importante ', marks: [{ type: 'highlight' }] });
    expect(marks(1)).toEqual(['highlight', 'bold']);
    expect(nodes.find((n: any) => n.text === '10').marks).toEqual([{ type: 'superscript' }]);
    expect(nodes.find((n: any) => n.text === '2' && n.marks).marks).toEqual([{ type: 'subscript' }]);
    expect(nodes.find((n: any) => n.text === 'sub').marks).toEqual([{ type: 'underline' }]);
    expect(nodes.find((n: any) => n.text === ', H').marks).toBeUndefined();
  });
});
