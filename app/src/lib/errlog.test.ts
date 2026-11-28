import { describe, expect, it } from 'vitest';
import { scrub } from './errlog';

describe('scrub', () => {
  it('tira chaves, tokens e CPF do log', () => {
    const out = scrub('chave sk-ant-api03-abcdefghij token cad_0123456789abcdef Bearer xyz.abc jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig cpf 123.456.789-09 e 12345678909');
    for (const leak of ['abcdefghij', '0123456789abcdef', 'xyz.abc', 'eyJhbGci', '123.456.789-09', '12345678909']) expect(out).not.toContain(leak);
    expect(out).toContain('sk-***');
    expect(out).toContain('cad_***');
  });
});
