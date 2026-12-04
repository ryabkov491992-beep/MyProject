import React, { useMemo, useState } from 'react';
import { FileBarChart2, Download, Printer, Clock, Users, FolderKanban } from 'lucide-react';
import { EngineeringTask, LangCode, UserProfile } from '../types';

const parseDateDDMMYYYY = (str: string): Date | null => {
  if (!str) return null;
  const parts = str.trim().split(/[./-]/);
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy) return null;
  return new Date(yyyy, mm - 1, dd, 12, 0, 0);
};

const toISODateInput = (d: Date): string => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const parseHours = (raw: string): number => {
  if (!raw) return 0;
  const normalized = raw.replace(',', '.');
  const match = normalized.match(/(\d+(\.\d+)?)/);
  return match ? parseFloat(match[1]) : 0;
};

export function WeeklyReports({
  tasks,
  users,
  onPreviewImage,
}: {
  lang: LangCode;
  tasks: EngineeringTask[];
  users: UserProfile[];
  onPreviewImage?: (src: string) => void;
}) {
  const defaultRange = useMemo(() => {
    const now = new Date();
    const day = now.getDay();
    const start = new Date(now);
    start.setDate(now.getDate() - day);
    return {
      from: toISODateInput(start),
      to: toISODateInput(now),
    };
  }, []);

  const [dateFrom, setDateFrom] = useState(defaultRange.from);
  const [dateTo, setDateTo] = useState(defaultRange.to);
  const [filterUid, setFilterUid] = useState<string>('all');

  const setPresetWeek = (offsetWeeks: number) => {
    const now = new Date();
    const day = now.getDay();
    const start = new Date(now);
    start.setDate(now.getDate() - day + offsetWeeks * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    setDateFrom(toISODateInput(start));
    setDateTo(toISODateInput(end));
  };

  const periodEntries = useMemo(() => {
    const fromD = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
    const toD = dateTo ? new Date(`${dateTo}T23:59:59`) : null;

    const rows: Array<{
      date: string;
      authorUid: string;
      authorName: string;
      projectNum: string;
      projectStage: string;
      taskTitle: string;
      taskStatus: string;
      hours: number;
      timeRaw: string;
      workDone: string;
      screenshots: string[];
    }> = [];

    tasks.forEach((tk) => {
      (tk.dailyLogs || []).forEach((dl) => {
        if (filterUid !== 'all' && dl.authorUid !== filterUid) return;
        const d = parseDateDDMMYYYY(dl.date);
        if (d) {
          if (fromD && d < fromD) return;
          if (toD && d > toD) return;
        }
        rows.push({
          date: dl.date,
          authorUid: dl.authorUid,
          authorName: dl.authorName,
          projectNum: tk.projectNum,
          projectStage: tk.projectStage,
          taskTitle: tk.title,
          taskStatus: tk.status,
          hours: parseHours(dl.timeSpent),
          timeRaw: dl.timeSpent,
          workDone: dl.workDone,
          screenshots: [...(dl.masterplanScreenshots || []), ...(dl.timeScreenshots || [])],
        });
      });
    });

    return rows;
  }, [tasks, dateFrom, dateTo, filterUid]);

  const byEngineer = useMemo(() => {
    const map = new Map<string, { name: string; hours: number; entries: number; projects: Set<string> }>();
    periodEntries.forEach((r) => {
      const key = r.authorUid || r.authorName;
      const cur = map.get(key) || {
        name: r.authorName,
        hours: 0,
        entries: 0,
        projects: new Set<string>(),
      };
      cur.hours += r.hours;
      cur.entries += 1;
      if (r.projectNum) cur.projects.add(`#${r.projectNum}`);
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.hours - a.hours);
  }, [periodEntries]);

  const byProject = useMemo(() => {
    const map = new Map<string, { projectNum: string; stage: string; hours: number; engineers: Set<string> }>();
    periodEntries.forEach((r) => {
      const key = r.projectNum || '—';
      const cur = map.get(key) || {
        projectNum: key,
        stage: r.projectStage,
        hours: 0,
        engineers: new Set<string>(),
      };
      cur.hours += r.hours;
      if (r.authorName) cur.engineers.add(r.authorName);
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.hours - a.hours);
  }, [periodEntries]);

  const totalHours = useMemo(
    () => periodEntries.reduce((acc, r) => acc + r.hours, 0),
    [periodEntries]
  );

  const exportCSV = () => {
    const header = ['Дата', 'Сотрудник', 'Проект', 'Стадия', 'Задача', 'Часы', 'Выполненная работа'];
    const lines = periodEntries.map((r) =>
      [
        r.date,
        r.authorName,
        `#${r.projectNum}`,
        r.projectStage,
        `"${(r.taskTitle || '').replace(/"/g, '""')}"`,
        r.hours.toString().replace('.', ','),
        `"${(r.workDone || '').replace(/"/g, '""')}"`,
      ].join(';')
    );
    const bom = '\uFEFF';
    const blob = new Blob([bom + [header.join(';'), ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SUP_Report_${dateFrom}_${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">С даты</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">По дату</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Сотрудник</label>
            <select
              value={filterUid}
              onChange={(e) => setFilterUid(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
            >
              <option value="all">Вся команда SUP</option>
              {users
                .filter((u) => u.role !== 'pending')
                .map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName || u.email}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setPresetWeek(0)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
            >
              Текущая неделя
            </button>
            <button
              type="button"
              onClick={() => setPresetWeek(-1)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
            >
              Прошлая неделя
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCSV}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5"
          >
            <Download size={14} /> Excel (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5"
          >
            <Printer size={14} /> Печать / PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Clock size={20} />
          </div>
          <div>
            <div className="text-slate-500">Всего учтено часов за период</div>
            <div className="text-xl font-extrabold text-slate-900">{totalHours.toFixed(1)} ч</div>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Users size={20} />
          </div>
          <div>
            <div className="text-slate-500">Активных инженеров</div>
            <div className="text-xl font-extrabold text-slate-900">{byEngineer.length}</div>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <FolderKanban size={20} />
          </div>
          <div>
            <div className="text-slate-500">Проектов в работе</div>
            <div className="text-xl font-extrabold text-slate-900">{byProject.length}</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <h3 className="font-bold text-sm text-slate-800">Часы по сотрудникам</h3>
          {byEngineer.length === 0 ? (
            <p className="text-slate-400 py-4 text-center">За выбранный период записей нет.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {byEngineer.map((eng, i) => (
                <div key={i} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">{eng.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Проекты: {Array.from(eng.projects).join(', ') || '—'}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-extrabold">
                    {eng.hours.toFixed(1)} ч
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <h3 className="font-bold text-sm text-slate-800">Трудозатраты по проектам</h3>
          {byProject.length === 0 ? (
            <p className="text-slate-400 py-4 text-center">За выбранный период записей нет.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {byProject.map((pr, i) => (
                <div key={i} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-indigo-700">
                      #{pr.projectNum} <span className="text-slate-400 font-normal">({pr.stage})</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Участники: {Array.from(pr.engineers).join(', ')}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-extrabold">
                    {pr.hours.toFixed(1)} ч
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm text-slate-800 flex items-center gap-2">
          <FileBarChart2 size={16} className="text-indigo-600" />
          Детальный отчёт о выполненных работах ({periodEntries.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <th className="p-2.5">Дата</th>
                <th className="p-2.5">Сотрудник</th>
                <th className="p-2.5">Проект</th>
                <th className="p-2.5">Задача</th>
                <th className="p-2.5">Выполнено</th>
                <th className="p-2.5">Скриншоты</th>
                <th className="p-2.5 text-right">Время</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periodEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-400">
                    Нет дневных отчётов за выбранный период. Добавляйте время в Блоке 2 внутри задач.
                  </td>
                </tr>
              ) : (
                periodEntries.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50 align-top">
                    <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{r.date}</td>
                    <td className="p-2.5 font-semibold text-slate-800 whitespace-nowrap">{r.authorName}</td>
                    <td className="p-2.5 font-bold text-indigo-700 whitespace-nowrap">#{r.projectNum}</td>
                    <td className="p-2.5 font-medium text-slate-800">{r.taskTitle}</td>
                    <td className="p-2.5 text-slate-600">{r.workDone}</td>
                    <td className="p-2.5">
                      <div className="flex gap-1 flex-wrap">
                        {r.screenshots.map((img, idx) => (
                          <img
                            key={idx}
                            src={img}
                            onClick={() => onPreviewImage && onPreviewImage(img)}
                            alt="report"
                            className="w-14 h-10 object-cover rounded border border-slate-300 cursor-zoom-in"
                          />
                        ))}
                      </div>
                    </td>
                    <td className="p-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                      {r.timeRaw}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
