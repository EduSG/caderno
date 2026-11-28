import { useSyncExternalStore } from 'react';

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

let items: Toast[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const dismiss = (id: number) => {
  items = items.filter((t) => t.id !== id);
  emit();
};

export function toast(text: string, action?: Toast['action']) {
  const id = ++seq;
  items = [...items.slice(-2), { id, text, action }];
  emit();
  setTimeout(() => dismiss(id), action ? 8000 : 4000);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => items,
  );
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
