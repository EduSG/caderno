import { useState } from 'react';
import { Field, FormDialog } from '../ui/Dialog';
import { STARTERS, starterScreen } from './starters';
import { DEVICES, type Device, type Wire } from './types';

export function WireDialog(props: { onClose: () => void; onSubmit: (w: Wire) => void }) {
  const [title, setTitle] = useState('');
  const [device, setDevice] = useState<Device>('desktop');
  const [starter, setStarter] = useState('login');
  return (
    <FormDialog
      title="Novo wireframe"
      submit="Inserir"
      onClose={props.onClose}
      onSubmit={async () => {
        const first = starterScreen(starter, device, []);
        props.onSubmit({ ...(title.trim() ? { title: title.trim() } : {}), device, screens: [first] });
      }}
    >
      <Field label="Nome">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Cadastro de clientes" autoFocus />
      </Field>
      <Field label="Aparelho">
        <select value={device} onChange={(e) => setDevice(e.target.value as Device)}>
          {(Object.keys(DEVICES) as Device[]).map((d) => (
            <option key={d} value={d}>
              {DEVICES[d].label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Primeira tela">
        <select value={starter} onChange={(e) => setStarter(e.target.value)}>
          {STARTERS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <p className="muted small">Depois: mais telas no “+ Tela”, componentes na barra de cima e um requisito em cada componente.</p>
    </FormDialog>
  );
}
