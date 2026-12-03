// Ajustes divididos em seções, cada uma no seu endereço (/ajustes/<seção>).
import { ArrowsLeftRight, Bug, Database, GearSix, Keyboard, Layout, Palette, Sparkle, SquaresFour, UserCircle } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, useParams } from 'react-router-dom';
import { isDesktop, isMobileApp, session } from '../api/client';
import { localDataDir } from '../lib/desktop';
import { localOnly } from '../lib/edition';
import { Header, SectionTitle } from '../ui/common';
import { AppearanceSettings, SpacesSettings } from './Appearance';
import { AISettings } from './Claude';
import { Diagnostics } from './Diagnostics';
import { Backup, download, SHORTCUTS } from './Misc';
import { TemplateList } from './PageExtras';

interface Section {
  id: string;
  label: string;
  icon: ReactNode;
  render: () => ReactNode;
}

function LocalDir() {
  const [dir, setDir] = useState('');
  useEffect(() => {
    void localDataDir().then(setDir, () => setDir(''));
  }, []);
  return dir ? <code className="path">{dir}</code> : null;
}

export function Settings({ onDisconnect }: { onDisconnect: () => void }) {
  const { secao } = useParams();
  const sections: Section[] = [
    { id: 'aparencia', label: 'Aparência', icon: <Palette />, render: () => <AppearanceSettings /> },
    { id: 'espacos', label: 'Espaços', icon: <SquaresFour />, render: () => <SpacesSettings /> },
    { id: 'ia', label: 'Inteligência artificial', icon: <Sparkle />, render: () => <AISettings /> },
    { id: 'backup', label: 'Backup', icon: <Database />, render: () => <Backup /> },
    {
      id: 'dados',
      label: 'Importar e exportar',
      icon: <ArrowsLeftRight />,
      render: () => (
        <section>
          <SectionTitle icon={<ArrowsLeftRight />}>Importar e exportar</SectionTitle>
          <p className="muted">A exportação gera um zip em Markdown. Subpáginas viram pastas; o layout livre vira uma coluna em ordem de leitura. Cartões, tarefas, agenda, sessões e histórico só vão no backup.</p>
          <div className="actions">
            <Link className="btn" to="/importar">
              Importar do Obsidian
            </Link>
            <button className="btn" onClick={() => void download('/export/markdown', 'caderno-markdown.zip')}>
              Exportar Markdown
            </button>
          </div>
        </section>
      ),
    },
    {
      id: 'modelos',
      label: 'Modelos de página',
      icon: <Layout />,
      render: () => (
        <section>
          <SectionTitle icon={<Layout />}>Modelos de página</SectionTitle>
          <TemplateList />
        </section>
      ),
    },
    {
      id: 'atalhos',
      label: 'Atalhos',
      icon: <Keyboard />,
      render: () => (
        <section>
          <SectionTitle icon={<Keyboard />}>Atalhos</SectionTitle>
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="row line">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </section>
      ),
    },
    { id: 'diagnostico', label: 'Diagnóstico', icon: <Bug />, render: () => <Diagnostics /> },
    {
      id: 'conta',
      label: localOnly ? 'Dados' : 'Conta',
      icon: <UserCircle />,
      render: () => (
        <section>
          <SectionTitle icon={<UserCircle />}>{localOnly ? 'Dados' : 'Conta'}</SectionTitle>
          {session.local ? (
            <>
              <p className="muted">Usando neste computador, sem conta. Os dados ficam em:</p>
              <LocalDir />
              <p className="muted small">Faça backup copiando essa pasta, ou em Ajustes → Backup → Baixar uma cópia.</p>
            </>
          ) : (
            isDesktop && <p className="muted">Servidor: {session.server}</p>
          )}
          {!localOnly && (
            <button className="btn" onClick={onDisconnect}>
              {session.local ? 'Trocar para um servidor' : isDesktop && !isMobileApp ? 'Desconectar do servidor' : 'Sair'}
            </button>
          )}
        </section>
      ),
    },
  ];
  const current = sections.find((s) => s.id === secao);
  if (!current) return <Navigate to="/ajustes/aparencia" replace />;
  return (
    <>
      <Header title="Ajustes" icon={<GearSix weight="duotone" />} />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Seções de ajustes">
          {sections.map((s) => (
            <NavLink key={s.id} to={`/ajustes/${s.id}`}>
              {s.icon}
              {s.label}
            </NavLink>
          ))}
        </nav>
        <div className="scroll">
          {/* a chave remonta a seção e repete a animação de entrada */}
          <div className="settings" key={current.id}>
            {current.render()}
          </div>
        </div>
      </div>
    </>
  );
}
