import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Trash2,
  Paperclip,
  Clock,
  CheckCircle2,
  X,
  Image as ImageIcon,
  FolderKanban,
  Link2,
  Check,
} from 'lucide-react';
import { doc, setDoc, deleteDoc, collection } from 'firebase/firestore';
import { db, writeAuditLog, compressScreenshotWebP } from '../firebase';
import {
  LangCode,
  UserProfile,
  EngineeringTask,
  TaskStatus,
  ReviewStatus,
  DistributionStatus,
  DueReasonOption,
  TaskSubtask,
  TaskDailyLog,
  TaskAttachment,
} from '../types';
import { t } from '../i18n';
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
  '',
  'Bank',
  'Pause',
  'Working',
  'Working (C)',
  'Done (C)',
  'Done',
  'Hold (C)',
  'Hold',
];

const REVIEW_STATUSES: ReviewStatus[] = ['', 'Resend', 'Done', 'No Need', 'Not Reviewed'];
const DISTRIBUTION_STATUSES: DistributionStatus[] = ['', 'In progress', 'Done', 'No need'];
const FORMAT_OPTIONS = ['PDF', 'DWF', 'DWG', 'IFC', 'NWC', 'Report'];

const DUE_REASON_OPTIONS: DueReasonOption[] = [
  'Promise',
  'Protocol',
  'Financial',
  'Dependency',
  'Official Deadline',
  'Client Pressure',
];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const normalizeTaskStatus = (raw: string): TaskStatus => {
  if (!raw) return '';
  switch (raw) {
    case 'Банк':
      return 'Bank';
    case 'на паузе':
    case 'Пауза':
      return 'Pause';
    case 'в работе':
      return 'Working';
    case 'на проверке':
      return 'Working (C)';
    case 'выполнено':
      return 'Done';
    case 'ожидание':
      return 'Hold';
    default:
      return (TASK_STATUSES.includes(raw as TaskStatus) ? raw : '') as TaskStatus;
  }
};

const normalizeReviewStatus = (raw: string): ReviewStatus => {
  if (!raw) return '';
  switch (raw) {
    case 'на доработку':
      return 'Resend';
    case 'принято':
      return 'Done';
    case 'не требуется':
      return 'No Need';
    case 'не проверено':
      return 'Not Reviewed';
    default:
      return (REVIEW_STATUSES.includes(raw as ReviewStatus) ? raw : '') as ReviewStatus;
  }
};

const normalizeDistributionStatus = (raw: string): DistributionStatus => {
  if (!raw) return '';
  switch (raw) {
    case 'в процессе':
      return 'In progress';
    case 'выдано':
      return 'Done';
    case 'не требуется':
      return 'No need';
    default:
      return (DISTRIBUTION_STATUSES.includes(raw as DistributionStatus)
        ? raw
        : '') as DistributionStatus;
  }
};

const statusBadgeStyle = (st: string) => {
  const norm = normalizeTaskStatus(st);
  switch (norm) {
    case 'Bank':
      return 'bg-[#dc043b] text-white';
    case 'Pause':
      return 'bg-[#0b669e] text-white';
    case 'Working':
      return 'bg-[#d54401] text-white';
    case 'Working (C)':
      return 'bg-[#fde2d1] text-[#3d2516]';
    case 'Done (C)':
      return 'bg-[#d1f4d6] text-[#183b1e]';
    case 'Done':
      return 'bg-[#048a0e] text-white';
    case 'Hold (C)':
      return 'bg-[#e6e9ef] text-[#333942]';
    case 'Hold':
      return 'bg-[#5c626d] text-white';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-300';
  }
};

const reviewBadgeStyle = (rev: string) => {
  const norm = normalizeReviewStatus(rev);
  switch (norm) {
    case 'Resend':
      return 'bg-[#7c2ae8] text-white';
    case 'Done':
      return 'bg-[#048a0e] text-white';
    case 'No Need':
      return 'bg-[#1668dc] text-white';
    case 'Not Reviewed':
      return 'bg-[#b5123b] text-white';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-300';
  }
};

const distBadgeStyle = (dist: string) => {
  const norm = normalizeDistributionStatus(dist);
  switch (norm) {
    case 'In progress':
      return 'bg-[#d54401] text-white';
    case 'Done':
      return 'bg-[#048a0e] text-white';
    case 'No need':
      return 'bg-[#1668dc] text-white';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-300';
  }
};

