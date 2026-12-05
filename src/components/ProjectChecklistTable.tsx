import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  CornerDownRight,
  ListChecks,
} from 'lucide-react';
import {
  ChecklistItemStatus,
  ProjectChecklistSection,
  ProjectChecklistPoint,
  ProjectChecklistSubItem,
} from '../types';

interface ProjectChecklistTableProps {
  sections: ProjectChecklistSection[];
  actorName: string;
  onChange: (nextSections: ProjectChecklistSection[], logMessage?: string) => void;
}

const CHECKLIST_STATUSES: ChecklistItemStatus[] = [
  'В работе',
  'Выполнено',
  'HOLD',
  'Необходимо откорректировать',
];

const PRIORITIES = ['—', 'P0', 'P1', 'P2', 'P3', 'P4', 'P5'];

const DEFAULT_TEMPLATE_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: 'ДАННЫЕ ДЛЯ ПРОЕКТИРОВАНИЯ',
    items: [
      'Проверка уровней: 0.00 здание / благоустройство / инфраструктура / тротуар, дорога / мусорная комната',
      'Нанесение деревьев на сохранение',
      'Маркировка толщины стяжки согласно архитектуре',
      'Первый лист',
      'Подготовка городской инфраструктуры на масштабе 1:250',
      'Подготовка городской инфраструктуры на масштабе 1:100',
      'Маркировка электрического кабеля',
      'Проверка резервуаров воды',
    ],
  },
  {
    title: 'ЛИСТЫ',
    items: [
      'Лист Meeting',
      'Лист Connections',
      'Лист Hagasha',
      'Листы SDWF',
      'Листы SD',
      'Листы WF',
      'Листы SPR',
      'Лист DTL-WF',
      'Лист DTL-SD',
      'Подготовка Drawing Index',
    ],
  },
  {
    title: 'REVIT',
    items: [
      'Настройка видов в масштабе 1:100',
      'Настройка видов в масштабе 1:50',
    ],
  },
  {
    title: 'ПОДКЛЮЧЕНИЕ УЧАСТКА К ГОРОДСКИМ СЕТЯМ',
    items: [
      'Подключение к городскому водопроводу',
      'Подключение к городской канализации',
    ],
  },
  {
    title: 'УПРАВЛЕНИЕ ПОВЕРХНОСТНЫМ ЛИВНЕВЫМ СТОКОМ',
    items: [
      'Ознакомление с отчетом гидролога',
      'Подготовка схемы управления поверхностным стоком',
      'Конечное решение по ливневым колодцам на плане',
    ],
  },
  {
    title: 'ВЕРТИКАЛИ',
    items: [
      'Расстановка стояков канализации',
      'Расстановка сепарейтов',
      'Подъем фановых стояков до крыши',
      'Расстановка стояков грязной воды',
      'Расстановка стояков ливневой канализации от крыш',
      'Расстановка стояков ливневой канализации от балконов',
      'Дренаж сада',
      'Сантехнический шкаф (расстановка и маркировка труб, проверка места и размеров, расстановка оборудования)',
      'Расстановка пожарного райзера на лестничной клетке + кран',
      'Райзеры воды, пожаротушения, спринклеров и их оборудование вне сантехнического шкафа',
      'Расстановка райзеров горячей воды',
      'Расстановка бойллеров',
      'Расстановка стояков для дренажа газа',
      'Расстановка стояков для промышленной канализации',
    ],
  },
  {
    title: 'РАССТАНОВКА СОЛНЕЧНЫХ ПАНЕЛЕЙ',
    items: ['Расстановка солнечных панелей'],
  },
  {
    title: 'СБОР И ПРОКЛАДКА ТРУБ ПОД ПОТОЛКОМ',
    items: [
      'Прокладка труб канализации',
      'Прокладка труб грязной воды',
      'Прокладка труб ливневой канализации от крыш и балконов',
      'Прокладка труб ливневой канализации от благоустройства',
      'Прокладка магистральных труб воды, пожаротушения, спринклеров',
      'Прокладка напорных труб от насосных приямков',
      'Прокладка труб промышленной канализации',
    ],
  },
  {
    title: 'ДРЕНАЖ ПОДВАЛА',
    items: [
      'Дренажный ливневой лоток на рампе',
      'Дренажные лотки грязной канализации',
      'Трассировка труб под полом подвала',
      'Дренажные колодцы',
    ],
  },
  {
    title: 'НАСОСНЫЕ ПРИЯМКИ И ОБОРУДОВАНИЕ ДЛЯ НИХ',
    items: [
      'Определение местоположения канализационных насосных приямков и их оборудования',
      'Определение параметров для канализационных насосов (производительность, давление, электрическая нагрузка)',
      'Определение местоположения ливневых насосных приямков и их оборудования',
      'Определение параметров для ливневых насосов (производительность, давление, электрическая нагрузка)',
      'Определение местоположения насосных приямков грязной воды и их оборудования',
      'Определение параметров для насосов грязной воды (производительность, давление, электрическая нагрузка)',
      'Сбор электрических нагрузок для электрика',
    ],
  },
  {
    title: 'УЗЛЫ',
    items: [
      'Узел ММ-01',
      'Узел ММ-02',
      'Узел WFP',
      'Узел SG',
      'Узел SDP',
      'Узел WI',
      'Профиль канализации',
      'Профиль ливневой канализации',
      'Узел жироуловителя',
    ],
  },
  {
    title: 'СХЕМЫ',
    items: [
      'Схема воды',
      'Схема канализации',
      'Схема дождевой канализации',
    ],
  },
  {
    title: 'ПРОЕКТИРОВАНИЕ ВОДЫ В КВАРТИРАХ',
    items: [
      'Выбор материала труб в квартирах',
      'Расстановка точек воды в квартирах',
      'Трассировка труб воды к точкам',
    ],
  },
  {
    title: 'ПОДКЛЮЧЕНИЕ САН-ТЕХ ПРИБОРОВ К КАНАЛИЗАЦИИ',
    items: [
      'Материал труб для канализации',
      'Подключение приборов к стоякам канализации',
      'Подключение дренажа бойллеров',
      'Расстановка трапов в сантехнических шкафах и на мистор квиса',
      'Дренаж кондиционеров',
    ],
  },
  {
    title: 'ПОДКЛЮЧЕНИЕ ЛИВНЕВЫХ ТРАПОВ',
    items: [
      'Выбор материала труб для ливневой канализации',
      'Подключение ливневых трапов к стоякам ливневой канализации',
    ],
  },
  {
    title: 'СПРИНКЛЕРЫ',
    items: [
      'Расстановка спринклеров',
      'Трассировка труб',
      'Определение местоположения спринклерных станций',
      'Грубый гидравлический расчёт',
      'Подробный гидравлический расчёт',
    ],
  },
  {
    title: 'ГИЛЬЗЫ И ОТВЕРСТИЯ',
    items: [
      'Гильзы и отверстия для канализационных труб',
      'Гильзы и отверстия для грязных труб',
      'Гильзы и отверстия для ливневых труб',
      'Гильзы и отверстия для труб воды и пожарки',
      'Гильзы и отверстия для спринклерных труб',
      'Гильзы и отверстия для напорных систем',
    ],
  },
];

