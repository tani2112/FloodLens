import { Outlet, Link, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { samples, type RecordInfo } from '../../data/model';
import { online, registry } from '../../services/api/client';
import { Workspace, msg } from '../common/ui';
import { TopNav } from './TopNav';

export function AppShell() {
  const location = useLocation();
  const [runs, setRuns] = useState<RecordInfo[]>(samples);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [revision, bump] = useState(0);
  useEffect(() => {
    let active = true;
    online()
      .then(async (ok) => {
        if (!active) return;
        setConnected(ok);
        const list = await registry(ok);
        if (active) {
          setRuns(list);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(msg(e));
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <Workspace.Provider value={{ runs, connected, refresh: () => bump((x) => x + 1), error }}>
      <TopNav />
      <main className="wrap">
        <Outlet />
      </main>
      <footer className="wrap between">
        <span>FloodLens · Scenario screening only. Follow local authorities for emergency guidance.</span>
        <Link to="/about">Methods & data</Link>
      </footer>
    </Workspace.Provider>
  );
}
