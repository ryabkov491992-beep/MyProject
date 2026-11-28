export type LangCode = 'ru' | 'he' | 'en';

export type UserRole = 'pending' | 'user' | 'admin';

export interface NotificationPrefs {
  taskAssigned: boolean;
  taskReturned: boolean;
  projectQuestion: boolean;
  readyToSend: boolean;
  dailyReminder: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  role: UserRole;
  fullName: string;
  pcNumber: string;
  position: string;
  notificationPrefs?: NotificationPrefs;
  createdAt: string;
}

export type ProjectStageCode = 'SR' | 'H' | 'TR' | 'H(TR)' | 'WR' | 'W(WR)';
export type ProjectCadEnv = 'AutoCAD' | 'Revit' | 'RevitBIM';

export interface TaskDailyLog {
  id: string;
  date: string; // ДД/ММ/ГГГГ
  authorUid: string;
  authorName: string;
  timeSpent: string;
  timeScreenshots: string[];
  workDone: string;
  masterplanScreenshots: string[]; // Опциональный скриншот с мастер-плана
  createdAt: string;
}

export interface TaskLinkEntry {
  id: string;
  discipline: string; // Архитектура, Конструкция, HVAC или кастомная подшивка
  date: string;
  screenshots: string[];
}

export interface EngineeringTask {
  id: string;
  // Блок 1: Постановка
  title: string;
  projectId: string;
  projectNum: string;
  projectStage: string;
  description: string;
  linkedChecklistIndices: number[];
  linkedMeetingIds: Array<string | number>;
  projectGeneralInfo: string;
  priority: number; // 0, 1, 2, 3, 4... (0 = срочно / возврат)
  dueDate: string;
  assigneeUid: string;
  assigneeName: string;

  // Блок 2: Выполнение + многодневные отчёты
  status: 'в работе' | 'выполнено' | 'пауза' | 'холд';
  completedDate: string;
  workDates: string[];
  links: TaskLinkEntry[];
  workFileNote: string;
  workFileScreenshots: string[];
  readyForHandover: string;
  dailyLogs: TaskDailyLog[];

  // Блок 3: Проверка
  reviewerUid: string;
  reviewerName: string;
  reviewStatus: 'в работе' | 'проверено' | 'есть замечания';
  reviewRemarks: string;
  reviewScreenshots: string[];

  // Блок 4: Отправка документов
  sendStatus: 'выполнено' | 'в работе' | 'на паузе' | 'не требуется';
  senderUid: string;
  senderName: string;
  sendInfo: string;
  sentDate: string;

  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorPc?: string;
  projectNum?: string;
  action: string;
  details?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  projectNum?: string;
  taskId?: string;
  type: 'taskAssigned' | 'taskReturned' | 'projectQuestion' | 'readyToSend' | 'system';
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}
