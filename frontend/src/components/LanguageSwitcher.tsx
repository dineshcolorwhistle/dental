import { useTranslation } from 'react-i18next';
import { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context';
import { authService } from '../services';

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const currentLang = i18n.language?.startsWith('es') ? 'es' : 'en';

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const switchLanguage = async (lang: string) => {
    i18n.changeLanguage(lang);
    setOpen(false);

    // Persist to backend if user is authenticated
    if (user) {
      try {
        const backendLang = lang.startsWith('es') ? 'ES' : 'EN';
        await authService.updateLanguage(backendLang);
      } catch (err) {
        console.error('Failed to persist language preference:', err);
      }
    }
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="topbar__lang-btn"
        onClick={() => setOpen(!open)}
        aria-label={t('languageSwitcher.language')}
        title={t('languageSwitcher.language')}
      >
        <span className={currentLang === 'en' ? 'topbar__lang-active' : 'topbar__lang-muted'}>
          EN
        </span>
        <span className="topbar__lang-sep">/</span>
        <span className={currentLang === 'es' ? 'topbar__lang-active' : 'topbar__lang-muted'}>
          ES
        </span>
      </button>

      {open && (
        <div className="topbar__lang-dropdown">
          <button
            type="button"
            className={`topbar__lang-option ${currentLang === 'en' ? 'topbar__lang-option--active' : ''}`}
            onClick={() => switchLanguage('en')}
          >
            <span style={{ fontSize: '1.05rem' }}>🇺🇸</span>
            <span>{t('languageSwitcher.english')}</span>
          </button>
          <div className="topbar__dropdown-divider" />
          <button
            type="button"
            className={`topbar__lang-option ${currentLang === 'es' ? 'topbar__lang-option--active' : ''}`}
            onClick={() => switchLanguage('es')}
          >
            <span style={{ fontSize: '1.05rem' }}>🇲🇽</span>
            <span>{t('languageSwitcher.spanish')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
