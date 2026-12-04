import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Image as ImageIcon,
  Trash2,
  Clock,
  Link2,
  ListChecks,
  Users,
  X,
} from 'lucide-react';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import {
  db,
  writeAuditLog,
  compressScreenshotWebP,
  sendAppNotification,
} from '../firebase';
import {
  EngineeringTask,
  LangCode,
  TaskDailyLog,
  TaskLinkEntry,
  UserProfile,
} from '../types';
import { MeetingRecord, ProjectRecord } from '../App';

const DEFAULT_DISCIPLINES = ['Архитектура', 'Конструкция', 'HVAC (ОВиК)', 'Электрика', 'Генплан'];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export function TasksModule({
  currentUser,
  users,
  projects,
  meetings,
  tasks,
  selectedTaskId,
  setSelectedTaskId,
  onPreviewImage,
}: {
  lang: LangCode;
  currentUser: UserProfile;
  users: UserProfile[];
  projects: ProjectRecord[];
  meetings: MeetingRecord[];
  tasks: EngineeringTask[];
  selectedTaskId: string;
  setSelectedTaskId: (id: string) => void;
  onPreviewImage: (src: string) => void;
}) {
  const actorLabel = currentUser.fullName || currentUser.email;

  const approvedUsers = useMemo(
    () => users.filter((u) => u.role === 'user' || u.role === 'admin'),
    [users]
  );

  // Фильтры списка задач
  const [search, setSearch] = useState('');
  const [filterProj, setFilterProj] = useState('all');
  const [filterAssignee, setFilterAssignee] = useState('all');
  const [filterStatus, setFilterStatus] = useState('active');

  // Форма создания новой задачи (Блок 1)
  const [newOpen, setNewOpen] = useState(false);
  const [tProjId, setTProjId] = useState('');
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tPriority, setTPriority] = useState<number>(2);
  const [tDueDate, setTDueDate] = useState(todayFormatted());
  const [tAssigneeUid, setTAssigneeUid] = useState('');
  const [tReviewerUid, setTReviewerUid] = useState('');
  const [tSenderUid, setTSenderUid] = useState('');
  const [tChecklistIndices, setTChecklistIndices] = useState<number[]>([]);
  const [tMeetingIds, setTMeetingIds] = useState<string[]>([]);

  // Локальные поля внутри активной задачи
  const [linkDisc, setLinkDisc] = useState('Архитектура');
  const [customLinkDisc, setCustomLinkDisc] = useState('');
  const [linkDate, setLinkDate] = useState(todayFormatted());
  const [linkShots, setLinkShots] = useState<string[]>([]);

  const [logDate, setLogDate] = useState(todayFormatted());
  const [logTime, setLogTime] = useState('');
  const [logTimeShots, setLogTimeShots] = useState<string[]>([]);
  const [logWork, setLogWork] = useState('');
  const [logMasterplanShots, setLogMasterplanShots] = useState<string[]>([]);

  const handleCompressFiles = async (
    files: FileList | File[] | null,
    onDone: (urls: string[]) => void
  ) => {
    if (!files || files.length === 0) return;
    const result: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.type.startsWith('image/')) continue;
      const raw = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(f);
      });
      if (raw) {
        result.push(await compressScreenshotWebP(raw));
      }
    }
    if (result.length > 0) onDone(result);
  };

  const handlePasteImages = async (
    e: React.ClipboardEvent,
    onDone: (urls: string[]) => void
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
      await handleCompressFiles(files, onDone);
    }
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
        actorPc: currentUser.pcNumber,
        projectNum: task.projectNum,
        action: logAction,
      });
    }
  };

  // Авто-закрытие привязанных пунктов чек-листа проекта при выполнении задачи
  const autoCompleteLinkedChecklist = async (task: EngineeringTask) => {
    if (!task.projectId || !task.linkedChecklistIndices || task.linkedChecklistIndices.length === 0) {
      return;
    }
    const proj = projects.find((p) => p.id === task.projectId);
    if (!proj || !proj.checklist) return;

    let changed = false;
    const updatedChecklist = proj.checklist.map((item, idx) => {
      if (task.linkedChecklistIndices.includes(idx) && !item.done) {
        changed = true;
        return {
          ...item,
          done: true,
          doneBy: actorLabel,
          doneAt: todayFormatted(),
        };
      }
      return item;
    });

    if (changed) {
      await setDoc(
        doc(db, 'projects', proj.id),
        {
          ...proj,
          checklist: updatedChecklist,
          updatedByName: actorLabel,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: actorLabel,
        projectNum: proj.number,
        action: `Автоматически закрыл связанные пункты чек-листа в #${proj.number} по задаче «${task.title}»`,
      });
    }
  };

  const createModalProject = useMemo(
    () => projects.find((p) => p.id === (tProjId || projects[0]?.id)),
    [projects, tProjId]
  );

  const createModalMeetings = useMemo(
    () =>
      createModalProject
        ? meetings.filter(
            (m) => m.projectId === createModalProject.id || m.projectNum === createModalProject.number
          )
        : [],
    [meetings, createModalProject]
  );

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tTitle.trim()) return;
    const proj = createModalProject;
    const assignee = approvedUsers.find((u) => u.uid === tAssigneeUid) || currentUser;
    const reviewer = approvedUsers.find((u) => u.uid === tReviewerUid) || currentUser;
    const sender = approvedUsers.find((u) => u.uid === tSenderUid) || currentUser;

    const id = `task_${Date.now()}`;
    const newTask: EngineeringTask = {
      id,
      title: tTitle.trim(),
      projectId: proj?.id || '',
      projectNum: proj?.number || '—',
      projectStage: proj?.stage || 'WR',
      description: tDesc.trim(),
      linkedChecklistIndices: tChecklistIndices,
      linkedMeetingIds: tMeetingIds,
      projectGeneralInfo: proj?.generalNotes || '',
      priority: Number(tPriority) || 1,
      dueDate: tDueDate,
      assigneeUid: assignee.uid,
      assigneeName: assignee.fullName || assignee.email,

      createdByUid: currentUser.uid,
      createdByName: actorLabel,
      updatedByName: actorLabel,

      status: 'в работе',
      completedDate: '',
      workDates: [todayFormatted()],
      links: [],
      workFileNote: '',
      workFileScreenshots: [],
      readyForHandover: '',
      dailyLogs: [],

      reviewerUid: reviewer.uid,
      reviewerName: reviewer.fullName || reviewer.email,
      reviewStatus: 'в работе',
      reviewRemarks: '',
      reviewScreenshots: [],

      sendStatus: 'в работе',
      senderUid: sender.uid,
      senderName: sender.fullName || sender.email,
      sendInfo: '',
      sentDate: '',

      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'tasks', id), newTask);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: actorLabel,
      actorPc: currentUser.pcNumber,
      projectNum: newTask.projectNum,
      action: `Поставил задачу «${newTask.title}»`,
      details: `Исполнитель: ${newTask.assigneeName}, Приоритет: P${newTask.priority}`,
    });

    if (assignee.uid !== currentUser.uid) {
      await sendAppNotification({
        recipientUid: assignee.uid,
        projectNum: newTask.projectNum,
        taskId: id,
        type: 'taskAssigned',
        title: `Новая задача по #${newTask.projectNum} (P${newTask.priority})`,
        body: `${actorLabel} назначил вам: «${newTask.title}»`,
      });
    }

    setSelectedTaskId(id);
    setNewOpen(false);
    setTTitle('');
    setTDesc('');
    setTChecklistIndices([]);
    setTMeetingIds([]);
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter((tk) => {
      if (filterStatus === 'active' && tk.status === 'выполнено' && tk.sendStatus === 'выполнено') {
        return false;
      }
      if (filterStatus === 'done' && tk.status !== 'выполнено') {
        return false;
      }
      if (filterProj !== 'all' && tk.projectNum !== filterProj) return false;
      if (filterAssignee !== 'all' && tk.assigneeUid !== filterAssignee) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          tk.title.toLowerCase().includes(q) ||
          tk.projectNum.toLowerCase().includes(q) ||
          (tk.assigneeName || '').toLowerCase().includes(q) ||
          (tk.createdByName || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [tasks, filterStatus, filterProj, filterAssignee, search]);

  const activeTask =
    filteredTasks.find((tk) => tk.id === selectedTaskId) ||
    tasks.find((tk) => tk.id === selectedTaskId) ||
    filteredTasks[0];

  const activeTaskProject = useMemo(
    () => (activeTask ? projects.find((p) => p.id === activeTask.projectId) : undefined),
    [activeTask, projects]
  );

  const handleAddLinkEntry = async (task: EngineeringTask) => {
    const disc = linkDisc === '__custom__' ? customLinkDisc.trim() : linkDisc;
    if (!disc) return;
    const entry: TaskLinkEntry = {
      id: `lnk_${Date.now()}`,
      discipline: disc,
      date: linkDate || todayFormatted(),
      screenshots: linkShots,
    };
    await updateTask(
      task,
      { links: [...(task.links || []), entry] },
      `Добавил актуальную подшивку (${disc} от ${entry.date}) в задачу «${task.title}»`
    );
    setCustomLinkDisc('');
    setLinkShots([]);
  };

  const handleAddDailyLog = async (task: EngineeringTask) => {
    if (!logWork.trim() && !logTime.trim()) return;
    const dStr = logDate.trim() || todayFormatted();
    const entry: TaskDailyLog = {
      id: `log_${Date.now()}`,
      date: dStr,
      authorUid: currentUser.uid,
      authorName: actorLabel,
      timeSpent: logTime.trim() || '1 ч',
      timeScreenshots: logTimeShots,
      workDone: logWork.trim(),
      masterplanScreenshots: logMasterplanShots,
      createdAt: new Date().toISOString(),
    };
    const nextDates = (task.workDates || []).includes(dStr)
      ? task.workDates
      : [...(task.workDates || []), dStr];

    await updateTask(
      task,
      {
        dailyLogs: [entry, ...(task.dailyLogs || [])],
        workDates: nextDates,
      },
      `Добавил отчёт за ${dStr} по задаче «${task.title}» (${entry.timeSpent})`
    );
    setLogTime('');
    setLogTimeShots([]);
    setLogWork('');
    setLogMasterplanShots([]);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* ВЕРХНЯЯ ПАНЕЛЬ ФИЛЬТРОВ И ПОСТАНОВКИ ЗАДАЧИ */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по задаче, проекту, автору..."
              className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>

          <select
            value={filterProj}
            onChange={(e) => setFilterProj(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
          >
            <option value="all">Все проекты</option>
            {projects.map((p) => (
              <option key={p.id} value={p.number}>
                #{p.number} — {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
          >
            <option value="all">Все исполнители</option>
            {approvedUsers.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.fullName || u.email}
              </option>
            ))}
          </select>

          <div className="flex bg-slate-100 p-0.5 rounded-lg">
            {[
              { id: 'active', label: 'В работе' },
              { id: 'done', label: 'Выполненные' },
              { id: 'all', label: 'Все' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setFilterStatus(st.id)}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  filterStatus === st.id
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNewOpen(!newOpen)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-xs"
        >
          <Plus size={15} /> Поставить задачу
        </button>
      </div>

      {/* МОДАЛКА / ПАНЕЛЬ ПОСТАНОВКИ НОВОЙ ЗАДАЧИ */}
      {newOpen && (
        <form
          onSubmit={handleCreateTask}
          className="bg-white rounded-2xl border-2 border-indigo-200 p-5 space-y-4 shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="font-extrabold text-sm text-indigo-900">
                Новая инженерная задача (Блок 1. Постановка)
              </h3>
              <span className="text-[11px] text-slate-500">
                Постановщик задачи: <b className="text-slate-800">{actorLabel}</b>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setNewOpen(false)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Проект SUP</label>
              <select
                value={tProjId}
                onChange={(e) => {
                  setTProjId(e.target.value);
                  setTChecklistIndices([]);
                  setTMeetingIds([]);
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-xl font-bold"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.number} — {p.name} ({p.stage})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-600 mb-1">Название задачи</label>
              <input
                type="text"
                required
                value={tTitle}
                onChange={(e) => setTTitle(e.target.value)}
                placeholder="Например: Сдвинуть стояк S7 на 10 см и обновить схему канализации"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Исполнитель</label>
              <select
                value={tAssigneeUid}
                onChange={(e) => setTAssigneeUid(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
              >
                <option value="">Я ({actorLabel})</option>
                {approvedUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName || u.email} {u.pcNumber ? `(${u.pcNumber})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Проверяющий (Блок 3)</label>
              <select
                value={tReviewerUid}
                onChange={(e) => setTReviewerUid(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
              >
                <option value="">Я ({actorLabel})</option>
                {approvedUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName || u.email}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Отправитель (Блок 4)</label>
              <select
                value={tSenderUid}
                onChange={(e) => setTSenderUid(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
              >
                <option value="">Я ({actorLabel})</option>
                {approvedUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName || u.email}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Приоритет (0=Срочно)</label>
              <input
                type="number"
                min={0}
                max={10}
                value={tPriority}
                onChange={(e) => setTPriority(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-bold"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Крайний срок</label>
              <input
                type="text"
                value={tDueDate}
                onChange={(e) => setTDueDate(e.target.value)}
                placeholder="ДД/ММ/ГГГГ"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-600 mb-1">
              Описание задачи и технические требования
            </label>
            <textarea
              rows={3}
              value={tDesc}
              onChange={(e) => setTDesc(e.target.value)}
              placeholder="Детализация задачи, отметки, ссылки на файлы..."
              className="w-full p-2.5 border border-slate-300 rounded-xl"
            />
          </div>

          {createModalProject && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <div className="font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <ListChecks size={14} className="text-indigo-600" />
                  Привязать пункты чек-листа #{createModalProject.number} (закроются при выполнении):
                </div>
                {(createModalProject.checklist || []).length === 0 ? (
                  <div className="text-slate-400">В проекте пока нет пунктов чек-листа.</div>
                ) : (
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {createModalProject.checklist.map((chk, idx) => (
                      <label key={chk.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tChecklistIndices.includes(idx)}
                          onChange={() =>
                            setTChecklistIndices((prev) =>
                              prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
                            )
                          }
                        />
                        <span className="truncate">{chk.text}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Users size={14} className="text-indigo-600" />
                  Привязать встречи по проекту #{createModalProject.number}:
                </div>
                {createModalMeetings.length === 0 ? (
                  <div className="text-slate-400">Встреч по этому проекту пока нет.</div>
                ) : (
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {createModalMeetings.map((mt) => (
                      <label key={mt.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tMeetingIds.includes(mt.id)}
                          onChange={() =>
                            setTMeetingIds((prev) =>
                              prev.includes(mt.id) ? prev.filter((i) => i !== mt.id) : [...prev, mt.id]
                            )
                          }
                        />
                        <span className="truncate">
                          {mt.date}: {mt.decisions || mt.title}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 font-semibold text-slate-700"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-sm"
            >
              Создать задачу
            </button>
          </div>
        </form>
      )}

      {/* ОСНОВНАЯ РАБОЧАЯ ОБЛАСТЬ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Левая колонка: список задач */}
        <div className="lg:col-span-4 space-y-2 max-h-[78vh] overflow-y-auto pr-0.5">
          {filteredTasks.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-400">
              Задач по выбранным фильтрам нет.
            </div>
          ) : (
            filteredTasks.map((tk) => {
              const isSelected = activeTask?.id === tk.id;
              return (
                <div
                  key={tk.id}
                  onClick={() => setSelectedTaskId(tk.id)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-indigo-50/90 border-indigo-400 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded font-extrabold text-[10px] ${
                          tk.priority === 0
                            ? 'bg-rose-600 text-white'
                            : tk.priority === 1
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        P{tk.priority}
                      </span>
                      <span className="font-extrabold text-indigo-700">#{tk.projectNum}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                        {tk.projectStage}
                      </span>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        tk.status === 'выполнено'
                          ? 'bg-emerald-100 text-emerald-800'
                          : tk.status === 'холд' || tk.status === 'пауза'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {tk.status}
                    </span>
                  </div>

                  <div className="font-bold text-slate-900 mt-1.5 text-[13px] leading-snug">
                    {tk.title}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
                    <span>Исп: {tk.assigneeName}</span>
                    <span>Автор: {tk.createdByName || '—'}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Правая колонка: 4 БЛОКА ЗАДАЧИ */}
        <div className="lg:col-span-8">
          {!activeTask ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
              Выбери задачу из списка слева или нажми «Поставить задачу».
            </div>
          ) : (
            <div className="space-y-4">
              {/* ================= БЛОК 1: ПОСТАНОВКА ЗАДАЧИ ================= */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-indigo-600 text-white font-extrabold text-[11px]">
                      БЛОК 1 • ПОСТАНОВКА
                    </span>
                    <span className="font-extrabold text-indigo-700 text-sm">
                      #{activeTask.projectNum} ({activeTask.projectStage})
                    </span>
                    {activeTask.createdByName && (
                      <span className="text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                        Поставил: <b>{activeTask.createdByName}</b>
                      </span>
                    )}
                    {activeTask.updatedByName && (
                      <span className="text-[11px] bg-indigo-50 text-indigo-800 px-2 py-0.5 rounded">
                        Обновил: <b>{activeTask.updatedByName}</b>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1">
                      <span className="text-slate-500">Приоритет:</span>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={activeTask.priority}
                        onChange={(e) =>
                          updateTask(activeTask, { priority: Number(e.target.value) })
                        }
                        className="w-12 px-1.5 py-0.5 border border-slate-300 rounded text-center font-bold"
                      />
                    </div>
                    {currentUser.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Удалить задачу «${activeTask.title}»?`)) {
                            deleteDoc(doc(db, 'tasks', activeTask.id));
                          }
                        }}
                        className="text-rose-600 hover:bg-rose-50 p-1 rounded"
                        title="Удалить задачу"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  value={activeTask.title}
                  onChange={(e) => updateTask(activeTask, { title: e.target.value })}
                  className="w-full text-sm font-bold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none"
                />

                <textarea
                  rows={2}
                  value={activeTask.description || ''}
                  onChange={(e) => updateTask(activeTask, { description: e.target.value })}
                  placeholder="Описание и вводные по задаче..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200/70">
                  <div>
                    <label className="block text-[10px] text-slate-500">Исполнитель</label>
                    <select
                      value={activeTask.assigneeUid}
                      onChange={(e) => {
                        const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                        if (u) {
                          updateTask(
                            activeTask,
                            { assigneeUid: u.uid, assigneeName: u.fullName || u.email },
                            `Переназначил исполнителя задачи «${activeTask.title}» на ${u.fullName || u.email}`
                          );
                        }
                      }}
                      className="w-full mt-0.5 px-2 py-1 bg-white border border-slate-300 rounded font-semibold"
                    >
                      {approvedUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.fullName || u.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] text-slate-500">Крайний срок</label>
                    <input
                      type="text"
                      value={activeTask.dueDate}
                      onChange={(e) => updateTask(activeTask, { dueDate: e.target.value })}
                      className="w-full mt-0.5 px-2 py-1 bg-white border border-slate-300 rounded font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] text-slate-500">Даты работы</label>
                    <div className="mt-1 font-mono text-[11px] text-slate-700 truncate">
                      {(activeTask.workDates || []).join(', ') || '—'}
                    </div>
                  </div>
                </div>

                {activeTaskProject &&
                  activeTask.linkedChecklistIndices &&
                  activeTask.linkedChecklistIndices.length > 0 && (
                    <div className="bg-indigo-50/60 border border-indigo-100 rounded-lg p-2.5 space-y-1">
                      <div className="font-bold text-indigo-900 text-[11px]">
                        Связанные пункты чек-листа проекта (закрываются автоматически при выполнении):
                      </div>
                      {activeTask.linkedChecklistIndices.map((idx) => {
                        const item = activeTaskProject.checklist?.[idx];
                        if (!item) return null;
                        return (
                          <div key={idx} className="flex items-center gap-1.5 text-slate-700">
                            <span>{item.done ? '✅' : '⬜'}</span>
                            <span className={item.done ? 'line-through text-slate-400' : ''}>
                              {item.text}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>

              {/* ================= БЛОК 2: ВЫПОЛНЕНИЕ, ПОДШИВКИ И ОТЧЁТЫ ПО ДНЯМ ================= */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-extrabold text-[11px]">
                    БЛОК 2 • ВЫПОЛНЕНИЕ И ПОДШИВКИ
                  </span>

                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Статус:</span>
                    <select
                      value={activeTask.status}
                      onChange={async (e) => {
                        const val = e.target.value as any;
                        await updateTask(
                          activeTask,
                          {
                            status: val,
                            completedDate:
                              val === 'выполнено' ? todayFormatted() : activeTask.completedDate,
                          },
                          `Изменил статус задачи «${activeTask.title}» на «${val}»`
                        );
                        if (val === 'выполнено') {
                          await autoCompleteLinkedChecklist(activeTask);
                          if (activeTask.reviewerUid !== currentUser.uid) {
                            await sendAppNotification({
                              recipientUid: activeTask.reviewerUid,
                              projectNum: activeTask.projectNum,
                              taskId: activeTask.id,
                              type: 'readyToSend',
                              title: `Задача готова к проверке (#${activeTask.projectNum})`,
                              body: `${actorLabel} выполнил: «${activeTask.title}»`,
                            });
                          }
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 font-bold bg-white"
                    >
                      <option value="в работе">В работе</option>
                      <option value="выполнено">Выполнено</option>
                      <option value="пауза">Пауза</option>
                      <option value="холд">Холд</option>
                    </select>
                  </div>
                </div>

                {/* Таблица актуальных подшивок (Links) с Ctrl+V */}
                <div
                  onPaste={(e) =>
                    handlePasteImages(e, (urls) => setLinkShots((prev) => [...prev, ...urls]))
                  }
                  className="space-y-2"
                >
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Link2 size={14} className="text-indigo-600" />
                    Актуальные подшивки (Links) — можно вставить скрин через Ctrl+V:
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <select
                      value={linkDisc}
                      onChange={(e) => setLinkDisc(e.target.value)}
                      className="sm:col-span-4 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                    >
                      {DEFAULT_DISCIPLINES.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                      <option value="__custom__">+ Другая подшивка...</option>
                    </select>

                    {linkDisc === '__custom__' && (
                      <input
                        type="text"
                        value={customLinkDisc}
                        onChange={(e) => setCustomLinkDisc(e.target.value)}
                        placeholder="Название подшивки..."
                        className="sm:col-span-3 px-2 py-1.5 bg-white border border-slate-300 rounded-lg"
                      />
                    )}

                    <input
                      type="text"
                      value={linkDate}
                      onChange={(e) => setLinkDate(e.target.value)}
                      placeholder="Дата (ДД/ММ/ГГГГ)"
                      className="sm:col-span-3 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-mono"
                    />

                    <label className="sm:col-span-3 cursor-pointer flex items-center justify-center gap-1 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-indigo-700 font-semibold hover:bg-indigo-50">
                      <ImageIcon size={13} />
                      <span>Скрин ({linkShots.length})</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) =>
                          handleCompressFiles(e.target.files, (urls) =>
                            setLinkShots((prev) => [...prev, ...urls])
                          )
                        }
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => handleAddLinkEntry(activeTask)}
                      className="sm:col-span-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold py-1.5"
                    >
                      + Link
                    </button>
                  </div>

                  {(activeTask.links || []).length > 0 && (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {activeTask.links.map((lnk) => (
                        <div
                          key={lnk.id}
                          className="p-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-800">{lnk.discipline}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-600">
                              от {lnk.date}
                            </span>
                            {lnk.screenshots &&
                              lnk.screenshots.map((img, i) => (
                                <img
                                  key={i}
                                  src={img}
                                  onClick={() => onPreviewImage(img)}
                                  alt="link"
                                  className="w-12 h-9 object-cover rounded border border-slate-300 cursor-zoom-in"
                                />
                              ))}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                links: activeTask.links.filter((item) => item.id !== lnk.id),
                              })
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Рабочий файл и скриншоты рабочего файла (Ctrl+V) */}
                <div
                  onPaste={(e) =>
                    handlePasteImages(e, (urls) =>
                      updateTask(activeTask, {
                        workFileScreenshots: [...(activeTask.workFileScreenshots || []), ...urls],
                      })
                    )
                  }
                  className="space-y-2 pt-2 border-t border-slate-100"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      Рабочий файл (путь / имя модели) и скриншоты (Ctrl+V):
                    </span>
                    <label className="cursor-pointer inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline">
                      <ImageIcon size={13} />
                      <span>+ Прикрепить скриншот рабочего файла</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) =>
                          handleCompressFiles(e.target.files, (urls) =>
                            updateTask(activeTask, {
                              workFileScreenshots: [
                                ...(activeTask.workFileScreenshots || []),
                                ...urls,
                              ],
                            })
                          )
                        }
                      />
                    </label>
                  </div>

                  <input
                    type="text"
                    value={activeTask.workFileNote || ''}
                    onChange={(e) => updateTask(activeTask, { workFileNote: e.target.value })}
                    placeholder="Например: 1772_SP_R24.rvt (вставьте скрин сюда через Ctrl+V)"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono text-[11px]"
                  />

                  {(activeTask.workFileScreenshots || []).length > 0 && (
                    <div className="flex gap-2 flex-wrap">
                      {activeTask.workFileScreenshots.map((img, idx) => (
                        <div key={idx} className="relative group">
                          <img
                            src={img}
                            onClick={() => onPreviewImage(img)}
                            alt="workfile"
                            className="w-24 h-16 object-cover rounded-lg border border-slate-300 cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateTask(activeTask, {
                                workFileScreenshots: activeTask.workFileScreenshots.filter(
                                  (_, i) => i !== idx
                                ),
                              })
                            }
                            className="absolute top-1 right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Многодневные отчёты по задаче (Ctrl+V) */}
                <div
                  onPaste={(e) =>
                    handlePasteImages(e, (urls) =>
                      setLogMasterplanShots((prev) => [...prev, ...urls])
                    )
                  }
                  className="space-y-2.5 pt-2 border-t border-slate-100"
                >
                  <div className="font-bold text-slate-800">
                    Ежедневные отчёты о работе по задаче ({(activeTask.dailyLogs || []).length}) — Ctrl+V для скрина:
                  </div>

                  <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={logDate}
                        onChange={(e) => setLogDate(e.target.value)}
                        placeholder="Дата"
                        className="sm:col-span-3 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-mono"
                      />
                      <input
                        type="text"
                        value={logTime}
                        onChange={(e) => setLogTime(e.target.value)}
                        placeholder="Время (напр. 3.5 ч)"
                        className="sm:col-span-3 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      />
                      <input
                        type="text"
                        value={logWork}
                        onChange={(e) => setLogWork(e.target.value)}
                        placeholder="Что именно сделано за этот день..."
                        className="sm:col-span-6 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="cursor-pointer inline-flex items-center gap-1 text-slate-700 font-semibold hover:text-indigo-700">
                          <Clock size={13} />
                          <span>Скрин времени ({logTimeShots.length})</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) =>
                              handleCompressFiles(e.target.files, (urls) =>
                                setLogTimeShots((prev) => [...prev, ...urls])
                              )
                            }
                          />
                        </label>

                        <label className="cursor-pointer inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline">
                          <ImageIcon size={13} />
                          <span>Скрин плана ({logMasterplanShots.length})</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) =>
                              handleCompressFiles(e.target.files, (urls) =>
                                setLogMasterplanShots((prev) => [...prev, ...urls])
                              )
                            }
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddDailyLog(activeTask)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-lg font-bold"
                      >
                        + Добавить день работы
                      </button>
                    </div>
                  </div>

                  {/* Лента дней */}
                  <div className="space-y-2">
                    {(activeTask.dailyLogs || []).map((dl) => (
                      <div
                        key={dl.id}
                        className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800">
                            {dl.date} • {dl.authorName}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-extrabold">
                            {dl.timeSpent}
                          </span>
                        </div>
                        <div className="text-slate-700 whitespace-pre-wrap">{dl.workDone}</div>
                        <div className="flex gap-2 flex-wrap pt-1">
                          {(dl.timeScreenshots || []).map((img, i) => (
                            <img
                              key={`t_${i}`}
                              src={img}
                              onClick={() => onPreviewImage(img)}
                              alt="time"
                              className="w-20 h-14 object-cover rounded border border-slate-300 cursor-zoom-in"
                            />
                          ))}
                          {(dl.masterplanScreenshots || []).map((img, i) => (
                            <img
                              key={`m_${i}`}
                              src={img}
                              onClick={() => onPreviewImage(img)}
                              alt="masterplan"
                              className="w-24 h-14 object-cover rounded border-2 border-indigo-300 cursor-zoom-in"
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* ================= БЛОК 3: ПРОВЕРКА (Ctrl+V) ================= */}
              <div
                onPaste={(e) =>
                  handlePasteImages(e, (urls) =>
                    updateTask(activeTask, {
                      reviewScreenshots: [...(activeTask.reviewScreenshots || []), ...urls],
                    })
                  )
                }
                className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-extrabold text-[11px]">
                      БЛОК 3 • ПРОВЕРКА
                    </span>
                    <select
                      value={activeTask.reviewerUid}
                      onChange={(e) => {
                        const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                        if (u) {
                          updateTask(activeTask, {
                            reviewerUid: u.uid,
                            reviewerName: u.fullName || u.email,
                          });
                        }
                      }}
                      className="px-2 py-0.5 border border-slate-300 rounded font-semibold"
                    >
                      {approvedUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          Проверяющий: {u.fullName || u.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <select
                    value={activeTask.reviewStatus}
                    onChange={async (e) => {
                      const val = e.target.value as any;
                      const patch: Partial<EngineeringTask> =
                        val === 'есть замечания'
                          ? { reviewStatus: val, status: 'в работе', priority: 0 }
                          : { reviewStatus: val };
                      await updateTask(
                        activeTask,
                        patch,
                        `Проверка задачи «${activeTask.title}»: ${val}`
                      );
                      if (val === 'есть замечания' && activeTask.assigneeUid !== currentUser.uid) {
                        await sendAppNotification({
                          recipientUid: activeTask.assigneeUid,
                          projectNum: activeTask.projectNum,
                          taskId: activeTask.id,
                          type: 'taskReturned',
                          title: `Возврат с замечаниями P0 (#${activeTask.projectNum})`,
                          body: `${actorLabel} вернул задачу «${activeTask.title}» на доработку.`,
                        });
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg border font-bold ${
                      activeTask.reviewStatus === 'проверено'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : activeTask.reviewStatus === 'есть замечания'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="в работе">В работе / На проверке</option>
                    <option value="проверено">Проверено (ОК)</option>
                    <option value="есть замечания">Есть замечания (Возврат P0)</option>
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={activeTask.reviewRemarks || ''}
                  onChange={(e) => updateTask(activeTask, { reviewRemarks: e.target.value })}
                  placeholder="Замечания проверяющего инженера (можно вставить скриншот через Ctrl+V)..."
                  className="w-full p-2.5 border border-slate-300 rounded-lg"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 text-amber-800 font-semibold hover:underline">
                    <ImageIcon size={14} />
                    <span>+ Прикрепить скриншот замечания (или Ctrl+V)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) =>
                        handleCompressFiles(e.target.files, (urls) =>
                          updateTask(activeTask, {
                            reviewScreenshots: [...(activeTask.reviewScreenshots || []), ...urls],
                          })
                        )
                      }
                    />
                  </label>
                </div>

                {(activeTask.reviewScreenshots || []).length > 0 && (
                  <div className="flex gap-2 flex-wrap">
                    {activeTask.reviewScreenshots.map((img, idx) => (
                      <div key={idx} className="relative group">
                        <img
                          src={img}
                          onClick={() => onPreviewImage(img)}
                          alt="remark"
                          className="w-24 h-16 object-cover rounded-lg border border-rose-300 cursor-zoom-in"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateTask(activeTask, {
                              reviewScreenshots: activeTask.reviewScreenshots.filter(
                                (_, i) => i !== idx
                              ),
                            })
                          }
                          className="absolute top-1 right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ================= БЛОК 4: ОТПРАВКА ДОКУМЕНТОВ ================= */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-sky-600 text-white font-extrabold text-[11px]">
                      БЛОК 4 • ОТПРАВКА ДОКУМЕНТОВ
                    </span>
                    <select
                      value={activeTask.senderUid}
                      onChange={(e) => {
                        const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                        if (u) {
                          updateTask(activeTask, {
                            senderUid: u.uid,
                            senderName: u.fullName || u.email,
                          });
                        }
                      }}
                      className="px-2 py-0.5 border border-slate-300 rounded font-semibold"
                    >
                      {approvedUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          Отправитель: {u.fullName || u.email}
                        </option>
                      ))}
                    </select>
                  </div>

                  <select
                    value={activeTask.sendStatus}
                    onChange={(e) =>
                      updateTask(
                        activeTask,
                        {
                          sendStatus: e.target.value as any,
                          sentDate:
                            e.target.value === 'выполнено' ? todayFormatted() : activeTask.sentDate,
                        },
                        `Статус отправки по задаче «${activeTask.title}»: ${e.target.value}`
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg border font-bold ${
                      activeTask.sendStatus === 'выполнено'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="в работе">В работе / Готовится</option>
                    <option value="выполнено">Выполнено (Отправлено)</option>
                    <option value="на паузе">На паузе</option>
                    <option value="не требуется">Не требуется</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={activeTask.sendInfo || ''}
                    onChange={(e) => updateTask(activeTask, { sendInfo: e.target.value })}
                    placeholder="Куда, кому и в каких форматах отправлено (DWG, DWF, PDF, BIM 360)..."
                    className="sm:col-span-3 px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={activeTask.sentDate || ''}
                    onChange={(e) => updateTask(activeTask, { sentDate: e.target.value })}
                    placeholder="Дата отправки"
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
