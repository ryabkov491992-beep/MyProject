export type LangCode = 'ru' | 'he' | 'en';
export type UserRole = 'pending' | 'user' | 'admin';

export type ProjectStageCode = 'SR' | 'H' | 'TR' | 'H(TR)' | 'WR' | 'W(WR)';
export type ProjectCadEnv = 'AutoCAD' | 'Revit' | 'Revit BIM';

export type TaskStatus =
  | ''
  | 'Bank'
  | 'Pause'
  | 'Working'
  | 'Working (C)'
  | 'Done (C)'
  | 'Done'
  | 'Hold (C)'
  | 'Hold';

export type ReviewStatus = '' | 'Resend' | 'Done' | 'No Need' | 'Not Reviewed';
export type DistributionStatus = '' | 'In progress' | 'Done' | 'No need';

export type DueReasonOption =
  | 'Promise'
  | 'Protocol'
  | 'Financial'
  | 'Dependency'
  | 'Official Deadline'
  | 'Client Pressure';

export type MeetingStatus =
  | ''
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

export type ChecklistItemStatus =
  | ''
  | 'Не начато'
  | 'В работе'
  | 'Ожидает ввода'
  | 'Выполнено'
  | 'Не требуется';

export interface ProjectChecklistRow {
  id: string;
  title: string;
  status: ChecklistItemStatus;
  priority?: string;
  responsibleName: string;
  dueDate: string;
  note: string;
  screenshots: string[];
  updatedAt?: string;
}

export interface ProjectChecklistSection {
  id: string;
  title: string;
  items: ProjectChecklistRow[];
}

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

export interface UserProfile {
  uid: string;
  email: string;
  fullName: string;
  position: string;
  pcNumber: string;
  role: UserRole;
  createdAt: string;
  approvedBy?: string;
}

export interface TaskSubtask {
  id: string;
  text: string;
  done: boolean;
  doneBy?: string;
  doneAt?: string;
  projectSectionId?: string;
  projectChecklistItemId?: string;
}

export interface TaskDailyLog {
  id: string;
  date: string;
  authorUid: string;
  authorName: string;
  timeSpent: string;
  note: string;
  screenshots: string[];
  createdAt: string;
}

export interface TaskAttachment {
  id: string;
  name: string;
  url: string;
  addedBy: string;
  createdAt: string;
}

export interface EngineeringTask {
  id: string;
  projectId: string;
  projectNum: string;
  stage: ProjectStageCode | string;
  assigneeUid: string;
  assigneeName: string;
  title: string;
  priority: 0 | 1 | 2 | 3 | 4;
  linkedMeetingIds: string[];
  startDate: string;
  dueDate: string;
  dueReason: string;
  dueReasons?: DueReasonOption[];
  status: TaskStatus | string;
  timeSpent: string;
  review: ReviewStatus | string;
  distribution: DistributionStatus | string;
  format: string[];
  moreInfo: string;
  subtasks: TaskSubtask[];
  dailyLogs: TaskDailyLog[];
  attachments: TaskAttachment[];
  createdByUid?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  senderName: string;
  title: string;
  body: string;
  taskId?: string;
  projectNum?: string;
  read: boolean;
  createdAt: string;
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
