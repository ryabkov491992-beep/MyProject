export type ChecklistItemStatus =
  | 'В работе'
  | 'Выполнено'
  | 'HOLD'
  | 'Необходимо откорректировать';

export interface ProjectChecklistSubItem {
  id: string;
  text: string;
  status: ChecklistItemStatus;
  priority: string;
  comment: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ProjectChecklistPoint {
  id: string;
  text: string;
  status: ChecklistItemStatus;
  priority: string;
  comment: string;
  updatedAt: string;
  updatedBy: string;
  subItems?: ProjectChecklistSubItem[];
}

export interface ProjectChecklistSection {
  id: string;
  title: string;
  collapsed?: boolean;
  items: ProjectChecklistPoint[];
}
