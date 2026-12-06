// Ícones (emoji) de páginas e áreas.
import { Smiley } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { firstEmoji } from '../lib/emoji';

const GROUPS: [string, string][] = [
  ['Estudo', '📄 📝 📒 📕 📗 📘 📙 📚 📖 🔖 🎓 🧠 💡 🔬 🧪 🧮 📐 📏 🔍 ✏️'],
  ['Tecnologia', '💻 🖥️ ⌨️ 📱 🌐 🔌 💾 🗄️ 🛠️ ⚙️ 🔧 🧩 🐛 🔒 🔑 ☁️ 🐳 🐧 🐹 🐍'],
  ['Programação', '🦀 ☕ 💎 🐘 🦫 🧬 🕸️ 📡 📨 🧵 🔀 🔁 🗃️ 🧱 🏗️ 🧰 🧪 🔐 🛡️ 🤖'],
  ['Trabalho', '🏢 🏦 🧾 💳 📋 📝 🗓️ 👥 🤝 📣 💬 📞 🧑‍💻 🎤 🏛️ ⚖️ 🔎 🗺️ 🧭 🏆'],
  ['Organização', '📁 📂 🗂️ 📌 📎 📅 ⏰ ✅ ❗ ❓ ⭐ 🔥 🎯 🚀 🏁 🚧 📊 📈 💼 🏠'],
  ['Outros', '🌱 🌳 🌍 ☀️ 🌙 ⚡ 💧 🎨 🎵 🎮 ⚽ 🏋️ 🍎 ☕ ❤️ 💰 ✈️ 🗣️ 🇧🇷 🇺🇸'],
];

export function IconGrid({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const [typed, setTyped] = useState('');
  return (
    <div className="icon-grid">
      {GROUPS.map(([name, icons]) => (
        <div key={name} role="group" aria-label={name}>
          <h5>{name}</h5>
          {icons.split(' ').map((icon) => (
            <button type="button" key={icon} className={value === icon ? 'on' : ''} onClick={() => onChange(icon)}>
              {icon}
            </button>
          ))}
        </div>
      ))}
      <footer>
        <input
          value={typed}
          aria-label="Outro emoji"
          placeholder="Outro: cole ou digite um emoji"
          onChange={(e) => {
            setTyped(e.target.value);
            const icon = firstEmoji(e.target.value);
            if (icon) onChange(icon);
          }}
          // dentro de um formulário, Enter não deve enviar
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
        {value && (
          <button type="button" className="btn ghost small" onClick={() => onChange('')}>
            Remover ícone
          </button>
        )}
      </footer>
    </div>
  );
}

/** Botão ao lado do título: mostra o ícone e abre a escolha. */
export function IconButton({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !root.current!.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div ref={root} className="icon-picker">
      <button
        type="button"
        className={value ? 'page-icon' : 'page-icon empty-icon-button'}
        title={value ? 'Trocar ícone' : 'Adicionar ícone'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {value || <Smiley />}
      </button>
      {open && (
        <div className="icon-popover">
          <IconGrid
            value={value}
            onChange={(icon) => {
              onChange(icon);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
