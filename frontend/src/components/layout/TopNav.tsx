import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Folder,
  BookOpen,
  GitCompareArrows,
  LayoutDashboard,
  Layers3,
  Map,
  Menu,
  Plus,
  X,
  Info,
  ScanLine,
  Box,
  ChartNoAxesCombined,
  Bell,
  MapPinned,
  FileDown,
  HousePlus,
  Moon,
  Sun,
  Monitor,
  PanelLeft,
  Check,
  ChevronRight,
} from 'lucide-react';
import { IconButton, useDismiss, pathFor, useWorkspace } from '../common/ui';
import { nepal } from '../../data/model';
export const newPath = '/simulations/new/study-area';

const modes = { light: Sun, dark: Moon, system: Monitor };
type Theme = keyof typeof modes;
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Session-only UI when storage is blocked. */
  }
}
function Appearance() {
  const [mode, set] = useState<Theme>(
    () => (document.documentElement.dataset.preference as Theme) || 'system'
  );
  const [open, toggle] = useState(false);
  const ref = useDismiss(() => toggle(false));
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      document.documentElement.dataset.theme =
        mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
      document.documentElement.dataset.preference = mode;
    }
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [mode]);
  const Icon = modes[mode];
  return (
    <div className="relative appearance" ref={ref}>
      <button
        className="icon"
        aria-expanded={open}
        title="Appearance"
        aria-label="Appearance"
        onClick={() => toggle(!open)}
      >
        <Icon />
      </button>
      {open && (
        <div className="pop" role="group" aria-label="Colour theme">
          {(Object.keys(modes) as Theme[]).map((k) => {
            const Symbol = modes[k];
            return (
              <button
                key={k}
                aria-pressed={k === mode}
                onClick={() => {
                  set(k);
                  remember('fl.theme', k);
                  toggle(false);
                }}
              >
                <Symbol />
                {k[0].toUpperCase() + k.slice(1)}
                {k === mode && <Check />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
export function TopNav() {
  const { runs, connected } = useWorkspace();
  const loc = useLocation();
  const [menu, setMenu] = useState(false);
  const [slim, setSlim] = useState(() => {
    try {
      return localStorage.getItem('fl.sidebar') === 'compact';
    } catch {
      return false;
    }
  });
  const ref = useDismiss(() => setMenu(false));
  const selected =
    loc.pathname.match(/^\/(?:simulations|validation)\/(?!new)([^/]+)/)?.[1] ||
    new URLSearchParams(loc.search).get('run');
  const [last, rememberRun] = useState(nepal.example);
  const id = selected || last;
  const record = runs.find((r) => r.id === id);
  useEffect(() => {
    setMenu(false);
    if (selected) rememberRun(selected);
  }, [loc, selected]);
  const links = [
    ['Overview', LayoutDashboard, '/?run=' + id],
    ['Study areas', MapPinned, '/study-areas'],
    ['Simulations', Layers3, '/simulations'],
    ['Map explorer', Map, pathFor(id, 'map')],
    ['3D digital twin', Box, pathFor(id, 'twin')],
    ['Results', ChartNoAxesCombined, pathFor(id, 'results')],
    ['Impact assessment', HousePlus, pathFor(id, 'impact')],
    ['Warnings', Bell, pathFor(id, 'warnings')],
    ['Validation', ScanLine, '/validation/' + id],
    ['Compare', GitCompareArrows, '/comparison?runA=' + id],
    ['Data & exports', FileDown, pathFor(id, 'data')],
    ['Case studies', BookOpen, '/case-studies/bhotekoshi-trishuli'],
    ['Methods & data', Info, '/about'],
    ['Projects', Folder, '/projects'],
  ] as const;
  const current = links.find(
    ([, , to]) =>
      loc.pathname === to.split('?')[0] ||
      (to.startsWith('/comparison') && loc.pathname.startsWith('/comparison/'))
  );
  return (
    <header ref={ref} className={slim ? 'slim' : ''}>
      <div className="nav-wrap wrap">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" />
          FloodLens
        </Link>
        <IconButton
          label={slim ? 'Expand sidebar' : 'Collapse sidebar'}
          className="fold"
          onClick={() => {
            remember('fl.sidebar', slim ? 'full' : 'compact');
            setSlim(!slim);
          }}
        >
          <PanelLeft />
        </IconButton>
        <div className="crumb row">
          <span>
            {current?.[0] ||
              (loc.pathname.startsWith('/simulations/new/') ? 'New simulation' : 'Simulation')}
          </span>
          {record && (selected || loc.pathname === '/') && (
            <>
              <ChevronRight />
              {record.basin.name}
            </>
          )}
        </div>
        <div className="nav-actions row">
          <Appearance />
          <Link to={newPath} className="btn primary" aria-label="New simulation">
            <Plus />
            <span>New simulation</span>
          </Link>
          <IconButton label="Menu" className="hamburger" onClick={() => setMenu(!menu)}>
            {menu ? <X /> : <Menu />}
          </IconButton>
        </div>
      </div>
      <nav aria-label="Main" className={menu ? 'open' : ''}>
        {links.map((item, i) => {
          const [label, Icon, to] = item;
          if (to === '/projects' && !connected) return null;
          return (
            <Link
              key={label}
              title={label}
              aria-label={label}
              to={to}
              aria-current={current === item ? 'page' : undefined}
              onClick={() => setMenu(false)}
              className={[3, 11].includes(i) ? 'group-start' : ''}
            >
              <Icon />
              <span>{label}</span>
            </Link>
          );
        })}
        <small title={connected ? 'API connected' : 'Browser workspace'}>
          <i className={connected ? 'up' : ''} />
          <span>{connected ? 'API connected' : 'Browser workspace'}</span>
        </small>
      </nav>
    </header>
  );
}
