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
  ShieldCheck,
  Bell,
  CheckCheck,
  Image as ImageIcon,
  X,
  UserCheck,
  Activity,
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
} from './firebase';
import {
  LangCode,
  UserProfile,
  EngineeringTask,
  AuditLogEntry,
  ProjectStageCode,
  ProjectCadEnv,
  AppNotification,
} from './types';
import { t } from './i18n';
import { AuthScreen } from './components/AuthScreen';
import { AdminPanel } from './components/AdminPanel';
import { WeeklyReports } from './components/WeeklyReports';
import { TasksModule } from './components/TasksModule';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  note?: string;
  doneBy?: string;
  doneAt?: string;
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
  createdByUid?: string;
  createdByName?: string;
  updatedByName?: string;
  updatedAt: string;
}

export interface MeetingRecord {
  id: string;
  date: string;
  time: string;
  projectId: string;
  projectNum: string;
  title: string; // Краткое описание (тип встречи)
  participants: string;
  decisions: string; // Что надо исправить
  actionItems: string; // Комментарии
  screenshots?: string[]; // Картинки
  resolved?: boolean; // Отметка об исправлении
  resolvedByName?: string;
  createdByUid?: string;
  createdByName?: string;
  createdAt: string;
}

const PROJECT_STAGES: ProjectStageCode[] = ['SR', 'H', 'TR', 'H(TR)', 'WR', 'W(WR)'];
const CAD_ENVS: ProjectCadEnv[] = ['AutoCAD', 'Revit', 'Revit BIM'];
const REVIT_VERSIONS = ['2022', '2023', '2024', '2025', '2026', '2027'];

