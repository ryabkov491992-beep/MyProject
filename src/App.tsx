import React, { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  Calendar as CalendarIcon,
  FolderKanban,
  CheckSquare,
  FileBarChart2,
  Users,
  Plus,
  Search,
  Trash2,
  LogOut,
  Image as ImageIcon,
  ShieldCheck,
  Bell,
  CheckCheck,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  updateDoc,
  query,
  orderBy,
  limit,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  signOut,
  ensureUserProfile,
  writeAuditLog,
  compressScreenshotWebP,
  sendAppNotification,
} from './firebase';
import {
  LangCode,
  UserProfile,
  EngineeringTask,
  AuditLogEntry,
  ProjectStageCode,
  ProjectCadEnv,
  TaskDailyLog,
  AppNotification,
} from './types';
import { t } from './i18n';
import { AuthScreen } from './components/AuthScreen';
import { AdminPanel } from './components/AdminPanel';
import { WeeklyReports } from './components/WeeklyReports';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  note?: string;
}

export interface ProjectRecord {
  id: string;
  number: string;
  name: string;
  client: string;
  responsibleUid: string;
  responsibleName: string;
  coordinatorUid: string;
  coordinatorName: string;
  stage: ProjectStageCode;
  cadEnv: ProjectCadEnv;
  revitVersion: string;
  folderPath: string;
  status: 'active' | 'hold' | 'done';
  nextDeadline: string;
  generalNotes: string;
  checklist: ChecklistItem[];
  updatedAt: string;
}

export interface MeetingRecord {
  id: string;
  date: string;
  time: string;
  projectId: string;
  projectNum: string;
  title: string;
  participants: string;
  decisions: string;
  actionItems: string;
  createdAt: string;
}

const PROJECT_STAGES: ProjectStageCode[] = ['SR', 'H', 'TR', 'H(TR)', 'WR', 'W(WR)'];
const CAD_ENVS: ProjectCadEnv[] = ['AutoCAD', 'Revit', 'Revit BIM'];
const REVIT_VERSIONS = ['2022', '2023', '2024', '2025'];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const readLegacyIndexedDB = async (): Promise<{
  projects: any[];
  meetings: any[];
  tasks: any[];
}> => {
  return new Promise((resolve) => {
    try {
      if (!window.indexedDB) {
        resolve({ projects: [], meetings: [], tasks: [] });
        return;
      }
      const req = window.indexedDB.open('ProjectStatusDB');
      req.onerror = () => resolve({ projects: [], meetings: [], tasks: [] });
      req.onsuccess = () => {
        const idb = req.result;
        const storeNames = Array.from(idb.objectStoreNames);
        if (storeNames.length === 0) {
          resolve({ projects: [], meetings: [], tasks: [] });
          return;
        }
        const result: any = { projects: [], meetings: [], tasks: [] };
        let pending = storeNames.length;
        storeNames.forEach((storeName) => {
          try {
            const tx = idb.transaction(storeName, 'readonly');
            const store = tx.objectStore(storeName);
            const getAllReq = store.getAll();
            getAllReq.onsuccess = () => {
              const items = getAllReq.result || [];
              const key = storeName.toLowerCase();
              if (key.includes('project')) result.projects = items;
              else if (key.includes('meeting')) result.meetings = items;
              else if (key.includes('task')) result.tasks = items;
              pending -= 1;
              if (pending === 0) resolve(result);
            };
            getAllReq.onerror = () => {
              pending -= 1;
              if (pending === 0) resolve(result);
            };
          } catch {
            pending -= 1;
            if (pending === 0) resolve(result);
          }
        });
      };
    } catch {
      resolve({ projects: [], meetings: [], tasks: [] });
    }
  });
};

