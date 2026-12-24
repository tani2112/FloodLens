import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { msg, useWorkspace } from '../components/common/ui';
import { request } from '../services/api/client';
type User = { name: string; username: string; role: string; recovery?: string };
type Project = { id: string; name: string; owned: boolean; reviewer: string | null };
type List<T> = { items: T[]; pages: number; total: number };
type Comment = { text: string; author: string; created: number };
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
function ProjectRow({ p, user, refresh }: { p: Project; user: User; refresh: () => void }) {
  const [feedback, set] = useState<List<Comment>>(),
    [page, go] = useState(1),
    [error, fail] = useState(''),
    [open, toggle] = useState(false);
  const url = '/account/projects/' + p.id;
  useEffect(() => {
    if (!open) return;
    let active = true;
    request<List<Comment>>(url + '/feedback?page=' + page)
      .then((c) => {
        if (active) set(c);
      })
      .catch((e) => fail(msg(e)));
    return () => {
      active = false;
    };
  }, [open, url, page, p]);
  return (
    <div className="panel pad stack">
      <div className="between">
        <h2>{p.name}</h2>
        <small>
          {p.owned ? 'Owner' : 'Review access'}
          {p.reviewer ? ' · Reviewer ' + p.reviewer : ''}
        </small>
      </div>
      <div className="toolbar">
        {p.owned && (
          <Link className="btn" to={'/simulations/new/study-area?project=' + p.id}>
            New project run
          </Link>
        )}
        <Link className="btn" to={'/simulations?project=' + p.id}>
          View simulations
        </Link>
        <button className="link" aria-expanded={open} onClick={() => toggle(!open)}>
          Review & feedback
        </button>
      </div>
      {open && (
        <>
          {p.owned && (
            <form
              className="toolbar"
              onSubmit={async (e) => {
                const body = values(e);
                try {
                  await request(url + '/reviewer', body);
                  fail('');
                  refresh();
                } catch (err) {
                  fail(msg(err));
                }
              }}
            >
              <input
                name="username"
                placeholder="Faculty username"
                aria-label="Faculty username"
                defaultValue={p.reviewer ?? ''}
              />
              <button className="btn">Save reviewer</button>
              <small>Leave blank to revoke access.</small>
            </form>
          )}
          {user.role === 'faculty' && p.reviewer === user.username && (
            <form
              className="toolbar"
              onSubmit={async (e) => {
                const form = e.currentTarget,
                  body = values(e);
                try {
                  await request(url + '/feedback', body);
                  form.reset();
                  go(1);
                  refresh();
                } catch (err) {
                  fail(msg(err));
                }
              }}
            >
              <input
                name="text"
                aria-label="Feedback"
                placeholder="Write feedback"
                required
                maxLength={4000}
              />
              <button className="btn">Save feedback</button>
            </form>
          )}
          {feedback?.items.map((c) => (
            <p key={c.created}>
              <strong>{c.author}</strong> · {c.text}
            </p>
          ))}
          {feedback && !feedback.total && <small>No feedback yet.</small>}
          {feedback && feedback.pages > 1 && <Pages page={page} pages={feedback.pages} go={go} />}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function Pages({ page, pages, go }: { page: number; pages: number; go: (i: number) => void }) {
  return (
    <div className="between">
      <button disabled={page <= 1} className="btn" onClick={() => go(page - 1)}>
        Previous
      </button>
      {page} / {pages}
      <button className="btn" disabled={page >= pages} onClick={() => go(page + 1)}>
        Next
      </button>
    </div>
  );
}
export function Projects() {
  const { refresh, connected } = useWorkspace();
  const [user, set] = useState<User | null>(),
    [mode, change] = useState('login'),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [version, bump] = useState(0),
    [page, go] = useState(1),
    [projects, list] = useState<List<Project>>();
  useEffect(() => {
    if (!connected) return;
    let active = true;
    request<User | null>('/account/profile')
      .then((u) => {
        if (active) set(u);
      })
      .catch((e) => fail(msg(e)));
    return () => {
      active = false;
    };
  }, [connected]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    request<List<Project>>('/account/projects?page=' + page)
      .then((v) => {
        if (active) list(v);
      })
      .catch((e) => fail(msg(e)));
    return () => {
      active = false;
    };
  }, [user, version, page]);
  async function submit(e: FormEvent<HTMLFormElement>, path: string) {
    const form = e.currentTarget,
      body = values(e);
    fail('');
    wait(true);
    try {
      const result = await request<User>('/account/' + path, body);
      if (path === 'logout') {
        sessionStorage.removeItem('floodlens:draft');
        window.location.replace('/');
        return;
      }
      if (path === 'projects') {
        go(1);
        bump((n) => n + 1);
        form.reset();
      } else {
        set(result);
        refresh();
      }
    } catch (err) {
      fail(msg(err));
    } finally {
      wait(false);
    }
  }
  const action =
    mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create student account' : 'Reset password';
  if (!connected)
    return (
      <p className="notice">
        Projects require a connected FloodLens server. Browser runs are available under Simulations.
      </p>
    );
  return (
    <div className="narrow stack projects">
      <div className="between">
        <h1>Projects</h1>
        {user && (
          <form onSubmit={(e) => submit(e, 'logout')}>
            <button disabled={busy} className="btn">
              Sign out
            </button>
          </form>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {user === undefined && !error && <p>Checking workspace…</p>}
      {user === null && (
        <form className="panel pad stack" onSubmit={(e) => submit(e, mode)}>
          <h2>{action}</h2>
          <p>Use a private server workspace to save runs and share projects with a faculty reviewer.</p>
          <label>
            Username
            <input name="username" required pattern="[a-zA-Z0-9_.\-]{3,40}" autoComplete="username" />
          </label>
          {mode === 'reset' && (
            <label>
              Recovery key
              <input type="password" required name="recovery" />
            </label>
          )}
          <label>
            {mode === 'reset' ? 'New password' : 'Password'}
            <input
              type="password"
              required
              minLength={12}
              maxLength={128}
              name="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>
          <small>
            Use at least 12 characters. Usernames accept 3–40 letters, numbers, periods, underscores or
            hyphens.
          </small>
          <button className="btn primary" disabled={busy}>
            {action}
          </button>
          <div className="between">
            {Object.entries({ login: 'Sign in', register: 'Register', reset: 'Forgot password?' })
              .filter(([k]) => k !== mode)
              .map(([k, label]) => (
                <button
                  className="link"
                  key={k}
                  type="button"
                  onClick={() => {
                    change(k);
                    fail('');
                  }}
                >
                  {label}
                </button>
              ))}
          </div>
        </form>
      )}
      {user && (
        <>
          {user.recovery && (
            <section className="panel pad stack">
              <h2>Save your one-time recovery key</h2>
              <code>{user.recovery}</code>
              <p>Keep this private. You need it to reset your password.</p>
              <button className="btn" onClick={() => set({ ...user, recovery: undefined })}>
                I saved my key
              </button>
            </section>
          )}
          <form className="panel pad toolbar" onSubmit={(e) => submit(e, 'profile')}>
            <small>
              {user.username} · {user.role}
            </small>
            <input
              name="name"
              defaultValue={user.name}
              maxLength={100}
              required
              aria-label="Display name"
            />
            <button className="btn" disabled={busy}>
              Save profile
            </button>
          </form>
          <form className="toolbar" onSubmit={(e) => submit(e, 'projects')}>
            <input
              name="name"
              placeholder="New project name"
              aria-label="New project name"
              maxLength={100}
              required
            />
            <button className="btn primary" disabled={busy}>
              Create project
            </button>
          </form>
          {projects?.items.map((p) => (
            <ProjectRow p={p} key={p.id} user={user} refresh={() => bump((x) => x + 1)} />
          ))}
          {projects && projects.pages > 1 && <Pages page={page} pages={projects.pages} go={go} />}
        </>
      )}
    </div>
  );
}
