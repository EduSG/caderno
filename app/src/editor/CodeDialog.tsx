import { useState } from 'react';
import { Field, FormDialog } from '../ui/Dialog';
import { codeProblem, LANGUAGES, trimCode } from './codeimage';

function lastLanguage() {
  try {
    return localStorage.getItem('caderno.codeLang') ?? 'go';
  } catch {
    return 'go';
  }
}

export function CodeDialog(props: { initial?: { code: string; lang: string }; onClose: () => void; onSubmit: (code: string, lang: string) => Promise<void> }) {
  const [code, setCode] = useState(props.initial?.code ?? '');
  const [lang, setLang] = useState(props.initial?.lang ?? lastLanguage);
  return (
    <FormDialog
      className="code-dialog"
      title={props.initial ? 'Editar código' : 'Inserir código'}
      submit={props.initial ? 'Atualizar' : 'Inserir'}
      onClose={props.onClose}
      onSubmit={async () => {
        const problem = codeProblem(code);
        if (problem) throw new Error(problem);
        await props.onSubmit(trimCode(code), lang);
        try {
          localStorage.setItem('caderno.codeLang', lang);
        } catch {
          /* preferência opcional */
        }
      }}
    >
      <Field label="Linguagem">
        <select value={lang} onChange={(e) => setLang(e.target.value)}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l === 'plaintext' ? 'texto puro' : l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Código">
        <textarea
          className="code-input"
          rows={16}
          autoFocus
          spellCheck={false}
          wrap="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            // Tab indenta; para sair do campo, Shift+Tab
            if (e.key !== 'Tab' || e.shiftKey) return;
            e.preventDefault();
            // insertText preserva o Ctrl+Z do campo
            document.execCommand('insertText', false, '    ');
          }}
        />
      </Field>
      <p className="muted small">Tab indenta. Ctrl+Enter confirma.</p>
    </FormDialog>
  );
}