export function App() {
  const [lang, setLang] = useState<LangCode>('ru');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  const [activeTab, setActiveTab] = useState<
    'overview' | 'meetings' | 'projects' | 'tasks' | 'reports' | 'admin'
  >('projects');

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [tasks, setTasks] = useState<EngineeringTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  const [legacyData, setLegacyData] = useState<{
    projects: any[];
    meetings: any[];
    tasks: any[];
  }>({ projects: [], meetings: [], tasks: [] });

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Формы создания проекта
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [pNum, setPNum] = useState('');
  const [pName, setPName] = useState('');
  const [pClient, setPClient] = useState('');
  const [pStage, setPStage] = useState<ProjectStageCode>('WR');
  const [pCadEnv, setPCadEnv] = useState<ProjectCadEnv>('Revit');
  const [pRevitVer, setPRevitVer] = useState('2024');
  const [pRespUid, setPRespUid] = useState('');
  const [pCoordUid, setPCoordUid] = useState('');
  const [newCheckItem, setNewCheckItem] = useState('');

  // Форма встречи
  const [mDate, setMDate] = useState(todayFormatted());
  const [mTime, setMTime] = useState('10:00');
  const [mProjId, setMProjId] = useState('');
  const [mTitle, setMTitle] = useState('');
  const [mParticipants, setMParticipants] = useState('');
  const [mDecisions, setMDecisions] = useState('');

  // Форма задачи
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [tTitle, setTTitle] = useState('');
  const [tProjId, setTProjId] = useState('');
  const [tAssigneeUid, setTAssigneeUid] = useState('');
  const [tReviewerUid, setTReviewerUid] = useState('');
  const [tSenderUid, setTSenderUid] = useState('');
  const [tPriority, setTPriority] = useState<number>(2);
  const [tDueDate, setTDueDate] = useState(todayFormatted());
  const [tDesc, setTDesc] = useState('');

  // Дневной отчёт внутри задачи
  const [logTime, setLogTime] = useState('');
  const [logWork, setLogWork] = useState('');
  const [logMasterplanShots, setLogMasterplanShots] = useState<string[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseUid(null);
        setCurrentUser(null);
        setAuthReady(true);
        return;
      }
      setFirebaseUid(fbUser.uid);
      await ensureUserProfile(fbUser.uid, fbUser.email || '');
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    readLegacyIndexedDB().then((res) => setLegacyData(res));
  }, []);

  useEffect(() => {
    if (!firebaseUid) return;
    const unsub = onSnapshot(doc(db, 'users', firebaseUid), (snap) => {
      if (snap.exists()) {
        setCurrentUser(snap.data() as UserProfile);
      }
    });
    return () => unsub();
  }, [firebaseUid]);

  const isApproved = currentUser && (currentUser.role === 'user' || currentUser.role === 'admin');

  useEffect(() => {
    if (!isApproved || !firebaseUid) return;

    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      setUsers(snap.docs.map((d) => d.data() as UserProfile));
    });

    const unsubProjects = onSnapshot(collection(db, 'projects'), (snap) => {
      const list = snap.docs.map((d) => d.data() as ProjectRecord);
      list.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
      setProjects(list);
      if (list.length > 0 && !selectedProjectId) {
        setSelectedProjectId(list[0].id);
      }
    });

    const unsubMeetings = onSnapshot(collection(db, 'meetings'), (snap) => {
      const list = snap.docs.map((d) => d.data() as MeetingRecord);
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setMeetings(list);
    });

    const unsubTasks = onSnapshot(collection(db, 'tasks'), (snap) => {
      const list = snap.docs.map((d) => d.data() as EngineeringTask);
      list.sort((a, b) => a.priority - b.priority);
      setTasks(list);
      if (list.length > 0 && !selectedTaskId) {
        setSelectedTaskId(list[0].id);
      }
    });

    const qLogs = query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(120));
    const unsubLogs = onSnapshot(qLogs, (snap) => {
      setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() } as AuditLogEntry)));
    });

    const qNotifs = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', firebaseUid),
      limit(40)
    );
    const unsubNotifs = onSnapshot(qNotifs, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AppNotification));
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setNotifications(list);
    });

    return () => {
      unsubUsers();
      unsubProjects();
      unsubMeetings();
      unsubTasks();
      unsubLogs();
      unsubNotifs();
    };
  }, [isApproved, firebaseUid]);

  const approvedUsers = useMemo(
    () => users.filter((u) => u.role === 'user' || u.role === 'admin'),
    [users]
  );

  const pendingUsersCount = useMemo(
    () => users.filter((u) => u.role === 'pending').length,
    [users]
  );

  const unreadNotifsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const handleMarkAllNotifsRead = async () => {
    for (const n of notifications.filter((item) => !item.read)) {
      await updateDoc(doc(db, 'notifications', n.id), { read: true });
    }
  };

  const handleMigrateLocalData = async () => {
    if (!currentUser) return;
    let count = 0;
    for (const lp of legacyData.projects) {
      const id = String(lp.id || `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const rec: ProjectRecord = {
        id,
        number: String(lp.number || lp.projectNumber || '0000'),
        name: String(lp.name || lp.title || 'Проект'),
        client: String(lp.client || ''),
        responsibleUid: currentUser.uid,
        responsibleName: currentUser.fullName || currentUser.email,
        coordinatorUid: '',
        coordinatorName: '',
        stage: PROJECT_STAGES.includes(lp.stage) ? lp.stage : 'WR',
        cadEnv: CAD_ENVS.includes(lp.cadEnv) ? lp.cadEnv : 'Revit',
        revitVersion: String(lp.revitVersion || '2024'),
        folderPath: String(lp.folderPath || ''),
        status: lp.status === 'hold' || lp.status === 'done' ? lp.status : 'active',
        nextDeadline: String(lp.nextDeadline || ''),
        generalNotes: String(lp.generalNotes || lp.notes || ''),
        checklist: Array.isArray(lp.checklist)
          ? lp.checklist.map((c: any, idx: number) => ({
              id: String(c.id || idx),
              text: typeof c === 'string' ? c : String(c.text || ''),
              done: Boolean(c.done || c.completed),
              note: c.note || '',
            }))
          : [],
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'projects', id), rec, { merge: true });
      count++;
    }

    for (const lm of legacyData.meetings) {
      const id = String(lm.id || `meet_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      const rec: MeetingRecord = {
        id,
        date: String(lm.date || todayFormatted()),
        time: String(lm.time || '10:00'),
        projectId: String(lm.projectId || ''),
        projectNum: String(lm.projectNum || ''),
        title: String(lm.title || 'Встреча'),
        participants: String(lm.participants || ''),
        decisions: String(lm.decisions || lm.notes || ''),
        actionItems: String(lm.actionItems || ''),
        createdAt: lm.createdAt || new Date().toISOString(),
      };
      await setDoc(doc(db, 'meetings', id), rec, { merge: true });
      count++;
    }

    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: currentUser.fullName || currentUser.email,
      action: `Перенёс локальные данные в облако (${count} записей)`,
    });
    setLegacyData({ projects: [], meetings: [], tasks: [] });
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !pNum.trim()) return;
    const id = `proj_${Date.now()}`;
    const resp = approvedUsers.find((u) => u.uid === pRespUid) || currentUser;
    const coord = approvedUsers.find((u) => u.uid === pCoordUid);

    const newProj: ProjectRecord = {
      id,
      number: pNum.trim(),
      name: pName.trim() || `Проект ${pNum.trim()}`,
      client: pClient.trim(),
      responsibleUid: resp.uid,
      responsibleName: resp.fullName || resp.email,
      coordinatorUid: coord?.uid || '',
      coordinatorName: coord ? coord.fullName || coord.email : '',
      stage: pStage,
      cadEnv: pCadEnv,
      revitVersion: pCadEnv === 'AutoCAD' ? '' : pRevitVer,
      folderPath: '',
      status: 'active',
      nextDeadline: '',
      generalNotes: '',
      checklist: [],
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'projects', id), newProj);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: currentUser.fullName || currentUser.email,
      actorPc: currentUser.pcNumber,
      projectNum: newProj.number,
      action: `Создал проект #${newProj.number} (${newProj.name})`,
      details: `Стадия: ${newProj.stage}, Среда: ${newProj.cadEnv} ${newProj.revitVersion}`,
    });

    setSelectedProjectId(id);
    setNewProjectOpen(false);
    setPNum('');
    setPName('');
    setPClient('');
  };

  const updateProjectField = async (proj: ProjectRecord, patch: Partial<ProjectRecord>, logAction?: string) => {
    if (!currentUser) return;
    const updated: ProjectRecord = {
      ...proj,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'projects', proj.id), updated, { merge: true });
    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: currentUser.fullName || currentUser.email,
        actorPc: currentUser.pcNumber,
        projectNum: proj.number,
        action: logAction,
      });
    }
  };

  const handleCreateMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !mTitle.trim()) return;
    const proj = projects.find((p) => p.id === mProjId);
    const id = `meet_${Date.now()}`;
    const rec: MeetingRecord = {
      id,
      date: mDate,
      time: mTime,
      projectId: proj?.id || '',
      projectNum: proj?.number || '',
      title: mTitle.trim(),
      participants: mParticipants.trim(),
      decisions: mDecisions.trim(),
      actionItems: '',
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'meetings', id), rec);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: currentUser.fullName || currentUser.email,
      projectNum: proj?.number,
      action: `Добавил встречу: ${rec.title} (${rec.date})`,
    });
    setMTitle('');
    setMDecisions('');
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !tTitle.trim()) return;
    const proj = projects.find((p) => p.id === tProjId) || projects[0];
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
      linkedChecklistIndices: [],
      linkedMeetingIds: [],
      projectGeneralInfo: proj?.generalNotes || '',
      priority: Number(tPriority) || 1,
      dueDate: tDueDate,
      assigneeUid: assignee.uid,
      assigneeName: assignee.fullName || assignee.email,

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
      actorName: currentUser.fullName || currentUser.email,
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
        body: `${currentUser.fullName || currentUser.email} назначил вам: «${newTask.title}»`,
      });
    }

    setSelectedTaskId(id);
    setNewTaskOpen(false);
    setTTitle('');
    setTDesc('');
  };

  const updateTask = async (task: EngineeringTask, patch: Partial<EngineeringTask>, logAction?: string) => {
    if (!currentUser) return;
    const updated: EngineeringTask = {
      ...task,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'tasks', task.id), updated, { merge: true });
    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: currentUser.fullName || currentUser.email,
        actorPc: currentUser.pcNumber,
        projectNum: task.projectNum,
        action: logAction,
      });
    }
  };

  const handleScreenshotUpload = async (
    files: FileList | null,
    onDone: (compressedUrls: string[]) => void
  ) => {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const rawDataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      if (rawDataUrl) {
        const compressed = await compressScreenshotWebP(rawDataUrl);
        urls.push(compressed);
      }
    }
    onDone(urls);
  };

  const handleAddDailyLog = async (task: EngineeringTask) => {
    if (!currentUser || (!logWork.trim() && !logTime.trim())) return;
    const entry: TaskDailyLog = {
      id: `log_${Date.now()}`,
      date: todayFormatted(),
      authorUid: currentUser.uid,
      authorName: currentUser.fullName || currentUser.email,
      timeSpent: logTime.trim() || '1 ч',
      timeScreenshots: [],
      workDone: logWork.trim(),
      masterplanScreenshots: logMasterplanShots,
      createdAt: new Date().toISOString(),
    };
    const nextWorkDates = task.workDates.includes(entry.date)
      ? task.workDates
      : [...task.workDates, entry.date];

    await updateTask(
      task,
      {
        dailyLogs: [entry, ...(task.dailyLogs || [])],
        workDates: nextWorkDates,
      },
      `Добавил дневной отчёт по задаче «${task.title}» (${entry.timeSpent})`
    );
    setLogTime('');
    setLogWork('');
    setLogMasterplanShots([]);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center text-xs font-semibold text-slate-500">
        Загрузка ProjectStatus SUP...
      </div>
    );
  }

  if (!firebaseUid || !currentUser || currentUser.role === 'pending') {
    return <AuthScreen lang={lang} setLang={setLang} pendingProfile={currentUser} />;
  }

  const activeProject = projects.find((p) => p.id === selectedProjectId) || projects[0];
  const activeTask = tasks.find((tk) => tk.id === selectedTaskId) || tasks[0];

  const filteredProjects = projects.filter(
    (p) =>
      p.number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.client.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const hasLegacyData =
    legacyData.projects.length > 0 || legacyData.meetings.length > 0 || legacyData.tasks.length > 0;

  return (
    <div dir={lang === 'he' ? 'rtl' : 'ltr'} className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* ВЕРХНЯЯ ПАНЕЛЬ */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
              <Layers size={18} />
            </div>
            <div>
              <div className="font-bold text-sm leading-tight">{t(lang, 'appTitle')}</div>
              <div className="text-[10px] text-slate-400 hidden sm:block">{t(lang, 'appSubtitle')}</div>
            </div>
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto py-1">
            {[
              { id: 'overview', label: t(lang, 'tabOverview'), icon: CalendarIcon },
              { id: 'meetings', label: t(lang, 'tabMeetings'), icon: Users },
              { id: 'projects', label: t(lang, 'tabProjects'), icon: FolderKanban },
              { id: 'tasks', label: t(lang, 'tabTasks'), icon: CheckSquare },
              { id: 'reports', label: t(lang, 'tabReports'), icon: FileBarChart2 },
              { id: 'admin', label: t(lang, 'tabTeamAdmin'), icon: ShieldCheck, badge: pendingUsersCount },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  {tab.badge ? (
                    <span className="bg-amber-500 text-slate-950 text-[10px] font-extrabold px-1.5 py-0.2 rounded-full">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Правая часть: колокольчик + язык + профиль + выход */}
          <div className="flex items-center gap-2 shrink-0 relative">
            {/* Колокольчик уведомлений */}
            <button
              type="button"
              onClick={() => setNotifOpen(!notifOpen)}
              className="relative p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
            >
              <Bell size={15} />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-rose-600 text-white text-[10px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center">
                  {unreadNotifsCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute top-12 right-0 w-80 bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl z-50 overflow-hidden text-xs">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800">Уведомления ({unreadNotifsCount})</span>
                  {unreadNotifsCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllNotifsRead}
                      className="text-indigo-600 hover:underline font-semibold flex items-center gap-1"
                    >
                      <CheckCheck size={13} /> Прочитать все
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-slate-400">Новых уведомлений нет.</div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={async () => {
                          if (!n.read) {
                            await updateDoc(doc(db, 'notifications', n.id), { read: true });
                          }
                          if (n.taskId) {
                            setSelectedTaskId(n.taskId);
                            setActiveTab('tasks');
                          }
                          setNotifOpen(false);
                        }}
                        className={`p-3 cursor-pointer hover:bg-slate-50 ${
                          !n.read ? 'bg-indigo-50/60' : ''
                        }`}
                      >
                        <div className="font-bold text-slate-900">{n.title}</div>
                        <div className="text-slate-600 mt-0.5">{n.body}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center bg-slate-800 rounded-lg p-0.5">
              {(['ru', 'he', 'en'] as LangCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                    lang === code ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {code === 'he' ? 'עב' : code}
                </button>
              ))}
            </div>

            <div className="hidden md:flex flex-col text-right text-[11px] leading-tight">
              <span className="font-bold text-slate-100">
                {currentUser.fullName || currentUser.email}
              </span>
              <span className="text-slate-400">
                {currentUser.pcNumber ? `${currentUser.pcNumber} • ` : ''}
                {currentUser.role === 'admin' ? 'Admin' : 'Engineer'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => signOut(auth)}
              title={t(lang, 'logoutBtn')}
              className="p-2 rounded-lg bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white transition-colors"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* ОСНОВНОЙ КОНТЕНТ */}
      <main className="max-w-7xl w-full mx-auto p-4 flex-1">
        {/* 1. СВОДКА И КАЛЕНДАРЬ */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">Активных проектов</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {projects.filter((p) => p.status === 'active').length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">Задач в работе</div>
                <div className="text-2xl font-extrabold text-indigo-600 mt-1">
                  {tasks.filter((tk) => tk.status === 'в работе').length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">На проверке / С замечаниями</div>
                <div className="text-2xl font-extrabold text-amber-600 mt-1">
                  {tasks.filter((tk) => tk.reviewStatus !== 'проверено').length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">Сотрудников в команде</div>
                <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                  {approvedUsers.length}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="font-bold text-sm text-slate-800">Ближайшие встречи</h3>
                {meetings.length === 0 ? (
                  <p className="text-xs text-slate-400">Встреч пока нет.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {meetings.slice(0, 6).map((m) => (
                      <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-indigo-700 mr-2">
                            {m.projectNum ? `#${m.projectNum}` : ''}
                          </span>
                          <span className="font-semibold text-slate-800">{m.title}</span>
                        </div>
                        <span className="font-mono text-slate-500">
                          {m.date} {m.time}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="font-bold text-sm text-slate-800">Срочные задачи (P0–P1)</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {tasks
                    .filter((tk) => tk.status !== 'выполнено')
                    .slice(0, 6)
                    .map((tk) => (
                      <div
                        key={tk.id}
                        onClick={() => {
                          setSelectedTaskId(tk.id);
                          setActiveTab('tasks');
                        }}
                        className="py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 px-1 rounded"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              tk.priority === 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            P{tk.priority}
                          </span>
                          <span className="font-bold text-slate-700">#{tk.projectNum}</span>
                          <span className="text-slate-800">{tk.title}</span>
                        </div>
                        <span className="text-slate-500">{tk.assigneeName}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. ВСТРЕЧИ */}
        {activeTab === 'meetings' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form
              onSubmit={handleCreateMeeting}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs h-fit"
            >
              <h3 className="font-bold text-sm text-slate-800">Новая встреча</h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Дата</label>
                  <input
                    type="text"
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Время</label>
                  <input
                    type="text"
                    value={mTime}
                    onChange={(e) => setMTime(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Проект</label>
                <select
                  value={mProjId}
                  onChange={(e) => setMProjId(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
                  <option value="">— Общая встреча —</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.number} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Тема встречи</label>
                <input
                  type="text"
                  required
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="Координация шахт / Зум с архитектором..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Участники</label>
                <input
                  type="text"
                  value={mParticipants}
                  onChange={(e) => setMParticipants(e.target.value)}
                  placeholder="Михаил, Алекс, Янив..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Решения и заметки</label>
                <textarea
                  rows={3}
                  value={mDecisions}
                  onChange={(e) => setMDecisions(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg font-bold"
              >
                Добавить встречу
              </button>
            </form>

            <div className="lg:col-span-2 space-y-3">
              {meetings.map((m) => (
                <div key={m.id} className="bg-white rounded-xl border border-slate-200 p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {m.projectNum && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                          #{m.projectNum}
                        </span>
                      )}
                      <span className="font-bold text-sm text-slate-900">{m.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-500">
                        {m.date} • {m.time}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteDoc(doc(db, 'meetings', m.id))}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {m.participants && (
                    <div className="text-slate-500">
                      <b>Участники:</b> {m.participants}
                    </div>
                  )}
                  {m.decisions && (
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 whitespace-pre-wrap text-slate-700">
                      {m.decisions}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. СТАТУС ПРОЕКТА */}
        {activeTab === 'projects' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 space-y-3">
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск по № или названию..."
                      className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewProjectOpen(!newProjectOpen)}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 shrink-0"
                  >
                    <Plus size={14} /> Проект
                  </button>
                </div>

                {newProjectOpen && (
                  <form
                    onSubmit={handleCreateProject}
                    className="pt-2 border-t border-slate-200 space-y-2 text-xs"
                  >
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={pNum}
                        onChange={(e) => setPNum(e.target.value)}
                        placeholder="№ (1772)"
                        className="px-2 py-1.5 border border-slate-300 rounded-lg font-bold"
                      />
                      <input
                        type="text"
                        required
                        value={pName}
                        onChange={(e) => setPName(e.target.value)}
                        placeholder="Название объекта"
                        className="col-span-2 px-2 py-1.5 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <input
                      type="text"
                      value={pClient}
                      onChange={(e) => setPClient(e.target.value)}
                      placeholder="Заказчик / Архитектор"
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={pStage}
                        onChange={(e) => setPStage(e.target.value as ProjectStageCode)}
                        className="px-2 py-1.5 border border-slate-300 rounded-lg font-semibold"
                      >
                        {PROJECT_STAGES.map((st) => (
                          <option key={st} value={st}>
                            Стадия: {st}
                          </option>
                        ))}
                      </select>
                      <select
                        value={pCadEnv}
                        onChange={(e) => setPCadEnv(e.target.value as ProjectCadEnv)}
                        className="px-2 py-1.5 border border-slate-300 rounded-lg font-semibold"
                      >
                        {CAD_ENVS.map((env) => (
                          <option key={env} value={env}>
                            {env}
                          </option>
                        ))}
                      </select>
                      {pCadEnv !== 'AutoCAD' && (
                        <select
                          value={pRevitVer}
                          onChange={(e) => setPRevitVer(e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 rounded-lg"
                        >
                          {REVIT_VERSIONS.map((v) => (
                            <option key={v} value={v}>
                              Revit {v}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={pRespUid}
                        onChange={(e) => setPRespUid(e.target.value)}
                        className="px-2 py-1.5 border border-slate-300 rounded-lg"
                      >
                        <option value="">Ответственный (я)</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            Отв: {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                      <select
                        value={pCoordUid}
                        onChange={(e) => setPCoordUid(e.target.value)}
                        className="px-2 py-1.5 border border-slate-300 rounded-lg"
                      >
                        <option value="">Координатор (нет)</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            Коорд: {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-1.5 rounded-lg font-bold"
                    >
                      Сохранить проект
                    </button>
                  </form>
                )}
              </div>

              <div className="space-y-1.5 max-h-[70vh] overflow-y-auto">
                {filteredProjects.map((p) => {
                  const selected = activeProject?.id === p.id;
                  const doneCount = (p.checklist || []).filter((c) => c.done).length;
                  const totalCount = (p.checklist || []).length;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProjectId(p.id)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all text-xs ${
                        selected
                          ? 'bg-indigo-50/90 border-indigo-400 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-indigo-700">#{p.number}</span>
                        <div className="flex items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                            {p.stage}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-semibold text-[10px]">
                            {p.cadEnv}
                            {p.cadEnv !== 'AutoCAD' && p.revitVersion ? ` ${p.revitVersion}` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="font-bold text-slate-900 mt-1 truncate">{p.name}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                        <span>Отв: {p.responsibleName || '—'}</span>
                        {totalCount > 0 && (
                          <span className="font-semibold text-emerald-700">
                            Чек-лист: {doneCount}/{totalCount}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8">
              {!activeProject ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                  Выбери проект слева или создай новый.
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-extrabold text-indigo-700">
                          #{activeProject.number}
                        </span>
                        <input
                          type="text"
                          value={activeProject.name}
                          onChange={(e) => updateProjectField(activeProject, { name: e.target.value })}
                          className="text-base font-bold text-slate-900 border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="text-slate-500 mt-1">
                        Заказчик / Архитектор:{' '}
                        <input
                          type="text"
                          value={activeProject.client}
                          onChange={(e) => updateProjectField(activeProject, { client: e.target.value })}
                          placeholder="Указать..."
                          className="border-b border-slate-200 px-1 text-slate-700 focus:outline-none"
                        />
                      </div>
                    </div>

                    {currentUser.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Удалить проект #${activeProject.number}?`)) {
                            deleteDoc(doc(db, 'projects', activeProject.id));
                          }
                        }}
                        className="text-rose-600 hover:bg-rose-50 px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1"
                      >
                        <Trash2 size={13} /> Удалить
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Стадия проекта
                      </label>
                      <select
                        value={activeProject.stage}
                        onChange={(e) =>
                          updateProjectField(
                            activeProject,
                            { stage: e.target.value as ProjectStageCode },
                            `Изменил стадию проекта #${activeProject.number} на ${e.target.value}`
                          )
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-slate-800"
                      >
                        {PROJECT_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Среда проектирования
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          value={activeProject.cadEnv}
                          onChange={(e) =>
                            updateProjectField(
                              activeProject,
                              { cadEnv: e.target.value as ProjectCadEnv },
                              `Изменил среду проекта #${activeProject.number} на ${e.target.value}`
                            )
                          }
                          className="flex-1 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-slate-800"
                        >
                          {CAD_ENVS.map((env) => (
                            <option key={env} value={env}>
                              {env}
                            </option>
                          ))}
                        </select>
                        {activeProject.cadEnv !== 'AutoCAD' && (
                          <select
                            value={activeProject.revitVersion || '2024'}
                            onChange={(e) =>
                              updateProjectField(activeProject, { revitVersion: e.target.value })
                            }
                            className="w-20 px-1.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                          >
                            {REVIT_VERSIONS.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Статус проекта
                      </label>
                      <select
                        value={activeProject.status}
                        onChange={(e) =>
                          updateProjectField(activeProject, { status: e.target.value as any })
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="active">В работе (Active)</option>
                        <option value="hold">Пауза / Ожидание (Hold)</option>
                        <option value="done">Завершён (Done)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Ответственный инженер
                      </label>
                      <select
                        value={activeProject.responsibleUid}
                        onChange={(e) => {
                          const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                          updateProjectField(
                            activeProject,
                            {
                              responsibleUid: u?.uid || '',
                              responsibleName: u ? u.fullName || u.email : '',
                            },
                            `Назначил ответственного по #${activeProject.number}: ${u?.fullName || u?.email}`
                          );
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="">— Не назначен —</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email} {u.pcNumber ? `(${u.pcNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Координатор проекта
                      </label>
                      <select
                        value={activeProject.coordinatorUid}
                        onChange={(e) => {
                          const u = approvedUsers.find((usr) => usr.uid === e.target.value);
                          updateProjectField(
                            activeProject,
                            {
                              coordinatorUid: u?.uid || '',
                              coordinatorName: u ? u.fullName || u.email : '',
                            },
                            `Назначил координатора по #${activeProject.number}: ${u?.fullName || u?.email}`
                          );
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold"
                      >
                        <option value="">— Не назначен —</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email} {u.pcNumber ? `(${u.pcNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Папка на сервере / ACC Link
                      </label>
                      <input
                        type="text"
                        value={activeProject.folderPath || ''}
                        onChange={(e) =>
                          updateProjectField(activeProject, { folderPath: e.target.value })
                        }
                        placeholder="Z:\Projects\1772..."
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Общая информация и вводные по проекту
                    </label>
                    <textarea
                      rows={3}
                      value={activeProject.generalNotes || ''}
                      onChange={(e) =>
                        updateProjectField(activeProject, { generalNotes: e.target.value })
                      }
                      placeholder="Отметки, приямки, требования консультантов, ссылки на сервер..."
                      className="w-full p-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="font-bold text-slate-800">
                      Чек-лист и этапы выполнения ({(activeProject.checklist || []).filter((c) => c.done).length}/
                      {(activeProject.checklist || []).length})
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newCheckItem}
                        onChange={(e) => setNewCheckItem(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newCheckItem.trim()) {
                            e.preventDefault();
                            const next = [
                              ...(activeProject.checklist || []),
                              { id: `chk_${Date.now()}`, text: newCheckItem.trim(), done: false },
                            ];
                            updateProjectField(activeProject, { checklist: next });
                            setNewCheckItem('');
                          }
                        }}
                        placeholder="Добавить пункт чек-листа (например: Расстановка спринклеров -2 этаж)..."
                        className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newCheckItem.trim()) return;
                          const next = [
                            ...(activeProject.checklist || []),
                            { id: `chk_${Date.now()}`, text: newCheckItem.trim(), done: false },
                          ];
                          updateProjectField(activeProject, { checklist: next });
                          setNewCheckItem('');
                        }}
                        className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg font-bold"
                      >
                        Добавить
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {(activeProject.checklist || []).length === 0 ? (
                        <div className="p-4 text-center text-slate-400">Пунктов пока нет.</div>
                      ) : (
                        activeProject.checklist.map((item, idx) => (
                          <div
                            key={item.id}
                            className="p-2.5 flex items-center justify-between gap-2 bg-white hover:bg-slate-50"
                          >
                            <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={item.done}
                                onChange={() => {
                                  const next = activeProject.checklist.map((c, i) =>
                                    i === idx ? { ...c, done: !c.done } : c
                                  );
                                  updateProjectField(
                                    activeProject,
                                    { checklist: next },
                                    `${!item.done ? 'Выполнил' : 'Снял отметку'} пункт чек-листа в #${activeProject.number}: ${item.text}`
                                  );
                                }}
                                className="w-4 h-4 rounded text-indigo-600"
                              />
                              <span
                                className={
                                  item.done ? 'line-through text-slate-400' : 'text-slate-800 font-medium'
                                }
                              >
                                {item.text}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const next = activeProject.checklist.filter((_, i) => i !== idx);
                                updateProjectField(activeProject, { checklist: next });
                              }}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. ЗАДАЧИ КОМАНДЫ */}
        {activeTab === 'tasks' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 space-y-3">
              <div className="bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-xs text-slate-700">Задачи ({tasks.length})</span>
                <button
                  type="button"
                  onClick={() => setNewTaskOpen(!newTaskOpen)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1"
                >
                  <Plus size={14} /> Новая задача
                </button>
              </div>

              {newTaskOpen && (
                <form
                  onSubmit={handleCreateTask}
                  className="bg-white p-3.5 rounded-xl border border-indigo-200 space-y-2.5 text-xs shadow-sm"
                >
                  <div className="font-bold text-indigo-900">Постановка задачи</div>
                  <select
                    value={tProjId}
                    onChange={(e) => setTProjId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.number} — {p.name} ({p.stage})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={tTitle}
                    onChange={(e) => setTTitle(e.target.value)}
                    placeholder="Название задачи..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Исполнитель</label>
                      <select
                        value={tAssigneeUid}
                        onChange={(e) => setTAssigneeUid(e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                      >
                        <option value="">Я ({currentUser.fullName || 'Текущий'})</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Проверяющий</label>
                      <select
                        value={tReviewerUid}
                        onChange={(e) => setTReviewerUid(e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                      >
                        <option value="">Я ({currentUser.fullName || 'Текущий'})</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Приоритет (0=Срочно)</label>
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={tPriority}
                        onChange={(e) => setTPriority(Number(e.target.value))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Срок (ДД/ММ/ГГГГ)</label>
                      <input
                        type="text"
                        value={tDueDate}
                        onChange={(e) => setTDueDate(e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={tDesc}
                    onChange={(e) => setTDesc(e.target.value)}
                    placeholder="Подробное описание задачи..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-1.5 rounded-lg font-bold"
                  >
                    Создать задачу
                  </button>
                </form>
              )}

              <div className="space-y-1.5 max-h-[70vh] overflow-y-auto">
                {tasks.map((tk) => {
                  const selected = activeTask?.id === tk.id;
                  return (
                    <div
                      key={tk.id}
                      onClick={() => setSelectedTaskId(tk.id)}
                      className={`p-3 rounded-xl border cursor-pointer text-xs transition-all ${
                        selected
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
                                : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            P{tk.priority}
                          </span>
                          <span className="font-bold text-indigo-700">#{tk.projectNum}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            tk.status === 'выполнено'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {tk.status}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 mt-1">{tk.title}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                        <span>Исп: {tk.assigneeName}</span>
                        <span>Срок: {tk.dueDate}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8">
              {!activeTask ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                  Выбери задачу слева или создай новую.
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  {/* БЛОК 1 */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="font-extrabold text-indigo-700 uppercase text-[11px]">
                        Блок 1. Постановка задачи • #{activeTask.projectNum} ({activeTask.projectStage})
                      </span>
                      <div className="flex items-center gap-2">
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
                    </div>
                    <div className="text-sm font-bold text-slate-900">{activeTask.title}</div>
                    {activeTask.description && (
                      <div className="bg-slate-50 p-2.5 rounded-lg text-slate-700 whitespace-pre-wrap">
                        {activeTask.description}
                      </div>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-600">
                      <div>
                        <b>Исполнитель:</b> {activeTask.assigneeName}
                      </div>
                      <div>
                        <b>Срок:</b> {activeTask.dueDate}
                      </div>
                      <div>
                        <b>Дни работы:</b> {(activeTask.workDates || []).join(', ')}
                      </div>
                    </div>
                  </div>

                  {/* БЛОК 2 */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-extrabold text-emerald-700 uppercase text-[11px]">
                        Блок 2. Выполнение и отчёты по дням
                      </span>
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
                          if (val === 'выполнено' && activeTask.reviewerUid !== currentUser.uid) {
                            await sendAppNotification({
                              recipientUid: activeTask.reviewerUid,
                              projectNum: activeTask.projectNum,
                              taskId: activeTask.id,
                              type: 'readyToSend',
                              title: `Задача готова к проверке (#${activeTask.projectNum})`,
                              body: `${currentUser.fullName || currentUser.email} завершил: «${activeTask.title}»`,
                            });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 font-bold"
                      >
                        <option value="в работе">В работе</option>
                        <option value="выполнено">Выполнено</option>
                        <option value="пауза">Пауза</option>
                        <option value="холд">Холд</option>
                      </select>
                    </div>

                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                      <div className="font-bold text-slate-700">
                        Добавить запись о работе за сегодня ({todayFormatted()})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={logTime}
                          onChange={(e) => setLogTime(e.target.value)}
                          placeholder="Время (напр. 3.5 ч)"
                          className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                        <input
                          type="text"
                          value={logWork}
                          onChange={(e) => setLogWork(e.target.value)}
                          placeholder="Что сделано за день..."
                          className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="cursor-pointer inline-flex items-center gap-1.5 text-indigo-700 font-semibold hover:underline">
                          <ImageIcon size={14} />
                          <span>Прикрепить скриншот мастер-плана (необязательно)</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) =>
                              handleScreenshotUpload(e.target.files, (urls) =>
                                setLogMasterplanShots((prev) => [...prev, ...urls])
                              )
                            }
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleAddDailyLog(activeTask)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg font-bold"
                        >
                          Записать отчёт
                        </button>
                      </div>
                      {logMasterplanShots.length > 0 && (
                        <div className="flex gap-2 flex-wrap pt-1">
                          {logMasterplanShots.map((src, i) => (
                            <img
                              key={i}
                              src={src}
                              alt="preview"
                              className="w-16 h-12 object-cover rounded border border-slate-300"
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      {(activeTask.dailyLogs || []).map((dl) => (
                        <div key={dl.id} className="p-2.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-800">
                              {dl.date} • {dl.authorName}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                              {dl.timeSpent}
                            </span>
                          </div>
                          <div className="text-slate-700">{dl.workDone}</div>
                          {dl.masterplanScreenshots && dl.masterplanScreenshots.length > 0 && (
                            <div className="flex gap-2 flex-wrap pt-1">
                              {dl.masterplanScreenshots.map((img, i) => (
                                <img
                                  key={i}
                                  src={img}
                                  onClick={() => setPreviewImage(img)}
                                  alt="masterplan"
                                  className="w-24 h-16 object-cover rounded border border-slate-300 cursor-zoom-in"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* БЛОК 3 */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-extrabold text-amber-700 uppercase text-[11px]">
                        Блок 3. Проверка ({activeTask.reviewerName})
                      </span>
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
                              body: `Проверяющий вернул задачу «${activeTask.title}» на доработку.`,
                            });
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 font-bold"
                      >
                        <option value="в работе">На проверке</option>
                        <option value="проверено">Проверено (ОК)</option>
                        <option value="есть замечания">Есть замечания (Возврат P0)</option>
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      value={activeTask.reviewRemarks || ''}
                      onChange={(e) => updateTask(activeTask, { reviewRemarks: e.target.value })}
                      placeholder="Замечания проверяющего..."
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>

                  {/* БЛОК 4 */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-extrabold text-sky-700 uppercase text-[11px]">
                        Блок 4. Отправка документов ({activeTask.senderName})
                      </span>
                      <select
                        value={activeTask.sendStatus}
                        onChange={(e) =>
                          updateTask(
                            activeTask,
                            {
                              sendStatus: e.target.value as any,
                              sentDate: e.target.value === 'выполнено' ? todayFormatted() : activeTask.sentDate,
                            },
                            `Статус отправки по задаче «${activeTask.title}»: ${e.target.value}`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 font-bold"
                      >
                        <option value="в работе">Готовится к отправке</option>
                        <option value="выполнено">Отправлено</option>
                        <option value="на паузе">На паузе</option>
                        <option value="не требуется">Не требуется</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={activeTask.sendInfo || ''}
                      onChange={(e) => updateTask(activeTask, { sendInfo: e.target.value })}
                      placeholder="Кому и куда отправлено (Email / BIM 360 / Форматы DWG, DWF, PDF)..."
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. ЕЖЕНЕДЕЛЬНЫЕ ОТЧЁТЫ */}
        {activeTab === 'reports' && <WeeklyReports lang={lang} tasks={tasks} users={users} />}

        {/* 6. КОМАНДА И АДМИН-ПАНЕЛЬ */}
        {activeTab === 'admin' && (
          <AdminPanel
            lang={lang}
            currentUser={currentUser}
            users={users}
            auditLogs={auditLogs}
            onMigrateLocalData={handleMigrateLocalData}
            hasLocalData={hasLegacyData}
          />
        )}
      </main>

      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 cursor-zoom-out"
        >
          <img
            src={previewImage}
            alt="full"
            className="max-w-full max-h-full rounded-xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}

export default App;
