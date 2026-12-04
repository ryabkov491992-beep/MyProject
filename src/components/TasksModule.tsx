import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Search,
  Trash2,
  X,
  Image as ImageIcon,
  Calendar,
  Clock,
  CheckCircle2,
  Link2,
  FolderOpen,
  User,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  HelpCircle,
  Send,
  ClipboardCheck,
} from 'lucide-react';
import { doc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { db, writeAuditLog, compressScreenshotWebP } from '../firebase';
import {
  LangCode,
  UserProfile,
  EngineeringTask,
  TaskStatus,
  ReviewStatus,
  DistributionStatus,
  TaskLinkItem,
  TaskSubItem,
  TaskDailyLog,
} from '../types';
import { ProjectRecord, MeetingRecord } from '../App';

interface TasksModuleProps {
  lang: LangCode;
  currentUser: UserProfile;
  users: UserProfile[];
  projects: ProjectRecord[];
  meetings: MeetingRecord[];
  tasks: EngineeringTask[];
  selectedTaskId: string;
  setSelectedTaskId: (id: string) => void;
  onPreviewImage: (src: string) => void;
}

const TASK_STATUSES: TaskStatus[] = [
  'в работе',
  'на паузе',
  'проверка',
  'выдача',
  'выполнено',
  'отменено',
];

const REVIEW_STATUSES: ReviewStatus[] = ['', 'в работе', 'есть замечания', 'принято'];
const DISTRIBUTION_STATUSES: DistributionStatus[] = ['', 'готовится', 'выдано', 'обновлено'];
const EXPORT_FORMATS = ['PDF', 'DWF', 'DWG', 'IFC', 'NWC', 'Report'];
const LINK_DISCIPLINES = ['Архитектура', 'Конструкции', 'HVAC', 'Электрика', 'Генплан', 'BIM'];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const priorityPillClass = (p: number): string => {
  if (p === 0) return 'bg-amber-200 text-amber-950 border-amber-300';
  if (p === 1) return 'bg-rose-700 text-white border-rose-800';
  if (p === 2) return 'bg-orange-500 text-white border-orange-600';
  if (p <= 4) return 'bg-indigo-600 text-white border-indigo-700';
  return 'bg-slate-200 text-slate-800 border-slate-300';
};

const statusPillClass = (st: TaskStatus): string => {
  switch (st) {
    case 'выполнено':
      return 'bg-emerald-600 text-white';
    case 'в работе':
      return 'bg-orange-600 text-white';
    case 'на паузе':
      return 'bg-sky-700 text-white';
    case 'проверка':
      return 'bg-purple-600 text-white';
    case 'выдача':
      return 'bg-indigo-600 text-white';
    case 'отменено':
      return 'bg-slate-500 text-white';
    default:
      return 'bg-slate-600 text-white';
  }
};

interface PersonalTaskFilter {
  assigneeUid: string;
  projectNum: string;
  status: string;
  priority: string;
  search: string;
  hideCompleted: boolean;
}

export const TasksModule: React.FC<TasksModuleProps> = ({
  currentUser,
  users,
  projects,
  meetings,
  tasks,
  selectedTaskId,
  setSelectedTaskId,
  onPreviewImage,
}) => {
  const approvedUsers = useMemo(
    () => users.filter((u) => u.role === 'user' || u.role === 'admin'),
    [users]
  );

  const actorLabel = currentUser.fullName || currentUser.email;
  const filterStorageKey = `sup_task_filter_${currentUser.uid}`;

  // Персональный фильтр проектировщика с сохранением в localStorage
  const [filter, setFilter] = useState<PersonalTaskFilter>(() => {
    try {
      const saved = localStorage.getItem(filterStorageKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      assigneeUid: currentUser.uid,
      projectNum: 'all',
      status: 'all',
      priority: 'all',
      search: '',
      hideCompleted: false,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(filterStorageKey, JSON.stringify(filter));
    } catch {}
  }, [filter, filterStorageKey]);

  const [modalOpen, setModalOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<number, boolean>>({});

  // Локальные поля для добавления подзадачи, подшивки и ежедневного отчёта внутри модального окна
  const [newSubText, setNewSubText] = useState('');
  const [linkDiscipline, setLinkDiscipline] = useState('Архитектура');
  const [linkDate, setLinkDate] = useState(todayFormatted());
  const [linkScreenshots, setLinkScreenshots] = useState<string[]>([]);

  const [logDate, setLogDate] = useState(todayFormatted());
  const [logTime, setLogTime] = useState('');
  const [logTimeShots, setLogTimeShots] = useState<string[]>([]);
  const [logWork, setLogWork] = useState('');
  const [logWorkShots, setLogWorkShots] = useState<string[]>([]);
  const [logQuestions, setLogQuestions] = useState('');
  const [logQuestionShots, setLogQuestionShots] = useState<string[]>([]);

  const activeTask = useMemo(
    () => tasks.find((tk) => tk.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const compressFilesList = async (files: FileList | File[] | null): Promise<string[]> => {
    if (!files || files.length === 0) return [];
    const out: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.type.startsWith('image/')) continue;
      const raw = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(f);
      });
      if (raw) {
        out.push(await compressScreenshotWebP(raw));
      }
    }
    return out;
  };

  const handlePasteImages = async (
    e: React.ClipboardEvent,
    onImages: (urls: string[]) => void
  ) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      const urls = await compressFilesList(files);
      if (urls.length > 0) onImages(urls);
    }
  };

  // Создание новой задачи и мгновенное открытие карточки Airtable
  const handleCreateNewTask = async (defaultPriority = 1) => {
    const defaultProj =
      (filter.projectNum !== 'all'
        ? projects.find((p) => p.number === filter.projectNum)
        : projects[0]) || projects[0];
    const targetAssignee =
      (filter.assigneeUid !== 'all'
        ? approvedUsers.find((u) => u.uid === filter.assigneeUid)
        : currentUser) || currentUser;

    const id = `task_${Date.now()}`;
    const newTask: EngineeringTask = {
      id,
      projectId: defaultProj?.id || '',
      projectNum: defaultProj?.number || '',
      projectStage: defaultProj?.stage || 'WR',
      cadEnv: defaultProj?.cadEnv || 'Revit',
      title: 'Новая задача',
      description: '',
      priority: defaultPriority,
      assigneeUid: targetAssignee.uid,
      assigneeName: targetAssignee.fullName || targetAssignee.email,
      startDate: todayFormatted(),
      dueDate: '',
      dueReason: '',
      arcDate: '',
      constrDate: '',
      hvacDate: '',
      status: 'в работе',
      meetingIds: [],
      links: [],
      subTasks: [],
      formats: ['PDF', 'DWF'],
      workFilePath: defaultProj?.folderPath || '',
      dailyLogs: [],
      reviewerUid: '',
      reviewerName: '',
      reviewStatus: '',
      reviewDate: '',
      reviewNotes: '',
      reviewScreenshots: [],
      distributionStatus: '',
      distributedByName: '',
      distributionDate: '',
      distributedTo: '',
      distributionNotes: '',
      distributionScreenshots: [],
      createdByUid: currentUser.uid,
      createdByName: actorLabel,
      updatedByName: actorLabel,
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'tasks', id), newTask);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: actorLabel,
      projectNum: newTask.projectNum,
      action: `Создал задачу: ${newTask.title}`,
    });

    setSelectedTaskId(id);
    setModalOpen(true);
  };

  const updateTask = async (
    task: EngineeringTask,
    patch: Partial<EngineeringTask>,
    logAction?: string
  ) => {
    const updated: EngineeringTask = {
      ...task,
      ...patch,
      updatedByName: actorLabel,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'tasks', task.id), updated, { merge: true });
    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: actorLabel,
        projectNum: updated.projectNum,
        action: logAction,
      });
    }
  };

  // Привязка встречи к задаче -> автоматически переводит встречу в статус "в работе"
  const toggleMeetingLink = async (task: EngineeringTask, meeting: MeetingRecord) => {
    const exists = (task.meetingIds || []).includes(meeting.id);
    const nextIds = exists
      ? task.meetingIds.filter((id) => id !== meeting.id)
      : [...(task.meetingIds || []), meeting.id];

    await updateTask(task, { meetingIds: nextIds });

    if (!exists) {
      await updateDoc(doc(db, 'meetings', meeting.id), {
        status: 'в работе',
        resolved: false,
      });
    }
  };

  const handleAddDailyLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || (!logWork.trim() && !logQuestions.trim() && !logTime.trim())) return;

    const entry: TaskDailyLog = {
      id: `log_${Date.now()}`,
      date: logDate.trim() || todayFormatted(),
      timeSpent: logTime.trim(),
      timeScreenshots: logTimeShots,
      workDone: logWork.trim(),
      workScreenshots: logWorkShots,
      projectQuestions: logQuestions.trim(),
      questionScreenshots: logQuestionShots,
      authorUid: currentUser.uid,
      authorName: actorLabel,
      createdAt: new Date().toISOString(),
    };

    await updateTask(
      activeTask,
      { dailyLogs: [entry, ...(activeTask.dailyLogs || [])] },
      `Добавил отчёт за день (${entry.date}) по задаче «${activeTask.title}»`
    );

    setLogTime('');
    setLogTimeShots([]);
    setLogWork('');
    setLogWorkShots([]);
    setLogQuestions('');
    setLogQuestionShots([]);
  };

  // Фильтрация задач по персональному фильтру проектировщика
  const filteredTasks = useMemo(() => {
    return tasks.filter((tk) => {
      if (filter.assigneeUid !== 'all' && tk.assigneeUid !== filter.assigneeUid) return false;
      if (filter.projectNum !== 'all' && tk.projectNum !== filter.projectNum) return false;
      if (filter.status !== 'all' && tk.status !== filter.status) return false;
      if (filter.priority !== 'all' && String(tk.priority) !== filter.priority) return false;
      if (filter.hideCompleted && tk.status === 'выполнено') return false;
      if (filter.search.trim()) {
        const q = filter.search.toLowerCase();
        const hit =
          (tk.title || '').toLowerCase().includes(q) ||
          (tk.projectNum || '').toLowerCase().includes(q) ||
          (tk.assigneeName || '').toLowerCase().includes(q) ||
          (tk.description || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [tasks, filter]);

  // Группировка задач по приоритетам P0, P1, P2...
  const groupedByPriority = useMemo(() => {
    const map = new Map<number, EngineeringTask[]>();
    filteredTasks.forEach((tk) => {
      const p = Number.isFinite(tk.priority) ? tk.priority : 5;
      if (!map.has(p)) map.set(p, []);
      map.get(p)!.push(tk);
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [filteredTasks]);

  const totalLoggedHoursForTask = (tk: EngineeringTask) =>
    (tk.dailyLogs || []).reduce((acc, l) => {
      const m = (l.timeSpent || '').replace(',', '.').match(/(\d+(\.\d+)?)/);
      return acc + (m ? parseFloat(m[1]) : 0);
    }, 0);

  return (
    <div className="space-y-4 text-xs">
      {/* ПЕРСОНАЛЬНЫЙ ФИЛЬТР ПРОЕКТИРОВЩИКА (СОХРАНЯЕТСЯ АВТОМАТИЧЕСКИ) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-slate-700 font-bold pr-1">
            <SlidersHorizontal size={14} className="text-indigo-600" />
            <span>Мой фильтр:</span>
          </div>

          <select
            value={filter.assigneeUid}
            onChange={(e) => setFilter({ ...filter, assigneeUid: e.target.value })}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-semibold text-slate-800"
          >
            <option value="all">Все инженеры</option>
            {approvedUsers.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.fullName || u.email} {u.uid === currentUser.uid ? '(Я)' : ''}
              </option>
            ))}
          </select>

          <select
            value={filter.projectNum}
            onChange={(e) => setFilter({ ...filter, projectNum: e.target.value })}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
          >
            <option value="all">Все проекты</option>
            {projects.map((p) => (
              <option key={p.id} value={p.number}>
                #{p.number} — {p.name}
              </option>
            ))}
          </select>

          <select
            value={filter.status}
            onChange={(e) => setFilter({ ...filter, status: e.target.value })}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
          >
            <option value="all">Все статусы</option>
            {TASK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={filter.priority}
            onChange={(e) => setFilter({ ...filter, priority: e.target.value })}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-800"
          >
            <option value="all">Любой приоритет</option>
            {[0, 1, 2, 3, 4, 5, 6].map((p) => (
              <option key={p} value={String(p)}>
                P{p}
              </option>
            ))}
          </select>

          <div className="relative min-w-[180px]">
            <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              value={filter.search}
              onChange={(e) => setFilter({ ...filter, search: e.target.value })}
              placeholder="Поиск задачи..."
              className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-xl"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={filter.hideCompleted}
              onChange={(e) => setFilter({ ...filter, hideCompleted: e.target.checked })}
              className="rounded text-indigo-600"
            />
            <span>Скрыть выполненные</span>
          </label>
        </div>

        <button
          type="button"
          onClick={() => handleCreateNewTask(1)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-sm shadow-indigo-600/20 transition-all"
        >
          <Plus size={15} /> Новая задача
        </button>
      </div>

      {/* ТАБЛИЦА ЗАДАЧ ПО ОБРАЗЦУ AIRTABLE С ГРУППИРОВКОЙ ПО ПРИОРИТЕТАМ */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
              <th className="p-2.5 border-r border-slate-200 w-10 text-center">#</th>
              <th className="p-2.5 border-r border-slate-200 w-20">Project</th>
              <th className="p-2.5 border-r border-slate-200 w-24">Stage</th>
              <th className="p-2.5 border-r border-slate-200 w-40">User</th>
              <th className="p-2.5 border-r border-slate-200 min-w-[260px]">Task</th>
              <th className="p-2.5 border-r border-slate-200 w-16 text-center">Priority</th>
              <th className="p-2.5 border-r border-slate-200 w-28">Meeting</th>
              <th className="p-2.5 border-r border-slate-200 w-24">Start date</th>
              <th className="p-2.5 border-r border-slate-200 w-24">Due date</th>
              <th className="p-2.5 border-r border-slate-200 w-32">Status</th>
              <th className="p-2.5 border-r border-slate-200 w-20 text-center">Time</th>
              <th className="p-2.5 border-r border-slate-200 w-28">Review</th>
              <th className="p-2.5 w-28">Distribution</th>
            </tr>
          </thead>

          <tbody>
            {groupedByPriority.length === 0 ? (
              <tr>
                <td colSpan={13} className="p-10 text-center text-slate-400">
                  По текущему фильтру задач нет. Нажми <b>«+ Новая задача»</b> или сбрось фильтр.
                </td>
              </tr>
            ) : (
              groupedByPriority.map(([prio, groupTasks]) => {
                const collapsed = Boolean(collapsedGroups[prio]);
                return (
                  <React.Fragment key={prio}>
                    {/* Заголовок группы приоритета P0, P1... */}
                    <tr className="bg-slate-100/90 border-y border-slate-200">
                      <td colSpan={13} className="px-3 py-2">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({ ...prev, [prio]: !prev[prio] }))
                            }
                            className="text-slate-600 hover:text-slate-900"
                          >
                            {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                          </button>
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            PRIORITY
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${priorityPillClass(
                              prio
                            )}`}
                          >
                            P{prio}
                          </span>
                          <span className="text-[11px] font-bold text-slate-500">
                            {groupTasks.length}
                          </span>
                        </div>
                      </td>
                    </tr>

                    {!collapsed &&
                      groupTasks.map((tk, rowIdx) => {
                        const projObj = projects.find(
                          (p) => p.id === tk.projectId || p.number === tk.projectNum
                        );
                        const stageLabel = tk.projectStage || projObj?.stage || 'WR';
                        const hrs = totalLoggedHoursForTask(tk);
                        return (
                          <tr
                            key={tk.id}
                            onClick={() => {
                              setSelectedTaskId(tk.id);
                              setModalOpen(true);
                            }}
                            className="border-b border-slate-200 hover:bg-indigo-50/40 cursor-pointer transition-colors"
                          >
                            <td className="p-2 border-r border-slate-100 text-center text-slate-400 font-mono text-[11px]">
                              {rowIdx + 1}
                            </td>
                            <td className="p-2 border-r border-slate-100">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-extrabold text-slate-800">
                                {tk.projectNum || '—'}
                              </span>
                            </td>
                            <td className="p-2 border-r border-slate-100">
                              <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white font-bold text-[10px]">
                                {stageLabel}
                              </span>
                            </td>
                            <td className="p-2 border-r border-slate-100">
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-medium">
                                <span className="w-4 h-4 rounded-full bg-teal-500 text-white text-[9px] font-bold flex items-center justify-center">
                                  {(tk.assigneeName || 'U')[0].toUpperCase()}
                                </span>
                                <span className="truncate max-w-[110px]">{tk.assigneeName}</span>
                              </span>
                            </td>
                            <td className="p-2 border-r border-slate-100 font-semibold text-slate-900">
                              {tk.title}
                            </td>
                            <td className="p-2 border-r border-slate-100 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${priorityPillClass(
                                  tk.priority
                                )}`}
                              >
                                P{tk.priority}
                              </span>
                            </td>
                            <td className="p-2 border-r border-slate-100">
                              <div className="flex flex-wrap gap-1">
                                {(tk.meetingIds || []).map((mid, idx) => (
                                  <span
                                    key={mid}
                                    className="px-1.5 py-0.5 rounded-full bg-amber-200 text-amber-950 font-bold text-[10px]"
                                  >
                                    D{idx + 1}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="p-2 border-r border-slate-100 font-mono text-[11px] text-slate-600">
                              {tk.startDate || ''}
                            </td>
                            <td className="p-2 border-r border-slate-100 font-mono text-[11px] text-slate-700">
                              {tk.dueDate || ''}
                            </td>
                            <td
                              onClick={(e) => e.stopPropagation()}
                              className="p-2 border-r border-slate-100"
                            >
                              <select
                                value={tk.status}
                                onChange={(e) =>
                                  updateTask(
                                    tk,
                                    { status: e.target.value as TaskStatus },
                                    `Изменил статус задачи «${tk.title}» на «${e.target.value}»`
                                  )
                                }
                                className={`w-full px-2 py-1 rounded-full text-[11px] font-bold cursor-pointer ${statusPillClass(
                                  tk.status
                                )}`}
                              >
                                {TASK_STATUSES.map((st) => (
                                  <option key={st} value={st} className="bg-white text-slate-900">
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-2 border-r border-slate-100 text-center font-mono font-bold text-slate-700">
                              {hrs > 0 ? `${hrs}` : ''}
                            </td>
                            <td className="p-2 border-r border-slate-100">
                              {tk.reviewStatus && (
                                <span className="px-2 py-0.5 rounded-full bg-purple-600 text-white font-bold text-[10px]">
                                  {tk.reviewStatus}
                                </span>
                              )}
                            </td>
                            <td className="p-2">
                              {tk.distributionStatus && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                                  {tk.distributionStatus}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {/* Кнопка быстрого добавления задачи в эту группу приоритета */}
                    <tr className="border-b border-slate-200 bg-white">
                      <td colSpan={13} className="px-3 py-1">
                        <button
                          type="button"
                          onClick={() => handleCreateNewTask(prio)}
                          className="text-slate-400 hover:text-indigo-600 flex items-center gap-1 text-[11px] font-semibold"
                        >
                          <Plus size={13} /> Добавить задачу в P{prio}
                        </button>
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* МОДАЛЬНОЕ ОКНО КАРТОЧКИ ЗАДАЧИ В СТИЛЕ AIRTABLE */}
      {modalOpen && activeTask && (
        <div
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs z-40 flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-[#f8fafc] h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col"
          >
            {/* Верхняя панель модального окна */}
            <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-bold text-indigo-700">#{activeTask.projectNum || '—'}</span>
                <span>•</span>
                <span>Создал: {activeTask.createdByName || '—'}</span>
                {activeTask.updatedByName && (
                  <>
                    <span>•</span>
                    <span>Изменил: {activeTask.updatedByName}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`Удалить задачу «${activeTask.title}»?`)) {
                      await deleteDoc(doc(db, 'tasks', activeTask.id));
                      setModalOpen(false);
                    }
                  }}
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  title="Удалить задачу"
                >
                  <Trash2 size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Заголовок задачи (редактируемый) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
                <input
                  type="text"
                  value={activeTask.title}
                  onChange={(e) => updateTask(activeTask, { title: e.target.value })}
                  placeholder="Название задачи..."
                  className="w-full text-xl font-extrabold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none pb-1"
                />

                {/* Верхняя сводная карточка проекта и пути к рабочему файлу */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 mb-1">Проект</div>
                    <select
                      value={activeTask.projectId}
                      onChange={(e) => {
                        const p = projects.find((pr) => pr.id === e.target.value);
                        updateTask(activeTask, {
                          projectId: p?.id || '',
                          projectNum: p?.number || '',
                          projectStage: p?.stage || 'WR',
                          cadEnv: p?.cadEnv || 'Revit',
                          workFilePath: activeTask.workFilePath || p?.folderPath || '',
                        });
                      }}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded-lg font-extrabold text-slate-900"
                    >
                      <option value="">— Выбрать —</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.number} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 mb-1">Стадия (Step)</div>
                    <input
                      type="text"
                      value={activeTask.projectStage || ''}
                      onChange={(e) => updateTask(activeTask, { projectStage: e.target.value })}
                      className="w-full px-2.5 py-1 rounded-full bg-sky-500 text-white font-bold text-center"
                    />
                  </div>

                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 mb-1">Среда (AutoDesk)</div>
                    <input
                      type="text"
                      value={activeTask.cadEnv || ''}
                      onChange={(e) => updateTask(activeTask, { cadEnv: e.target.value })}
                      className="w-full px-2.5 py-1 rounded-full bg-fuchsia-600 text-white font-bold text-center"
                    />
                  </div>

                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 mb-1">Статус</div>
                    <select
                      value={activeTask.status}
                      onChange={(e) =>
                        updateTask(
                          activeTask,
                          { status: e.target.value as TaskStatus },
                          `Изменил статус задачи «${activeTask.title}» на «${e.target.value}»`
                        )
                      }
                      className={`w-full px-2.5 py-1 rounded-full font-bold text-center cursor-pointer ${statusPillClass(
                        activeTask.status
                      )}`}
                    >
                      {TASK_STATUSES.map((st) => (
                        <option key={st} value={st} className="bg-white text-slate-900">
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Путь к рабочему файлу вверху */}
                <div className="flex items-center gap-2 bg-indigo-50/60 border border-indigo-200/80 px-3 py-2 rounded-xl">
                  <FolderOpen size={15} className="text-indigo-600 shrink-0" />
                  <span className="font-bold text-slate-700 shrink-0">Рабочий файл:</span>
                  <input
                    type="text"
                    value={activeTask.workFilePath || ''}
                    onChange={(e) => updateTask(activeTask, { workFilePath: e.target.value })}
                    placeholder="Z:\Projects\1772\1772_SP_R24.rvt"
                    className="flex-1 bg-transparent font-mono text-indigo-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* Секция: Параметры задачи (Task details) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900">Параметры задачи</h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Исполнитель (User)
                    </label>
                    <select
                      value={activeTask.assigneeUid}
                      onChange={(e) => {
                        const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                        updateTask(activeTask, {
                          assigneeUid: u?.uid || '',
                          assigneeName: u ? u.fullName || u.email : '',
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl font-bold text-slate-800"
                    >
                      {approvedUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.fullName || u.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Приоритет (Priority)
                    </label>
                    <select
                      value={activeTask.priority}
                      onChange={(e) =>
                        updateTask(activeTask, { priority: Number(e.target.value) })
                      }
                      className={`w-full px-3 py-2 rounded-xl font-extrabold border ${priorityPillClass(
                        activeTask.priority
                      )}`}
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((p) => (
                        <option key={p} value={p} className="bg-white text-slate-900">
                          P{p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Start date
                    </label>
                    <input
                      type="text"
                      value={activeTask.startDate || ''}
                      onChange={(e) => updateTask(activeTask, { startDate: e.target.value })}
                      placeholder="dd/mm/yyyy"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Due date
                    </label>
                    <input
                      type="text"
                      value={activeTask.dueDate || ''}
                      onChange={(e) => updateTask(activeTask, { dueDate: e.target.value })}
                      placeholder="dd/mm/yyyy"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Due Reason
                    </label>
                    <input
                      type="text"
                      value={activeTask.dueReason || ''}
                      onChange={(e) => updateTask(activeTask, { dueReason: e.target.value })}
                      placeholder="Причина срока..."
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Arc</label>
                    <input
                      type="text"
                      value={activeTask.arcDate || ''}
                      onChange={(e) => updateTask(activeTask, { arcDate: e.target.value })}
                      placeholder="dd/mm/yyyy"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Constr
                    </label>
                    <input
                      type="text"
                      value={activeTask.constrDate || ''}
                      onChange={(e) => updateTask(activeTask, { constrDate: e.target.value })}
                      placeholder="dd/mm/yyyy"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">HVAC</label>
                    <input
                      type="text"
                      value={activeTask.hvacDate || ''}
                      onChange={(e) => updateTask(activeTask, { hvacDate: e.target.value })}
                      placeholder="dd/mm/yyyy"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                </div>

                {/* Подзадачи (Sub-Task) */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="font-bold text-slate-800">
                    Подзадачи / Чек-лист задачи ({(activeTask.subTasks || []).length})
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSubText}
                      onChange={(e) => setNewSubText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newSubText.trim()) {
                          e.preventDefault();
                          const next: TaskSubItem[] = [
                            ...(activeTask.subTasks || []),
                            {
                              id: `sub_${Date.now()}`,
                              text: newSubText.trim(),
                              done: false,
                              date: todayFormatted(),
                              author: actorLabel,
                            },
                          ];
                          updateTask(activeTask, { subTasks: next });
                          setNewSubText('');
                        }
                      }}
                      placeholder="Добавить пункт подзадачи..."
                      className="flex-1 px-3 py-1.5 border border-slate-300 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newSubText.trim()) return;
                        const next: TaskSubItem[] = [
                          ...(activeTask.subTasks || []),
                          {
                            id: `sub_${Date.now()}`,
                            text: newSubText.trim(),
                            done: false,
                            date: todayFormatted(),
                            author: actorLabel,
                          },
                        ];
                        updateTask(activeTask, { subTasks: next });
                        setNewSubText('');
                      }}
                      className="bg-indigo-600 text-white px-3.5 py-1.5 rounded-xl font-bold"
                    >
                      + Пункт
                    </button>
                  </div>

                  <div className="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                    {(activeTask.subTasks || []).length === 0 ? (
                      <div className="text-slate-400 text-center py-2">Подзадач пока нет.</div>
                    ) : (
                      activeTask.subTasks.map((sub, i) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/70"
                        >
                          <label className="flex items-center gap-2 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={sub.done}
                              onChange={() => {
                                const next = activeTask.subTasks.map((s, idx) =>
                                  idx === i ? { ...s, done: !s.done } : s
                                );
                                updateTask(activeTask, { subTasks: next });
                              }}
                              className="w-4 h-4 rounded text-indigo-600"
                            />
                            <span className={sub.done ? 'line-through text-slate-400' : 'text-slate-800'}>
                              {sub.text}
                            </span>
                            {sub.date && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                ({sub.date} • {sub.author})
                              </span>
                            )}
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                subTasks: activeTask.subTasks.filter((_, idx) => idx !== i),
                              })
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Дополнительная информация (More information) и форматы */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Дополнительная информация (More information)
                    </label>
                    <textarea
                      rows={2}
                      value={activeTask.description || ''}
                      onChange={(e) => updateTask(activeTask, { description: e.target.value })}
                      placeholder="Примечания и детали выполнения..."
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Форматы выдачи (Format)
                    </label>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {EXPORT_FORMATS.map((fmt) => {
                        const active = (activeTask.formats || []).includes(fmt);
                        return (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? activeTask.formats.filter((f) => f !== fmt)
                                : [...(activeTask.formats || []), fmt];
                              updateTask(activeTask, { formats: next });
                            }}
                            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border ${
                              active
                                ? 'bg-slate-800 text-white border-slate-800'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {fmt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Привязка к пунктам встреч (автоматически переводит встречу в статус "в работе") */}
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="font-bold text-slate-700">
                    Связанные пункты встреч (при привязке статус встречи меняется на «в работе»):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {meetings
                      .filter(
                        (m) =>
                          !activeTask.projectNum ||
                          m.projectNum === activeTask.projectNum ||
                          (activeTask.meetingIds || []).includes(m.id)
                      )
                      .slice(0, 12)
                      .map((m) => {
                        const linked = (activeTask.meetingIds || []).includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleMeetingLink(activeTask, m)}
                            className={`px-2.5 py-1 rounded-xl text-[11px] border font-medium transition-colors ${
                              linked
                                ? 'bg-amber-200 border-amber-400 text-amber-950 font-bold'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-amber-300'
                            }`}
                          >
                            {linked ? '✓ ' : '+ '}
                            {m.date}: {m.decisions.slice(0, 42)}
                          </button>
                        );
                      })}
                  </div>
                </div>
              </div>

              {/* Секция: Подшивки (Links) и Ежедневные отчёты (Work Progress) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Ход работы и актуальные подшивки
                  </h3>
                  <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg">
                    Всего часов: {totalLoggedHoursForTask(activeTask).toFixed(1)} ч
                  </span>
                </div>

                {/* Актуальные подшивки (Links) с поддержкой вставки скриншотов Ctrl+V */}
                <div
                  onPaste={(e) =>
                    handlePasteImages(e, (urls) =>
                      setLinkScreenshots((prev) => [...prev, ...urls])
                    )
                  }
                  className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5"
                >
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Link2 size={14} className="text-indigo-600" />
                    Актуальные подшивки (Links) — вставьте скрин через Ctrl+V прямо сюда
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={linkDiscipline}
                      onChange={(e) => setLinkDiscipline(e.target.value)}
                      className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-semibold"
                    >
                      {LINK_DISCIPLINES.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={linkDate}
                      onChange={(e) => setLinkDate(e.target.value)}
                      className="w-28 px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-mono"
                    />

                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:border-indigo-400 rounded-xl font-semibold text-indigo-700">
                      <ImageIcon size={14} />
                      <span>Скрин ({linkScreenshots.length}) или Ctrl+V</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const urls = await compressFilesList(e.target.files);
                          setLinkScreenshots((prev) => [...prev, ...urls]);
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        const item: TaskLinkItem = {
                          id: `lnk_${Date.now()}`,
                          discipline: linkDiscipline,
                          date: linkDate,
                          screenshots: linkScreenshots,
                        };
                        updateTask(activeTask, {
                          links: [...(activeTask.links || []), item],
                        });
                        setLinkScreenshots([]);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-bold"
                    >
                      + Link
                    </button>
                  </div>

                  {linkScreenshots.length > 0 && (
                    <div className="flex gap-1.5 flex-wrap">
                      {linkScreenshots.map((src, i) => (
                        <div key={i} className="relative">
                          <img
                            src={src}
                            alt="link"
                            className="w-14 h-10 object-cover rounded-lg border border-slate-300"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setLinkScreenshots((prev) => prev.filter((_, k) => k !== i))
                            }
                            className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5"
                          >
                            <X size={9} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {(activeTask.links || []).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {activeTask.links.map((lnk) => (
                        <div
                          key={lnk.id}
                          className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200"
                        >
                          <span className="font-bold text-slate-800">{lnk.discipline}</span>
                          <span className="font-mono text-slate-500">{lnk.date}</span>
                          {(lnk.screenshots || []).map((img, i) => (
                            <img
                              key={i}
                              src={img}
                              onClick={() => onPreviewImage(img)}
                              alt="lnk"
                              className="w-8 h-6 object-cover rounded cursor-zoom-in border"
                            />
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                links: activeTask.links.filter((l) => l.id !== lnk.id),
                              })
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ежедневный отчёт: Дата + Время (со скринами Ctrl+V) + Многострочное "Что сделано за день" + Многострочное "Есть вопросы по проекту" */}
                <form
                  onSubmit={handleAddDailyLog}
                  className="bg-emerald-50/60 border border-emerald-200 p-4 rounded-2xl space-y-3"
                >
                  <div className="font-bold text-emerald-950">
                    Ежедневные отчёты о работе по задаче ({(activeTask.dailyLogs || []).length})
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Дата
                      </label>
                      <input
                        type="text"
                        value={logDate}
                        onChange={(e) => setLogDate(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl font-mono"
                      />
                    </div>

                    {/* Поле Время с вставкой скриншотов прямо в это поле */}
                    <div
                      onPaste={(e) =>
                        handlePasteImages(e, (urls) =>
                          setLogTimeShots((prev) => [...prev, ...urls])
                        )
                      }
                    >
                      <label className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
                        <span>Время (вставьте скрин времени через Ctrl+V)</span>
                        <label className="cursor-pointer text-indigo-600 hover:underline flex items-center gap-1">
                          <ImageIcon size={12} /> + Фото ({logTimeShots.length})
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={async (e) => {
                              const urls = await compressFilesList(e.target.files);
                              setLogTimeShots((prev) => [...prev, ...urls]);
                            }}
                          />
                        </label>
                      </label>
                      <input
                        type="text"
                        value={logTime}
                        onChange={(e) => setLogTime(e.target.value)}
                        placeholder="Например: 3.5 ч (или Ctrl+V скрин)"
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl"
                      />
                      {logTimeShots.length > 0 && (
                        <div className="flex gap-1.5 mt-1.5 flex-wrap">
                          {logTimeShots.map((src, i) => (
                            <div key={i} className="relative">
                              <img
                                src={src}
                                onClick={() => onPreviewImage(src)}
                                alt="time"
                                className="w-12 h-9 object-cover rounded border"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setLogTimeShots((prev) => prev.filter((_, k) => k !== i))
                                }
                                className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5"
                              >
                                <X size={8} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Многострочное поле "Что сделано за день" со скриншотами */}
                  <div
                    onPaste={(e) =>
                      handlePasteImages(e, (urls) =>
                        setLogWorkShots((prev) => [...prev, ...urls])
                      )
                    }
                    className="space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-700">
                        Что сделано за день (многострочное поле + Ctrl+V для скриншотов)
                      </label>
                      <label className="cursor-pointer text-[11px] font-semibold text-indigo-600 hover:underline flex items-center gap-1">
                        <ImageIcon size={12} /> + Прикрепить скриншот ({logWorkShots.length})
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const urls = await compressFilesList(e.target.files);
                            setLogWorkShots((prev) => [...prev, ...urls]);
                          }}
                        />
                      </label>
                    </div>
                    <textarea
                      rows={3}
                      value={logWork}
                      onChange={(e) => setLogWork(e.target.value)}
                      placeholder="Подробно опишите выполненную работу за день..."
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl"
                    />
                    {logWorkShots.length > 0 && (
                      <div className="flex gap-1.5 flex-wrap">
                        {logWorkShots.map((src, i) => (
                          <div key={i} className="relative">
                            <img
                              src={src}
                              onClick={() => onPreviewImage(src)}
                              alt="work"
                              className="w-14 h-10 object-cover rounded border cursor-zoom-in"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setLogWorkShots((prev) => prev.filter((_, k) => k !== i))
                              }
                              className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5"
                            >
                              <X size={8} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Многострочное поле "Есть вопросы по проекту" со скриншотами */}
                  <div
                    onPaste={(e) =>
                      handlePasteImages(e, (urls) =>
                        setLogQuestionShots((prev) => [...prev, ...urls])
                      )
                    }
                    className="space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
                        <HelpCircle size={13} /> Есть вопросы по проекту (Ctrl+V для скриншотов)
                      </label>
                      <label className="cursor-pointer text-[11px] font-semibold text-amber-700 hover:underline flex items-center gap-1">
                        <ImageIcon size={12} /> + Скриншот вопроса ({logQuestionShots.length})
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const urls = await compressFilesList(e.target.files);
                            setLogQuestionShots((prev) => [...prev, ...urls]);
                          }}
                        />
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      value={logQuestions}
                      onChange={(e) => setLogQuestions(e.target.value)}
                      placeholder="Вопросы координатору / смежникам / архитектору..."
                      className="w-full p-2.5 bg-white border border-amber-300 rounded-xl"
                    />
                    {logQuestionShots.length > 0 && (
                      <div className="flex gap-1.5 flex-wrap">
                        {logQuestionShots.map((src, i) => (
                          <div key={i} className="relative">
                            <img
                              src={src}
                              onClick={() => onPreviewImage(src)}
                              alt="q"
                              className="w-14 h-10 object-cover rounded border cursor-zoom-in"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setLogQuestionShots((prev) => prev.filter((_, k) => k !== i))
                              }
                              className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5"
                            >
                              <X size={8} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-bold shadow-xs"
                    >
                      + Добавить день работы
                    </button>
                  </div>
                </form>

                {/* Список добавленных ежедневных отчётов */}
                {(activeTask.dailyLogs || []).length > 0 && (
                  <div className="space-y-2">
                    {activeTask.dailyLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-800">{log.date}</span>
                            {log.timeSpent && (
                              <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-bold">
                                {log.timeSpent}
                              </span>
                            )}
                            <span className="text-slate-500">• {log.authorName}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                dailyLogs: activeTask.dailyLogs.filter((l) => l.id !== log.id),
                              })
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        {log.workDone && (
                          <div className="whitespace-pre-line text-slate-800">{log.workDone}</div>
                        )}

                        {((log.workScreenshots || []).length > 0 ||
                          (log.timeScreenshots || []).length > 0) && (
                          <div className="flex flex-wrap gap-1.5">
                            {[...(log.timeScreenshots || []), ...(log.workScreenshots || [])].map(
                              (img, i) => (
                                <img
                                  key={i}
                                  src={img}
                                  onClick={() => onPreviewImage(img)}
                                  alt="shot"
                                  className="w-16 h-12 object-cover rounded-lg border cursor-zoom-in"
                                />
                              )
                            )}
                          </div>
                        )}

                        {log.projectQuestions && (
                          <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 whitespace-pre-line">
                            <b>Вопросы по проекту:</b> {log.projectQuestions}
                            {(log.questionScreenshots || []).length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {log.questionScreenshots.map((img, i) => (
                                  <img
                                    key={i}
                                    src={img}
                                    onClick={() => onPreviewImage(img)}
                                    alt="qshot"
                                    className="w-16 h-12 object-cover rounded border cursor-zoom-in"
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Секция: Проверка (Review) */}
              <div
                onPaste={(e) =>
                  handlePasteImages(e, (urls) =>
                    updateTask(activeTask, {
                      reviewScreenshots: [...(activeTask.reviewScreenshots || []), ...urls],
                    })
                  )
                }
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <ClipboardCheck size={16} className="text-purple-600" />
                  Проверка (Review)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-4 space-y-2.5 border-r border-slate-100 pr-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Status Review
                      </label>
                      <select
                        value={activeTask.reviewStatus || ''}
                        onChange={(e) =>
                          updateTask(activeTask, {
                            reviewStatus: e.target.value as ReviewStatus,
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold"
                      >
                        <option value="">— Не выбран —</option>
                        {REVIEW_STATUSES.filter(Boolean).map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Review by
                      </label>
                      <select
                        value={activeTask.reviewerUid || ''}
                        onChange={(e) => {
                          const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                          updateTask(activeTask, {
                            reviewerUid: u?.uid || '',
                            reviewerName: u ? u.fullName || u.email : '',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-slate-100 border border-slate-200 rounded-xl font-semibold"
                      >
                        <option value="">— Выбрать проверяющего —</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Review date
                      </label>
                      <input
                        type="text"
                        value={activeTask.reviewDate || ''}
                        onChange={(e) => updateTask(activeTask, { reviewDate: e.target.value })}
                        placeholder="dd/mm/yyyy"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-8 space-y-2.5">
                    <textarea
                      rows={3}
                      value={activeTask.reviewNotes || ''}
                      onChange={(e) => updateTask(activeTask, { reviewNotes: e.target.value })}
                      placeholder="Замечания по проверке..."
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {(activeTask.reviewScreenshots || []).map((img, i) => (
                        <div key={i} className="relative group">
                          <img
                            src={img}
                            onClick={() => onPreviewImage(img)}
                            alt="rev"
                            className="w-16 h-12 object-cover rounded-lg border cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                reviewScreenshots: activeTask.reviewScreenshots.filter(
                                  (_, k) => k !== i
                                ),
                              })
                            }
                            className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100"
                          >
                            <X size={9} />
                          </button>
                        </div>
                      ))}
                      <label className="cursor-pointer px-3 py-2 rounded-xl border border-dashed border-slate-300 text-slate-500 hover:text-indigo-600 hover:border-indigo-400 font-semibold">
                        + Прикрепить файлы или Ctrl+V
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const urls = await compressFilesList(e.target.files);
                            updateTask(activeTask, {
                              reviewScreenshots: [...(activeTask.reviewScreenshots || []), ...urls],
                            });
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Секция: Выдача (Distribution) */}
              <div
                onPaste={(e) =>
                  handlePasteImages(e, (urls) =>
                    updateTask(activeTask, {
                      distributionScreenshots: [
                        ...(activeTask.distributionScreenshots || []),
                        ...urls,
                      ],
                    })
                  )
                }
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Send size={16} className="text-emerald-600" />
                  Выдача документации (Distribution)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-4 space-y-2.5 border-r border-slate-100 pr-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Status Distribution
                      </label>
                      <select
                        value={activeTask.distributionStatus || ''}
                        onChange={(e) =>
                          updateTask(activeTask, {
                            distributionStatus: e.target.value as DistributionStatus,
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold"
                      >
                        <option value="">— Не выбран —</option>
                        {DISTRIBUTION_STATUSES.filter(Boolean).map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Distributed by
                      </label>
                      <input
                        type="text"
                        value={activeTask.distributedByName || ''}
                        onChange={(e) =>
                          updateTask(activeTask, { distributedByName: e.target.value })
                        }
                        placeholder="Кто выдал..."
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Distribution date
                      </label>
                      <input
                        type="text"
                        value={activeTask.distributionDate || ''}
                        onChange={(e) =>
                          updateTask(activeTask, { distributionDate: e.target.value })
                        }
                        placeholder="dd/mm/yyyy"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Distributed to
                      </label>
                      <input
                        type="text"
                        value={activeTask.distributedTo || ''}
                        onChange={(e) => updateTask(activeTask, { distributedTo: e.target.value })}
                        placeholder="Архитектор / BIM / Заказчик..."
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-8 space-y-2.5">
                    <textarea
                      rows={3}
                      value={activeTask.distributionNotes || ''}
                      onChange={(e) =>
                        updateTask(activeTask, { distributionNotes: e.target.value })
                      }
                      placeholder="Комментарий к выдаче / ссылка на пакет..."
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {(activeTask.distributionScreenshots || []).map((img, i) => (
                        <div key={i} className="relative group">
                          <img
                            src={img}
                            onClick={() => onPreviewImage(img)}
                            alt="dist"
                            className="w-16 h-12 object-cover rounded-lg border cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                distributionScreenshots: activeTask.distributionScreenshots.filter(
                                  (_, k) => k !== i
                                ),
                              })
                            }
                            className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100"
                          >
                            <X size={9} />
                          </button>
                        </div>
                      ))}
                      <label className="cursor-pointer px-3 py-2 rounded-xl border border-dashed border-slate-300 text-slate-500 hover:text-indigo-600 hover:border-indigo-400 font-semibold">
                        + Прикрепить файлы или Ctrl+V
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const urls = await compressFilesList(e.target.files);
                            updateTask(activeTask, {
                              distributionScreenshots: [
                                ...(activeTask.distributionScreenshots || []),
                                ...urls,
                              ],
                            });
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