const dueReasonBadgeStyle = (reason: DueReasonOption) => {
  switch (reason) {
    case 'Promise':
      return 'bg-[#d0e1fd] text-[#1f3b64] border-[#b6d0fb]';
    case 'Protocol':
      return 'bg-[#c7ecfa] text-[#174659] border-[#a9dff5]';
    case 'Financial':
      return 'bg-[#c2f5ea] text-[#134e43] border-[#9ee8d9]';
    case 'Dependency':
      return 'bg-[#ccf6d4] text-[#194c24] border-[#abeab7]';
    case 'Official Deadline':
      return 'bg-[#fde8b9] text-[#5c4310] border-[#f8d78c]';
    case 'Client Pressure':
      return 'bg-[#fdd8c5] text-[#5e2a12] border-[#f9bfa1]';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const priorityBadgeStyle = (p: number) => {
  switch (p) {
    case 0:
      return 'bg-amber-300 text-amber-950';
    case 1:
      return 'bg-rose-200 text-rose-950';
    case 2:
      return 'bg-sky-200 text-sky-950';
    default:
      return 'bg-slate-200 text-slate-800';
  }
};

export const TasksModule: React.FC<TasksModuleProps> = ({
  lang,
  currentUser,
  users,
  projects,
  meetings,
  tasks,
  selectedTaskId,
  setSelectedTaskId,
  onPreviewImage,
}) => {
  const [search, setSearch] = useState('');
  const [filterUserUid, setFilterUserUid] = useState('all');
  const [filterProjNum, setFilterProjNum] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [hideDone, setHideDone] = useState(false);

  const [collapsedGroups, setCollapsedGroups] = useState<Record<number, boolean>>({});
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [checklistPickerOpen, setChecklistPickerOpen] = useState(false);
  const [dueReasonPickerOpen, setDueReasonPickerOpen] = useState(false);

  const [logDate, setLogDate] = useState(todayFormatted());
  const [logTime, setLogTime] = useState('2.0 ч');
  const [logNote, setLogNote] = useState('');
  const [logScreenshots, setLogScreenshots] = useState<string[]>([]);

  const approvedUsers = useMemo(
    () => users.filter((u) => u.role === 'user' || u.role === 'admin'),
    [users]
  );

  const actorName = currentUser.fullName || currentUser.email;

  const filteredTasks = useMemo(() => {
    return tasks.filter((tk) => {
      const normStatus = normalizeTaskStatus(tk.status);
      if (hideDone && (normStatus === 'Done' || normStatus === 'Done (C)')) return false;
      if (filterUserUid !== 'all' && tk.assigneeUid !== filterUserUid) return false;
      if (filterProjNum !== 'all' && tk.projectNum !== filterProjNum) return false;
      if (filterStatus === '__empty__' && normStatus !== '') return false;
      if (filterStatus !== 'all' && filterStatus !== '__empty__' && normStatus !== filterStatus) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          tk.title.toLowerCase().includes(q) ||
          tk.projectNum.toLowerCase().includes(q) ||
          tk.assigneeName.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [tasks, search, filterUserUid, filterProjNum, filterStatus, hideDone]);

  const selectedTask = useMemo(
    () => tasks.find((tk) => tk.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const selectedTaskProject = useMemo(() => {
    if (!selectedTask) return undefined;
    return projects.find(
      (p) => p.id === selectedTask.projectId || p.number === selectedTask.projectNum
    );
  }, [projects, selectedTask]);

  const sendNotification = async (
    recipientUid: string,
    title: string,
    body: string,
    task: EngineeringTask
  ) => {
    if (!recipientUid || recipientUid === currentUser.uid) return;
    const notifRef = doc(collection(db, 'notifications'));
    await setDoc(notifRef, {
      id: notifRef.id,
      recipientUid,
      senderName: actorName,
      title,
      body,
      taskId: task.id,
      projectNum: task.projectNum,
      read: false,
      createdAt: new Date().toISOString(),
    });
  };

  const handleCreateQuickTask = async (priority: 0 | 1 | 2 | 3) => {
    const defaultProj = projects[0];
    const id = `task_${Date.now()}`;
    const newTask: EngineeringTask = {
      id,
      projectId: defaultProj?.id || '',
      projectNum: defaultProj?.number || '0000',
      stage: defaultProj?.stage || 'WR',
      assigneeUid: currentUser.uid,
      assigneeName: actorName,
      title: 'Новая задача',
      priority,
      linkedMeetingIds: [],
      startDate: todayFormatted(),
      dueDate: '',
      dueReason: '',
      dueReasons: [],
      status: '',
      timeSpent: '',
      review: '',
      distribution: '',
      format: ['PDF', 'DWF'],
      moreInfo: '',
      subtasks: [],
      dailyLogs: [],
      attachments: [],
      createdByUid: currentUser.uid,
      createdByName: actorName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'tasks', id), newTask);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName,
      actorPc: currentUser.pcNumber,
      projectNum: newTask.projectNum,
      action: `Создал задачу [P${priority}] «${newTask.title}»`,
    });
    setSelectedTaskId(id);
  };

  const updateTask = async (
    task: EngineeringTask,
    patch: Partial<EngineeringTask>,
    logAction?: string
  ) => {
    const updated: EngineeringTask = {
      ...task,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'tasks', task.id), updated, { merge: true });

    if (patch.assigneeUid && patch.assigneeUid !== task.assigneeUid) {
      await sendNotification(
        patch.assigneeUid,
        `Вам назначена задача по #${updated.projectNum}`,
        `${actorName} назначил вам задачу: «${updated.title}» [P${updated.priority}]`,
        updated
      );
    }

    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName,
        actorPc: currentUser.pcNumber,
        projectNum: task.projectNum,
        action: logAction,
      });
    }
  };

  const syncProjectChecklistStatus = async (
    project: ProjectRecord | undefined,
    sectionId: string | undefined,
    itemId: string | undefined,
    done: boolean
  ) => {
    if (!project || !sectionId || !itemId || !project.checklistSections) return;
    const nextSections = project.checklistSections.map((sec) => {
      if (sec.id !== sectionId) return sec;
      return {
        ...sec,
        items: sec.items.map((it) =>
          it.id === itemId
            ? {
                ...it,
                status: done ? ('Выполнено' as const) : ('' as const),
                updatedAt: todayFormatted(),
              }
            : it
        ),
      };
    });
    await setDoc(
      doc(db, 'projects', project.id),
      {
        ...project,
        checklistSections: nextSections,
        updatedByName: actorName,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  };

  const handleToggleSubtask = async (task: EngineeringTask, sub: TaskSubtask) => {
    const nextDone = !sub.done;
    const nextSubs = (task.subtasks || []).map((item) =>
      item.id === sub.id
        ? {
            ...item,
            done: nextDone,
            doneBy: nextDone ? actorName : '',
            doneAt: nextDone ? todayFormatted() : '',
          }
        : item
    );
    await updateTask(task, { subtasks: nextSubs });
    if (sub.projectSectionId && sub.projectChecklistItemId) {
      await syncProjectChecklistStatus(
        selectedTaskProject,
        sub.projectSectionId,
        sub.projectChecklistItemId,
        nextDone
      );
    }
  };

  const handleAttachProjectChecklistItem = async (
    task: EngineeringTask,
    sectionId: string,
    sectionTitle: string,
    itemId: string,
    itemTitle: string,
    alreadyDone: boolean
  ) => {
    const exists = (task.subtasks || []).some(
      (s) => s.projectSectionId === sectionId && s.projectChecklistItemId === itemId
    );
    if (exists) return;

    const cleanTitle = itemTitle.trim() || 'Пункт чек-листа';
    const sub: TaskSubtask = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      text: `[${sectionTitle}] ${cleanTitle}`,
      done: alreadyDone,
      doneBy: alreadyDone ? actorName : '',
      doneAt: alreadyDone ? todayFormatted() : '',
      projectSectionId: sectionId,
      projectChecklistItemId: itemId,
    };

    await updateTask(
      task,
      { subtasks: [...(task.subtasks || []), sub] },
      `Привязал пункт чек-листа проекта «${cleanTitle}» к задаче «${task.title}»`
    );
  };

  const handleAddSubtask = async (task: EngineeringTask) => {
    if (!newSubtaskText.trim()) return;
    const sub: TaskSubtask = {
      id: `sub_${Date.now()}`,
      text: newSubtaskText.trim(),
      done: false,
    };
    await updateTask(task, { subtasks: [...(task.subtasks || []), sub] });
    setNewSubtaskText('');
  };

  const handleAddDailyLog = async (e: React.FormEvent, task: EngineeringTask) => {
    e.preventDefault();
    if (!logNote.trim()) return;
    const entry: TaskDailyLog = {
      id: `log_${Date.now()}`,
      date: logDate,
      authorUid: currentUser.uid,
      authorName: actorName,
      timeSpent: logTime,
      note: logNote.trim(),
      screenshots: logScreenshots,
      createdAt: new Date().toISOString(),
    };
    const nextLogs = [entry, ...(task.dailyLogs || [])];
    await updateTask(
      task,
      { dailyLogs: nextLogs, timeSpent: logTime || task.timeSpent },
      `Добавил отчёт по задаче «${task.title}» (${logTime})`
    );
    setLogNote('');
    setLogScreenshots([]);
  };

  const handleLogScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const list: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const raw = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      const compressed = await compressScreenshotWebP(raw);
      list.push(compressed);
    }
    setLogScreenshots((prev) => [...prev, ...list]);
  };

  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    task: EngineeringTask
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    const finalUrl = file.type.startsWith('image/') ? await compressScreenshotWebP(raw) : raw;
    const att: TaskAttachment = {
      id: `att_${Date.now()}`,
      name: file.name,
      url: finalUrl,
      addedBy: actorName,
      createdAt: todayFormatted(),
    };
    await updateTask(
      task,
      { attachments: [...(task.attachments || []), att] },
      `Прикрепил файл ${file.name} к задаче «${task.title}»`
    );
  };

  const toggleMeetingLink = async (task: EngineeringTask, meeting: MeetingRecord) => {
    const current = task.linkedMeetingIds || [];
    const exists = current.includes(meeting.id);
    const next = exists ? current.filter((id) => id !== meeting.id) : [...current, meeting.id];

    await updateTask(
      task,
      { linkedMeetingIds: next },
      `${exists ? 'Отвязал' : 'Привязал'} пункт встречи от задачи «${task.title}»`
    );

    if (!exists && (!meeting.status || meeting.status === 'на паузе')) {
      await setDoc(
        doc(db, 'meetings', meeting.id),
        { ...meeting, status: 'в работе', resolved: false },
        { merge: true }
      );
    }
  };

  const getTaskDueReasons = (task: EngineeringTask): DueReasonOption[] => {
    if (Array.isArray(task.dueReasons)) return task.dueReasons;
    if (task.dueReason && DUE_REASON_OPTIONS.includes(task.dueReason as DueReasonOption)) {
      return [task.dueReason as DueReasonOption];
    }
    return [];
  };

  const toggleDueReason = async (task: EngineeringTask, option: DueReasonOption) => {
    const current = getTaskDueReasons(task);
    const next = current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option];
    await updateTask(task, {
      dueReasons: next,
      dueReason: next.join(', '),
    });
  };

  const priorityLevels: (0 | 1 | 2 | 3)[] = [0, 1, 2, 3];

  return (
    <div className="space-y-4">
      {/* Панель фильтров и быстрого создания */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl w-52 focus:bg-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            value={filterUserUid}
            onChange={(e) => setFilterUserUid(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
          >
            <option value="all">{t(lang, 'allEngineers')}</option>
            {approvedUsers.map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.fullName || u.email}
              </option>
            ))}
          </select>

          <select
            value={filterProjNum}
            onChange={(e) => setFilterProjNum(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
          >
            <option value="all">{t(lang, 'allProjects')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.number}>
                #{p.number} — {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
          >
            <option value="all">{t(lang, 'allStatuses')}</option>
            <option value="__empty__">{t(lang, 'noStatusLabel')}</option>
            {TASK_STATUSES.filter((s) => s !== '').map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideDone}
              onChange={(e) => setHideDone(e.target.checked)}
              className="rounded text-indigo-600"
            />
            <span>{t(lang, 'hideDone')}</span>
          </label>
        </div>

        <button
          type="button"
          onClick={() => handleCreateQuickTask(0)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 shadow-xs transition-colors"
        >
          <Plus size={14} /> {t(lang, 'addTaskBtn')}
        </button>
      </div>

      {/* ТАБЛИЦА ЗАДАЧ */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-500 font-semibold">
              <th className="py-2.5 px-2.5 w-9 text-center">#</th>
              <th className="py-2.5 px-2.5 w-24">Project</th>
              <th className="py-2.5 px-2.5 w-24">Stage</th>
              <th className="py-2.5 px-2.5 min-w-[165px]">User</th>
              <th className="py-2.5 px-2.5 min-w-[260px]">Task</th>
              <th className="py-2.5 px-2.5 w-20 text-center">Priority</th>
              <th className="py-2.5 px-2.5 w-28">Start date</th>
              <th className="py-2.5 px-2.5 w-28">Due date</th>
              <th className="py-2.5 px-2.5 w-36">Status</th>
              <th className="py-2.5 px-2.5 w-20 text-center">Time</th>
              <th className="py-2.5 px-2.5 w-32">Review</th>
              <th className="py-2.5 px-2.5 w-32">Distribution</th>
            </tr>
          </thead>

          <tbody>
            {priorityLevels.map((prio) => {
              const groupTasks = filteredTasks.filter((tk) => tk.priority === prio);
              const collapsed = !!collapsedGroups[prio];

              return (
                <React.Fragment key={prio}>
                  <tr className="bg-slate-100/80 border-y border-slate-200/80">
                    <td colSpan={12} className="py-1.5 px-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedGroups((prev) => ({ ...prev, [prio]: !prev[prio] }))
                          }
                          className="text-slate-500 hover:text-slate-900 p-0.5"
                        >
                          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        </button>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          PRIORITY
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${priorityBadgeStyle(
                            prio
                          )}`}
                        >
                          P{prio}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {groupTasks.length}
                        </span>
                      </div>
                    </td>
                  </tr>

                  {!collapsed &&
                    groupTasks.map((tk, idx) => {
                      const isSelected = tk.id === selectedTask?.id;
                      const initials = (tk.assigneeName || 'U')
                        .split(' ')
                        .map((s) => s[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase();
                      const normStatus = normalizeTaskStatus(tk.status);
                      const normReview = normalizeReviewStatus(tk.review);
                      const normDist = normalizeDistributionStatus(tk.distribution);

                      return (
                        <tr
                          key={tk.id}
                          onClick={() => {
                            setSelectedTaskId(tk.id);
                            setChecklistPickerOpen(false);
                            setDueReasonPickerOpen(false);
                          }}
                          className={`border-b border-slate-100 cursor-pointer transition-colors ${
                            isSelected ? 'bg-indigo-50/90' : 'hover:bg-slate-50/90'
                          }`}
                        >
                          <td className="py-2 px-2.5 text-center text-slate-400 font-mono">
                            {idx + 1}
                          </td>

                          <td className="py-2 px-2.5">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-bold text-slate-800">
                              {tk.projectNum}
                            </span>
                          </td>

                          <td className="py-2 px-2.5">
                            <span className="inline-block px-2.5 py-0.5 rounded-full bg-blue-600 text-white font-bold text-[11px]">
                              {tk.stage || 'WR'}
                            </span>
                          </td>

                          <td className="py-2 px-2.5">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {initials}
                              </span>
                              <span className="font-medium text-slate-800 truncate">
                                {tk.assigneeName}
                              </span>
                            </div>
                          </td>

                          <td className="py-2 px-2.5 font-semibold text-slate-900">
                            <div className="flex items-center gap-1.5">
                              <span>{tk.title}</span>
                              {(tk.subtasks || []).length > 0 && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-600 font-normal">
                                  {(tk.subtasks || []).filter((s) => s.done).length}/
                                  {(tk.subtasks || []).length}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-2 px-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${priorityBadgeStyle(
                                tk.priority
                              )}`}
                            >
                              P{tk.priority}
                            </span>
                          </td>

                          <td className="py-2 px-2.5 font-mono text-slate-600">{tk.startDate}</td>

                          <td className="py-2 px-2.5 font-mono text-slate-700 font-medium">
                            {tk.dueDate || '—'}
                          </td>

                          <td className="py-2 px-2.5" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={normStatus}
                              onChange={(e) =>
                                updateTask(
                                  tk,
                                  { status: e.target.value as TaskStatus },
                                  `Изменил статус задачи «${tk.title}» на «${e.target.value || '—'}»`
                                )
                              }
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer focus:outline-none ${statusBadgeStyle(
                                normStatus
                              )}`}
                            >
                              {TASK_STATUSES.map((st) => (
                                <option key={st || 'empty'} value={st} className="bg-white text-slate-900">
                                  {st === '' ? '—' : st}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2 px-2.5 text-center font-mono text-slate-600">
                            {tk.timeSpent || ''}
                          </td>

                          <td className="py-2 px-2.5" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={normReview}
                              onChange={(e) =>
                                updateTask(tk, { review: e.target.value as ReviewStatus })
                              }
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold cursor-pointer focus:outline-none ${reviewBadgeStyle(
                                normReview
                              )}`}
                            >
                              {REVIEW_STATUSES.map((rev) => (
                                <option key={rev || 'empty'} value={rev} className="bg-white text-slate-900">
                                  {rev === '' ? '—' : rev}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2 px-2.5" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={normDist}
                              onChange={(e) =>
                                updateTask(tk, {
                                  distribution: e.target.value as DistributionStatus,
                                })
                              }
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold cursor-pointer focus:outline-none ${distBadgeStyle(
                                normDist
                              )}`}
                            >
                              {DISTRIBUTION_STATUSES.map((d) => (
                                <option key={d || 'empty'} value={d} className="bg-white text-slate-900">
                                  {d === '' ? '—' : d}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}

                  {!collapsed && (
                    <tr className="border-b border-slate-200/70">
                      <td colSpan={12} className="py-1.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleCreateQuickTask(prio)}
                          className="text-[11px] text-slate-400 hover:text-indigo-600 font-medium flex items-center gap-1"
                        >
                          <Plus size={12} /> {t(lang, 'addTaskInGroup')} P{prio}
                        </button>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* НИЖНЯЯ ДЕТАЛЬНАЯ КАРТОЧКА ЗАДАЧИ */}
      {selectedTask && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex-1 min-w-[260px] space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedTask.projectId}
                  onChange={(e) => {
                    const proj = projects.find((p) => p.id === e.target.value);
                    updateTask(selectedTask, {
                      projectId: proj?.id || '',
                      projectNum: proj?.number || selectedTask.projectNum,
                      stage: proj?.stage || selectedTask.stage,
                    });
                  }}
                  className="px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-lg font-bold text-slate-800"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.number} — {p.name}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={selectedTask.stage}
                  onChange={(e) => updateTask(selectedTask, { stage: e.target.value })}
                  className="w-20 px-2.5 py-1 bg-blue-50 border border-blue-200 rounded-lg font-bold text-blue-800 text-center"
                />

                {selectedTask.createdByName && (
                  <span className="text-[11px] text-slate-400">
                    Создал: <b className="text-slate-600">{selectedTask.createdByName}</b>
                  </span>
                )}
              </div>

              <input
                type="text"
                value={selectedTask.title}
                onChange={(e) => updateTask(selectedTask, { title: e.target.value })}
                className="w-full text-base font-extrabold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none py-1"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await updateTask(
                    selectedTask,
                    { updatedAt: new Date().toISOString() },
                    `Сохранил задачу «${selectedTask.title}»`
                  );
                  setSelectedTaskId('');
                }}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 shadow-xs"
              >
                <Check size={14} /> {t(lang, 'createSaveBtn')}
              </button>

              {currentUser.role === 'admin' && (
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`Удалить задачу «${selectedTask.title}»?`)) {
                      await deleteDoc(doc(db, 'tasks', selectedTask.id));
                      setSelectedTaskId('');
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold flex items-center gap-1"
                >
                  <Trash2 size={13} /> {t(lang, 'deleteBtn')}
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedTaskId('')}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Левая половина */}
            <div className="lg:col-span-6 space-y-4">
              <div className="font-bold text-sm text-slate-800">{t(lang, 'taskParams')}</div>

              {/* User + Priority */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'assigneeLabel')}
                  </label>
                  <select
                    value={selectedTask.assigneeUid}
                    onChange={(e) => {
                      const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                      updateTask(
                        selectedTask,
                        {
                          assigneeUid: u?.uid || '',
                          assigneeName: u ? u.fullName || u.email : '',
                        },
                        `Назначил исполнителем задачи «${selectedTask.title}»: ${
                          u?.fullName || u?.email
                        }`
                      );
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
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
                    {t(lang, 'priorityLabel')}
                  </label>
                  <select
                    value={selectedTask.priority}
                    onChange={(e) =>
                      updateTask(selectedTask, { priority: Number(e.target.value) as any })
                    }
                    className="w-full px-3 py-2 bg-amber-100/80 border border-amber-300 rounded-xl font-bold text-amber-950"
                  >
                    <option value={0}>P0 — Критический</option>
                    <option value={1}>P1 — Высокий</option>
                    <option value={2}>P2 — Средний</option>
                    <option value={3}>P3 — Обычный</option>
                  </select>
                </div>
              </div>

              {/* Status + Review + Distribution (как в AT) */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'statusLabel')}
                  </label>
                  <select
                    value={normalizeTaskStatus(selectedTask.status)}
                    onChange={(e) =>
                      updateTask(selectedTask, { status: e.target.value as TaskStatus })
                    }
                    className={`w-full px-2.5 py-1.5 rounded-xl font-bold text-xs cursor-pointer focus:outline-none ${statusBadgeStyle(
                      selectedTask.status
                    )}`}
                  >
                    {TASK_STATUSES.map((st) => (
                      <option key={st || 'empty'} value={st} className="bg-white text-slate-900">
                        {st === '' ? '—' : st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'reviewLabel')}
                  </label>
                  <select
                    value={normalizeReviewStatus(selectedTask.review)}
                    onChange={(e) =>
                      updateTask(selectedTask, { review: e.target.value as ReviewStatus })
                    }
                    className={`w-full px-2.5 py-1.5 rounded-xl font-bold text-xs cursor-pointer focus:outline-none ${reviewBadgeStyle(
                      selectedTask.review
                    )}`}
                  >
                    {REVIEW_STATUSES.map((rev) => (
                      <option key={rev || 'empty'} value={rev} className="bg-white text-slate-900">
                        {rev === '' ? '—' : rev}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'distributionLabel')}
                  </label>
                  <select
                    value={normalizeDistributionStatus(selectedTask.distribution)}
                    onChange={(e) =>
                      updateTask(selectedTask, {
                        distribution: e.target.value as DistributionStatus,
                      })
                    }
                    className={`w-full px-2.5 py-1.5 rounded-xl font-bold text-xs cursor-pointer focus:outline-none ${distBadgeStyle(
                      selectedTask.distribution
                    )}`}
                  >
                    {DISTRIBUTION_STATUSES.map((d) => (
                      <option key={d || 'empty'} value={d} className="bg-white text-slate-900">
                        {d === '' ? '—' : d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Start date, Due date, Due Reason */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    {t(lang, 'startDateLabel')}
                  </label>
                  <input
                    type="text"
                    value={selectedTask.startDate}
                    onChange={(e) => updateTask(selectedTask, { startDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    {t(lang, 'dueDateLabel')}
                  </label>
                  <input
                    type="text"
                    value={selectedTask.dueDate}
                    onChange={(e) => updateTask(selectedTask, { dueDate: e.target.value })}
                    placeholder="dd/mm/yyyy"
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono"
                  />
                </div>
                <div className="relative">
                  <label className="block text-[11px] text-slate-500 mb-1">
                    {t(lang, 'dueReasonLabel')}
                  </label>
                  <div
                    onClick={() => setDueReasonPickerOpen((v) => !v)}
                    className="min-h-[34px] px-2 py-1 border border-slate-200 rounded-xl bg-white cursor-pointer flex flex-wrap items-center gap-1 hover:border-indigo-400"
                  >
                    {getTaskDueReasons(selectedTask).length === 0 ? (
                      <span className="text-slate-400 text-[11px]">{t(lang, 'selectReason')}</span>
                    ) : (
                      getTaskDueReasons(selectedTask).map((r) => (
                        <span
                          key={r}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${dueReasonBadgeStyle(
                            r
                          )}`}
                        >
                          {r}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleDueReason(selectedTask, r);
                            }}
                            className="hover:opacity-70"
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {dueReasonPickerOpen && (
                    <div className="mt-1.5 p-2 bg-white border border-slate-300 rounded-xl shadow-lg space-y-1 z-20 relative">
                      {DUE_REASON_OPTIONS.map((opt) => {
                        const checked = getTaskDueReasons(selectedTask).includes(opt);
                        return (
                          <label
                            key={opt}
                            className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDueReason(selectedTask, opt)}
                              className="rounded text-indigo-600"
                            />
                            <span
                              className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${dueReasonBadgeStyle(
                                opt
                              )}`}
                            >
                              {opt}
                            </span>
                          </label>
                        );
                      })}
                      <div className="pt-1 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setDueReasonPickerOpen(false)}
                          className="text-[11px] font-bold text-indigo-600 hover:underline px-2"
                        >
                          OK
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Подзадачи / Чек-лист задачи с привязкой к чек-листу статуса проекта */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    {t(lang, 'subtasksTitle')} ({(selectedTask.subtasks || []).length})
                  </span>
                  {selectedTaskProject && (
                    <button
                      type="button"
                      onClick={() => setChecklistPickerOpen((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] flex items-center gap-1"
                    >
                      <FolderKanban size={13} />
                      {t(lang, 'linkFromProjectChecklist')} #{selectedTaskProject.number}
                    </button>
                  )}
                </div>

                {/* Выбор пунктов из чек-листа проекта */}
                {checklistPickerOpen && selectedTaskProject && (
                  <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2.5 max-h-64 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-indigo-900 text-[11px]">
                        Чек-лист проекта #{selectedTaskProject.number}:
                      </span>
                      <button
                        type="button"
                        onClick={() => setChecklistPickerOpen(false)}
                        className="text-slate-500 hover:text-slate-800"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {(selectedTaskProject.checklistSections || []).length === 0 ? (
                      <div className="text-slate-500 text-[11px]">
                        В проекте #{selectedTaskProject.number} пока нет разделов чек-листа.
                      </div>
                    ) : (
                      (selectedTaskProject.checklistSections || []).map((sec) => (
                        <div key={sec.id} className="space-y-1">
                          <div className="font-extrabold text-[11px] text-slate-700 uppercase">
                            {sec.title}
                          </div>
                          <div className="space-y-1 pl-1">
                            {sec.items.map((item) => {
                              const rawItemTitle =
                                item.title || (item as any).name || (item as any).text || 'Пункт';
                              const alreadyLinked = (selectedTask.subtasks || []).some(
                                (s) =>
                                  s.projectSectionId === sec.id &&
                                  s.projectChecklistItemId === item.id
                              );
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  disabled={alreadyLinked}
                                  onClick={() =>
                                    handleAttachProjectChecklistItem(
                                      selectedTask,
                                      sec.id,
                                      sec.title,
                                      item.id,
                                      rawItemTitle,
                                      item.status === 'Выполнено'
                                    )
                                  }
                                  className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                                    alreadyLinked
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 cursor-default'
                                      : 'bg-white border-slate-200 hover:border-indigo-400 text-slate-800'
                                  }`}
                                >
                                  <span className="flex-1 text-slate-800">{rawItemTitle}</span>
                                  <span className="shrink-0 font-bold text-[10px]">
                                    {alreadyLinked
                                      ? '✓ Привязано'
                                      : `+ Привязать${item.status ? ` (${item.status})` : ''}`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskText}
                    onChange={(e) => setNewSubtaskText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSubtask(selectedTask);
                      }
                    }}
                    placeholder={t(lang, 'addSubtaskPlaceholder')}
                    className="flex-1 px-3 py-1.5 border border-slate-200 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSubtask(selectedTask)}
                    className="px-3 py-1.5 bg-indigo-600 text-white rounded-xl font-bold"
                  >
                    {t(lang, 'addPointBtn')}
                  </button>
                </div>

                <div className="space-y-1.5">
                  {(selectedTask.subtasks || []).map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/70"
                    >
                      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={sub.done}
                          onChange={() => handleToggleSubtask(selectedTask, sub)}
                          className="rounded text-indigo-600"
                        />
                        {sub.projectChecklistItemId && (
                          <span
                            title="Синхронизировано с чек-листом проекта"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-700 font-bold text-[10px] shrink-0"
                          >
                            <Link2 size={10} /> Проект
                          </span>
                        )}
                        <span className={sub.done ? 'line-through text-slate-400' : 'text-slate-800'}>
                          {sub.text || (sub as any).title || 'Подзадача'}
                        </span>
                        {sub.doneBy && (
                          <span className="text-[10px] text-slate-400 shrink-0">
                            ({sub.doneAt} • {sub.doneBy})
                          </span>
                        )}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updateTask(selectedTask, {
                            subtasks: selectedTask.subtasks.filter((s) => s.id !== sub.id),
                          })
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'moreInfoLabel')}
                  </label>
                  <textarea
                    rows={3}
                    value={selectedTask.moreInfo}
                    onChange={(e) => updateTask(selectedTask, { moreInfo: e.target.value })}
                    placeholder={t(lang, 'moreInfoPlaceholder')}
                    className="w-full p-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    {t(lang, 'formatLabel')}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {FORMAT_OPTIONS.map((fmt) => {
                      const active = (selectedTask.format || []).includes(fmt);
                      return (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => {
                            const cur = selectedTask.format || [];
                            const next = active ? cur.filter((f) => f !== fmt) : [...cur, fmt];
                            updateTask(selectedTask, { format: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          {fmt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-700 block">
                  {t(lang, 'linkedMeetingsTitle')}
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {meetings
                    .filter((m) => !m.projectNum || m.projectNum === selectedTask.projectNum)
                    .map((m) => {
                      const linked = (selectedTask.linkedMeetingIds || []).includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMeetingLink(selectedTask, m)}
                          className={`px-2.5 py-1 rounded-full text-[11px] border text-left transition-colors ${
                            linked
                              ? 'bg-amber-300 border-amber-400 text-amber-950 font-bold'
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-400'
                          }`}
                        >
                          {linked ? '✓ ' : '+ '}
                          {m.date}: {m.decisions.slice(0, 55)}
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>

            {/* Правая половина: Ежедневный прогресс, скриншоты и вложения */}
            <div className="lg:col-span-6 space-y-4 lg:border-l lg:border-slate-100 lg:pl-6">
              <div className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                <Clock size={15} className="text-indigo-600" />
                {t(lang, 'dailyProgressTitle')}
              </div>

              <form
                onSubmit={(e) => handleAddDailyLog(e, selectedTask)}
                className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      {t(lang, 'workDateLabel')}
                    </label>
                    <input
                      type="text"
                      value={logDate}
                      onChange={(e) => setLogDate(e.target.value)}
                      className="w-full px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      {t(lang, 'timeSpentLabel')}
                    </label>
                    <input
                      type="text"
                      value={logTime}
                      onChange={(e) => setLogTime(e.target.value)}
                      placeholder="2.5 ч"
                      className="w-full px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  required
                  value={logNote}
                  onChange={(e) => setLogNote(e.target.value)}
                  placeholder={t(lang, 'dailyNotePlaceholder')}
                  className="w-full p-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-indigo-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium">
                    <ImageIcon size={13} />
                    <span>
                      {t(lang, 'screenshotBtn')} ({logScreenshots.length})
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleLogScreenshotUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1"
                  >
                    <CheckCircle2 size={13} /> {t(lang, 'logProgressBtn')}
                  </button>
                </div>
              </form>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(selectedTask.dailyLogs || []).length === 0 ? (
                  <p className="text-slate-400 text-center py-4">{t(lang, 'noLogsYet')}</p>
                ) : (
                  (selectedTask.dailyLogs || []).map((lg) => (
                    <div
                      key={lg.id}
                      className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-900">{lg.authorName}</span>
                        <span className="font-mono text-indigo-600 font-semibold">
                          {lg.date} • {lg.timeSpent}
                        </span>
                      </div>
                      <p className="text-slate-700 whitespace-pre-wrap">{lg.note}</p>
                      {(lg.screenshots || []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {lg.screenshots.map((src, i) => (
                            <img
                              key={i}
                              src={src}
                              onClick={() => onPreviewImage(src)}
                              alt="screenshot"
                              className="w-16 h-12 object-cover rounded-lg border border-slate-300 cursor-zoom-in"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1">
                    <Paperclip size={13} /> {t(lang, 'attachmentsTitle')}
                  </span>
                  <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold">
                    {t(lang, 'attachFileBtn')}
                    <input
                      type="file"
                      onChange={(e) => handleAttachmentUpload(e, selectedTask)}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(selectedTask.attachments || []).map((att) => (
                    <a
                      key={att.id}
                      href={att.url}
                      download={att.name}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium flex items-center gap-1.5"
                    >
                      <Paperclip size={12} /> {att.name}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
