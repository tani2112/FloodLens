import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  ChevronDown,
  GitCompareArrows,
  LayoutDashboard,
  Layers3,
  Map,
  Menu,
  Plus,
  X,
  Info,
  ScanLine,
  CircleHelp,
} from 'lucide-react';
import { IconButton, useDismiss } from '../common/ui';
import { nepal } from '../../data/model';
export const newPath = '/simulations/new/study-area';
export function TopNav() {
  const [menu, setMenu] = useState(false),
    [more, setMore] = useState(false);
  const ref = useDismiss(() => {
    setMenu(false);
    setMore(false);
  });
  const loc = useLocation();
  const id =
    loc.pathname.match(/^\/simulations\/(?!new)([^/]+)/)?.[1] ||
    new URLSearchParams(loc.search).get('run') ||
    nepal.example;
  useEffect(() => {
    setMenu(false);
    setMore(false);
  }, [loc]);
  return (
    <header>
      <div className="wrap nav-wrap" ref={ref}>
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" />
          FloodLens
        </Link>
        <nav aria-label="Main" className={menu ? 'open' : ''}>
          <NavLink to="/" end>
            <LayoutDashboard />
            Dashboard
          </NavLink>
          <NavLink to="/simulations">
            <Layers3 />
            Simulations
          </NavLink>
          <NavLink to="/study-areas">
            <Map />
            Study areas
          </NavLink>
          <NavLink to="/comparison">
            <GitCompareArrows />
            Compare
          </NavLink>
          <div className="relative more">
            <button aria-expanded={more} onClick={() => setMore(!more)}>
              Resources <ChevronDown size={15} />
            </button>
            {(menu || more) && (
              <div className="pop">
                <Link to="/case-studies/bhotekoshi-trishuli">
                  <BookOpen />
                  Case studies
                </Link>
                <Link to={'/validation/' + id}>
                  <ScanLine />
                  Validation
                </Link>
                <Link to="/about">
                  <Info />
                  About FloodLens
                </Link>
              </div>
            )}
          </div>
        </nav>
        <div className="nav-actions row">
          <Link to="/about" className="icon help" title="Help and methods" aria-label="Help and methods">
            <CircleHelp />
          </Link>
          <Link to={newPath} className="btn primary">
            <Plus />
            New simulation
          </Link>
          <IconButton label="Menu" className="hamburger" onClick={() => setMenu(!menu)}>
            {menu ? <X /> : <Menu />}
          </IconButton>
        </div>
      </div>
    </header>
  );
}
