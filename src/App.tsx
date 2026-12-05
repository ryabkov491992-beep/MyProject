import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  MessageSquareWarning,
  Filter,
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
  MeetingStatus,
  ProjectRemark,
  ProjectRemarkConsultant,
  ProjectRemarkStatus,
  ProjectChecklistSection,
} from './types';
import { t } from './i18n';
import { AuthScreen } from './components/AuthScreen';
import { AdminPanel } from './components/AdminPanel';
import { WeeklyReports } from './components/WeeklyReports';
import { TasksModule } from './components/TasksModule';
import {
  ProjectChecklistTable,
  createDefaultProjectSections,
} from './components/ProjectChecklistTable';

// Поле, автоматически подстраивающее высоту под многострочный текст без полос прокрутки
interface AutoResizeTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
}

const AutoResizeTextarea: React.FC<AutoResizeTextareaProps> = ({ value, className = '', ...rest }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      className={`resize-none overflow-hidden leading-snug ${className}`}
      {...rest}
    />
  );
};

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
  checklistSections?: ProjectChecklistSection[];
  remarks?: ProjectRemark[];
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
  title: string;
  participants: string;
  decisions: string;
  actionItems: string;
  screenshots?: string[];
  status?: MeetingStatus;
  resolved?: boolean;
  resolvedByName?: string;
  createdByUid?: string;
  createdByName?: string;
  createdDate?: string;
  createdAt: string;
}

interface MeetingsColumnFilters {
  proj: string;
  date: string;
  title: string;
  decisions: string;
  hasImg: 'all' | 'yes' | 'no';
  status: 'all' | MeetingStatus;
  comment: string;
  author: string;
}

const DEFAULT_MEETINGS_FILTERS: MeetingsColumnFilters = {
  proj: 'all',
  date: '',
  title: '',
  decisions: '',
  hasImg: 'all',
  status: 'all',
  comment: '',
  author: '',
};

const PROJECT_STAGES: ProjectStageCode[] = ['SR', 'H', 'TR', 'H(TR)', 'WR', 'W(WR)'];
const CAD_ENVS: ProjectCadEnv[] = ['AutoCAD', 'Revit', 'Revit BIM'];
const REVIT_VERSIONS = ['2022', '2023', '2024', '2025', '2026', '2027'];

const MEETING_STATUSES: MeetingStatus[] = [
  'в работе',
  'на паузе',
  'передано другому',
  'выполнено',
  'отменена',
];

const REMARK_CONSULTANTS: ProjectRemarkConsultant[] = [
  'INTERNAL',
  'arc',
  'const',
  'landscape',
  'hydrologist',
  'measurement',
  'safety',
  'superposition',
];

const REMARK_STATUSES: ProjectRemarkStatus[] = [
  'Создан',
  'Отправлен',
  'Решен',
  'Частичный ответ',
  'Не актуальное',
];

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

const normalizeMeetingStatus = (m: MeetingRecord): MeetingStatus => {
  if (m.status) return m.status;
  return m.resolved ? 'выполнено' : 'в работе';
};