const todayStr = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const createDefaultProjectSections = (actorName = 'Система'): ProjectChecklistSection[] => {
  const now = todayStr();
  return DEFAULT_TEMPLATE_SECTIONS.map((sec, sIdx) => ({
    id: `sec_${Date.now()}_${sIdx}`,
    title: sec.title,
    collapsed: false,
    items: sec.items.map((text, iIdx) => ({
      id: `pt_${Date.now()}_${sIdx}_${iIdx}`,
      text,
      status: 'В работе',
      priority: '—',
      comment: '',
      updatedAt: now,
      updatedBy: actorName,
      subItems: [],
    })),
  }));
};

const statusBadgeStyle = (st: ChecklistItemStatus): string => {
  switch (st) {
    case 'Выполнено':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'В работе':
      return 'bg-sky-100 text-sky-800 border-sky-300';
    case 'HOLD':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'Необходимо откорректировать':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
};

export const ProjectChecklistTable: React.FC<ProjectChecklistTableProps> = ({
  sections,
  actorName,
  onChange,
}) => {
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [addingPointToSec, setAddingPointToSec] = useState<string | null>(null);
  const [newPointText, setNewPointText] = useState('');
  const [addingSubToPoint, setAddingSubToPoint] = useState<string | null>(null);
  const [newSubText, setNewSubText] = useState('');

  const handleAddSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionTitle.trim()) return;
    const next: ProjectChecklistSection[] = [
      ...sections,
      {
        id: `sec_${Date.now()}`,
        title: newSectionTitle.trim().toUpperCase(),
        collapsed: false,
        items: [],
      },
    ];
    onChange(next, `Добавил раздел чек-листа «${newSectionTitle.trim()}»`);
    setNewSectionTitle('');
  };

  const handleAddPoint = (secId: string) => {
    if (!newPointText.trim()) return;
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      const newItem: ProjectChecklistPoint = {
        id: `pt_${Date.now()}`,
        text: newPointText.trim(),
        status: 'В работе',
        priority: '—',
        comment: '',
        updatedAt: todayStr(),
        updatedBy: actorName,
        subItems: [],
      };
      return { ...sec, collapsed: false, items: [...sec.items, newItem] };
    });
    onChange(next, `Добавил пункт в чек-лист: «${newPointText.trim()}»`);
    setNewPointText('');
    setAddingPointToSec(null);
  };

  const handleAddSubItem = (secId: string, pointId: string) => {
    if (!newSubText.trim()) return;
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      return {
        ...sec,
        items: sec.items.map((pt) => {
          if (pt.id !== pointId) return pt;
          const sub: ProjectChecklistSubItem = {
            id: `sub_${Date.now()}`,
            text: newSubText.trim(),
            status: 'В работе',
            priority: '—',
            comment: '',
            updatedAt: todayStr(),
            updatedBy: actorName,
          };
          return { ...pt, subItems: [...(pt.subItems || []), sub] };
        }),
      };
    });
    onChange(next, `Добавил подпункт в чек-лист: «${newSubText.trim()}»`);
    setNewSubText('');
    setAddingSubToPoint(null);
  };

  const updatePoint = (
    secId: string,
    pointId: string,
    patch: Partial<ProjectChecklistPoint>,
    logMsg?: string
  ) => {
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      return {
        ...sec,
        items: sec.items.map((pt) =>
          pt.id === pointId
            ? {
                ...pt,
                ...patch,
                updatedAt: todayStr(),
                updatedBy: actorName,
              }
            : pt
        ),
      };
    });
    onChange(next, logMsg);
  };

  const updateSubItem = (
    secId: string,
    pointId: string,
    subId: string,
    patch: Partial<ProjectChecklistSubItem>,
    logMsg?: string
  ) => {
    const next = sections.map((sec) => {
      if (sec.id !== secId) return sec;
      return {
        ...sec,
        items: sec.items.map((pt) => {
          if (pt.id !== pointId) return pt;
          return {
            ...pt,
            subItems: (pt.subItems || []).map((sub) =>
              sub.id === subId
                ? {
                    ...sub,
                    ...patch,
                    updatedAt: todayStr(),
                    updatedBy: actorName,
                  }
                : sub
            ),
          };
        }),
      };
    });
    onChange(next, logMsg);
  };

  const totalPoints = sections.reduce((acc, s) => acc + s.items.length, 0);
  const donePoints = sections.reduce(
    (acc, s) => acc + s.items.filter((i) => i.status === 'Выполнено').length,
    0
  );

  return (
    <div className="space-y-3 text-xs">
      {/* Панель управления чек-листом */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-slate-800">
            Чек-лист проекта ({donePoints} / {totalPoints} выполнено)
          </span>
          {sections.length === 0 && (
            <button
              type="button"
              onClick={() =>
                onChange(
                  createDefaultProjectSections(actorName),
                  'Загрузил стандартный чек-лист SUP (17 разделов)'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              <ListChecks size={14} /> Загрузить шаблон SUP (17 разделов)
            </button>
          )}
        </div>

        {/* Добавить новый раздел (напр. для разбития проекта по корпусам/зонам) */}
        <form onSubmit={handleAddSection} className="flex items-center gap-2">
          <input
            type="text"
            value={newSectionTitle}
            onChange={(e) => setNewSectionTitle(e.target.value)}
            placeholder="Новый раздел (напр. Блок А / Корпус 2)..."
            className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl min-w-[230px]"
          />
          <button
            type="submit"
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1 shrink-0"
          >
            <Plus size={14} /> Раздел
          </button>
        </form>
      </div>

      {/* Таблица чек-листа */}
      <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white shadow-2xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-900 text-white text-[10px] uppercase">
              <th className="p-2.5 border-r border-slate-700 w-20 text-center">№</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[280px]">Раздел / задача</th>
              <th className="p-2.5 border-r border-slate-700 w-44">Статус</th>
              <th className="p-2.5 border-r border-slate-700 w-24 text-center">Приоритет</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[200px]">Комментарий</th>
              <th className="p-2.5 border-r border-slate-700 w-28 text-center">Дата изм.</th>
              <th className="p-2.5 border-r border-slate-700 min-w-[140px]">Проектировщик</th>
              <th className="p-2.5 text-center w-16">Действ.</th>
            </tr>
          </thead>

          <tbody>
            {sections.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-slate-400">
                  Чек-лист пуст. Нажми <b>«Загрузить шаблон SUP»</b> или добавь свой раздел выше.
                </td>
              </tr>
            ) : (
              sections.map((sec, sIdx) => {
                const secNum = sIdx + 1;
                const secDone = sec.items.filter((i) => i.status === 'Выполнено').length;
                return (
                  <React.Fragment key={sec.id}>
                    {/* Заголовок раздела */}
                    <tr className="bg-slate-100/95 border-y border-slate-300">
                      <td className="p-2 border-r border-slate-200 text-center font-extrabold text-indigo-800">
                        {secNum}
                      </td>
                      <td colSpan={6} className="p-2 border-r border-slate-200">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onChange(
                                  sections.map((s) =>
                                    s.id === sec.id ? { ...s, collapsed: !s.collapsed } : s
                                  )
                                )
                              }
                              className="text-slate-600 hover:text-slate-900"
                            >
                              {sec.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                            </button>
                            <input
                              type="text"
                              value={sec.title}
                              onChange={(e) =>
                                onChange(
                                  sections.map((s) =>
                                    s.id === sec.id ? { ...s, title: e.target.value } : s
                                  )
                                )
                              }
                              className="font-extrabold text-slate-900 uppercase bg-transparent border-b border-transparent hover:border-slate-400 focus:border-indigo-600 focus:outline-none min-w-[260px]"
                            />
                            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-600">
                              {secDone}/{sec.items.length}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setAddingPointToSec(sec.id);
                              setNewPointText('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 font-bold border border-indigo-200 text-[11px]"
                          >
                            <Plus size={12} /> Пункт в раздел {secNum}
                          </button>
                        </div>
                      </td>
                      <td className="p-2 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Удалить раздел «${sec.title}» целиком?`)) {
                              onChange(
                                sections.filter((s) => s.id !== sec.id),
                                `Удалил раздел чек-листа «${sec.title}»`
                              );
                            }
                          }}
                          className="text-slate-400 hover:text-rose-600"
                          title="Удалить раздел"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>

                    {/* Строка быстрого добавления нового пункта внутрь раздела */}
                    {addingPointToSec === sec.id && (
                      <tr className="bg-indigo-50/70 border-b border-indigo-200">
                        <td className="p-2 text-center font-mono text-indigo-700 font-bold">
                          {secNum}.{sec.items.length + 1}
                        </td>
                        <td colSpan={7} className="p-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={newPointText}
                              onChange={(e) => setNewPointText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddPoint(sec.id);
                                }
                              }}
                              placeholder="Введите название нового пункта..."
                              className="flex-1 px-2.5 py-1 bg-white border border-indigo-300 rounded-lg"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddPoint(sec.id)}
                              className="bg-indigo-600 text-white px-3 py-1 rounded-lg font-bold"
                            >
                              Добавить
                            </button>
                            <button
                              type="button"
                              onClick={() => setAddingPointToSec(null)}
                              className="px-2 py-1 text-slate-500 hover:text-slate-800"
                            >
                              Отмена
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* Пункты раздела (1.1, 1.2...) */}
                    {!sec.collapsed &&
                      sec.items.map((pt, pIdx) => {
                        const ptNum = `${secNum}.${pIdx + 1}`;
                        const isDone = pt.status === 'Выполнено';
                        return (
                          <React.Fragment key={pt.id}>
                            <tr
                              className={`border-b border-slate-200 align-top transition-colors hover:bg-slate-50 ${
                                isDone ? 'bg-emerald-50/25' : ''
                              }`}
                            >
                              {/* № */}
                              <td className="p-2 border-r border-slate-100 text-center font-mono font-bold text-slate-500">
                                {ptNum}
                              </td>

                              {/* Раздел / задача */}
                              <td className="p-2 border-r border-slate-100">
                                <div className="flex items-start gap-2">
                                  <input
                                    type="checkbox"
                                    checked={isDone}
                                    onChange={() => {
                                      const nextStatus: ChecklistItemStatus = isDone
                                        ? 'В работе'
                                        : 'Выполнено';
                                      updatePoint(
                                        sec.id,
                                        pt.id,
                                        { status: nextStatus },
                                        `Отметил пункт ${ptNum} (${pt.text}) как «${nextStatus}»`
                                      );
                                    }}
                                    className="mt-1 w-4 h-4 rounded text-indigo-600 cursor-pointer shrink-0"
                                  />
                                  <textarea
                                    rows={pt.text.length > 75 ? 2 : 1}
                                    value={pt.text}
                                    onChange={(e) =>
                                      updatePoint(sec.id, pt.id, { text: e.target.value })
                                    }
                                    className={`w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded px-1 py-0.5 ${
                                      isDone
                                        ? 'line-through text-slate-400'
                                        : 'text-slate-900 font-medium'
                                    }`}
                                  />
                                </div>
                              </td>

                              {/* Статус */}
                              <td className="p-2 border-r border-slate-100">
                                <select
                                  value={pt.status}
                                  onChange={(e) =>
                                    updatePoint(
                                      sec.id,
                                      pt.id,
                                      { status: e.target.value as ChecklistItemStatus },
                                      `Изменил статус пункта ${ptNum} на «${e.target.value}»`
                                    )
                                  }
                                  className={`w-full px-2 py-1 rounded-lg border font-bold text-[11px] cursor-pointer ${statusBadgeStyle(
                                    pt.status
                                  )}`}
                                >
                                  {CHECKLIST_STATUSES.map((st) => (
                                    <option key={st} value={st} className="bg-white text-slate-900">
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </td>

                              {/* Приоритет */}
                              <td className="p-2 border-r border-slate-100 text-center">
                                <select
                                  value={pt.priority || '—'}
                                  onChange={(e) =>
                                    updatePoint(sec.id, pt.id, { priority: e.target.value })
                                  }
                                  className="w-full px-1.5 py-1 rounded-lg border border-slate-200 bg-white font-bold text-center"
                                >
                                  {PRIORITIES.map((pr) => (
                                    <option key={pr} value={pr}>
                                      {pr}
                                    </option>
                                  ))}
                                </select>
                              </td>

                              {/* Комментарий */}
                              <td className="p-2 border-r border-slate-100">
                                <textarea
                                  rows={1}
                                  value={pt.comment || ''}
                                  onChange={(e) =>
                                    updatePoint(sec.id, pt.id, { comment: e.target.value })
                                  }
                                  placeholder="Комментарий..."
                                  className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded px-1.5 py-0.5 text-slate-700"
                                />
                              </td>

                              {/* Дата изменения */}
                              <td className="p-2 border-r border-slate-100 text-center font-mono text-[11px] text-slate-500">
                                {pt.updatedAt || '—'}
                              </td>

                              {/* Имя проектировщика, который внёс изменение */}
                              <td className="p-2 border-r border-slate-100 text-[11px] font-semibold text-slate-700">
                                {pt.updatedBy || '—'}
                              </td>

                              {/* Кнопки: + подпункт и удалить */}
                              <td className="p-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAddingSubToPoint(pt.id);
                                      setNewSubText('');
                                    }}
                                    title="Добавить подпункт (например, по этажам или корпусам)"
                                    className="p-1 rounded text-indigo-600 hover:bg-indigo-50"
                                  >
                                    <CornerDownRight size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onChange(
                                        sections.map((s) =>
                                          s.id === sec.id
                                            ? {
                                                ...s,
                                                items: s.items.filter((item) => item.id !== pt.id),
                                              }
                                            : s
                                        ),
                                        `Удалил пункт ${ptNum} из чек-листа`
                                      )
                                    }
                                    title="Удалить пункт"
                                    className="p-1 rounded text-slate-400 hover:text-rose-600"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Добавление нового подпункта (1.1.1) */}
                            {addingSubToPoint === pt.id && (
                              <tr className="bg-sky-50/70 border-b border-sky-200">
                                <td className="p-2 text-center font-mono text-[11px] text-sky-700 font-bold">
                                  {ptNum}.{(pt.subItems || []).length + 1}
                                </td>
                                <td colSpan={7} className="p-2 pl-8">
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={newSubText}
                                      onChange={(e) => setNewSubText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleAddSubItem(sec.id, pt.id);
                                        }
                                      }}
                                      placeholder="Подпункт (напр. Корпус А / Подвал -1 / Этаж 1-5)..."
                                      className="flex-1 px-2.5 py-1 bg-white border border-sky-300 rounded-lg"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleAddSubItem(sec.id, pt.id)}
                                      className="bg-sky-600 text-white px-3 py-1 rounded-lg font-bold"
                                    >
                                      + Подпункт
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setAddingSubToPoint(null)}
                                      className="px-2 py-1 text-slate-500"
                                    >
                                      Отмена
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}

                            {/* Подпункты (1.1.1, 1.1.2...) */}
                            {(pt.subItems || []).map((sub, subIdx) => {
                              const subNum = `${ptNum}.${subIdx + 1}`;
                              const subDone = sub.status === 'Выполнено';
                              return (
                                <tr
                                  key={sub.id}
                                  className={`border-b border-slate-100 align-top bg-slate-50/50 hover:bg-slate-100/70 ${
                                    subDone ? 'bg-emerald-50/20' : ''
                                  }`}
                                >
                                  <td className="p-2 border-r border-slate-100 text-center font-mono text-[11px] text-slate-400">
                                    {subNum}
                                  </td>
                                  <td className="p-2 border-r border-slate-100 pl-8">
                                    <div className="flex items-start gap-2">
                                      <input
                                        type="checkbox"
                                        checked={subDone}
                                        onChange={() =>
                                          updateSubItem(sec.id, pt.id, sub.id, {
                                            status: subDone ? 'В работе' : 'Выполнено',
                                          })
                                        }
                                        className="mt-1 w-3.5 h-3.5 rounded text-indigo-600 cursor-pointer shrink-0"
                                      />
                                      <input
                                        type="text"
                                        value={sub.text}
                                        onChange={(e) =>
                                          updateSubItem(sec.id, pt.id, sub.id, {
                                            text: e.target.value,
                                          })
                                        }
                                        className={`w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded px-1 py-0.5 text-[11px] ${
                                          subDone ? 'line-through text-slate-400' : 'text-slate-700'
                                        }`}
                                      />
                                    </div>
                                  </td>
                                  <td className="p-2 border-r border-slate-100">
                                    <select
                                      value={sub.status}
                                      onChange={(e) =>
                                        updateSubItem(sec.id, pt.id, sub.id, {
                                          status: e.target.value as ChecklistItemStatus,
                                        })
                                      }
                                      className={`w-full px-2 py-0.5 rounded-lg border font-bold text-[10px] ${statusBadgeStyle(
                                        sub.status
                                      )}`}
                                    >
                                      {CHECKLIST_STATUSES.map((st) => (
                                        <option
                                          key={st}
                                          value={st}
                                          className="bg-white text-slate-900"
                                        >
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="p-2 border-r border-slate-100 text-center">
                                    <select
                                      value={sub.priority || '—'}
                                      onChange={(e) =>
                                        updateSubItem(sec.id, pt.id, sub.id, {
                                          priority: e.target.value,
                                        })
                                      }
                                      className="w-full px-1 py-0.5 rounded border border-slate-200 bg-white font-bold text-[10px] text-center"
                                    >
                                      {PRIORITIES.map((pr) => (
                                        <option key={pr} value={pr}>
                                          {pr}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={sub.comment || ''}
                                      onChange={(e) =>
                                        updateSubItem(sec.id, pt.id, sub.id, {
                                          comment: e.target.value,
                                        })
                                      }
                                      placeholder="Комментарий..."
                                      className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded px-1 py-0.5 text-[11px]"
                                    />
                                  </td>
                                  <td className="p-2 border-r border-slate-100 text-center font-mono text-[10px] text-slate-400">
                                    {sub.updatedAt || '—'}
                                  </td>
                                  <td className="p-2 border-r border-slate-100 text-[10px] font-semibold text-slate-600">
                                    {sub.updatedBy || '—'}
                                  </td>
                                  <td className="p-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChange(
                                          sections.map((s) =>
                                            s.id === sec.id
                                              ? {
                                                  ...s,
                                                  items: s.items.map((item) =>
                                                    item.id === pt.id
                                                      ? {
                                                          ...item,
                                                          subItems: (item.subItems || []).filter(
                                                            (sb) => sb.id !== sub.id
                                                          ),
                                                        }
                                                      : item
                                                  ),
                                                }
                                              : s
                                          )
                                        )
                                      }
                                      className="p-1 text-slate-400 hover:text-rose-600"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
