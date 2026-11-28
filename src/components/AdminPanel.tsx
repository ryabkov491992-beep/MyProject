import React, { useState } from 'react';
import {
  Users,
  ShieldCheck,
  History,
  Check,
  CloudUpload,
  Monitor,
  Briefcase,
  UserCheck,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, writeAuditLog } from '../firebase';
import { AuditLogEntry, LangCode, UserProfile, UserRole } from '../types';
import { t } from '../i18n';

export function AdminPanel({
  lang,
  currentUser,
  users,
  auditLogs,
  onMigrateLocalData,
  hasLocalData,
}: {
  lang: LangCode;
  currentUser: UserProfile;
  users: UserProfile[];
  auditLogs: AuditLogEntry[];
  onMigrateLocalData: () => Promise<void>;
  hasLocalData: boolean;
}) {
  const isAdmin = currentUser.role === 'admin';
  const [edits, setEdits] = useState<
    Record<string, { fullName: string; pcNumber: string; position: string; role: UserRole }>
  >({});
  const [savedUid, setSavedUid] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);

  const getRowValues = (u: UserProfile) => {
    return (
      edits[u.uid] || {
        fullName: u.fullName || '',
        pcNumber: u.pcNumber || '',
        position: u.position || '',
        role: u.role,
      }
    );
  };

  const handleFieldChange = (
    u: UserProfile,
    field: 'fullName' | 'pcNumber' | 'position' | 'role',
    value: string
  ) => {
    const current = getRowValues(u);
    setEdits({
      ...edits,
      [u.uid]: {
        ...current,
        [field]: value,
      },
    });
  };

  const handleSaveUser = async (u: UserProfile) => {
    if (!isAdmin) return;
    const vals = getRowValues(u);
    await updateDoc(doc(db, 'users', u.uid), {
      fullName: vals.fullName.trim(),
      pcNumber: vals.pcNumber.trim(),
      position: vals.position.trim(),
      role: vals.role,
    });
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: currentUser.fullName || currentUser.email,
      actorPc: currentUser.pcNumber,
      action: `Обновил профиль сотрудника ${vals.fullName || u.email}`,
      details: `Роль: ${vals.role}, ПК: ${vals.pcNumber || '—'}, Должность: ${vals.position || '—'}`,
    });
    setSavedUid(u.uid);
    setTimeout(() => setSavedUid(null), 2000);
  };

  const handleRunMigration = async () => {
    setMigrating(true);
    try {
      await onMigrateLocalData();
      alert(t(lang, 'migrateSuccess'));
    } finally {
      setMigrating(false);
    }
  };

  const sortedUsers = [...users].sort((a, b) => {
    if (a.role === 'pending' && b.role !== 'pending') return -1;
    if (a.role !== 'pending' && b.role === 'pending') return 1;
    return (a.fullName || a.email).localeCompare(b.fullName || b.email);
  });

  return (
    <div className="space-y-6">
      {isAdmin && hasLocalData && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-indigo-950 space-y-0.5">
            <div className="font-bold text-sm flex items-center gap-1.5">
              <CloudUpload size={16} className="text-indigo-600" />
              Обнаружены твои локальные проекты (IndexedDB) на этом компьютере
            </div>
            <p className="text-indigo-800">
              Нажми кнопку справа, чтобы перенести все существующие проекты, чек-листы, встречи и задачи в общую облачную базу SUP.
            </p>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={handleRunMigration}
            className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors"
          >
            {migrating ? 'Перенос...' : t(lang, 'migrateLocalBtn')}
          </button>
        </div>
      )}

      {/* СПИСОК СОТРУДНИКОВ */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-4 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users size={18} className="text-indigo-600" />
            <h2 className="font-bold text-sm text-slate-800">
              {t(lang, 'teamListTitle')} ({users.length})
            </h2>
          </div>
          {isAdmin && (
            <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full flex items-center gap-1">
              <ShieldCheck size={13} /> Режим администратора
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <th className="py-2.5 px-3">Имя и Фамилия</th>
                <th className="py-2.5 px-3">Email</th>
                <th className="py-2.5 px-3 w-32">№ Компьютера</th>
                <th className="py-2.5 px-3 w-48">Должность</th>
                <th className="py-2.5 px-3 w-44">Статус / Роль</th>
                {isAdmin && <th className="py-2.5 px-3 w-36 text-right">Действие</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedUsers.map((u) => {
                const vals = getRowValues(u);
                const isPending = vals.role === 'pending';
                return (
                  <tr
                    key={u.uid}
                    className={isPending ? 'bg-amber-50/60' : 'hover:bg-slate-50/70'}
                  >
                    <td className="p-2.5">
                      {isAdmin ? (
                        <input
                          type="text"
                          value={vals.fullName}
                          onChange={(e) => handleFieldChange(u, 'fullName', e.target.value)}
                          placeholder="Имя Фамилия..."
                          className="w-full px-2 py-1 border border-slate-200 rounded-lg bg-white font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      ) : (
                        <span className="font-semibold text-slate-800">
                          {u.fullName || '—'}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-slate-600">{u.email}</td>
                    <td className="p-2.5">
                      {isAdmin ? (
                        <div className="relative">
                          <Monitor size={12} className="absolute left-2 top-2 text-slate-400" />
                          <input
                            type="text"
                            value={vals.pcNumber}
                            onChange={(e) => handleFieldChange(u, 'pcNumber', e.target.value)}
                            placeholder="PC-01"
                            className="w-full pl-6 pr-2 py-1 border border-slate-200 rounded-lg bg-white font-mono text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </div>
                      ) : (
                        <span className="font-mono text-slate-600">{u.pcNumber || '—'}</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      {isAdmin ? (
                        <div className="relative">
                          <Briefcase size={12} className="absolute left-2 top-2 text-slate-400" />
                          <input
                            type="text"
                            value={vals.position}
                            onChange={(e) => handleFieldChange(u, 'position', e.target.value)}
                            placeholder="Должность..."
                            className="w-full pl-6 pr-2 py-1 border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </div>
                      ) : (
                        <span className="text-slate-600">{u.position || '—'}</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      {isAdmin ? (
                        <select
                          value={vals.role}
                          onChange={(e) => handleFieldChange(u, 'role', e.target.value as UserRole)}
                          className={`w-full px-2 py-1 rounded-lg border font-semibold ${
                            vals.role === 'pending'
                              ? 'bg-amber-100 border-amber-300 text-amber-900'
                              : vals.role === 'admin'
                              ? 'bg-indigo-100 border-indigo-300 text-indigo-900'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          }`}
                        >
                          <option value="pending">{t(lang, 'rolePending')}</option>
                          <option value="user">{t(lang, 'roleUser')}</option>
                          <option value="admin">{t(lang, 'roleAdmin')}</option>
                        </select>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            u.role === 'admin'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {u.role === 'admin' ? t(lang, 'roleAdmin') : t(lang, 'roleUser')}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="p-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isPending && (
                            <button
                              type="button"
                              onClick={async () => {
                                handleFieldChange(u, 'role', 'user');
                                await updateDoc(doc(db, 'users', u.uid), {
                                  fullName: vals.fullName.trim(),
                                  pcNumber: vals.pcNumber.trim(),
                                  position: vals.position.trim(),
                                  role: 'user',
                                });
                                await writeAuditLog({
                                  actorUid: currentUser.uid,
                                  actorName: currentUser.fullName || currentUser.email,
                                  action: `Одобрил регистрацию сотрудника ${vals.fullName || u.email}`,
                                });
                              }}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1"
                            >
                              <UserCheck size={12} /> {t(lang, 'approveBtn')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSaveUser(u)}
                            className={`px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
                              savedUid === u.uid
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                          >
                            {savedUid === u.uid ? <Check size={13} /> : t(lang, 'saveProfileBtn')}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ЖУРНАЛ ДЕЙСТВИЙ (AUDIT LOG) */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex items-center gap-2">
          <History size={17} className="text-indigo-600" />
          <h3 className="font-bold text-sm text-slate-800">
            {t(lang, 'auditLogTitle')} ({auditLogs.length})
          </h3>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-slate-400">Записей в журнале пока нет.</div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span className="font-bold text-slate-800">
                    {log.actorName}
                    {log.actorPc ? ` (${log.actorPc})` : ''}
                  </span>
                  {log.projectNum && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                      #{log.projectNum}
                    </span>
                  )}
                  <span className="text-slate-700">{log.action}</span>
                </div>
                {log.details && <span className="text-slate-400 text-[11px]">{log.details}</span>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
