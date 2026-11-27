import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { getSubdomain } from '../utils/subdomain';
import { authService } from '../services';
import { useTheme } from '../context/ThemeContext';

/**
 * Detects if the app is running on the old agentwhistle.com domain.
 */
function isAgentWhistleDomain(): boolean {
  return window.location.hostname.endsWith('.agentwhistle.com');
}

export function AuthLayout() {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const [tenantName, setTenantName] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  const isMigration = isAgentWhistleDomain();

  useEffect(() => {
    // Skip tenant info fetch on agentwhistle (migration page doesn't need it)
    if (isMigration) return;

    const subdomain = getSubdomain();
    if (subdomain) {
      authService.getTenantInfo(subdomain)
        .then((data) => {
          if (data) {
            if (data.name) {
              setTenantName(data.name);
            }
            if (data.logoUrl) {
              setLogoUrl(data.logoUrl);
            }
          }
        })
        .catch((err) => {
          console.error('Failed to fetch tenant info:', err);
        });
    }
  }, [isMigration]);

  // Simplified layout for agentwhistle migration notice
  if (isMigration) {
    return (
      <div className="auth-layout">
        <div className="auth-layout__top-bar">
          <button
            type="button"
            className="auth-layout__theme-btn"
            onClick={toggleTheme}
            aria-label={t('common.toggleTheme', { defaultValue: 'Toggle theme' })}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <LanguageSwitcher />
        </div>

        <div className="auth-layout__background">
          <div className="auth-layout__gradient-orb auth-layout__gradient-orb--1" />
          <div className="auth-layout__gradient-orb auth-layout__gradient-orb--2" />
          <div className="auth-layout__gradient-orb auth-layout__gradient-orb--3" />
        </div>

        <div className="auth-layout__container" style={{ maxWidth: '860px' }}>
          <Outlet />
        </div>
      </div>
    );
  }

  return (
    <div className="auth-layout">
      <div className="auth-layout__top-bar">
        <button
          type="button"
          className="auth-layout__theme-btn"
          onClick={toggleTheme}
          aria-label={t('common.toggleTheme', { defaultValue: 'Toggle theme' })}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <LanguageSwitcher />
      </div>

      <div className="auth-layout__background">
        <div className="auth-layout__gradient-orb auth-layout__gradient-orb--1" />
        <div className="auth-layout__gradient-orb auth-layout__gradient-orb--2" />
        <div className="auth-layout__gradient-orb auth-layout__gradient-orb--3" />
      </div>

      <div className="auth-layout__container">
        <div className="auth-layout__brand">
          <div className="auth-layout__logo">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Logo"
                style={{
                  width: '44px',
                  height: '44px',
                  objectFit: 'contain',
                  borderRadius: '10px',
                }}
              />
            ) : (
              <svg width="42" height="42" viewBox="0 0 48 48" fill="none">
                <path d="M24 4C18 4 14 8 12 14C10 20 10 28 14 34C17 38 20 42 24 44C28 42 31 38 34 34C38 28 38 20 36 14C34 8 30 4 24 4Z" fill="url(#tooth-gradient)" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5"/>
                <defs>
                  <linearGradient id="tooth-gradient" x1="12" y1="4" x2="36" y2="44">
                    <stop stopColor="#0284C7"/>
                    <stop offset="1" stopColor="#2563EB"/>
                  </linearGradient>
                </defs>
              </svg>
            )}
          </div>
          {tenantName ? (
            <h1 className="auth-layout__title">{tenantName}</h1>
          ) : (
            <>
              <h1 className="auth-layout__title">{t('auth.dentalLab')}</h1>
              <p className="auth-layout__subtitle">{t('auth.managementSystem')}</p>
            </>
          )}
        </div>

        <div className="auth-layout__card">
          <Outlet />
        </div>

        <p className="auth-layout__footer">
          {t('auth.copyright', { year: new Date().getFullYear() })}
        </p>
      </div>
    </div>
  );
}