const meetingStatusBadgeClass = (st: MeetingStatus): string => {
  switch (st) {
    case 'выполнено':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'в работе':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'на паузе':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'передано другому':
      return 'bg-purple-100 text-purple-800 border-purple-200';
    case 'отменена':
      return 'bg-slate-200 text-slate-600 border-slate-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

const remarkStatusBadgeClass = (st: ProjectRemarkStatus): string => {
  switch (st) {
    case 'Решен':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Отправлен':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    case 'Частичный ответ':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Не актуальное':
      return 'bg-slate-200 text-slate-600 border-slate-300';
    default:
      return 'bg-sky-100 text-sky-800 border-sky-200';
  }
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
  >('tasks');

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
  const [projectSubTab, setProjectSubTab] = useState<
    'checklist' | 'remarks' | 'tasks' | 'meetings'
  >('checklist');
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

  // Табличная строка добавления замечания по проекту
  const [remAuthor, setRemAuthor] = useState('');
  const [remAuthorEdited, setRemAuthorEdited] = useState(false);
  const [remDate, setRemDate] = useState(todayFormatted());
  const [remRevision, setRemRevision] = useState('');
  const [remConsultants, setRemConsultants] = useState<ProjectRemarkConsultant[]>(['arc']);
  const [newRemPickerOpen, setNewRemPickerOpen] = useState(false);
  const [editingRemPickerId, setEditingRemPickerId] = useState<string | null>(null);
  const [remDescription, setRemDescription] = useState('');
  const [remNote, setRemNote] = useState('');
  const [remScreenshots, setRemScreenshots] = useState<string[]>([]);

  // Форма добавления Встреч
  const [mDate, setMDate] = useState(todayFormatted());
  const [mProjId, setMProjId] = useState('');
  const [mTitle, setMTitle] = useState('Плановая встреча');
  const [mDecisions, setMDecisions] = useState('');
  const [mActionItems, setMActionItems] = useState('');
  const [mStatus, setMStatus] = useState<MeetingStatus>('в работе');
  const [mScreenshots, setMScreenshots] = useState<string[]>([]);

  // Персональные фильтры по всем столбцам таблицы Встреч (изолированы по firebaseUid)
  const [meetingFilters, setMeetingFilters] = useState<MeetingsColumnFilters>(
    DEFAULT_MEETINGS_FILTERS
  );
  const [filtersLoadedForUid, setFiltersLoadedForUid] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUid) {
      setMeetingFilters(DEFAULT_MEETINGS_FILTERS);
      setFiltersLoadedForUid(null);
      return;
    }
    try {
      const storageKey = `sup_meetings_filters_${firebaseUid}`;
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        setMeetingFilters({
          ...DEFAULT_MEETINGS_FILTERS,
          ...parsed,
        });
      } else {
        setMeetingFilters(DEFAULT_MEETINGS_FILTERS);
      }
    } catch {
      setMeetingFilters(DEFAULT_MEETINGS_FILTERS);
    }
    setFiltersLoadedForUid(firebaseUid);
  }, [firebaseUid]);

  const updateMeetingFilter = <K extends keyof MeetingsColumnFilters>(
    key: K,
    value: MeetingsColumnFilters[K]
  ) => {
    setMeetingFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (firebaseUid && filtersLoadedForUid === firebaseUid) {
        try {
          localStorage.setItem(`sup_meetings_filters_${firebaseUid}`, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
      }
      return next;
    });
  };

  const resetMeetingFilters = () => {
    setMeetingFilters(DEFAULT_MEETINGS_FILTERS);
    if (firebaseUid) {
      try {
        localStorage.removeItem(`sup_meetings_filters_${firebaseUid}`);
      } catch {
        // ignore
      }
    }
  };

  const actorLabel = useMemo(() => {
    if (!currentUser) return '';
    return (
      currentUser.fullName?.trim() ||
      currentUser.email?.trim() ||
      auth.currentUser?.displayName ||
      auth.currentUser?.email ||
      'Пользователь'
    );
  }, [currentUser]);

  useEffect(() => {
    if (actorLabel && !remAuthorEdited) {
      setRemAuthor(actorLabel);
    }
  }, [actorLabel, remAuthorEdited]);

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

  const teamWorkload = useMemo(() => {
    return approvedUsers.map((u) => {
      const userTasks = tasks.filter(
        (tk) =>
          tk.assigneeUid === u.uid &&
          tk.status !== 'Done' &&
          tk.status !== 'Done (C)' &&
          tk.status !== 'выполнено'
      );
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

  const hasActiveMeetingFilters = useMemo(() => {
    return (
      meetingFilters.proj !== 'all' ||
      meetingFilters.date.trim() !== '' ||
      meetingFilters.title.trim() !== '' ||
      meetingFilters.decisions.trim() !== '' ||
      meetingFilters.hasImg !== 'all' ||
      meetingFilters.status !== 'all' ||
      meetingFilters.comment.trim() !== '' ||
      meetingFilters.author.trim() !== ''
    );
  }, [meetingFilters]);

  const filteredMeetings = useMemo(() => {
    return meetings.filter((m) => {
      const st = normalizeMeetingStatus(m);

      // Фильтр по проекту
      if (meetingFilters.proj === 'none') {
        if (m.projectId || m.projectNum) return false;
      } else if (meetingFilters.proj !== 'all') {
        const matchedById = m.projectId === meetingFilters.proj;
        const projObj = projects.find((p) => p.id === meetingFilters.proj);
        const matchedByNum = projObj ? m.projectNum === projObj.number : false;
        if (!matchedById && !matchedByNum) return false;
      }

      // Фильтр по дате встречи
      if (
        meetingFilters.date.trim() &&
        !(m.date || '').toLowerCase().includes(meetingFilters.date.trim().toLowerCase())
      ) {
        return false;
      }

      // Фильтр по краткому описанию
      if (
        meetingFilters.title.trim() &&
        !(m.title || '').toLowerCase().includes(meetingFilters.title.trim().toLowerCase())
      ) {
        return false;
      }

      // Фильтр по "Что надо исправить"
      if (
        meetingFilters.decisions.trim() &&
        !(m.decisions || '').toLowerCase().includes(meetingFilters.decisions.trim().toLowerCase())
      ) {
        return false;
      }

      // Фильтр по картинкам
      const hasShots = (m.screenshots || []).length > 0;
      if (meetingFilters.hasImg === 'yes' && !hasShots) return false;
      if (meetingFilters.hasImg === 'no' && hasShots) return false;

      // Фильтр по статусу
      if (meetingFilters.status !== 'all' && st !== meetingFilters.status) return false;

      // Фильтр по комментариям
      if (
        meetingFilters.comment.trim() &&
        !(m.actionItems || '').toLowerCase().includes(meetingFilters.comment.trim().toLowerCase())
      ) {
        return false;
      }

      // Фильтр по автору / дате создания
      if (meetingFilters.author.trim()) {
        const createdFallback = m.createdAt
          ? new Date(m.createdAt).toLocaleDateString('en-GB')
          : '';
        const authorHaystack = `${m.createdByName || ''} ${m.createdDate || createdFallback}`
          .toLowerCase();
        if (!authorHaystack.includes(meetingFilters.author.trim().toLowerCase())) {
          return false;
        }
      }

      return true;
    });
  }, [meetings, meetingFilters, projects]);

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
        checklist: [],
        checklistSections: createDefaultProjectSections(actorLabel),
        remarks: [],
        createdByUid: currentUser.uid,
        createdByName: actorLabel,
        updatedByName: actorLabel,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'projects', id), rec, { merge: true });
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
      checklistSections: createDefaultProjectSections(actorLabel),
      remarks: [],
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
      action: `Создал проект #${newProj.number} (${newProj.name}) со стандартным чек-листом SUP`,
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

  const handleAddProjectRemark = async () => {
    if (!activeProject || !remDescription.trim()) return;
    const resolvedAuthor = (remAuthorEdited ? remAuthor : actorLabel).trim() || actorLabel;
    const newRem: ProjectRemark = {
      id: `rem_${Date.now()}`,
      authorName: resolvedAuthor,
      createdDate: remDate.trim() || todayFormatted(),
      fileRevision: remRevision.trim(),
      consultants: remConsultants.length > 0 ? remConsultants : ['INTERNAL'],
      description: remDescription.trim(),
      screenshots: remScreenshots,
      note: remNote.trim(),
      status: 'Создан',
      sentDate: '',
      replyText: '',
      replyDate: '',
      replyScreenshots: [],
      createdAt: new Date().toISOString(),
    };
    const nextRemarks = [...(activeProject.remarks || []), newRem];
    await updateProjectField(
      activeProject,
      { remarks: nextRemarks },
      `Добавил замечание №${nextRemarks.length} в проекте #${activeProject.number}`
    );
    setRemDescription('');
    setRemNote('');
    setRemScreenshots([]);
    setRemDate(todayFormatted());
    setNewRemPickerOpen(false);
    if (!remAuthorEdited) {
      setRemAuthor(actorLabel);
    }
  };

  const updateProjectRemark = async (
    remarkId: string,
    patch: Partial<ProjectRemark>,
    logMsg?: string
  ) => {
    if (!activeProject) return;
    const next = (activeProject.remarks || []).map((r) =>
      r.id === remarkId ? { ...r, ...patch } : r
    );
    await updateProjectField(activeProject, { remarks: next }, logMsg);
  };

  const deleteProjectRemark = async (remarkId: string) => {
    if (!activeProject) return;
    const next = (activeProject.remarks || []).filter((r) => r.id !== remarkId);
    await updateProjectField(
      activeProject,
      { remarks: next },
      `Удалил замечание в проекте #${activeProject.number}`
    );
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
      status: mStatus,
      resolved: mStatus === 'выполнено',
      createdByUid: currentUser.uid,
      createdByName: actorLabel,
      createdDate: todayFormatted(),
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
    const nextStatus = patch.status ?? normalizeMeetingStatus(meeting);
    await setDoc(
      doc(db, 'meetings', meeting.id),
      {
        ...meeting,
        ...patch,
        status: nextStatus,
        resolved: nextStatus === 'выполнено',
      },
      { merge: true }
    );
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
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-xs font-semibold text-slate-300">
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

  const activeSectionsCount = activeProject
    ? (activeProject.checklistSections || []).reduce((acc, s) => acc + s.items.length, 0)
    : 0;

  return (
    <div dir={lang === 'he' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#f4f6fa] text-slate-900 flex flex-col">
      {/* ВЕРХНЯЯ ПАНЕЛЬ */}
      <header className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white border-b border-white/10 sticky top-0 z-30 shadow-md">
        <div className="max-w-[1600px] mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-600/30">
              <Layers size={18} />
            </div>
            <div>
              <div className="font-extrabold text-sm tracking-tight leading-tight">
                {t(lang, 'appTitle')}
              </div>
              <div className="text-[10px] text-indigo-200/70 hidden sm:block">
                SUP Engineering Workspace
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-white/5 p-1 rounded-xl border border-white/10 overflow-x-auto">
            {[
              { id: 'overview', label: t(lang, 'tabOverview'), icon: CalendarIcon },
              { id: 'meetings', label: t(lang, 'tabMeetings'), icon: Users },
              { id: 'tasks', label: t(lang, 'tabTasks'), icon: CheckSquare },
              { id: 'projects', label: t(lang, 'tabProjects'), icon: FolderKanban },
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/40'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  {tab.badge ? (
                    <span className="bg-amber-400 text-slate-950 text-[10px] font-extrabold px-1.5 rounded-full">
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
              className="relative p-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 transition-colors"
            >
              <Bell size={15} />
              {unreadNotifsCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center">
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

            <div className="flex items-center bg-white/10 rounded-xl p-0.5">
              {(['ru', 'he', 'en'] as LangCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold uppercase transition-colors ${
                    lang === code ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {code === 'he' ? 'עב' : code}
                </button>
              ))}
            </div>

            <div className="hidden md:flex flex-col text-right text-[11px] leading-tight px-1">
              <span className="font-bold text-white">{actorLabel}</span>
              <span className="text-indigo-200/70">
                {currentUser.pcNumber ? `${currentUser.pcNumber} • ` : ''}
                {currentUser.role === 'admin' ? 'Admin' : 'Engineer'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => signOut(auth)}
              title={t(lang, 'logoutBtn')}
              className="p-2 rounded-xl bg-white/10 hover:bg-rose-600 text-slate-300 hover:text-white transition-colors"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* ОСНОВНОЙ КОНТЕНТ */}
      <main className="max-w-[1600px] w-full mx-auto p-4 flex-1">
        {/* 1. СВОДКА */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="text-xs font-medium text-slate-500">Активных проектов</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {projects.filter((p) => p.status === 'active').length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="text-xs font-medium text-slate-500">Задач в работе</div>
                <div className="text-2xl font-extrabold text-indigo-600 mt-1">
                  {tasks.filter((tk) => tk.status === 'Working' || tk.status === 'в работе').length}
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="text-xs font-medium text-slate-500">Активных пунктов со встреч</div>
                <div className="text-2xl font-extrabold text-amber-600 mt-1">
                  {
                    meetings.filter((m) => {
                      const st = normalizeMeetingStatus(m);
                      return st !== 'выполнено' && st !== 'отменена';
                    }).length
                  }
                </div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
                <div className="text-xs font-medium text-slate-500">Сотрудников в команде</div>
                <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                  {approvedUsers.length}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-1.5">
                  <UserCheck size={16} className="text-indigo-600" />
                  Загрузка проектировщиков SUP
                </h3>
                <span className="text-[11px] text-slate-400">Активные задачи + учтённые часы</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                {teamWorkload.map((w) => (
                  <div
                    key={w.user.uid}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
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
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
                <h3 className="font-bold text-sm text-slate-800">Задачи в работе (по приоритету)</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {tasks
                    .filter(
                      (tk) =>
                        tk.status !== 'Done' &&
                        tk.status !== 'Done (C)' &&
                        tk.status !== 'выполнено'
                    )
                    .slice(0, 8)
                    .map((tk) => (
                      <div
                        key={tk.id}
                        onClick={() => {
                          setSelectedTaskId(tk.id);
                          setActiveTab('tasks');
                        }}
                        className="py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 px-1.5 rounded-lg"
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

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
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

        {/* 2. ВСТРЕЧИ */}
        {activeTab === 'meetings' && (
          <div className="space-y-4 text-xs">
            <form
              onSubmit={(e) => handleCreateMeeting(e)}
              onPaste={(e) =>
                handlePasteImages(e, (urls) => setMScreenshots((prev) => [...prev, ...urls]))
              }
              className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-slate-800">
                  Добавить запись в журнал встреч (Ctrl+V для вставки нескольких скриншотов)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Добавит: <b className="text-slate-800">{actorLabel}</b> •{' '}
                  <span className="font-mono">{todayFormatted()}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    № проекта
                  </label>
                  <select
                    value={mProjId}
                    onChange={(e) => setMProjId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold bg-white"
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
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Дата встречи
                  </label>
                  <input
                    type="text"
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-mono"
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
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Что надо исправить (Shift+Enter — новая строка)
                  </label>
                  <AutoResizeTextarea
                    required
                    value={mDecisions}
                    onChange={(e) => setMDecisions(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleCreateMeeting(e);
                      }
                    }}
                    placeholder="Описание замечания / решения..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl min-h-[34px]"
                  />
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Статус
                  </label>
                  <select
                    value={mStatus}
                    onChange={(e) => setMStatus(e.target.value as MeetingStatus)}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded-xl font-semibold bg-white"
                  >
                    {MEETING_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Комментарии
                  </label>
                  <AutoResizeTextarea
                    value={mActionItems}
                    onChange={(e) => setMActionItems(e.target.value)}
                    placeholder="Примечание..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl min-h-[34px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold border border-indigo-200 transition-colors">
                    <ImageIcon size={14} />
                    <span>+ Картинки ({mScreenshots.length}) или Ctrl+V</span>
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
                        onClick={() => setPreviewImage(src)}
                        alt="preview"
                        className="w-14 h-10 object-cover rounded-lg border border-slate-300 cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() => setMScreenshots((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5 shadow"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-bold shadow-xs transition-colors"
                >
                  + Добавить в таблицу
                </button>
              </div>
            </form>

            {/* Таблица встреч с персональными фильтрами по всем колонкам */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-x-auto">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Filter size={13} className="text-indigo-600" />
                    Журнал встреч ({filteredMeetings.length} из {meetings.length})
                  </span>
                  <span className="text-[11px] text-slate-400">
                    • Фильтры сохраняются индивидуально для {actorLabel}
                  </span>
                </div>

                {hasActiveMeetingFilters && (
                  <button
                    type="button"
                    onClick={resetMeetingFilters}
                    className="text-rose-600 hover:underline font-semibold text-[11px]"
                  >
                    Сбросить мои фильтры
                  </button>
                )}
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] uppercase">
                    <th className="p-2.5 border-r border-slate-700 w-32">№ проекта</th>
                    <th className="p-2.5 border-r border-slate-700 w-28">Дата</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[150px]">Краткое описание</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[260px]">Что надо исправить</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[180px]">Картинки (Ctrl+V)</th>
                    <th className="p-2.5 border-r border-slate-700 w-40">Статус</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[190px]">Комментарии</th>
                    <th className="p-2.5 border-r border-slate-700 min-w-[140px]">Добавил / Дата</th>
                    <th className="p-2.5 text-center w-10">×</th>
                  </tr>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[11px]">
                    <th className="p-1.5 border-r border-slate-200">
                      <select
                        value={meetingFilters.proj}
                        onChange={(e) => updateMeetingFilter('proj', e.target.value)}
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.proj !== 'all'
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="all">Все проекты</option>
                        <option value="none">— Общие (без №) —</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            #{p.number} — {p.name}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={meetingFilters.date}
                        onChange={(e) => updateMeetingFilter('date', e.target.value)}
                        placeholder="Дата..."
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.date
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={meetingFilters.title}
                        onChange={(e) => updateMeetingFilter('title', e.target.value)}
                        placeholder="Описание..."
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.title
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={meetingFilters.decisions}
                        onChange={(e) => updateMeetingFilter('decisions', e.target.value)}
                        placeholder="Поиск по тексту..."
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.decisions
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <select
                        value={meetingFilters.hasImg}
                        onChange={(e) => updateMeetingFilter('hasImg', e.target.value as any)}
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.hasImg !== 'all'
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="all">Все</option>
                        <option value="yes">С картинкой</option>
                        <option value="no">Без картинки</option>
                      </select>
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <select
                        value={meetingFilters.status}
                        onChange={(e) => updateMeetingFilter('status', e.target.value as any)}
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.status !== 'all'
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="all">Все статусы</option>
                        {MEETING_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={meetingFilters.comment}
                        onChange={(e) => updateMeetingFilter('comment', e.target.value)}
                        placeholder="Коммент..."
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.comment
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </th>
                    <th className="p-1.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={meetingFilters.author}
                        onChange={(e) => updateMeetingFilter('author', e.target.value)}
                        placeholder="Автор / дата..."
                        className={`w-full px-1.5 py-1 border rounded font-normal text-slate-800 ${
                          meetingFilters.author
                            ? 'bg-indigo-50 border-indigo-400 font-semibold'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </th>
                    <th className="p-1.5" />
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
                    filteredMeetings.map((m) => {
                      const currentSt = normalizeMeetingStatus(m);
                      return (
                        <tr
                          key={m.id}
                          onPaste={(e) =>
                            handlePasteImages(e, (urls) =>
                              updateMeetingField(m, {
                                screenshots: [...(m.screenshots || []), ...urls],
                              })
                            )
                          }
                          className={`align-top transition-colors hover:bg-indigo-50/30 ${
                            currentSt === 'выполнено'
                              ? 'bg-emerald-50/30'
                              : currentSt === 'отменена'
                              ? 'bg-slate-100/70 opacity-75'
                              : ''
                          }`}
                        >
                          <td className="p-2 border-r border-slate-100">
                            <select
                              value={m.projectId || ''}
                              onChange={(e) => {
                                const p = projects.find((pr) => pr.id === e.target.value);
                                updateMeetingField(m, {
                                  projectId: p?.id || '',
                                  projectNum: p?.number || '',
                                });
                              }}
                              className="w-full px-1.5 py-1 rounded-lg border border-transparent hover:border-slate-300 focus:border-indigo-500 bg-transparent focus:bg-white font-extrabold text-indigo-700"
                            >
                              <option value="">{m.projectNum ? `#${m.projectNum}` : '— Общая —'}</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  #{p.number}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <input
                              type="text"
                              value={m.date}
                              onChange={(e) => updateMeetingField(m, { date: e.target.value })}
                              className="w-full px-1.5 py-1 rounded-lg border border-transparent hover:border-slate-300 focus:border-indigo-500 bg-transparent focus:bg-white font-mono text-slate-700"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <input
                              type="text"
                              value={m.title}
                              onChange={(e) => updateMeetingField(m, { title: e.target.value })}
                              className="w-full px-1.5 py-1 rounded-lg border border-transparent hover:border-slate-300 focus:border-indigo-500 bg-transparent focus:bg-white font-semibold text-slate-800"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <AutoResizeTextarea
                              value={m.decisions || ''}
                              onChange={(e) => updateMeetingField(m, { decisions: e.target.value })}
                              className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded-lg p-1.5 text-slate-800 whitespace-pre-wrap"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(m.screenshots || []).map((img, i) => (
                                <div key={i} className="relative group">
                                  <img
                                    src={img}
                                    onClick={() => setPreviewImage(img)}
                                    alt="meeting"
                                    className="w-14 h-11 object-cover rounded-lg border border-slate-300 cursor-zoom-in shadow-2xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateMeetingField(m, {
                                        screenshots: (m.screenshots || []).filter((_, idx) => idx !== i),
                                      })
                                    }
                                    className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 shadow"
                                  >
                                    <X size={9} />
                                  </button>
                                </div>
                              ))}
                              <label
                                title="Добавить несколько фото или вставьте через Ctrl+V"
                                className="cursor-pointer w-8 h-8 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:border-indigo-400 bg-slate-50"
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

                          <td className="p-2 border-r border-slate-100">
                            <select
                              value={currentSt}
                              onChange={(e) => {
                                const nextSt = e.target.value as MeetingStatus;
                                updateMeetingField(
                                  m,
                                  {
                                    status: nextSt,
                                    resolved: nextSt === 'выполнено',
                                    resolvedByName: nextSt === 'выполнено' ? actorLabel : '',
                                  },
                                  `Изменил статус встречи (#${m.projectNum || '—'}) на «${nextSt}»`
                                );
                              }}
                              className={`w-full px-2 py-1.5 rounded-xl border font-bold text-[11px] cursor-pointer ${meetingStatusBadgeClass(
                                currentSt
                              )}`}
                            >
                              {MEETING_STATUSES.map((st) => (
                                <option key={st} value={st} className="bg-white text-slate-900">
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="p-2 border-r border-slate-100">
                            <AutoResizeTextarea
                              value={m.actionItems || ''}
                              onChange={(e) => updateMeetingField(m, { actionItems: e.target.value })}
                              placeholder="Комментарий..."
                              className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:bg-white focus:border-indigo-500 rounded-lg p-1.5 text-slate-600 whitespace-pre-wrap"
                            />
                          </td>

                          <td className="p-2 border-r border-slate-100 text-[11px] text-slate-700">
                            <div className="font-semibold">{m.createdByName || '—'}</div>
                            <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                              {m.createdDate ||
                                (m.createdAt
                                  ? new Date(m.createdAt).toLocaleDateString('en-GB')
                                  : '')}
                            </div>
                          </td>

                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => deleteDoc(doc(db, 'meetings', m.id))}
                              className="text-slate-400 hover:text-rose-600 p-1 rounded"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. ЗАДАЧИ КОМАНДЫ */}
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

        {/* 4. СТАТУС ПРОЕКТА */}
        {activeTab === 'projects' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <datalist id="revit-versions-list">
              {REVIT_VERSIONS.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>

            <div className="lg:col-span-3 space-y-3">
              <div className="bg-white p-3 rounded-2xl border border-slate-200/90 shadow-xs space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск проекта..."
                      className="w-full pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-xl text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewProjectOpen(!newProjectOpen)}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0"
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
                            {st}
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
                          placeholder="2024"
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
                        <option value="">Отв. (я)</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
                          </option>
                        ))}
                      </select>
                      <select
                        value={pCoordUid}
                        onChange={(e) => setPCoordUid(e.target.value)}
                        className="px-2 py-1.5 border border-slate-300 rounded-lg"
                      >
                        <option value="">Коорд. (нет)</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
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

              <div className="space-y-1.5 max-h-[75vh] overflow-y-auto">
                {filteredProjects.map((p) => {
                  const selected = activeProject?.id === p.id;
                  const sectionsList = p.checklistSections || [];
                  const doneCount = sectionsList.reduce(
                    (acc, s) => acc + s.items.filter((i) => i.status === 'Выполнено').length,
                    0
                  );
                  const totalCount = sectionsList.reduce((acc, s) => acc + s.items.length, 0);
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProjectId(p.id)}
                      className={`p-3 rounded-2xl border cursor-pointer transition-all text-xs ${
                        selected
                          ? 'bg-indigo-50/90 border-indigo-400 shadow-xs'
                          : 'bg-white border-slate-200/90 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-indigo-700">#{p.number}</span>
                        <div className="flex items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px]">
                            {p.stage}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 font-semibold text-[10px]">
                            {p.cadEnv}
                            {p.cadEnv !== 'AutoCAD' && p.revitVersion ? ` ${p.revitVersion}` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="font-bold text-slate-900 mt-1 truncate">{p.name}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                        <span className="truncate">{p.responsibleName || '—'}</span>
                        {totalCount > 0 && (
                          <span className="font-semibold text-emerald-700 shrink-0">
                            {doneCount}/{totalCount}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-9">
              {!activeProject ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                  Выбери проект слева или создай новый.
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-5 text-xs">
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
                          <span className="text-[11px] bg-slate-100 px-2 py-0.5 rounded-md">
                            Создал: <b>{activeProject.createdByName}</b>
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
                        className="text-rose-600 hover:bg-rose-50 px-2.5 py-1 rounded-xl font-semibold flex items-center gap-1"
                      >
                        <Trash2 size={13} /> Удалить
                      </button>
                    )}
                  </div>

                  {/* Шаблон параметров проекта */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 bg-slate-50/90 p-3.5 rounded-2xl border border-slate-200/80">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Стадия проекта
                      </label>
                      <select
                        value={activeProject.stage}
                        onChange={(e) =>
                          updateProjectField(activeProject, {
                            stage: e.target.value as ProjectStageCode,
                          })
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-800"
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
                            updateProjectField(activeProject, {
                              cadEnv: e.target.value as ProjectCadEnv,
                            })
                          }
                          className="flex-1 px-2 py-1.5 bg-white border border-slate-300 rounded-xl font-bold text-slate-800"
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
                              updateProjectField(activeProject, { revitVersion: e.target.value })
                            }
                            placeholder="Версия"
                            className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-xl font-bold text-center"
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
                          updateProjectField(activeProject, { status: e.target.value as any })
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-semibold"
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
                          updateProjectField(activeProject, {
                            responsibleUid: u?.uid || '',
                            responsibleName: u ? u.fullName || u.email : '',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-semibold"
                      >
                        <option value="">— Не назначен —</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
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
                          updateProjectField(activeProject, {
                            coordinatorUid: u?.uid || '',
                            coordinatorName: u ? u.fullName || u.email : '',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-semibold"
                      >
                        <option value="">— Не назначен —</option>
                        {approvedUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName || u.email}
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
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Внутренние вкладки проекта */}
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2.5">
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('checklist')}
                      className={`px-3.5 py-1.5 rounded-xl font-bold transition-colors ${
                        projectSubTab === 'checklist'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Чек-лист и вводные ({activeSectionsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('remarks')}
                      className={`px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-colors ${
                        projectSubTab === 'remarks'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      <MessageSquareWarning size={14} />
                      Замечания по проекту ({(activeProject.remarks || []).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('tasks')}
                      className={`px-3.5 py-1.5 rounded-xl font-bold transition-colors ${
                        projectSubTab === 'tasks'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Задачи по проекту ({activeProjectTasks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProjectSubTab('meetings')}
                      className={`px-3.5 py-1.5 rounded-xl font-bold transition-colors ${
                        projectSubTab === 'meetings'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Встречи по проекту ({activeProjectMeetings.length})
                    </button>
                  </div>

                  {/* Подвкладка 1: Вводные и табличный чек-лист */}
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

                      <ProjectChecklistTable
                        sections={activeProject.checklistSections || []}
                        actorName={actorLabel}
                        onChange={(nextSections, logMsg) =>
                          updateProjectField(
                            activeProject,
                            { checklistSections: nextSections },
                            logMsg
                          )
                        }
                      />
                    </div>
                  )}

                  {/* Подвкладка 2: ЗАМЕЧАНИЯ ПО ПРОЕКТУ (ТАБЛИЧНАЯ ФОРМА) */}
                  {projectSubTab === 'remarks' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                        <span>
                          Новая строка добавляется прямо в первой строке таблицы (нажмите <b>+ Добавить</b> или <b>Enter</b>). Вставка скриншотов в любую строку — <b>Ctrl+V</b>.
                        </span>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-900 text-white text-[10px] uppercase">
                              <th className="p-2.5 border-r border-slate-700 text-center w-12">№</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[145px]">Кто добавил</th>
                              <th className="p-2.5 border-r border-slate-700 w-28">Дата</th>
                              <th className="p-2.5 border-r border-slate-700 w-28">Ревизия</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[155px]">К кому</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[230px]">Описание замечания</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[140px]">Скриншот</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[140px]">Примечание</th>
                              <th className="p-2.5 border-r border-slate-700 w-36">Статус</th>
                              <th className="p-2.5 border-r border-slate-700 w-28">Дата отправки</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[180px]">Ответ</th>
                              <th className="p-2.5 border-r border-slate-700 w-28">Дата ответа</th>
                              <th className="p-2.5 border-r border-slate-700 min-w-[140px]">Скриншот ответа</th>
                              <th className="p-2.5 text-center w-10">×</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {/* ПЕРВАЯ СТРОКА: ТАБЛИЧНАЯ ФОРМА ДОБАВЛЕНИЯ НОВОГО ЗАМЕЧАНИЯ */}
                            <tr
                              onPaste={(e) =>
                                handlePasteImages(e, (urls) =>
                                  setRemScreenshots((prev) => [...prev, ...urls])
                                )
                              }
                              className="bg-indigo-50/75 align-top border-b-2 border-indigo-200"
                            >
                              <td className="p-2 border-r border-indigo-100 text-center font-extrabold text-indigo-700">
                                +
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <input
                                  type="text"
                                  value={remAuthorEdited ? remAuthor : actorLabel}
                                  onChange={(e) => {
                                    setRemAuthorEdited(true);
                                    setRemAuthor(e.target.value);
                                  }}
                                  className="w-full px-2 py-1 bg-white border border-indigo-200 rounded-lg font-semibold text-slate-800"
                                />
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <input
                                  type="text"
                                  value={remDate}
                                  onChange={(e) => setRemDate(e.target.value)}
                                  className="w-full px-2 py-1 bg-white border border-indigo-200 rounded-lg font-mono text-slate-800"
                                />
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <input
                                  type="text"
                                  value={remRevision}
                                  onChange={(e) => setRemRevision(e.target.value)}
                                  placeholder="Rev 01..."
                                  className="w-full px-2 py-1 bg-white border border-indigo-200 rounded-lg"
                                />
                              </td>

                              <td className="p-1.5 border-r border-indigo-100 relative">
                                <div className="flex flex-wrap items-center gap-1">
                                  {remConsultants.map((c) => (
                                    <span
                                      key={c}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-bold"
                                    >
                                      {c}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRemConsultants((prev) =>
                                            prev.filter((item) => item !== c)
                                          )
                                        }
                                        className="hover:text-rose-200"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => setNewRemPickerOpen((v) => !v)}
                                    title="Выбрать консультанта"
                                    className="px-1.5 py-0.5 rounded-md bg-white border border-indigo-300 text-indigo-700 font-bold text-[10px] hover:bg-indigo-100"
                                  >
                                    +
                                  </button>
                                </div>

                                {newRemPickerOpen && (
                                  <div className="mt-1.5 p-1.5 bg-white border border-slate-300 rounded-xl shadow-lg flex flex-wrap gap-1 z-20 relative">
                                    {REMARK_CONSULTANTS.map((c) => {
                                      const active = remConsultants.includes(c);
                                      return (
                                        <button
                                          key={c}
                                          type="button"
                                          onClick={() =>
                                            setRemConsultants((prev) =>
                                              prev.includes(c)
                                                ? prev.filter((item) => item !== c)
                                                : [...prev, c]
                                            )
                                          }
                                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                            active
                                              ? 'bg-indigo-600 text-white border-indigo-600'
                                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-400'
                                          }`}
                                        >
                                          {c}
                                        </button>
                                      );
                                    })}
                                    <button
                                      type="button"
                                      onClick={() => setNewRemPickerOpen(false)}
                                      className="ml-auto px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800"
                                    >
                                      OK
                                    </button>
                                  </div>
                                )}
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <AutoResizeTextarea
                                  value={remDescription}
                                  onChange={(e) => setRemDescription(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      handleAddProjectRemark();
                                    }
                                  }}
                                  placeholder="Введите замечание..."
                                  className="w-full p-1.5 bg-white border border-indigo-200 rounded-lg min-h-[34px]"
                                />
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <div className="flex flex-wrap items-center gap-1">
                                  {remScreenshots.map((src, i) => (
                                    <div key={i} className="relative group">
                                      <img
                                        src={src}
                                        onClick={() => setPreviewImage(src)}
                                        alt="rem"
                                        className="w-11 h-9 object-cover rounded border border-slate-300 cursor-zoom-in"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRemScreenshots((prev) =>
                                            prev.filter((_, idx) => idx !== i)
                                          )
                                        }
                                        className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5"
                                      >
                                        <X size={8} />
                                      </button>
                                    </div>
                                  ))}
                                  <label
                                    title="Прикрепить или Ctrl+V"
                                    className="cursor-pointer w-7 h-7 rounded-lg bg-white border border-dashed border-indigo-300 flex items-center justify-center text-indigo-600 hover:bg-indigo-100"
                                  >
                                    <Plus size={13} />
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      className="hidden"
                                      onChange={async (e) => {
                                        const urls = await compressFilesList(e.target.files);
                                        setRemScreenshots((prev) => [...prev, ...urls]);
                                      }}
                                    />
                                  </label>
                                </div>
                              </td>

                              <td className="p-1.5 border-r border-indigo-100">
                                <AutoResizeTextarea
                                  value={remNote}
                                  onChange={(e) => setRemNote(e.target.value)}
                                  placeholder="Этаж, ось..."
                                  className="w-full p-1.5 bg-white border border-indigo-200 rounded-lg min-h-[34px]"
                                />
                              </td>

                              <td colSpan={6} className="p-1.5 align-middle">
                                <div className="flex items-center gap-2">
                                  <span className="px-2 py-1 rounded-lg bg-sky-100 text-sky-800 border border-sky-200 font-bold text-[11px]">
                                    Создан
                                  </span>
                                  <button
                                    type="button"
                                    onClick={handleAddProjectRemark}
                                    disabled={!remDescription.trim()}
                                    className="bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white px-3.5 py-1.5 rounded-xl font-bold whitespace-nowrap shadow-2xs"
                                  >
                                    + Добавить замечание
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* СПИСОК ЗАМЕЧАНИЙ ПО ПРОЕКТУ */}
                            {(activeProject.remarks || []).length === 0 ? (
                              <tr>
                                <td colSpan={14} className="p-8 text-center text-slate-400">
                                  Замечаний по этому проекту пока нет. Заполните первую строку выше.
                                </td>
                              </tr>
                            ) : (
                              (activeProject.remarks || []).map((rem, idx) => (
                                <tr key={rem.id} className="align-top hover:bg-slate-50">
                                  <td className="p-2 border-r border-slate-100 text-center font-extrabold text-slate-800">
                                    {idx + 1}
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={rem.authorName}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { authorName: e.target.value })
                                      }
                                      className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded font-semibold text-slate-800"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={rem.createdDate}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { createdDate: e.target.value })
                                      }
                                      className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded font-mono text-slate-700"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={rem.fileRevision}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { fileRevision: e.target.value })
                                      }
                                      placeholder="Rev..."
                                      className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(rem.consultants || []).map((c) => (
                                        <span
                                          key={c}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-bold"
                                        >
                                          {c}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateProjectRemark(rem.id, {
                                                consultants: (rem.consultants || []).filter(
                                                  (item) => item !== c
                                                ),
                                              })
                                            }
                                            title="Убрать"
                                            className="hover:text-rose-200"
                                          >
                                            ×
                                          </button>
                                        </span>
                                      ))}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingRemPickerId((prev) =>
                                            prev === rem.id ? null : rem.id
                                          )
                                        }
                                        title="Добавить / изменить адресата"
                                        className="px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 font-bold text-[10px]"
                                      >
                                        +
                                      </button>
                                    </div>

                                    {editingRemPickerId === rem.id && (
                                      <div className="mt-1.5 p-1.5 bg-white border border-slate-300 rounded-xl shadow-lg flex flex-wrap gap-1">
                                        {REMARK_CONSULTANTS.map((c) => {
                                          const selected = (rem.consultants || []).includes(c);
                                          return (
                                            <button
                                              key={c}
                                              type="button"
                                              onClick={() => {
                                                const next = selected
                                                  ? (rem.consultants || []).filter(
                                                      (item) => item !== c
                                                    )
                                                  : [...(rem.consultants || []), c];
                                                updateProjectRemark(rem.id, { consultants: next });
                                              }}
                                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                selected
                                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-400'
                                              }`}
                                            >
                                              {c}
                                            </button>
                                          );
                                        })}
                                        <button
                                          type="button"
                                          onClick={() => setEditingRemPickerId(null)}
                                          className="ml-auto px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800"
                                        >
                                          OK
                                        </button>
                                      </div>
                                    )}
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <AutoResizeTextarea
                                      value={rem.description || ''}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { description: e.target.value })
                                      }
                                      className="w-full p-1.5 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded whitespace-pre-wrap"
                                    />
                                  </td>

                                  <td
                                    onPaste={(e) =>
                                      handlePasteImages(e, (urls) =>
                                        updateProjectRemark(rem.id, {
                                          screenshots: [...(rem.screenshots || []), ...urls],
                                        })
                                      )
                                    }
                                    className="p-2 border-r border-slate-100"
                                  >
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(rem.screenshots || []).map((img, i) => (
                                        <div key={i} className="relative group">
                                          <img
                                            src={img}
                                            onClick={() => setPreviewImage(img)}
                                            alt="rem"
                                            className="w-12 h-10 object-cover rounded border border-slate-300 cursor-zoom-in"
                                          />
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateProjectRemark(rem.id, {
                                                screenshots: rem.screenshots.filter(
                                                  (_, k) => k !== i
                                                ),
                                              })
                                            }
                                            className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100"
                                          >
                                            <X size={8} />
                                          </button>
                                        </div>
                                      ))}
                                      <label
                                        title="Добавить скриншоты или Ctrl+V"
                                        className="cursor-pointer w-7 h-7 rounded border border-dashed border-slate-300 flex items-center justify-center text-slate-400 hover:text-indigo-600"
                                      >
                                        <Plus size={12} />
                                        <input
                                          type="file"
                                          accept="image/*"
                                          multiple
                                          className="hidden"
                                          onChange={async (e) => {
                                            const urls = await compressFilesList(e.target.files);
                                            updateProjectRemark(rem.id, {
                                              screenshots: [...(rem.screenshots || []), ...urls],
                                            });
                                          }}
                                        />
                                      </label>
                                    </div>
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <AutoResizeTextarea
                                      value={rem.note || ''}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { note: e.target.value })
                                      }
                                      className="w-full p-1.5 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded text-slate-600 whitespace-pre-wrap"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <select
                                      value={rem.status}
                                      onChange={(e) => {
                                        const st = e.target.value as ProjectRemarkStatus;
                                        updateProjectRemark(rem.id, {
                                          status: st,
                                          sentDate:
                                            st === 'Отправлен' && !rem.sentDate
                                              ? todayFormatted()
                                              : rem.sentDate,
                                        });
                                      }}
                                      className={`w-full px-2 py-1 rounded-lg border font-bold text-[11px] ${remarkStatusBadgeClass(
                                        rem.status
                                      )}`}
                                    >
                                      {REMARK_STATUSES.map((st) => (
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

                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={rem.sentDate}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { sentDate: e.target.value })
                                      }
                                      placeholder="дд/мм/гггг"
                                      className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded font-mono"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <AutoResizeTextarea
                                      value={rem.replyText || ''}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { replyText: e.target.value })
                                      }
                                      placeholder="Текст ответа..."
                                      className="w-full p-1.5 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded whitespace-pre-wrap"
                                    />
                                  </td>

                                  <td className="p-2 border-r border-slate-100">
                                    <input
                                      type="text"
                                      value={rem.replyDate}
                                      onChange={(e) =>
                                        updateProjectRemark(rem.id, { replyDate: e.target.value })
                                      }
                                      placeholder="дд/мм/гггг"
                                      className="w-full px-1.5 py-1 bg-transparent border border-transparent hover:border-slate-300 focus:bg-white rounded font-mono"
                                    />
                                  </td>

                                  <td
                                    onPaste={(e) =>
                                      handlePasteImages(e, (urls) =>
                                        updateProjectRemark(rem.id, {
                                          replyScreenshots: [
                                            ...(rem.replyScreenshots || []),
                                            ...urls,
                                          ],
                                        })
                                      )
                                    }
                                    className="p-2 border-r border-slate-100"
                                  >
                                    <div className="flex flex-wrap items-center gap-1">
                                      {(rem.replyScreenshots || []).map((img, i) => (
                                        <div key={i} className="relative group">
                                          <img
                                            src={img}
                                            onClick={() => setPreviewImage(img)}
                                            alt="reply"
                                            className="w-12 h-10 object-cover rounded border border-slate-300 cursor-zoom-in"
                                          />
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateProjectRemark(rem.id, {
                                                replyScreenshots: rem.replyScreenshots.filter(
                                                  (_, k) => k !== i
                                                ),
                                              })
                                            }
                                            className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100"
                                          >
                                            <X size={8} />
                                          </button>
                                        </div>
                                      ))}
                                      <label
                                        title="Добавить скриншот ответа или Ctrl+V"
                                        className="cursor-pointer w-7 h-7 rounded border border-dashed border-slate-300 flex items-center justify-center text-slate-400 hover:text-indigo-600"
                                      >
                                        <Plus size={12} />
                                        <input
                                          type="file"
                                          accept="image/*"
                                          multiple
                                          className="hidden"
                                          onChange={async (e) => {
                                            const urls = await compressFilesList(e.target.files);
                                            updateProjectRemark(rem.id, {
                                              replyScreenshots: [
                                                ...(rem.replyScreenshots || []),
                                                ...urls,
                                              ],
                                            });
                                          }}
                                        />
                                      </label>
                                    </div>
                                  </td>

                                  <td className="p-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() => deleteProjectRemark(rem.id)}
                                      className="text-slate-400 hover:text-rose-600"
                                    >
                                      <Trash2 size={13} />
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

                  {/* Подвкладка 3: Задачи по выбранному проекту */}
                  {projectSubTab === 'tasks' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          Все задачи по проекту #{activeProject.number}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('tasks')}
                          className="bg-indigo-600 text-white px-3 py-1.5 rounded-xl font-bold"
                        >
                          Перейти в задачи →
                        </button>
                      </div>
                      {activeProjectTasks.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 border border-slate-200 rounded-xl">
                          Задач по этому проекту пока нет.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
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
                                  tk.status === 'Done' ||
                                  tk.status === 'Done (C)' ||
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

                  {/* Подвкладка 4: Встречи по выбранному проекту */}
                  {projectSubTab === 'meetings' && (
                    <div className="space-y-3">
                      <form
                        onSubmit={(e) => handleCreateMeeting(e, activeProject.id)}
                        onPaste={(e) =>
                          handlePasteImages(e, (urls) =>
                            setMScreenshots((prev) => [...prev, ...urls])
                          )
                        }
                        className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2"
                      >
                        <div className="font-bold text-slate-800">
                          Добавить запись встречи по #{activeProject.number} (Ctrl+V для фото)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-start">
                          <input
                            type="text"
                            value={mDate}
                            onChange={(e) => setMDate(e.target.value)}
                            className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl font-mono"
                          />
                          <input
                            type="text"
                            value={mTitle}
                            onChange={(e) => setMTitle(e.target.value)}
                            placeholder="Краткое описание"
                            className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl"
                          />
                          <AutoResizeTextarea
                            required
                            value={mDecisions}
                            onChange={(e) => setMDecisions(e.target.value)}
                            placeholder="Что надо исправить..."
                            className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-slate-300 rounded-xl min-h-[34px]"
                          />
                          <button
                            type="submit"
                            className="bg-indigo-600 text-white rounded-xl font-bold py-1.5"
                          >
                            + Добавить
                          </button>
                        </div>
                      </form>

                      <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-900 text-white text-[10px] uppercase">
                              <th className="p-2 border-r border-slate-700 w-24">Дата</th>
                              <th className="p-2 border-r border-slate-700 min-w-[140px]">Описание</th>
                              <th className="p-2 border-r border-slate-700 min-w-[230px]">Что надо исправить</th>
                              <th className="p-2 border-r border-slate-700 min-w-[170px]">Скриншоты</th>
                              <th className="p-2 border-r border-slate-700 w-36">Статус</th>
                              <th className="p-2 border-r border-slate-700 min-w-[160px]">Комментарии</th>
                              <th className="p-2 min-w-[120px]">Добавил / Дата</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {activeProjectMeetings.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="p-6 text-center text-slate-400">
                                  Записей встреч по этому проекту пока нет.
                                </td>
                              </tr>
                            ) : (
                              activeProjectMeetings.map((m) => {
                                const st = normalizeMeetingStatus(m);
                                return (
                                  <tr
                                    key={m.id}
                                    onPaste={(e) =>
                                      handlePasteImages(e, (urls) =>
                                        updateMeetingField(m, {
                                          screenshots: [...(m.screenshots || []), ...urls],
                                        })
                                      )
                                    }
                                    className="align-top hover:bg-slate-50"
                                  >
                                    <td className="p-2 border-r border-slate-100 font-mono text-slate-600">
                                      {m.date}
                                    </td>
                                    <td className="p-2 border-r border-slate-100 font-semibold text-slate-800">
                                      {m.title}
                                    </td>
                                    <td className="p-2 border-r border-slate-100 text-slate-800 whitespace-pre-wrap">
                                      {m.decisions}
                                    </td>
                                    <td className="p-2 border-r border-slate-100">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {(m.screenshots || []).map((img, i) => (
                                          <img
                                            key={i}
                                            src={img}
                                            onClick={() => setPreviewImage(img)}
                                            alt="shot"
                                            className="w-14 h-11 object-cover rounded-lg border border-slate-300 cursor-zoom-in"
                                          />
                                        ))}
                                        <label
                                          title="Добавить фото или Ctrl+V"
                                          className="cursor-pointer w-7 h-7 rounded border border-dashed border-slate-300 flex items-center justify-center text-slate-400 hover:text-indigo-600"
                                        >
                                          <Plus size={12} />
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
                                    <td className="p-2 border-r border-slate-100">
                                      <select
                                        value={st}
                                        onChange={(e) =>
                                          updateMeetingField(m, {
                                            status: e.target.value as MeetingStatus,
                                          })
                                        }
                                        className={`w-full px-1.5 py-1 rounded-lg border font-bold text-[11px] ${meetingStatusBadgeClass(
                                          st
                                        )}`}
                                      >
                                        {MEETING_STATUSES.map((item) => (
                                          <option key={item} value={item} className="bg-white text-slate-900">
                                            {item}
                                          </option>
                                        ))}
                                      </select>
                                    </td>
                                    <td className="p-2 border-r border-slate-100 text-slate-600 whitespace-pre-wrap">
                                      {m.actionItems || '—'}
                                    </td>
                                    <td className="p-2 text-[11px] text-slate-600">
                                      <div className="font-semibold">{m.createdByName || '—'}</div>
                                      <div className="font-mono text-[10px] text-slate-400">
                                        {m.createdDate || ''}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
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
          className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4 cursor-zoom-out backdrop-blur-xs"
        >
          <img
            src={previewImage}
            alt="full"
            className="max-w-full max-h-full rounded-2xl shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}

export default App;
