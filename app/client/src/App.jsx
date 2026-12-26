import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Home from './pages/Home.jsx';
import Hotspots from './pages/Hotspots.jsx';
import Market from './pages/Market.jsx';
import ListingDetail from './pages/ListingDetail.jsx';
import { Login, Register } from './pages/AuthPages.jsx';
import Dashboard from './pages/Dashboard.jsx';

function Nav() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <header className="nav">
      <div className="container nav-inner">
        <Link to="/" className="brand">🌾 Krishi <span>Kraft</span></Link>
        <nav aria-label="Main">
          <NavLink to="/hotspots">Hotspots</NavLink>
          <NavLink to="/market">Marketplace</NavLink>
          {user ? (
            <>
              <NavLink to="/dashboard">Dashboard</NavLink>
              <button className="link-btn" onClick={async () => { await logout(); navigate('/'); }}>
                Log out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login">Log in</NavLink>
              <Link to="/register" className="btn btn-amber btn-sm">Sign up</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="muted">Loading…</p>;
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <>
      <Nav />
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/hotspots" element={<Hotspots />} />
          <Route path="/market" element={<Market />} />
          <Route path="/market/:id" element={<ListingDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
          <Route path="*" element={<p className="muted">Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>
      </main>
      <footer className="footer container">
        <span>Krishi Kraft: see where stubble burns, and sell it instead of burning it. Fire data: NASA FIRMS. Map: OpenStreetMap contributors.</span>
      </footer>
    </>
  );
}
