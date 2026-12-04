export type LangCode = 'ru' | 'he' | 'en';

export type UserRole = 'pending' | 'user' | 'admin';

export type ProjectStageCode = 'SR' | 'H' | 'TR' | 'H(TR)' | 'WR' | 'W(WR)';

export type ProjectCadEnv = 'AutoCAD' | 'Revit' | 'Revit BIM';

export type MeetingStatus =
  | 'в работе'
  | 'на паузе'
  | 'передано другому'
  | 'выполнено'
  | 'отменена';

export type ProjectRemarkConsultant =
  | 'INTERNAL'
  | 'arc'
  | 'const'
  | 'landscape'
  | 'hydrologist'
  | 'measurement'
  | 'safety'
  | 'superposition';

export type ProjectRemarkStatus =
  | 'Создан'
  | 'Отправлен'
  | 'Решен'
  | 'Частичный ответ'
  | 'Не актуальное';

export interface ProjectRemark {
  id: string;
  authorName: string;
  createdDate: string;
  fileRevision: string;
  consultants: ProjectRemarkConsultant[];
  description: string;
  screenshots: string[];
  note: string;
  status: ProjectRemarkStatus;
  sentDate: string;
  replyText: string;
  replyDate: string;
  replyScreenshots: string[];
  createdAt: string;
}

export type TaskStatus =
  | 'в работе'
  | 'на паузе'
  | 'проверка'
  | 'выдача'
  | 'выполнено'
  | 'отменено';

export type ReviewStatus = '' | 'в работе' | 'есть замечания' | 'принято';

export type DistributionStatus = '' | 'готовится' | 'выдано' | 'обновлено';

export interface UserProfile {
  uid: string;
  email: string;
  fullName: string;
  pcNumber?: string;
  role: UserRole;
  createdAt: string;
}

export interface TaskLinkItem {
  id: string;
  discipline: string;
  date: string;
  screenshots: string[];
}

export interface TaskSubItem {
  id: string;
  text: string;
  done: boolean;
  date?: string;
  author?: string;
}

export interface TaskDailyLog {
  id: string;
  date: string;
  timeSpent: string;
  timeScreenshots: string[];
  workDone: string;
  workScreenshots: string[];
  projectQuestions: string;
  questionScreenshots: string[];
  authorUid: string;
  authorName: string;
  createdAt: string;
}

export interface EngineeringTask {
  id: string;
  projectId: string;
  projectNum: string;
  projectStage?: string;
  cadEnv?: string;
  title: string;
  description: string;
  priority: number; // 0 = P0, 1 = P1 ...
  assigneeUid: string;
  assigneeName: string;
  startDate?: string;
  dueDate: string;
  dueReason?: string;
  arcDate?: string;
  constrDate?: string;
  hvacDate?: string;
  status: TaskStatus;
  meetingIds: string[];
  links: TaskLinkItem[];
  subTasks: TaskSubItem[];
  formats: string[];
  workFilePath: string;
  dailyLogs: TaskDailyLog[];
  // Проверка (Review)
  reviewerUid: string;
  reviewerName: string;
  reviewStatus: ReviewStatus;
  reviewDate: string;
  reviewNotes: string;
  reviewScreenshots: string[];
  // Выдача (Distribution)
  distributionStatus: DistributionStatus;
  distributedByName: string;
  distributionDate: string;
  distributedTo: string;
  distributionNotes: string;
  distributionScreenshots: string[];
  createdByUid?: string;
  createdByName?: string;
  updatedByName?: string;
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
  title: string;
  body: string;
  taskId?: string;
  read: boolean;
  createdAt: string;
}
