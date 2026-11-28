import React, { useState } from 'react';
import { Layers, Clock, LogOut, Mail, Lock, User, Monitor, Briefcase, Globe } from 'lucide-react';
import {
  auth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  ensureUserProfile,
  writeAuditLog,
} from '../firebase';
import { LangCode, UserProfile } from '../types';
import { t } from '../i18n';

export function AuthScreen({
  lang,
  setLang,
  pendingProfile,
}: {
  lang: LangCode;
  setLang: (l: LangCode) => void;
  pendingProfile: UserProfile | null;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [pcNumber, setPcNumber] = useState('');
  const [position, setPosition] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const profile = await ensureUserProfile(cred.user.uid, email.trim(), {
          fullName,
          pcNumber,
          position,
        });
        await writeAuditLog({
          actorUid: cred.user.uid,
          actorName: profile.fullName || email.trim(),
          actorPc: profile.pcNumber,
          action: 'Регистрация нового аккаунта',
          details: `Роль: ${profile.role}`,
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Ошибка авторизации');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setError('Введите ваш Email в поле выше, чтобы сбросить пароль.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfoMsg(t(lang, 'resetSent'));
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Не удалось отправить письмо');
    }
  };

  return (
    <div
      dir={lang === 'he' ? 'rtl' : 'ltr'}
      className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4"
    >
      <div className="mb-4 flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-xs">
        <Globe size={14} className="text-slate-400 mx-1.5" />
        {(['ru', 'he', 'en'] as LangCode[]).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase transition-colors ${
              lang === code ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {code === 'he' ? 'עב' : code}
          </button>
        ))}
      </div>

      {pendingProfile ? (
        <div className="bg-white rounded-2xl border border-amber-200 shadow-xl max-w-md w-full p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <Clock size={28} />
          </div>
          <h2 className="text-lg font-bold text-slate-900">{t(lang, 'pendingTitle')}</h2>
          <p className="text-xs text-slate-600 leading-relaxed">{t(lang, 'pendingDesc')}</p>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-1">
            <div>
              <b>Email:</b> {pendingProfile.email}
            </div>
            {pendingProfile.fullName && (
              <div>
                <b>ФИО:</b> {pendingProfile.fullName}
              </div>
            )}
            {pendingProfile.pcNumber && (
              <div>
                <b>ПК:</b> {pendingProfile.pcNumber}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5"
          >
            <LogOut size={14} /> {t(lang, 'logoutBtn')}
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full overflow-hidden">
          <div className="p-6 bg-slate-900 text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shrink-0">
              <Layers size={22} />
            </div>
            <div>
              <h1 className="font-bold text-base">{t(lang, 'authTitle')}</h1>
              <p className="text-xs text-slate-400">{t(lang, 'authSubtitle')}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-2.5 text-xs font-bold border-b-2 transition-colors ${
                mode === 'login'
                  ? 'border-indigo-600 text-indigo-600 bg-white'
                  : 'border-transparent text-slate-500'
              }`}
            >
              {t(lang, 'loginTab')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`py-2.5 text-xs font-bold border-b-2 transition-colors ${
                mode === 'register'
                  ? 'border-indigo-600 text-indigo-600 bg-white'
                  : 'border-transparent text-slate-500'
              }`}
            >
              {t(lang, 'registerTab')}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-3.5 text-xs">
            {error && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                {error}
              </div>
            )}
            {infoMsg && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium">
                {infoMsg}
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'emailLabel')}</label>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@sup.org.il"
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'passwordLabel')}</label>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'fullNameLabel')}</label>
                  <div className="relative">
                    <User size={14} className="absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Иван Петров"
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'pcNumberLabel')}</label>
                    <div className="relative">
                      <Monitor size={14} className="absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={pcNumber}
                        onChange={(e) => setPcNumber(e.target.value)}
                        placeholder="PC-05"
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">{t(lang, 'positionLabel')}</label>
                    <div className="relative">
                      <Briefcase size={14} className="absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={position}
                        onChange={(e) => setPosition(e.target.value)}
                        placeholder="Проектировщик ВК"
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white py-2.5 rounded-xl font-bold shadow-sm transition-colors"
            >
              {loading ? '...' : mode === 'login' ? t(lang, 'loginBtn') : t(lang, 'registerBtn')}
            </button>

            {mode === 'login' && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={handleResetPassword}
                  className="text-indigo-600 hover:underline font-medium"
                >
                  {t(lang, 'forgotPass')}
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
