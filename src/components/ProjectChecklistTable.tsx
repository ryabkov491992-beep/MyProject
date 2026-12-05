import React, { useState, useMemo } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  CornerDownRight,
  Search,
  Filter,
} from 'lucide-react';
import {
  LangCode,
  ProjectChecklistSection,
  ProjectChecklistRow,
  ChecklistItemStatus,
} from '../types';
import { t } from '../i18n';

interface ProjectChecklistTableProps {
  lang: LangCode;
  sections: ProjectChecklistSection[];
  actorName: string;
  onChange: (nextSections: ProjectChecklistSection[], logMsg?: string) => void;
}

const CHECKLIST_STATUSES: ChecklistItemStatus[] = [
  '',
  'Не начато',
  'В работе',
  'Ожидает ввода',
  'Выполнено',
  'Не требуется',
];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const createDefaultProjectSections = (actorName: string): ProjectChecklistSection[] => {
  const now = todayFormatted();
  const makeItems = (prefix: string, titles: string[]): ProjectChecklistRow[] =>
    titles.map((title, idx) => ({
      id: `${prefix}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      status: '',
      priority: '',
      responsibleName: actorName,
      dueDate: '',
      note: '',
      screenshots: [],
      updatedAt: now,
    }));

  return [
    {
      id: 'sec_1',
      title: 'ДАННЫЕ ДЛЯ ПРОЕКТИРОВАНИЯ',
      items: makeItems('s1', [
        'Проверка уровней: 0.00 здание / благоустройство / инфраструктура / тротуар, дорога / мусорная комната',
        'Нанесение деревьев на сохранение',
        'Маркировка толщины стяжки',
        'Первый лист',
        'Подготовка городской',
        'Маркировка электрического кабеля',
        'Проверка резервуаров воды',
      ]),
    },
    {
      id: 'sec_2',
      title: 'ЛИСТЫ',
      items: makeItems('s2', [
        'Лист Meeting',
        'Лист Connections',
        'Лист Hagasha',
        'Лист D.S. / C.V.',
      ]),
    },
    {
      id: 'sec_3',
      title: 'ГИЛЬЗЫ И ОТВЕРСТИЯ',
      items: makeItems('s3', [
        'Гильзы в фундаментной плите и стенах подвала',
        'Отверстия в перекрытиях и балках',
        'Согласование отверстий с конструктором',
      ]),
    },
    {
      id: 'sec_4',
      title: 'ИНДУСТРИАЛЬНОЕ',
      items: makeItems('s4', [
        'Схема стояков водоснабжения и канализации',
        'Насосная станция и водомерный узел',
        'Дренаж и ливневая канализация',
      ]),
    },
  ];
};

const statusSelectStyle = (st: ChecklistItemStatus) => {
  switch (st) {
    case 'Выполнено':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'В работе':
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case 'Ожидает ввода':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'Не требуется':
      return 'bg-slate-200 text-slate-600 border-slate-300';
    case 'Не начато':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-white text-slate-500 border-slate-300';
  }
};

export const ProjectChecklistTable: React.FC<ProjectChecklistTableProps> = ({
  lang,
  sections,
  actorName,
  onChange,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [newSectionTitle, setNewSectionTitle] = useState('');

  // Фильтры чек-листа проекта
  const [filterText, setFilterText] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('');
  const [filterDesigner, setFilterDesigner] = useState<string>('all');

  const designersList = useMemo(() => {
    const set = new Set<string>();
    sections.forEach((sec) =>
      sec.items.forEach((it) => {
        if (it.responsibleName) set.add(it.responsibleName);
      })
    );
    return Array.from(set);
  }, [sections]);

  const hasActiveFilter =
    filterText.trim() !== '' ||
    filterStatus !== 'all' ||
    filterPriority.trim() !== '' ||
    filterDesigner !== 'all';

  const resetFilters = () => {
    setFilterText('');
    setFilterStatus('all');
    setFilterPriority('');
    setFilterDesigner('all');
  };

  const totalItems = sections.reduce((acc, s) => acc + s.items.length, 0);
  const doneItems = sections.reduce(
    (acc, s) => acc + s.items.filter((i) => i.status === 'Выполнено').length,
    0
  );

  const handleAddSection = () => {
    if (!newSectionTitle.trim()) return;
    const next: ProjectChecklistSection[] = [
      ...sections,
      {
        id: `sec_${Date.now()}`,
        title: newSectionTitle.trim().toUpperCase(),
        items: [],
      },
    ];
    onChange(next, `Добавил раздел чек-листа «${newSectionTitle.trim()}»`);
    setNewSectionTitle('');
  };

  const handleAddItem = (secId: string) => {
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      const newItem: ProjectChecklistRow = {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: 'Новый пункт проверки',
        status: '',
        priority: '',
        responsibleName: actorName,
        dueDate: '',
        note: '',
        screenshots: [],
        updatedAt: todayFormatted(),
      };
      return { ...sec, items: [...sec.items, newItem] };
    });
    onChange(next);
  };

  const updateItem = (
    secId: string,
    itemId: string,
    patch: Partial<ProjectChecklistRow>,
    logMsg?: string
  ) => {
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      return {
        ...sec,
        items: sec.items.map((it) =>
          it.id === itemId
            ? {
                ...it,
                ...patch,
                updatedAt: todayFormatted(),
              }
            : it
        ),
      };
    });
    onChange(next, logMsg);
  };

  const deleteItem = (secId: string, itemId: string) => {
    const next = sections.map((sec) =>
      sec.id === secId ? { ...sec, items: sec.items.filter((i) => i.id !== itemId) } : sec
    );
    onChange(next);
  };

  const deleteSection = (secId: string) => {
    if (!confirm('Удалить весь раздел чек-листа?')) return;
    onChange(sections.filter((s) => s.id !== secId));
  };

  return (
    <div className="space-y-3">
      {/* Шапка чек-листа и добавление раздела */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200/80">
        <div className="font-extrabold text-sm text-slate-800">
          {t(lang, 'projectChecklistHeader')} ({doneItems} / {totalItems} {t(lang, 'completedOf')})
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newSectionTitle}
            onChange={(e) => setNewSectionTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSection();
              }
            }}
            placeholder={t(lang, 'newSectionPlaceholder')}
            className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs w-64 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            onClick={handleAddSection}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1"
          >
            <Plus size={14} /> {t(lang, 'addSectionBtn')}
          </button>
        </div>
      </div>

      {/* Панель фильтров чек-листа */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-2xl border border-slate-200/90 text-xs">
        <span className="text-slate-500 font-bold flex items-center gap-1 px-1">
          <Filter size={13} className="text-indigo-600" />
        </span>

        <div className="relative flex-1 min-w-[180px]">
          <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t(lang, 'filterChecklistPlaceholder')}
            className="w-full pl-7 pr-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl font-medium"
        >
          <option value="all">{t(lang, 'allStatuses')}</option>
          <option value="__empty__">{t(lang, 'noStatusLabel')}</option>
          {CHECKLIST_STATUSES.filter((s) => s !== '').map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={filterPriority}
          onChange={(e) => setFilterPriority(e.target.value)}
          placeholder={`${t(lang, 'colPriority')}...`}
          className="w-32 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-indigo-500 focus:outline-none"
        />

        <select
          value={filterDesigner}
          onChange={(e) => setFilterDesigner(e.target.value)}
          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl font-medium"
        >
          <option value="all">{t(lang, 'allDesigners')}</option>
          {designersList.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-rose-600 hover:underline font-semibold px-2"
          >
            {t(lang, 'resetChecklistFilter')}
          </button>
        )}
      </div>

      {/* Подсказки приоритетов для ручного ввода */}
      <datalist id="checklist-priority-suggestions">
        <option value="P0" />
        <option value="P1" />
        <option value="P2" />
        <option value="P3" />
      </datalist>

      {/* Таблица чек-листа */}
      <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-900 text-white text-[10px] uppercase">
              <th className="p-2.5 border-r border-slate-700 text-center w-12">№</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[260px]">
                {t(lang, 'colSectionTask')}
              </th>
              <th className="p-2.5 border-r border-slate-700 w-36">{t(lang, 'statusCol')}</th>
              <th className="p-2.5 border-r border-slate-700 w-28">{t(lang, 'colPriority')}</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[180px]">
                {t(lang, 'colComment')}
              </th>
              <th className="p-2.5 border-r border-slate-700 w-28">{t(lang, 'colDateMod')}</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[140px]">
                {t(lang, 'colDesigner')}
              </th>
              <th className="p-2.5 text-center w-16">{t(lang, 'colActions')}</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200">
            {sections.map((sec, sIdx) => {
              const isCollapsed = !!collapsed[sec.id];
              const secDone = sec.items.filter((i) => i.status === 'Выполнено').length;

              const visibleItems = sec.items
                .map((item, originalIdx) => ({ item, originalIdx }))
                .filter(({ item }) => {
                  const itemTitle = item.title || (item as any).name || (item as any).text || '';
                  if (
                    filterText.trim() &&
                    !itemTitle.toLowerCase().includes(filterText.trim().toLowerCase()) &&
                    !(item.note || '').toLowerCase().includes(filterText.trim().toLowerCase())
                  ) {
                    return false;
                  }
                  if (filterStatus === '__empty__' && (item.status || '') !== '') return false;
                  if (
                    filterStatus !== 'all' &&
                    filterStatus !== '__empty__' &&
                    item.status !== filterStatus
                  ) {
                    return false;
                  }
                  if (
                    filterPriority.trim() &&
                    !(item.priority || '')
                      .toLowerCase()
                      .includes(filterPriority.trim().toLowerCase())
                  ) {
                    return false;
                  }
                  if (filterDesigner !== 'all' && item.responsibleName !== filterDesigner) {
                    return false;
                  }
                  return true;
                });

              if (hasActiveFilter && visibleItems.length === 0) return null;

              return (
                <React.Fragment key={sec.id}>
                  {/* Заголовок раздела */}
                  <tr className="bg-slate-100/90 border-y border-slate-200">
                    <td className="p-2 border-r border-slate-200 text-center font-extrabold text-indigo-700">
                      {sIdx + 1}
                    </td>
                    <td colSpan={4} className="p-2 border-r border-slate-200">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsed((prev) => ({ ...prev, [sec.id]: !prev[sec.id] }))
                          }
                          className="text-slate-600 hover:text-slate-900"
                        >
                          {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        </button>
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) => {
                            const next = sections.map((s) =>
                              s.id === sec.id ? { ...s, title: e.target.value } : s
                            );
                            onChange(next);
                          }}
                          className="font-extrabold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none flex-1"
                        />
                        <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-600">
                          {secDone}/{sec.items.length}
                        </span>
                      </div>
                    </td>
                    <td colSpan={2} className="p-2 border-r border-slate-200 text-right">
                      <button
                        type="button"
                        onClick={() => handleAddItem(sec.id)}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-[11px]"
                      >
                        {t(lang, 'addItemToSection')} {sIdx + 1}
                      </button>
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => deleteSection(sec.id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>

                  {/* Пункты раздела */}
                  {!isCollapsed &&
                    visibleItems.map(({ item, originalIdx }) => {
                      const isDone = item.status === 'Выполнено';
                      const displayTitle =
                        item.title || (item as any).name || (item as any).text || '';
                      return (
                        <tr key={item.id} className="align-top hover:bg-slate-50/80">
                          <td className="p-2 border-r border-slate-100 text-center font-mono text-slate-500">
                            {sIdx + 1}.{originalIdx + 1}
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={isDone}
                                onChange={() =>
                                  updateItem(sec.id, item.id, {
                                    status: isDone ? '' : 'Выполнено',
                                  })
                                }
                                className="mt-1 rounded text-indigo-600 cursor-pointer"
                              />
                              <textarea
                                rows={1}
                                value={displayTitle}
                                onChange={(e) =>
                                  updateItem(sec.id, item.id, { title: e.target.value })
                                }
                                className={`w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded p-1 resize-y ${
                                  isDone ? 'line-through text-slate-400' : 'text-slate-800'
                                }`}
                              />
                            </div>
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <select
                              value={item.status || ''}
                              onChange={(e) =>
                                updateItem(sec.id, item.id, {
                                  status: e.target.value as ChecklistItemStatus,
                                })
                              }
                              className={`w-full px-2 py-1 rounded-lg border font-bold text-[11px] cursor-pointer ${statusSelectStyle(
                                item.status || ''
                              )}`}
                            >
                              {CHECKLIST_STATUSES.map((st) => (
                                <option key={st || 'empty'} value={st} className="bg-white text-slate-900">
                                  {st === '' ? '—' : st}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Ручной ввод приоритета */}
                          <td className="p-2 border-r border-slate-100">
                            <input
                              type="text"
                              list="checklist-priority-suggestions"
                              value={item.priority || ''}
                              onChange={(e) =>
                                updateItem(sec.id, item.id, { priority: e.target.value })
                              }
                              placeholder="—"
                              className="w-full px-2 py-1 bg-white border border-slate-200 hover:border-slate-300 focus:border-indigo-500 rounded-lg text-center font-bold text-slate-800"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <textarea
                              rows={1}
                              value={item.note || ''}
                              onChange={(e) =>
                                updateItem(sec.id, item.id, { note: e.target.value })
                              }
                              placeholder="Комментарий..."
                              className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded p-1 text-slate-600"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100 font-mono text-slate-500">
                            {item.updatedAt || '—'}
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <input
                              type="text"
                              value={item.responsibleName || ''}
                              onChange={(e) =>
                                updateItem(sec.id, item.id, { responsibleName: e.target.value })
                              }
                              className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded px-1.5 py-0.5 font-medium text-slate-700"
                            />
                          </td>

                          <td className="p-2 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                title="Добавить подпункт ниже"
                                onClick={() => handleAddItem(sec.id)}
                                className="text-indigo-500 hover:text-indigo-700"
                              >
                                <CornerDownRight size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteItem(sec.id, item.id)}
                                className="text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
