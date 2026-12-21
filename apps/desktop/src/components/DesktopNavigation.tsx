import {
  BarChart3,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Compass,
  FolderGit2,
  Gamepad2,
  HardDrive,
  Plug,
  Rocket,
  Settings,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useNavIndicator } from '../components/usePageMotion';

const primary = [
  ['/', 'Início'],
  ['/library', 'Biblioteca'],
  ['/achievements', 'Conquistas'],
  ['/replay', 'Replay'],
] as const;

const groups = [
  {
    name: 'Biblioteca',
    items: [
      ['/installed', 'Instalados', CheckCircle2],
      ['/wishlist', 'Lista de desejos', Bookmark],
      ['/statistics', 'Estatísticas', BarChart3],
      ['/storage', 'Armazenamento', HardDrive],
    ],
  },
  {
    name: 'Coleções especiais',
    items: [
      ['/classics', 'Clássicos', Gamepad2],
      ['/recomps', 'Recomps', Rocket],
      ['/hydra', 'Hydra', FolderGit2],
      ['/gamewave', 'GameWave', Compass],
    ],
  },
  {
    name: 'Sistema',
    items: [
      ['/integrations', 'Integrações', Plug],
      ['/settings', 'Configurações', Settings],
    ],
  },
] as const;

export function DesktopNavigation() {
  const { pathname } = useLocation();
  const navRef = useNavIndicator(pathname);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = groups.some((group) => group.items.some(([to]) => to === pathname));

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !container.current?.contains(event.target))
        setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <nav ref={navRef} aria-label="Navegação principal" className="desktop-nav">
      {primary.map(([to, label]) => (
        <NavLink className="desktop-tab" key={to} to={to} end={to !== '/library'}>
          {label}
        </NavLink>
      ))}
      <div ref={container}>
        <button
          type="button"
          className="desktop-tab"
          data-current={current}
          ref={trigger}
          aria-expanded={open}
          aria-controls={open ? 'desktop-more' : undefined}
          onClick={() => setOpen(!open)}
        >
          Mais <ChevronDown size={15} aria-hidden />
        </button>
        {open && (
          <div id="desktop-more">
            {groups.map(({ name, items }) => (
              <section key={name}>
                <h2>{name}</h2>
                {items.map(([to, label, Icon]) => (
                  <NavLink key={to} to={to} onClick={close}>
                    <Icon size={17} aria-hidden />
                    {label}
                  </NavLink>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}
