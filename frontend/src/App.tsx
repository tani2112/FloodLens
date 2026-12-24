import { Projects } from './pages/Projects';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { RunPage } from './pages/RunPage';
import { SimulationsPage, StudyAreasPage, Resources, ComparisonPage } from './pages/Library';
import { Wizard } from './pages/Wizard';
export function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="simulations" element={<SimulationsPage />} />
          <Route path="simulations/new/:step" element={<Wizard />} />
          <Route path="simulations/:id/:section?" element={<RunPage />} />
          <Route path="validation/:id" element={<RunPage validation />} />
          <Route path="study-areas" element={<StudyAreasPage />} />
          <Route path="comparison/:idA?/:idB?" element={<ComparisonPage />} />
          <Route path="case-studies/bhotekoshi-trishuli" element={<Resources cases />} />
          <Route path="projects" element={<Projects />} />
          <Route path="about" element={<Resources />} />
          <Route
            path="*"
            element={
              <div className="empty">
                <h1>Page not found</h1>
                <Link to="/">Return to dashboard</Link>
              </div>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
