// Atalhos de digitação: símbolos (-> vira →), potências (2^10 vira 2¹⁰) e
// fórmulas entre cifrões ($\log_2 n$). Nada disso vale dentro de código, e o
// Backspace logo depois desfaz a troca.
import { Extension, InputRule } from '@tiptap/core';

/** Sequência digitada → símbolo. As de três caracteres partem do símbolo já trocado. */
export const SYMBOLS: [string, string][] = [
  ['≤>', '⇔'],
  ['←>', '↔'],
  ['->', '→'],
  ['<-', '←'],
  ['=>', '⇒'],
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['+-', '±'],
  ['~=', '≈'],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Expoente logo depois de "^", fechado pelo espaço: "x^2 ", "2^-1 ", "e^{i pi} ".
 * O caractere antes do "^" não pode ser espaço, para "a ^ b" ficar como está.
 */
export const POWER = /(\S)\^(-?[\p{L}\p{N}]+|\{[^{}]+\}|\([^()]+\))\s$/u;

/** $fórmula$ como no LaTeX/pandoc: sem espaço logo depois do primeiro $ nem antes do último, para "R$ 10" não virar fórmula. */
export const DOLLAR = /(?:^|[^$\\\p{L}\p{N}])\$([^\s$](?:[^$]*[^\s$])?)\$$/u;

export const Shortcuts = Extension.create({
  name: 'typingShortcuts',
  addInputRules() {
    const rules = SYMBOLS.map(
      ([from, to]) =>
        new InputRule({
          find: new RegExp(`${escape(from)}$`),
          handler: ({ state, range }) => {
            state.tr.insertText(to, range.from, range.to);
          },
        }),
    );
    const sup = this.editor.schema.marks.superscript;
    if (sup) {
      rules.push(
        new InputRule({
          find: POWER,
          handler: ({ state, range, match }) => {
            const exp = match[2]!.replace(/^\{(.*)\}$/, '$1');
            const from = range.from + match[1]!.length; // o "^"
            const marks = state.doc.resolve(from).marks().filter((m) => m.type !== sup);
            state.tr.replaceWith(from, range.to, [state.schema.text(exp, [...marks, sup.create()]), state.schema.text(' ', marks)]);
          },
        }),
      );
    }
    const math = this.editor.schema.nodes.inlineMath;
    if (math) {
      rules.push(
        new InputRule({
          find: DOLLAR,
          handler: ({ state, range, match }) => {
            // conta do começo: o último $ pode já estar no documento ou não
            const from = range.from + match[0].length - match[1]!.length - 2; // o primeiro $
            state.tr.replaceWith(from, range.to, math.create({ latex: match[1] }));
          },
        }),
      );
    }
    return rules;
  },
});
