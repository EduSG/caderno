import { useMemo, useState } from 'react';
import { Field, FormDialog } from '../ui/Dialog';
import { TEMPLATES } from './templates';
import { parseAnim, type Anim } from './types';

const GROUPS = [...new Set(TEMPLATES.map((t) => t.group))];

export function AnimDialog(props: { initial?: Anim; onClose: () => void; onSubmit: (a: Anim) => void }) {
  const [mode, setMode] = useState<'model' | 'json'>(props.initial ? 'json' : 'model');
  const [templateId, setTemplateId] = useState(TEMPLATES[0]!.id);
  const template = TEMPLATES.find((t) => t.id === templateId)!;
  const [inputs, setInputs] = useState<Record<string, Record<string, string>>>({});
  const values = { ...Object.fromEntries(template.fields.map((f) => [f.key, f.initial])), ...inputs[templateId] };
  const [view3d, setView3d] = useState(props.initial?.view === '3d');
  const [json, setJson] = useState(() => (props.initial ? JSON.stringify(props.initial, null, 2) : ''));

  // a prévia diz quantos passos o modelo gera, ou o que há de errado na entrada
  const preview = useMemo(() => {
    try {
      const a = mode === 'model' ? template.build(values) : parseAnim(JSON.parse(json));
      return { anim: a, text: `${a.steps.length} passos` };
    } catch (e) {
      return { error: e instanceof SyntaxError ? `JSON inválido: ${e.message}` : (e as Error).message };
    }
  }, [mode, templateId, JSON.stringify(values), json]);

  return (
    <FormDialog
      className="anim-dialog"
      title={props.initial ? 'Editar animação' : 'Nova animação'}
      submit={props.initial ? 'Atualizar' : 'Inserir'}
      onClose={props.onClose}
      onSubmit={async () => {
        if (!preview.anim) throw new Error(preview.error);
        const a = { ...preview.anim };
        if (mode === 'model') {
          if (view3d && template.can3d) a.view = '3d';
          else delete a.view;
        }
        props.onSubmit(a);
      }}
    >
      <div className="segmented" role="group" aria-label="Como criar">
        <button type="button" className={mode === 'model' ? 'on' : ''} onClick={() => setMode('model')}>
          Modelo pronto
        </button>
        <button
          type="button"
          className={mode === 'json' ? 'on' : ''}
          onClick={() => {
            // leva o que o modelo gerou para o JSON, para ajustar à mão
            if (mode === 'model' && preview.anim) setJson(JSON.stringify(preview.anim, null, 2));
            setMode('json');
          }}
        >
          JSON
        </button>
      </div>

      {mode === 'model' ? (
        <>
          <Field label="Modelo">
            <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} autoFocus>
              {GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {TEMPLATES.filter((t) => t.group === g).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {template.fields.map((f) => (
            <Field key={f.key} label={f.label}>
              {f.options ? (
                <select value={values[f.key]} onChange={(e) => setInputs((cur) => ({ ...cur, [templateId]: { ...values, [f.key]: e.target.value } }))}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
              <input
                value={values[f.key]}
                placeholder={f.hint}
                spellCheck={false}
                onChange={(e) => setInputs((cur) => ({ ...cur, [templateId]: { ...values, [f.key]: e.target.value } }))}
              />
              )}
            </Field>
          ))}
          {template.can3d && (
            <label className="check">
              <input type="checkbox" checked={view3d} onChange={(e) => setView3d(e.target.checked)} /> Abrir em 3D
            </label>
          )}
        </>
      ) : (
        <Field label="Cena">
          <textarea className="code-input" rows={18} spellCheck={false} wrap="off" value={json} onChange={(e) => setJson(e.target.value)} placeholder='{"kind": "array", "steps": [{"values": [3, 1, 2]}]}' />
        </Field>
      )}
      <p className={preview.error ? 'error' : 'muted small'}>{preview.error ?? `${preview.text}. Ctrl+Enter confirma.`}</p>
    </FormDialog>
  );
}
