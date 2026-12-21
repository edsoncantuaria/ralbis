import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { LanguagePicker } from './LanguagePicker';
import { Avatar, Toast, type ToastState } from './ui';
import { BrandMark, Icon, type IconName } from './Icons';
import { AuthModal } from './Auth';
import { Landing } from './Landing';
import { Grade, type SlotPick } from './Grid';
import { Mine } from './Mine';
import { Plans } from './Plans';
import { Admin } from './Admin';
import { Reports } from './Reports';
import { Account } from './Account';

type View = 'landing' | 'grade' | 'mine' | 'plans' | 'club' | 'reports' | 'account';

export default function App() {
  const [lang, setLang] = useState<Lang>('pt');
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>('landing');
  const [auth, setAuth] = useState<'login' | 'register' | 'reset' | null>(null);
  const [resetToken, setResetToken] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<ToastState | null>(null);
  const [pick, setPick] = useState<SlotPick | null>(null);
  const [gradeContext, setGradeContext] = useState<{ day: string; club: string } | null>(null);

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
    if (window.localStorage.getItem('ralbis-signed-in') === '1' || window.localStorage.getItem('setvia-signed-in') === '1') {
      api<{ user: User }>('/api/auth/me')
        .then((data) => { setUser(data.user); setView('grade'); })
        .catch(() => {
          window.localStorage.removeItem('ralbis-signed-in');
          window.localStorage.removeItem('setvia-signed-in');
        });
    }
  }, []);

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.localStorage.removeItem('ralbis-signed-in');
    window.localStorage.removeItem('setvia-signed-in');
    setUser(null);
    setView('landing');
  };

  const requireAuth = () => setAuth('login');

  const navItems: Array<{ view: View; label: string; icon: IconName; show: boolean }> = [
    { view: 'grade', label: t(lang, 'navGrid'), icon: 'calendar-clock', show: true },
    { view: 'mine', label: t(lang, 'navMine'), icon: 'clock', show: Boolean(user) },
    { view: 'plans', label: t(lang, 'navPlans'), icon: 'users', show: true },
    { view: 'club', label: t(lang, 'navClub'), icon: 'building', show: user?.role === 'owner' },
    { view: 'reports', label: t(lang, 'navReports'), icon: 'chart', show: user?.role === 'owner' },
    { view: 'account', label: t(lang, 'navAccount'), icon: 'user', show: Boolean(user) },
  ];

  const onAuthDone = (signed: User) => {
    window.localStorage.setItem('ralbis-signed-in', '1');
    setUser(signed);
    setAuth(null);
    setView(signed.role === 'owner' ? 'club' : 'grade');
  };

  if (view === 'landing') {
    return (
      <>
        <Landing
          lang={lang}
          user={user}
          onLang={setLang}
          onOpenGrid={() => setView('grade')}
          onBookSlot={(slot) => { setPick(slot); setView('grade'); }}
          onOpenAuth={(mode) => setAuth(mode)}
          onOpenClub={() => setView('club')}
        />
        {auth && (
          <AuthModal lang={lang} initial={auth} resetToken={resetToken}
            onClose={() => setAuth(null)} toast={toast} onDone={onAuthDone} />
        )}
        <Toast message={toastMessage} />
      </>
    );
  }

  const visibleNav = navItems.filter((item) => item.show);

  return (
    <div class="app-shell">
      <header class="deskbar">
        <div class="deskbar-inner">
          <button type="button" class="desk-brand" onClick={() => setView('landing')}>
            <BrandMark size={26} />
            <strong>{t(lang, 'brand')}</strong>
          </button>

          <nav class="desk-tabs desktop-only" aria-label={t(lang, 'navGrid')}>
            {visibleNav.map((item) => (
              <button key={item.view} type="button"
                class={view === item.view ? 'desk-tab active' : 'desk-tab'}
                aria-current={view === item.view ? 'page' : undefined}
                onClick={() => setView(item.view)}>
                <Icon name={item.icon} size={15} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          {view === 'grade' && gradeContext && (
            <p class="desk-context" aria-label={`${t(lang, 'chooseDay')}: ${gradeContext.day}`}>
              <Icon name="calendar-clock" size={14} />
              <strong class="num">{gradeContext.day}</strong>
              <span class="desk-context-club">{gradeContext.club}</span>
            </p>
          )}

          <div class="spacer" />
          <LanguagePicker lang={lang} onLang={setLang} />

          {user ? (
            <div class="desk-user">
              <button type="button" class="user-pill" onClick={() => setView('account')} aria-label={t(lang, 'accountTitle')}>
                <Avatar name={user.name} src={user.avatar} size={28} />
                <span class="user-name desktop-only">{user.name}</span>
              </button>
              <button class="btn desk-ghost small desktop-only" type="button" onClick={signOut}>
                <Icon name="log-out" size={15} />
                <span>{t(lang, 'signOut')}</span>
              </button>
            </div>
          ) : (
            <div class="top-actions">
              <button class="btn desk-ghost small" type="button" onClick={() => setAuth('login')}>{t(lang, 'signIn')}</button>
              <button class="btn lime small" type="button" onClick={() => setAuth('register')}>{t(lang, 'signUp')}</button>
            </div>
          )}
        </div>
      </header>

      <main class="app-main">
        {view === 'grade' && (
          <Grade lang={lang} user={user} toast={toast} requireAuth={requireAuth}
            goMine={() => setView('mine')} initial={pick} onContext={setGradeContext} />
        )}
        {view === 'mine' && user && <Mine lang={lang} toast={toast} />}
        {view === 'plans' && (
          <Plans lang={lang} user={user} toast={toast} requireAuth={requireAuth} />
        )}
        {view === 'club' && user?.role === 'owner' && <Admin lang={lang} toast={toast} />}
        {view === 'reports' && user?.role === 'owner' && <Reports lang={lang} />}
        {view === 'account' && user && (
          <Account lang={lang} user={user} onUpdate={setUser} onSignOut={signOut} toast={toast} />
        )}
      </main>

      {/* Barra inferior apenas no celular (<= 768px) */}
      <nav class="mobile-bottom-nav mobile-only" aria-label={t(lang, 'navGrid')}>
        {visibleNav.slice(0, 5).map((item) => (
          <button key={item.view} type="button"
            class={view === item.view ? 'm-nav-btn active' : 'm-nav-btn'}
            aria-current={view === item.view ? 'page' : undefined}
            onClick={() => setView(item.view)}>
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {auth && (
        <AuthModal lang={lang} initial={auth} resetToken={resetToken}
          onClose={() => setAuth(null)} toast={toast} onDone={onAuthDone} />
      )}
      <Toast message={toastMessage} />
    </div>
  );
}
