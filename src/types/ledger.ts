export interface Student {
  id: string;
  userId?: string;
  name: string;
  graduationYear: number | string;
  section?: string;
  schoolLevel: 'High School' | 'Middle School' | string;
  isInactive?: boolean;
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

export type AdminRole = 'full' | 'financial' | 'asset';

export interface User {
  id: string;
  name: string;
  email?: string | null;
  phoneNumber?: string;
  isAdmin: boolean;
  adminRoles?: AdminRole[];
  requiresPasswordChange: boolean;
  createdAt?: string;
  lastEmailed?: string;
  needsReview?: boolean;
  reviewReason?: string | null;
  reviewTaggedAt?: string | null;
  reviewTaggedBy?: string | null;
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
  fiscalYear?: number | null;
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
  themeStyle?: 'classic' | 'google' | 'apple';
  paymentUrl: string;
  paymentMethod?: 'url' | 'square';
  squareApplicationId?: string;
  squareAccessToken?: string;
  squareLocationId?: string;
  squareEnvironment?: 'sandbox' | 'production';
  squareCurrency?: string;
  smtpHost?: string;
  smtpPort?: string;
  smtpUser?: string;
  smtpPassword?: string;
  smtpSecure?: boolean;
  masterAccountEnabled: boolean;
  masterAccountMirroring?: boolean;
  masterAccountName: string;
  csvExportDetailMode?: 'detail' | 'summary';
  calendarFeedUrl?: string;
  calendarName?: string;
  assetManagementEnabled?: boolean;
  musicLibraryEnabled?: boolean;
  assetReminderSubject?: string;
  assetReminderTemplate?: string;
}

export type AssetStatus = 'available' | 'checked_out' | 'maintenance' | 'retired';
export type AssetCondition = 'Excellent' | 'Good' | 'Fair' | 'Needs Repair' | string;

export interface AssetPossessionRecord {
  studentId?: string | null;
  studentName: string;
  userId?: string | null;
  checkedOutAt: string;
  checkedInAt?: string | null;
  conditionOut?: string | null;
  conditionIn?: string | null;
  checkoutNotes?: string | null;
  checkinNotes?: string | null;
  checkedOutBy?: string | null;
  checkedInBy?: string | null;
}

export interface Asset {
  id: string;
  assetTag: string;
  name: string;
  category: string;
  description?: string | null;
  location?: string | null;
  serialNumber?: string | null;
  condition?: AssetCondition | null;
  status: AssetStatus;
  composer?: string | null;
  arranger?: string | null;
  musicGenre?: string | null;
  musicDifficulty?: string | null;
  musicEnsembleType?: string | null;
  musicInstrumentation?: string | null;
  musicPublisher?: string | null;
  checkedOutStudentId?: string | null;
  checkedOutUserId?: string | null;
  checkedOutStudentName?: string | null;
  checkedOutParentName?: string | null;
  checkedOutStudentSection?: string | null;
  checkedOutAt?: string | null;
  dueDate?: string | null;
  checkoutNotes?: string | null;
  recentHolders?: AssetPossessionRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface AssetHistoryEntry {
  id: string;
  assetId: string;
  action: 'created' | 'checked_out' | 'checked_in' | 'updated' | string;
  studentId?: string | null;
  studentName?: string | null;
  userId?: string | null;
  actorName?: string | null;
  notes?: string | null;
  condition?: string | null;
  location?: string | null;
  timestamp: string;
}

export interface CalendarEvent {
  id: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  start: string; // ISO 8601
  end: string;   // ISO 8601
  isAllDay: boolean;
  status: string;
  url?: string;
  isRecurring?: boolean;
  startDateStr?: string; // Literal YYYY-MM-DD
  endDateStr?: string;   // Literal YYYY-MM-DD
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
