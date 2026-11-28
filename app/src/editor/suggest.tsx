// Menu flutuante usado pelo "/" (comandos) e pelo "[[" (links).
import { Extension } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { ReactRenderer } from '@tiptap/react';
import Suggestion, { type SuggestionOptions, type SuggestionProps } from '@tiptap/suggestion';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  keywords?: string;
  run: (props: Pick<SuggestionProps, 'editor' | 'range'>) => void;
}

type MenuHandle = { onKey: (e: KeyboardEvent) => boolean };

const Menu = forwardRef<MenuHandle, SuggestionProps<MenuItem, MenuItem>>(function Menu(props, ref) {
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setActive(0), [props.items]);

  useLayoutEffect(() => {
    const el = box.current;
    const rect = props.clientRect?.();
    if (!el || !rect) return;
    const below = rect.bottom + 6;
    const top = below + el.offsetHeight > innerHeight ? rect.top - el.offsetHeight - 6 : below;
    el.style.top = `${Math.max(8, top)}px`;
    el.style.left = `${Math.min(rect.left, innerWidth - el.offsetWidth - 8)}px`;
  });
  useEffect(() => {
    // chaves obrigatórias: no Chrome novo scrollIntoView devolve uma Promise
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  useImperativeHandle(ref, () => ({
    onKey(e) {
      const n = props.items.length;
      if (!n) return false;
      if (e.key === 'ArrowDown') setActive((a) => (a + 1) % n);
      else if (e.key === 'ArrowUp') setActive((a) => (a + n - 1) % n);
      else if (e.key === 'Enter' || e.key === 'Tab') props.command(props.items[active]!);
      else return false;
      return true;
    },
  }));

  return (
    <div ref={box} className="menu" role="listbox" hidden={!props.items.length && /\s/.test(props.query)}>
      {props.items.length === 0 && <div className="menu-empty">Nada encontrado</div>}
      {props.items.map((item, i) => (
        <button
          key={`${item.label}-${i}`}
          role="option"
          aria-selected={i === active}
          onMouseEnter={() => setActive(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            props.command(item);
          }}
        >
          <span>{item.label}</span>
          {item.hint && <small>{item.hint}</small>}
        </button>
      ))}
    </div>
  );
});

export function suggestionMenu(name: string, options: Pick<SuggestionOptions<MenuItem, MenuItem>, 'char' | 'items' | 'allowSpaces' | 'allowedPrefixes'>) {
  return Extension.create({
    name,
    addProseMirrorPlugins() {
      return [
        Suggestion<MenuItem, MenuItem>({
          editor: this.editor,
          pluginKey: new PluginKey(name),
          ...options,
          allow: ({ editor }) => !editor.isActive('codeBlock') && !editor.isActive('code'),
          command: ({ editor, range, props }) => props.run({ editor, range }),
          render: () => {
            let view: ReactRenderer<MenuHandle, SuggestionProps<MenuItem, MenuItem>> | null = null;
            const close = () => {
              view?.element.remove();
              view?.destroy();
              view = null;
            };
            return {
              onStart: (props) => {
                view = new ReactRenderer(Menu, { props, editor: props.editor });
                document.body.appendChild(view.element);
              },
              onUpdate: (props) => view?.updateProps(props),
              onKeyDown: ({ event }) => {
                if (event.key === 'Escape') {
                  close();
                  return true;
                }
                return view?.ref?.onKey(event) ?? false;
              },
              onExit: close,
            };
          },
        }),
      ];
    },
  });
}
