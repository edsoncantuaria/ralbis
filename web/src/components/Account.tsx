import { useState } from 'preact/hooks';
import { api, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Avatar, Field, FileField } from './ui';
import { Icon } from './Icons';

export function Account({ lang, user, onUpdate, onSignOut, toast }: {
  lang: Lang;
  user: User;
  onUpdate: (user: User) => void;
  onSignOut: () => void;
  toast: (message: string) => void;
}) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [avatar, setAvatar] = useState<string | null>(user.avatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name, phone, avatar }),
      });
      onUpdate(data.user);
      toast(t(lang, 'profileSaved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="panel account-panel">
      <div class="panel-head">
        <div class="player-row">
          <Avatar name={name || user.name} src={avatar} size={48} />
          <div>
            <h1>{t(lang, 'accountTitle')}</h1>
            <span class="muted">{user.email} · {user.role === 'owner' ? t(lang, 'iAmOwner') : t(lang, 'iAmPlayer')}</span>
          </div>
        </div>
        <button type="button" class="btn ghost small danger" onClick={onSignOut}>
          <Icon name="log-out" size={15} />
          {t(lang, 'signOut')}
        </button>
      </div>
      {error && <div class="error-box" role="alert">{error}</div>}
      <form onSubmit={save}>
        <div class="row">
          <Field label={t(lang, 'myName')}>
            <input value={name} required minLength={2} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          </Field>
          <Field label={t(lang, 'myPhone')}>
            <input value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} />
          </Field>
        </div>
        <FileField lang={lang} label={t(lang, 'accountPhoto')} value={avatar} onChange={setAvatar} />
        <div class="modal-actions">
          <button type="submit" class="btn lime" disabled={busy}>{t(lang, 'save')}</button>
        </div>
      </form>
    </section>
  );
}
