import { Circle, Cloud, Coffee, Flower, Monitor, Moon, MoonStars, Palette, Pencil, Plus, SquaresFour, Sun, Tree } from '@phosphor-icons/react';
import { useState } from 'react';
import { api } from '../api/client';
import { refresh, useSpaces } from '../api/queries';
import type { Space } from '../api/types';
import { mutate } from '../lib/actions';
import { TOPIC_COLORS } from '../lib/format';
import { ACCENTS, setAppearance, THEMES, useAppearance, type ThemeMode } from '../lib/theme';
import { SectionTitle } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';

export function AppearanceSettings() {
  const a = useAppearance();
  const icons: Record<ThemeMode, React.ReactNode> = {
    dark: <Moon />,
    light: <Sun />,
    cream: <Coffee />,
    meianoite: <MoonStars />,
    floresta: <Tree />,
    ameixa: <Flower />,
    preto: <Circle weight="fill" />,
    nevoa: <Cloud />,
    system: <Monitor />,
  };
  const modes: [ThemeMode, string, React.CSSProperties][] = [
    ...THEMES.map((t): [ThemeMode, string, React.CSSProperties] => [t.id, t.label, { ['--pv-bg' as string]: t.preview[0], ['--pv-block' as string]: t.preview[1] }]),
    ['system', 'Sistema', {}],
  ];
  return (
    <section>
      <SectionTitle icon={<Palette />}>Aparência</SectionTitle>
      <div className="theme-cards">
        {modes.map(([id, label, colors]) => (
          <button key={id} className={`theme-card theme-${id} ${a.theme === id ? 'on' : ''}`} style={colors} onClick={() => setAppearance({ theme: id })} aria-pressed={a.theme === id}>
            <span className="theme-preview">
              <i />
              <i />
              <i />
            </span>
            <span>
              {icons[id]} {label}
            </span>
          </button>
        ))}
      </div>
      <div className="row line">
        <span className="grow">Cor de destaque</span>
        <div className="swatches accents">
          {ACCENTS.map((c) => (
            <button key={c.id} title={c.label} aria-label={c.label} aria-pressed={a.accent === c.id} className={a.accent === c.id ? 'on' : ''} style={{ background: c.swatch }} onClick={() => setAppearance({ accent: c.id })} />
          ))}
        </div>
      </div>
      <label className="row line check">
        <span className="grow">Alto contraste</span>
        <input type="checkbox" className="switch" checked={a.highContrast} onChange={(e) => setAppearance({ highContrast: e.target.checked })} />
      </label>
      <label className="row line check">
        <span className="grow">Reduzir animações</span>
        <input type="checkbox" className="switch" checked={a.reduceMotion} onChange={(e) => setAppearance({ reduceMotion: e.target.checked })} />
      </label>
      <p className="muted small">Vale só para este aparelho.</p>
    </section>
  );
}

export function SpacesSettings() {
  const { data = [] } = useSpaces();
  const [editing, setEditing] = useState<Space | null>(null);
  return (
    <section>
      <SectionTitle icon={<SquaresFour />}>Espaços</SectionTitle>
      <p className="muted">Um espaço para cada trabalho ou área da vida. Tarefas e compromissos ganham a cor dele.</p>
      {data.map((s) => (
        <div key={s.id} className={`row line ${s.archived ? 'archived' : ''}`}>
          <span className="topic grow">
            <i style={{ background: s.color }} />
            {s.name}
          </span>
          <span className="muted small">{s.wipLimit ? `até ${s.wipLimit} em Fazendo` : 'sem limite'}</span>
          <button className="btn ghost icon small" title="Editar" onClick={() => setEditing(s)}>
            <Pencil />
          </button>
        </div>
      ))}
      <div className="actions">
        <button className="btn" onClick={() => setEditing({ id: '', name: '', color: TOPIC_COLORS[data.length % TOPIC_COLORS.length]!, position: 0, wipLimit: 3, archived: false })}>
          <Plus /> Novo espaço
        </button>
      </div>
      {editing && <SpaceForm space={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function SpaceForm({ space, onClose }: { space: Space; onClose: () => void }) {
  const [s, setS] = useState(space);
  const set = (patch: Partial<Space>) => setS((cur) => ({ ...cur, ...patch }));
  return (
    <FormDialog
      title={s.id ? 'Editar espaço' : 'Novo espaço'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={async () => {
        await (s.id ? api.put(`/spaces/${s.id}`, s) : api.post('/spaces', s));
        await refresh('spaces');
      }}
      danger={
        s.id && (
          <ConfirmButton className="btn ghost danger" onConfirm={() => void mutate(api.del(`/spaces/${s.id}`), 'spaces', 'tasks', 'events').then(onClose)}>
            Excluir
          </ConfirmButton>
        )
      }
    >
      <Field label="Nome">
        <input required autoFocus value={s.name} placeholder="Ex.: Empresa A" onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Limite em Fazendo (0 = sem aviso)">
        <input type="number" min={0} max={20} value={s.wipLimit} onChange={(e) => set({ wipLimit: Number(e.target.value) })} />
      </Field>
      <div className="swatches">
        {TOPIC_COLORS.map((c) => (
          <button type="button" key={c} aria-label={c} className={s.color === c ? 'on' : ''} style={{ background: c }} onClick={() => set({ color: c })} />
        ))}
      </div>
      {s.id && (
        <label className="check">
          <input type="checkbox" checked={s.archived} onChange={(e) => set({ archived: e.target.checked })} /> Arquivado
        </label>
      )}
      {s.id && <p className="muted small">Excluir o espaço não apaga tarefas nem compromissos: eles ficam sem espaço.</p>}
    </FormDialog>
  );
}
