import { describe, expect, it } from 'vitest';
import { codeProblem, tokenize, trimCode } from './codeimage';

const text = (lines: ReturnType<typeof tokenize>) => lines.map((l) => l.map((t) => t.text).join(''));

describe('bloco de código no desenho', () => {
  it('colore sem perder nem alterar o texto', () => {
    const code = 'func main() {\n\t// oi\n\n\tx := "a b"\n}';
    const lines = tokenize(code, 'go');
    expect(text(lines)).toEqual(['func main() {', '    // oi', '', '    x := "a b"', '}']);
    expect(lines[0]![0]).toEqual({ text: 'func', kind: 'keyword' });
    expect(lines[3]!.some((t) => t.kind === 'string')).toBe(true);
  });

  it('comentário de várias linhas mantém a cor em cada linha', () => {
    const lines = tokenize('/* a\nb */', 'javascript');
    expect(lines.map((l) => l[0]!.kind)).toEqual(['comment', 'comment']);
  });

  it('linguagem desconhecida vira texto puro', () => {
    expect(tokenize('a\r\nb', 'nao-existe')).toEqual([[{ text: 'a', kind: '' }], [{ text: 'b', kind: '' }]]);
  });

  it('apara as pontas sem mexer na indentação', () => {
    expect(trimCode('\n  \n    a\n  b  \n\n')).toBe('    a\n  b');
  });

  it('recusa vazio e blocos grandes demais', () => {
    expect(codeProblem('  \n ')).not.toBe('');
    expect(codeProblem('x\n'.repeat(300))).not.toBe('');
    expect(codeProblem('x'.repeat(200))).not.toBe('');
    expect(codeProblem('ok')).toBe('');
  });
});
