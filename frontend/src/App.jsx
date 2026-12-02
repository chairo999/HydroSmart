import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import DesktopDashboard from './pages/DesktopDashboard';
import SplashScreen from './components/SplashScreen';
import LoginScreen from './components/auth/LoginScreen';
import './index.css';

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [fadeOut, setFadeOut] = useState(false);
  const [authToken, setAuthToken] = useState(() => {
    try {
      return localStorage.getItem('hydrosmart_auth_token') || '';
    } catch (e) {
      return '';
    }
  });
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);

  useEffect(() => {
    const fadeTimeout = setTimeout(() => {
      setFadeOut(true);
    }, 2000); // Start fade-out animation at 2.0s

    const removeTimeout = setTimeout(() => {
      setShowSplash(false);
    }, 2500); // Completely unmount splash screen at 2.5s

    return () => {
      clearTimeout(fadeTimeout);
      clearTimeout(removeTimeout);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const verifyToken = async () => {
      if (!authToken) {
        if (mounted) {
          setIsAuthenticated(false);
          setIsCheckingAuth(false);
        }
        return;
      }
      try {
        const res = await fetch('/api/auth/verify', {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (mounted) {
          if (res.ok) {
            setIsAuthenticated(true);
          } else {
            setIsAuthenticated(false);
            setAuthToken('');
            try { localStorage.removeItem('hydrosmart_auth_token'); } catch (e) {}
          }
        }
      } catch (e) {
        if (mounted) {
          // If offline/backend restarting momentarily, keep local token check until verified
          setIsAuthenticated(false);
        }
      } finally {
        if (mounted) setIsCheckingAuth(false);
      }
    };
    verifyToken();
    return () => { mounted = false; };
  }, [authToken]);

  const handleLoginSuccess = (token) => {
    try { localStorage.setItem('hydrosmart_auth_token', token); } catch (e) {}
    setAuthToken(token);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    try { localStorage.removeItem('hydrosmart_auth_token'); } catch (e) {}
    setAuthToken('');
    setIsAuthenticated(false);
  };

  return (
    <>
      {showSplash && <SplashScreen fadeOut={fadeOut} />}
      {isCheckingAuth ? null : !isAuthenticated ? (
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          darkMode={(() => {
            try { return localStorage.getItem('hydrosmart_theme') === 'dark'; } catch (e) { return false; }
          })()}
        />
      ) : (
        <Router>
          <Routes>
            <Route path="/" element={<DesktopDashboard onLogout={handleLogout} />} />
          </Routes>
        </Router>
      )}
    </>
  );
}