const todayFormatted = () => {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const parseHours = (raw: string): number => {
  if (!raw) return 0;
  const match = raw.replace(',', '.').match(/(\d+(\.\d+)?)/);
  return match ? parseFloat(match[1]) : 0;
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
  const [projectSubTab, setProjectSubTab] = useState<'checklist' | 'tasks' | 'meetings'>('checklist');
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

  // Форма и фильтры таблицы Встреч
  const [mDate, setMDate] = useState(todayFormatted());
  const [mProjId, setMProjId] = useState('');
  const [mTitle, setMTitle] = useState('Плановая встреча');
  const [mDecisions, setMDecisions] = useState('');
  const [mActionItems, setMActionItems] = useState('');
  const [mScreenshots, setMScreenshots] = useState<string[]>([]);
  const [meetingFilterProj, setMeetingFilterProj] = useState('all');
  const [meetingFilterResolved, setMeetingFilterResolved] = useState<'all' | 'open' | 'resolved'>('all');
  const [meetingSearch, setMeetingSearch] = useState('');

  const actorLabel = useMemo(
    () => (currentUser ? currentUser.fullName || currentUser.email : 'Инженер'),
    [currentUser]
  );

  // Хелпер сжатия файлов и вставки из буфера (Ctrl+V)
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
      const urls = await compressFilesList(files);
      if (urls.length > 0) onImages(urls);
    }
  };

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

  // Расчёт индикатора загрузки команды
  const teamWorkload = useMemo(() => {
    return approvedUsers.map((u) => {
      const userTasks = tasks.filter((tk) => tk.assigneeUid === u.uid && tk.status !== 'выполнено');
      const urgentCount = userTasks.filter((tk) => tk.priority <= 1).length;
      const loggedHours = tasks.reduce((sum, tk) => {
        const logs = (tk.dailyLogs || []).filter((dl) => dl.authorUid === u.uid);
        return sum + logs.reduce((acc, dl) => acc + parseHours(dl.timeSpent), 0);
      }, 0);
      const loadPercent = Math.min(100, Math.round((userTasks.length / 8) * 100));
      return {
        user: u,
        activeCount: userTasks.length,
        urgentCount,
        loggedHours,
        loadPercent,
      };
    });
  }, [approvedUsers, tasks]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0],
    [projects, selectedProjectId]
  );

  const filteredMeetings = useMemo(() => {
    return meetings.filter((m) => {
      if (meetingFilterProj !== 'all' && m.projectNum !== meetingFilterProj) return false;
      if (meetingFilterResolved === 'open' && m.resolved) return false;
      if (meetingFilterResolved === 'resolved' && !m.resolved) return false;
      if (meetingSearch.trim()) {
        const q = meetingSearch.toLowerCase();
        const hit =
          (m.projectNum || '').toLowerCase().includes(q) ||
          (m.title || '').toLowerCase().includes(q) ||
          (m.decisions || '').toLowerCase().includes(q) ||
          (m.actionItems || '').toLowerCase().includes(q) ||
          (m.createdByName || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [meetings, meetingFilterProj, meetingFilterResolved, meetingSearch]);

  const activeProjectTasks = useMemo(
    () =>
      activeProject
        ? tasks.filter((tk) => tk.projectId === activeProject.id || tk.projectNum === activeProject.number)
        : [],
    [tasks, activeProject]
  );

  const activeProjectMeetings = useMemo(
    () =>
      activeProject
        ? meetings.filter((m) => m.projectId === activeProject.id || m.projectNum === activeProject.number)
        : [],
    [meetings, activeProject]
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
        responsibleName: actorLabel,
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
        createdByUid: currentUser.uid,
        createdByName: actorLabel,
        updatedByName: actorLabel,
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
        screenshots: [],
        resolved: false,
        createdByUid: currentUser.uid,
        createdByName: actorLabel,
        createdAt: lm.createdAt || new Date().toISOString(),
      };
      await setDoc(doc(db, 'meetings', id), rec, { merge: true });
      count++;
    }

    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: actorLabel,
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
      revitVersion: pCadEnv === 'AutoCAD' ? '' : pRevitVer.trim() || '2024',
      folderPath: '',
      status: 'active',
      nextDeadline: '',
      generalNotes: '',
      checklist: [],
      createdByUid: currentUser.uid,
      createdByName: actorLabel,
      updatedByName: actorLabel,
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'projects', id), newProj);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: actorLabel,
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

  const updateProjectField = async (
    proj: ProjectRecord,
    patch: Partial<ProjectRecord>,
    logAction?: string
  ) => {
    if (!currentUser) return;
    const updated: ProjectRecord = {
      ...proj,
      ...patch,
      updatedByName: actorLabel,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'projects', proj.id), updated, { merge: true });
    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: actorLabel,
        actorPc: currentUser.pcNumber,
        projectNum: proj.number,
        action: logAction,
      });
    }
  };

  const handleCreateMeeting = async (e: React.FormEvent, forcedProjId?: string) => {
    e.preventDefault();
    if (!currentUser || (!mDecisions.trim() && !mTitle.trim())) return;
    const targetProjId = forcedProjId || mProjId;
    const proj = projects.find((p) => p.id === targetProjId);
    const id = `meet_${Date.now()}`;
    const rec: MeetingRecord = {
      id,
      date: mDate,
      time: '',
      projectId: proj?.id || '',
      projectNum: proj?.number || '',
      title: mTitle.trim() || 'Плановая встреча',
      participants: '',
      decisions: mDecisions.trim(),
      actionItems: mActionItems.trim(),
      screenshots: mScreenshots,
      resolved: false,
      createdByUid: currentUser.uid,
      createdByName: actorLabel,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'meetings', id), rec);
    await writeAuditLog({
      actorUid: currentUser.uid,
      actorName: actorLabel,
      projectNum: proj?.number,
      action: `Добавил запись встречи (${rec.title}, ${rec.date})`,
      details: rec.decisions.slice(0, 80),
    });
    setMDecisions('');
    setMActionItems('');
    setMScreenshots([]);
  };

  const updateMeetingField = async (
    meeting: MeetingRecord,
    patch: Partial<MeetingRecord>,
    logAction?: string
  ) => {
    if (!currentUser) return;
    await setDoc(doc(db, 'meetings', meeting.id), { ...meeting, ...patch }, { merge: true });
    if (logAction) {
      await writeAuditLog({
        actorUid: currentUser.uid,
        actorName: actorLabel,
        projectNum: meeting.projectNum,
        action: logAction,
      });
    }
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

          {/* Правая часть */}
          <div className="flex items-center gap-2 shrink-0 relative">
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
              <span className="font-bold text-slate-100">{actorLabel}</span>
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
        {/* 1. СВОДКА, ЗАГРУЗКА КОМАНДЫ И ЛЕНТА АКТИВНОСТИ */}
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
                <div className="text-xs text-slate-500">Незакрытых замечаний со встреч</div>
                <div className="text-2xl font-extrabold text-amber-600 mt-1">
                  {meetings.filter((m) => !m.resolved).length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                <div className="text-xs text-slate-500">Сотрудников в команде</div>
                <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                  {approvedUsers.length}
                </div>
              </div>
            </div>

            {/* Индикатор загрузки команды */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                  <UserCheck size={16} className="text-indigo-600" />
                  Загрузка проектировщиков SUP
                </h3>
                <span className="text-[11px] text-slate-400">
                  Активные задачи + учтённые часы
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                {teamWorkload.map((w) => (
                  <div
                    key={w.user.uid}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        {w.user.fullName || w.user.email}
                      </span>
                      <span className="text-[11px] font-semibold text-indigo-700">
                        {w.activeCount} задач ({w.loggedHours.toFixed(1)} ч)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${w.loadPercent}%` }}
                        className={`h-full rounded-full ${
                          w.loadPercent >= 80
                            ? 'bg-rose-500'
                            : w.loadPercent >= 50
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>Срочных (P0–P1): {w.urgentCount}</span>
                      <span>
                        {w.loadPercent >= 80
                          ? 'Высокая нагрузка'
                          : w.loadPercent >= 40
                          ? 'Оптимально'
                          : 'Есть резерв'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Срочные задачи */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="font-bold text-sm text-slate-800">Задачи в работе (по приоритету)</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {tasks
                    .filter((tk) => tk.status !== 'выполнено')
                    .slice(0, 8)
                    .map((tk) => (
                      <div
                        key={tk.id}
                        onClick={() => {
                          setSelectedTaskId(tk.id);
                          setActiveTab('tasks');
                        }}
                        className="py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 px-1 rounded"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold text-[10px] shrink-0 ${
                              tk.priority === 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            P{tk.priority}
                          </span>
                          <span className="font-bold text-slate-700 shrink-0">#{tk.projectNum}</span>
                          <span className="text-slate-800 truncate">{tk.title}</span>
                        </div>
                        <span className="text-slate-500 shrink-0">{tk.assigneeName}</span>
                      </div>
                    ))}
                </div>
              </div>

              {/* История активности по проектам */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                  <Activity size={16} className="text-indigo-600" />
                  Последние изменения по проектам
                </h3>
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-400">Изменений пока нет.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
                    {auditLogs.slice(0, 12).map((log) => (
                      <div key={log.id} className="py-2 flex items-start justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900">{log.actorName}</span>{' '}
                          {log.projectNum && (
                            <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-bold text-[10px]">
                              #{log.projectNum}
                            </span>
                          )}{' '}
                          <span className="text-slate-700">{log.action}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono shrink-0">
                          {new Date(log.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. ВСТРЕЧИ (ТАБЛИЧНЫЙ ВИД С КАРТИНКАМИ И ОТМЕТКОЙ ОБ ИСПРАВЛЕНИИ) */}
        {activeTab === 'meetings' && (
          <div className="space-y-4 text-xs">
            {/* Форма быстрого добавления строки в таблицу встреч */}
            <form
              onSubmit={(e) => handleCreateMeeting(e)}
              onPaste={(e) => handlePasteImages(e, (urls) => setMScreenshots((prev) => [...prev, ...urls]))}
              className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-slate-800">
                  Добавить запись в журнал встреч (поддерживается вставка скриншота Ctrl+V)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Автор записи: <b className="text-slate-800">{actorLabel}</b>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">№ проекта</label>
                  <select
                    value={mProjId}
                    onChange={(e) => setMProjId(e.target.value)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-bold"
                  >
                    <option value="">— Общая —</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.number} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Дата</label>
                  <input
                    type="text"
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Краткое описание
                  </label>
                  <input
                    type="text"
                    value={mTitle}
                    onChange={(e) => setMTitle(e.target.value)}
                    placeholder="Плановая встреча"
                    className="w-full px-2 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Что надо исправить
                  </label>
                  <input
                    type="text"
                    required
                    value={mDecisions}
                    onChange={(e) => setMDecisions(e.target.value)}
                    placeholder="Описание замечания / решения..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Комментарии
                  </label>
                  <input
                    type="text"
                    value={mActionItems}
                    onChange={(e) => setMActionItems(e.target.value)}
                    placeholder="Примечание проектировщика..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-indigo-700 font-semibold border border-slate-200">
                    <ImageIcon size={14} />
                    <span>+ Картинка (или Ctrl+V)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        const urls = await compressFilesList(e.target.files);
                        setMScreenshots((prev) => [...prev, ...urls]);
                      }}
                    />
                  </label>

                  {mScreenshots.map((src, i) => (
                    <div key={i} className="relative group">
                      <img
                        src={src}
                        alt="preview"
                        className="w-14 h-10 object-cover rounded border border-slate-300"
                      />
                      <button
                        type="button"
                        onClick={() => setMScreenshots((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-lg font-bold"
                >
                  + Добавить в таблицу
                </button>
              </div>
            </form>

            {/* Фильтры таблицы встреч */}
            <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={meetingSearch}
                  onChange={(e) => setMeetingSearch(e.target.value)}
                  placeholder="Поиск по таблице встреч..."
                  className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>

              <select
                value={meetingFilterProj}
                onChange={(e) => setMeetingFilterProj(e.target.value)}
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
                value={meetingFilterResolved}
                onChange={(e) => setMeetingFilterResolved(e.target.value as any)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg font-semibold"
              >
                <option value="all">Все статусы</option>
                <option value="open">Не исправлено</option>
                <option value="resolved">Исправлено ✓</option>
              </select>
            </div>

            {/* Таблица встреч */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-800 text-white text-[11px] uppercase">
                    <th className="p-2.5 border-r border-slate-700">№ проекта</th>
                    <th className="p-2.5 border-r border-slate-700">Дата</th>
                    <th className="p-2.5 border-r border-slate-700">Краткое описание</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[220px]">Что надо исправить</th>
                    <th className="p-2.5 border-r border-slate-700">Картинка (Ctrl+V)</th>
                    <th className="p-2.5 border-r border-slate-700 text-center">Отметка об исправлении</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[160px]">Комментарии</th>
                    <th className="p-2.5 border-r border-slate-700">Добавил</th>
                    <th className="p-2.5 text-center">×</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMeetings.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-400">
                        Записей по выбранным фильтрам нет.
                      </td>
                    </tr>
                  ) : (
                    filteredMeetings.map((m) => (
                      <tr
                        key={m.id}
                        onPaste={(e) =>
                          handlePasteImages(e, (urls) =>
                            updateMeetingField(m, {
                              screenshots: [...(m.screenshots || []), ...urls],
                            })
                          )
                        }
                        className={`align-top hover:bg-slate-50 ${
                          m.resolved ? 'bg-emerald-50/30' : ''
                        }`}
                      >
                        <td className="p-2.5 font-extrabold text-indigo-700 whitespace-nowrap">
                          {m.projectNum ? `#${m.projectNum}` : '—'}
                        </td>
                        <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{m.date}</td>
                        <td className="p-2.5 font-semibold text-slate-800">{m.title}</td>
                        <td className="p-2.5">
                          <textarea
                            rows={2}
                            value={m.decisions}
                            onChange={(e) => updateMeetingField(m, { decisions: e.target.value })}
                            className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded p-1 text-slate-800"
                          />
                        </td>
                        <td className="p-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(m.screenshots || []).map((img, i) => (
                              <div key={i} className="relative group">
                                <img
                                  src={img}
                                  onClick={() => setPreviewImage(img)}
                                  alt="meeting"
                                  className="w-16 h-12 object-cover rounded border border-slate-300 cursor-zoom-in"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateMeetingField(m, {
                                      screenshots: (m.screenshots || []).filter((_, idx) => idx !== i),
                                    })
                                  }
                                  className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100"
                                >
                                  <X size={9} />
                                </button>
                              </div>
                            ))}
                            <label
                              title="Добавить фото или вставьте через Ctrl+V"
                              className="cursor-pointer w-8 h-8 rounded border border-dashed border-slate-300 flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:border-indigo-400"
                            >
                              <Plus size={14} />
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                className="hidden"
                                onChange={async (e) => {
                                  const urls = await compressFilesList(e.target.files);
                                  updateMeetingField(m, {
                                    screenshots: [...(m.screenshots || []), ...urls],
                                  });
                                }}
                              />
                            </label>
                          </div>
                        </td>
                        <td className="p-2.5 text-center">
                          <label className="inline-flex flex-col items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(m.resolved)}
                              onChange={() => {
                                const next = !m.resolved;
                                updateMeetingField(
                                  m,
                                  {
                                    resolved: next,
                                    resolvedByName: next ? actorLabel : '',
                                  },
                                  `${next ? 'Отметил исправленным' : 'Снял отметку'} пункт встречи по #${m.projectNum || '—'}`
                                );
                              }}
                              className="w-4 h-4 rounded text-emerald-600"
                            />
                            {m.resolved && m.resolvedByName && (
                              <span className="text-[10px] text-emerald-700 font-semibold">
                                {m.resolvedByName}
                              </span>
                            )}
                          </label>
                        </td>
                        <td className="p-2.5">
                          <textarea
                            rows={2}
                            value={m.actionItems || ''}
                            onChange={(e) => updateMeetingField(m, { actionItems: e.target.value })}
                            placeholder="Комментарий..."
                            className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded p-1 text-slate-600"
                          />
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-600 whitespace-nowrap">
                          {m.createdByName || '—'}
                        </td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => deleteDoc(doc(db, 'meetings', m.id))}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. СТАТУС ПРОЕКТА */}
        {activeTab === 'projects' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <datalist id="revit-versions-list">
              {REVIT_VERSIONS.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>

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
                        <input
                          type="text"
                          list="revit-versions-list"
                          value={pRevitVer}
                          onChange={(e) => setPRevitVer(e.target.value)}
                          placeholder="Revit 2024"
                          className="px-2 py-1.5 border border-slate-300 rounded-lg font-semibold"
                        />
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
                      <div className="text-slate-500 mt-1 flex flex-wrap items-center gap-3">
                        <span>
                          Заказчик / Архитектор:{' '}
                          <input
                            type="text"
                            value={activeProject.client}
                            onChange={(e) =>
                              updateProjectField(activeProject, { client: e.target.value })
                            }
                            placeholder="Указать..."
                            className="border-b border-slate-200 px-1 text-slate-700 focus:outline-none"
                          />
                        </span>
                        {activeProject.createdByName && (
                          <span className="text-[11px] bg-slate-100 px-2 py-0.5 rounded">
                            Создал: <b>{activeProject.createdByName}</b>
                          </span>
                        )}
                        {activeProject.updatedByName && (
                          <span className="text-[11px] bg-indigo-50 text-indigo-800 px-2 py-0.5 rounded">
                            Изменил: <b>{activeProject.updatedByName}</b>
                          </span>
                        )}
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

                  {/* Шаблон параметров проекта */}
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
                        Среда и версия Revit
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
                          <input
                            type="text"
                            list="revit-versions-list"
                            value={activeProject.revitVersion || ''}
                            onChange={(e) =>
                              updateProjectField(
                                activeProject,
                                { revitVersion: e.target.value },
                                `Указал версию Revit ${e.target.value} для #${activeProject.number}`
                              )
                            }
                            placeholder="Версия"
                            className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-center"
                          />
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
                          updateProjectField(
                            activeProject,
                            { status: e.target.value as any },
                            `Изменил статус проекта #${activeProject.number} на ${e.target.value}`
                          )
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

                  {/* Внутренние вкладки проекта: Чек-лист | Задачи проекта | Встречи проекта */}
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('checklist')}
                      className={`px-3 py-1.5 rounded-lg font-bold ${
                        projectSubTab === 'checklist'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Чек-лист и вводные ({(activeProject.checklist || []).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('tasks')}
                      className={`px-3 py-1.5 rounded-lg font-bold ${
                        projectSubTab === 'tasks'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Задачи по проекту ({activeProjectTasks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('meetings')}
                      className={`px-3 py-1.5 rounded-lg font-bold ${
                        projectSubTab === 'meetings'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Встречи по проекту ({activeProjectMeetings.length})
                    </button>
                  </div>

                  {/* Подвкладка 1: Вводные и чек-лист */}
                  {projectSubTab === 'checklist' && (
                    <div className="space-y-4">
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
                          Чек-лист и этапы выполнения (
                          {(activeProject.checklist || []).filter((c) => c.done).length}/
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
                                        i === idx
                                          ? {
                                              ...c,
                                              done: !c.done,
                                              doneBy: !c.done ? actorLabel : '',
                                              doneAt: !c.done ? todayFormatted() : '',
                                            }
                                          : c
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
                                      item.done
                                        ? 'line-through text-slate-400'
                                        : 'text-slate-800 font-medium'
                                    }
                                  >
                                    {item.text}
                                  </span>
                                  {item.done && item.doneBy && (
                                    <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                      ✓ {item.doneBy}
                                    </span>
                                  )}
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

                  {/* Подвкладка 2: Задачи по выбранному проекту */}
                  {projectSubTab === 'tasks' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          Все задачи по проекту #{activeProject.number}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('tasks')}
                          className="bg-indigo-600 text-white px-3 py-1 rounded-lg font-bold"
                        >
                          Перейти в задачи →
                        </button>
                      </div>
                      {activeProjectTasks.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 border border-slate-200 rounded-xl">
                          Задач по этому проекту пока нет.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {activeProjectTasks.map((tk) => (
                            <div
                              key={tk.id}
                              onClick={() => {
                                setSelectedTaskId(tk.id);
                                setActiveTab('tasks');
                              }}
                              className="p-3 bg-white hover:bg-indigo-50/50 cursor-pointer flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-bold text-slate-900">
                                  [P{tk.priority}] {tk.title}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Исп: {tk.assigneeName} • Создал: {tk.createdByName || '—'}
                                </div>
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
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Подвкладка 3: Встречи по выбранному проекту */}
                  {projectSubTab === 'meetings' && (
                    <div className="space-y-3">
                      <form
                        onSubmit={(e) => handleCreateMeeting(e, activeProject.id)}
                        onPaste={(e) =>
                          handlePasteImages(e, (urls) => setMScreenshots((prev) => [...prev, ...urls]))
                        }
                        className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2"
                      >
                        <div className="font-bold text-slate-800">
                          Быстро добавить запись встречи по #{activeProject.number} (Ctrl+V для фото)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={mDate}
                            onChange={(e) => setMDate(e.target.value)}
                            className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg font-mono"
                          />
                          <input
                            type="text"
                            required
                            value={mDecisions}
                            onChange={(e) => setMDecisions(e.target.value)}
                            placeholder="Что надо исправить..."
                            className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                          />
                          <button
                            type="submit"
                            className="bg-indigo-600 text-white rounded-lg font-bold py-1.5"
                          >
                            + Добавить
                          </button>
                        </div>
                      </form>

                      {activeProjectMeetings.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 border border-slate-200 rounded-xl">
                          Записей встреч по этому проекту пока нет.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                          {activeProjectMeetings.map((m) => (
                            <div key={m.id} className="p-3 bg-white flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(m.resolved)}
                                    onChange={() =>
                                      updateMeetingField(m, {
                                        resolved: !m.resolved,
                                        resolvedByName: !m.resolved ? actorLabel : '',
                                      })
                                    }
                                  />
                                  <span className="font-mono text-slate-500">{m.date}</span>
                                  <span className="font-bold text-slate-800">{m.title}</span>
                                  <span className="text-[10px] text-slate-400">
                                    (добавил: {m.createdByName || '—'})
                                  </span>
                                </div>
                                <div className={m.resolved ? 'line-through text-slate-400' : 'text-slate-700'}>
                                  {m.decisions}
                                </div>
                                {(m.screenshots || []).length > 0 && (
                                  <div className="flex gap-1.5 pt-1">
                                    {m.screenshots!.map((img, i) => (
                                      <img
                                        key={i}
                                        src={img}
                                        onClick={() => setPreviewImage(img)}
                                        alt="shot"
                                        className="w-16 h-12 object-cover rounded border border-slate-300 cursor-zoom-in"
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. ЗАДАЧИ КОМАНДЫ */}
        {activeTab === 'tasks' && (
          <TasksModule
            lang={lang}
            currentUser={currentUser}
            users={users}
            projects={projects}
            meetings={meetings}
            tasks={tasks}
            selectedTaskId={selectedTaskId}
            setSelectedTaskId={setSelectedTaskId}
            onPreviewImage={(src) => setPreviewImage(src)}
          />
        )}

        {/* 5. ЕЖЕНЕДЕЛЬНЫЕ ОТЧЁТЫ */}
        {activeTab === 'reports' && (
          <WeeklyReports
            lang={lang}
            tasks={tasks}
            users={users}
            onPreviewImage={(src) => setPreviewImage(src)}
          />
        )}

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
