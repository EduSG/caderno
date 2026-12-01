import { describe, expect, it } from 'vitest';
import { deriveKey, generatePassword, open, seal, strength, WrongPassword, type VaultEntry } from './vault';

const entry: VaultEntry = { id: '1', title: 'Banco', username: 'eu', password: 's3gr3d0!', url: 'https://banco', notes: 'pin 1234', updatedAt: 1 };
// poucas iterações só para o teste ficar rápido
const fast = (pw: string) => deriveKey(pw, undefined, 1000);

describe('cofre', () => {
  it('abre com a senha certa e não deixa nada legível no envelope', async () => {
    const env = await seal(await fast('senha mestra longa'), [entry]);
    expect(JSON.stringify(env)).not.toContain('s3gr3d0');
    expect(JSON.stringify(env)).not.toContain('Banco');
    const { entries } = await open(env, 'senha mestra longa');
    expect(entries).toEqual([entry]);
  });

  it('recusa senha errada e envelope adulterado', async () => {
    const env = await seal(await fast('senha mestra longa'), [entry]);
    await expect(open(env, 'senha mestra errada')).rejects.toBeInstanceOf(WrongPassword);
    const ct = atob(env.ct);
    const tampered = { ...env, ct: btoa(String.fromCharCode(ct.charCodeAt(0) ^ 1) + ct.slice(1)) };
    await expect(open(tampered, 'senha mestra longa')).rejects.toBeInstanceOf(WrongPassword);
  });

  it('usa IV novo a cada gravação', async () => {
    const k = await fast('senha mestra longa');
    const a = await seal(k, [entry]);
    const b = await seal(k, [entry]);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('gera senhas com os grupos pedidos', () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword({ length: 16, upper: true, digits: true, symbols: true });
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/[^a-zA-Z\d]/);
    }
    expect(generatePassword({ length: 12, upper: false, digits: false, symbols: false })).toMatch(/^[a-z]{12}$/);
  });

  it('avalia a força', () => {
    expect(strength('abc').label).toBe('fraca');
    expect(strength(generatePassword({ length: 20, upper: true, digits: true, symbols: true })).label).toBe('muito forte');
  });
});
