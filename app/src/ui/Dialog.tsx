import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

export function Dialog({ title, onClose, children, className = '' }: { title?: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </dialog>
  );
}

/** Formulário em diálogo, com erro do servidor e proteção contra envio duplo. */
export function FormDialog(props: { title: string; submit: string; onClose: () => void; onSubmit: () => Promise<unknown>; children: ReactNode; danger?: ReactNode; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await props.onSubmit();
      props.onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog title={props.title} onClose={props.onClose} className={props.className}>
      <form
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.requestSubmit();
        }}
      >
        {props.children}
        {error && <p className="error">{error}</p>}
        <footer>
          {props.danger}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={props.onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            {props.submit}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Botão destrutivo que pede um segundo clique (window.confirm não funciona no desktop). */
export function ConfirmButton({ onConfirm, children, className = 'btn ghost', title }: { onConfirm: () => void; children: ReactNode; className?: string; title?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" title={title} className={`${className} ${armed ? 'armed' : ''}`} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? 'Confirmar?' : children}
    </button>
  );
}
