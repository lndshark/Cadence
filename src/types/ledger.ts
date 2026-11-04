export interface Student {
  id: string;
  userId?: string;
  name: string;
  graduationYear: number | string;
  section?: string;
  schoolLevel: 'High School' | 'Middle School' | string;
  balance?: number;
}

export interface UserNote {
  id: string;
  userId: string;
  studentId?: string | null;
  content: string;
  statusTag?: string;
  isPinned: boolean;
  authorId?: string;
  authorName: string;
  createdAt: string;
  updatedAt?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string;
  isAdmin: boolean;
  requiresPasswordChange: boolean;
  createdAt?: string;
  lastEmailed?: string;
  balance: number;
  students: Student[];
  notes?: UserNote[];
}

export interface Transaction {
  id: string;
  userId: string;
  studentId?: string | null;
  type: 'credit' | 'debit';
  amount: number;
  date: string;
  description: string;
  category?: string;
  entity?: string;
  receiptFile?: string | null;
  originalTxId?: string | null;
  createdBy?: string;
  lastModifiedBy?: string;
  lastModifiedAt?: string;
}

export interface SiteSettings {
  title: string;
  treasurerName: string;
  treasurerEmail: string;
  reminderTemplate: string;
  fiscalYearStart: string;
  schoolYearStart?: string;
  logo?: string | null;
  titleFont: string;
  colorTheme: string;
  paymentUrl: string;
  smtpHost?: string;
  smtpPort?: string;
  smtpUser?: string;
  smtpPassword?: string;
  smtpSecure?: boolean;
  masterAccountEnabled: boolean;
  masterAccountName: string;
  csvExportDetailMode?: 'detail' | 'summary';
}

export interface AuditLog {
  id: string;
  action: string;
  actor_name: string;
  actor_id?: string | null;
  details: string;
  timestamp: string;
}

export interface SystemStats {
  users: number;
  students: number;
  transactions: number;
  auditLogs: number;
  databaseEngine: string;
  uptime: number;
}
