import { useState } from 'preact/hooks';
import { api, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Field, FileField, Modal, Segmented } from './ui';

type Mode = 'login' | 'register' | 'recover' | 'reset';

export function AuthModal({ lang, initial, resetToken, onClose, onDone, toast }: {
  lang: Lang;
  initial: Mode;
  resetToken?: string;
  onClose: () => void;
  onDone: (user: User) => void;
  toast: (message: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(initial);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [role, setRole] = useState<'player' | 'owner'>('player');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'register') {
        const data = await api<{ user: User }>('/api/auth/register', {
          method: 'POST', body: JSON.stringify({ name, email, password, phone, role, avatar }),
        });
        onDone(data.user);
      } else if (mode === 'login') {
        const data = await api<{ user: User }>('/api/auth/login', {
          method: 'POST', body: JSON.stringify({ email, password }),
        });
        onDone(data.user);
      } else if (mode === 'recover') {
        const data = await api<{ message: string }>('/api/auth/recover', {
          method: 'POST', body: JSON.stringify({ email }),
        });
        toast(data.message);
        onClose();
      } else {
        await api('/api/auth/reset', {
          method: 'POST', body: JSON.stringify({ token: resetToken, password }),
        });
        toast(t(lang, 'savePassword'));
        setMode('login');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'register' ? t(lang, 'signUp')
    : mode === 'recover' ? t(lang, 'recover')
      : mode === 'reset' ? t(lang, 'resetTitle') : t(lang, 'signIn');

  return (
    <Modal lang={lang} title={title} onClose={onClose}>
      {error && <div class="error-box" role="alert">{error}</div>}
      <form onSubmit={submit}>
        {mode === 'register' && (
          <>
            <Field label={t(lang, 'myName')}>
              <input value={name} required minLength={2} autocomplete="name"
                onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            </Field>
            <div class="field">
              <span class="field-label">{t(lang, 'accountRole')}</span>
              <Segmented value={role} onChange={setRole} options={[
                { value: 'player', label: t(lang, 'iAmPlayer') },
                { value: 'owner', label: t(lang, 'iAmOwner') },
              ]} />
            </div>
            <Field label={t(lang, 'myPhone')}>
              <input value={phone} autocomplete="tel"
                onInput={(e) => setPhone((e.target as HTMLInputElement).value)} />
            </Field>
            <FileField lang={lang} label={t(lang, 'accountPhoto')} value={avatar} onChange={setAvatar} />
          </>
        )}
        {mode !== 'reset' && (
          <Field label={t(lang, 'myEmail')}>
            <input type="email" value={email} required autocomplete="email"
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
          </Field>
        )}
        {mode !== 'recover' && (
          <Field label={mode === 'reset' ? t(lang, 'newPassword') : t(lang, 'myPassword')}>
            <input type="password" value={password} required minLength={8}
              autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
              onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
          </Field>
        )}
        <div class="modal-actions">
          <button class="btn lime" type="submit" disabled={busy}>
            {mode === 'register' ? t(lang, 'signUp')
              : mode === 'recover' ? t(lang, 'recover')
                : mode === 'reset' ? t(lang, 'savePassword') : t(lang, 'signIn')}
          </button>
          {mode === 'login' && (
            <>
              <button class="btn ghost" type="button" onClick={() => setMode('register')}>{t(lang, 'signUp')}</button>
              <button class="btn ghost" type="button" onClick={() => setMode('recover')}>{t(lang, 'forgot')}</button>
            </>
          )}
          {mode !== 'login' && mode !== 'reset' && (
            <button class="btn ghost" type="button" onClick={() => setMode('login')}>{t(lang, 'signIn')}</button>
          )}
        </div>
      </form>
    </Modal>
  );
}
