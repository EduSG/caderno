import { Link } from 'react-router-dom';

export function StudyTabs({ cards = false }: { cards?: boolean }) {
  return (
    <nav className="study-tabs" aria-label="Revisão e cartões">
      <Link to="/revisar" aria-current={cards ? undefined : 'page'} className="btn ghost">Revisão</Link>
      <Link to="/revisar/cartoes" aria-current={cards ? 'page' : undefined} className="btn ghost">Cartões</Link>
    </nav>
  );
}
