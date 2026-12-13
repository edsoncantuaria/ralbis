import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { LanguagePicker } from './LanguagePicker';
import { Toast, type ToastState } from './ui';
import { AuthModal } from './Auth';
import { Grade, LandingBoard, type SlotPick } from './Grid';
import { Mine } from './Mine';
import { Plans } from './Plans';
import { Admin } from './Admin';
import { Reports } from './Reports';

type View = 'landing' | 'grade' | 'mine' | 'plans' | 'club' | 'reports';

export default function App() {
  const [lang, setLang] = useState<Lang>('pt');
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>('landing');
  const [auth, setAuth] = useState<'login' | 'register' | 'reset' | null>(null);
  const [resetToken, setResetToken] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<ToastState | null>(null);
  const [pick, setPick] = useState<SlotPick | null>(null);

  const toast = useCallback((message: string, action?: { label: string; run: () => void }) => {
    setToastMessage({ message, actionLabel: action?.label, action: action?.run });
    window.setTimeout(() => setToastMessage(null), 6000);
  }, []);

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#redefinir=')) {
      setResetToken(hash.slice('#redefinir='.length));
      setAuth('reset');
    }
    if (window.localStorage.getItem('setvia-signed-in') === '1') {
      api<{ user: User }>('/api/auth/me')
        .then((data) => { setUser(data.user); setView('grade'); })
        .catch(() => window.localStorage.removeItem('setvia-signed-in'));
    }
  }, []);

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.localStorage.removeItem('setvia-signed-in');
    setUser(null);
    setView('landing');
  };

  const requireAuth = () => setAuth('login');

  const navItems: Array<{ view: View; label: string; show: boolean }> = [
    { view: 'grade', label: t(lang, 'navGrid'), show: true },
    { view: 'mine', label: t(lang, 'navMine'), show: Boolean(user) },
    { view: 'plans', label: t(lang, 'navPlans'), show: true },
    { view: 'club', label: t(lang, 'navClub'), show: user?.role === 'owner' },
    { view: 'reports', label: t(lang, 'navReports'), show: user?.role === 'owner' },
  ];

  const langSwitch = <LanguagePicker lang={lang} onLang={setLang} />;

  if (view === 'landing') {
    return (
      <div class="landing">
        <header class="landing-top">
          <div class="brand"><span class="net-mark" aria-hidden="true" />Setvia<small>{t(lang, 'tagline')}</small></div>
          <div class="spacer" />
          {langSwitch}
          {user
            ? <button class="btn cream" type="button" onClick={() => setView('grade')}>{t(lang, 'navGrid')}</button>
            : (
              <>
                <button class="btn outline-cream" type="button" onClick={() => setAuth('login')}>{t(lang, 'signIn')}</button>
                <button class="btn cream" type="button" onClick={() => setAuth('register')}>{t(lang, 'signUp')}</button>
              </>
            )}
        </header>
        <section class="hero">
          <h1>{t(lang, 'heroTitle')}</h1>
          <p>{t(lang, 'heroBody')}</p>
          <div class="hero-actions">
            <button class="btn cream" type="button" onClick={() => setView('grade')}>{t(lang, 'heroCta')}</button>
            <button class="btn outline-cream" type="button" onClick={() => {
              if (user?.role === 'owner') setView('club');
              else setAuth('register');
            }}>{t(lang, 'heroClub')}</button>
          </div>
        </section>
        <section class="court-board">
          <LandingBoard lang={lang} onBook={(slot) => { setPick(slot); setView('grade'); }} />
        </section>
        <footer class="landing-foot">
          <span>{t(lang, 'footer')}</span>
          <a href="/api/docs">{t(lang, 'apiDocs')}</a>
        </footer>
        {auth && (
          <AuthModal lang={lang} initial={auth} resetToken={resetToken}
            onClose={() => setAuth(null)} toast={toast}
            onDone={(signed) => { window.localStorage.setItem('setvia-signed-in', '1'); setUser(signed); setAuth(null); setView(signed.role === 'owner' ? 'club' : 'grade'); }} />
        )}
        <Toast message={toastMessage} />
      </div>
    );
  }

  return (
    <div class="app-shell">
      <header class="app-top">
        <button type="button" class="brand" style={{ background: 'none', border: 0, color: 'inherit' }}
          onClick={() => setView('landing')}>
          <span class="net-mark" aria-hidden="true" />Setvia
        </button>
        <div class="spacer" style={{ flex: 1 }} />
        {langSwitch}
        {user ? (
          <>
            <span class="who">{user.name} · {user.email}</span>
            <button class="btn outline-cream small" type="button" onClick={signOut}>{t(lang, 'signOut')}</button>
          </>
        ) : (
          <>
            <button class="btn outline-cream small" type="button" onClick={() => setAuth('login')}>{t(lang, 'signIn')}</button>
            <button class="btn cream small" type="button" onClick={() => setAuth('register')}>{t(lang, 'signUp')}</button>
          </>
        )}
      </header>
      <main class="app-main">
        {view === 'grade' && (
          <Grade lang={lang} user={user} toast={toast} requireAuth={requireAuth}
            goMine={() => setView('mine')} initial={pick} />
        )}
        {view === 'mine' && user && <Mine lang={lang} toast={toast} />}
        {view === 'plans' && (
          <Plans lang={lang} user={user} toast={toast} requireAuth={requireAuth} />
        )}
        {view === 'club' && user?.role === 'owner' && <Admin lang={lang} toast={toast} />}
        {view === 'reports' && user?.role === 'owner' && <Reports lang={lang} />}
      </main>
      <nav class="hour-nav" aria-label={t(lang, 'navGrid')}>
        {navItems.filter((item) => item.show).map((item) => (
          <button key={item.view} type="button" class={view === item.view ? 'active' : ''}
            aria-current={view === item.view ? 'page' : undefined}
            onClick={() => setView(item.view)}>
            {item.label}
          </button>
        ))}
      </nav>
      {auth && (
        <AuthModal lang={lang} initial={auth} resetToken={resetToken}
          onClose={() => setAuth(null)} toast={toast}
          onDone={(signed) => { window.localStorage.setItem('setvia-signed-in', '1'); setUser(signed); setAuth(null); setView(signed.role === 'owner' ? 'club' : 'grade'); }} />
      )}
      <Toast message={toastMessage} />
    </div>
  );
}
