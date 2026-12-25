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

export type AdminRole =
  | 'full'
  | 'financial'
  | 'asset'
  | 'event'
  | 'volunteer'
  | 'fundraising'
  | 'document';
export type AccountLoginType = 'parent' | 'student';
export type SessionLoginType = 'primary' | 'parent' | 'student';

export interface AccountLogin {
  id: string;
  userId: string;
  loginType: AccountLoginType;
  studentId?: string | null;
  name: string;
  email: string;
  phoneNumber?: string | null;
  isAdmin?: boolean;
  adminRoles?: AdminRole[];
  requiresPasswordChange: boolean;
  createdAt?: string;
}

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
  logins?: AccountLogin[];
  activeLoginId?: string | null;
  activeLoginType?: SessionLoginType;
  activeStudentId?: string | null;
  activeLoginName?: string | null;
  activeLoginEmail?: string | null;
}

export type CreditPaymentType = 'Cash' | 'Check' | 'Online/Card';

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
  paymentType?: CreditPaymentType | null;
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
  publicReceiptAutoSend?: boolean;
  publicReceiptFooter?: string;
  smtpHost?: string;
  smtpPort?: string;
  smtpUser?: string;
  smtpPassword?: string;
  smtpSecure?: boolean;
  smtpConfigured?: boolean;
  masterAccountEnabled: boolean;
  masterAccountMirroring?: boolean;
  masterAccountName: string;
  csvExportDetailMode?: 'detail' | 'summary';
  calendarEnabled?: boolean;
  volunteerSignupsEnabled?: boolean;
  fundraisingEnabled?: boolean;
  pushNotificationsEnabled?: boolean;
  calendarName?: string;
  assetManagementEnabled?: boolean;
  musicLibraryEnabled?: boolean;
  studentShowFinancials?: boolean;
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

export interface VolunteerSignupEntry {
  id: string;
  slotId: string;
  eventId: string;
  userId?: string;
  loginId?: string | null;
  loginType?: 'primary' | 'parent' | 'student' | string;
  volunteerName: string;
  volunteerEmail?: string | null;
  notes?: string | null;
  createdAt: string;
  isCurrentUser: boolean;
}

export interface VolunteerSlot {
  id: string;
  eventId: string;
  roleTitle: string;
  shiftTime?: string | null;
  spotsNeeded: number;
  filledCount: number;
  spotsRemaining: number;
  isSignedUpByMe: boolean;
  mySignupId?: string | null;
  notes?: string | null;
  volunteers: VolunteerSignupEntry[];
}

export interface VolunteerSummary {
  totalSpots: number;
  filledSpots: number;
  openSpots: number;
  isSignedUpByMe: boolean;
  mySignedUpSlotIds: string[];
}

export interface VolunteerSlotInput {
  id?: string | null;
  roleTitle: string;
  shiftTime?: string | null;
  spotsNeeded: number;
  notes?: string | null;
}

export interface CalendarEvent {
  id: string;
  uid: string;
  title: string;
  description: string;
  category: string;
  location: string;
  locationAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  placeId?: string | null;
  start: string; // ISO 8601
  end: string;   // ISO 8601
  isAllDay: boolean;
  status: string;
  startDateStr?: string | null; // Literal YYYY-MM-DD (inclusive)
  endDateStr?: string | null;   // Literal YYYY-MM-DD (inclusive)
  volunteerEnabled?: boolean;
  volunteerInstructions?: string | null;
  volunteerSlots?: VolunteerSlot[];
  volunteerSummary?: VolunteerSummary;
  attachments?: DocumentItem[];
  createdBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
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

export type FundraiserStatus = 'upcoming' | 'active' | 'completed' | 'archived';

export interface FundraiserProgressUpdate {
  id: string;
  fundraiserId: string;
  previousAmount: number;
  newAmount: number;
  deltaAmount: number;
  note?: string | null;
  actorName: string;
  createdAt: string;
}

export interface Fundraiser {
  id: string;
  title: string;
  description: string;
  category: string;
  goalAmount: number;
  raisedAmount: number;
  startDate?: string | null;
  dueDate?: string | null;
  status: FundraiserStatus;
  fundraisingUrl?: string | null;
  fundraisingUrlLabel?: string | null;
  organizerName?: string | null;
  syncStartToCalendar?: boolean;
  startCalendarEventId?: string | null;
  syncToCalendar: boolean;
  calendarEventId?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  updates: FundraiserProgressUpdate[];
  attachments?: DocumentItem[];
}

export type DocumentEntityType = 'event' | 'fundraiser';

export interface DocumentAttachmentLink {
  entityType: DocumentEntityType;
  entityId: string;
  entityTitle: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  description: string;
  category: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  uploadedBy?: string | null;
  createdAt: string;
  updatedAt: string;
  fileUrl: string;
  links?: DocumentAttachmentLink[];
}

export type NotificationCategory =
  | 'general'
  | 'event'
  | 'volunteer'
  | 'fundraising'
  | 'financial'
  | 'asset'
  | 'document'
  | 'urgent';

export type NotificationPriority = 'normal' | 'high';

export type NotificationAudienceType =
  | 'all'
  | 'parents'
  | 'students'
  | 'admins'
  | 'section'
  | 'users';

export interface UserNotification {
  id: string;
  recipientRowId: string;
  title: string;
  body: string;
  category: NotificationCategory | string;
  priority: NotificationPriority | string;
  actionView?: string | null;
  actionEntityId?: string | null;
  audienceType: NotificationAudienceType | string;
  audienceLabel: string;
  senderName: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface SentNotificationSummary {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory | string;
  priority: NotificationPriority | string;
  actionView?: string | null;
  audienceType: NotificationAudienceType | string;
  audienceLabel: string;
  senderUserId?: string | null;
  senderName: string;
  recipientCount: number;
  readCount: number;
  pushAttempted: number;
  pushDelivered: number;
  createdAt: string;
}

export interface PushStatusInfo {
  enabled: boolean;
  subscribedDeviceCount: number;
  totalOrgSubscribedDevices?: number;
}

export type ReminderChannel = 'email' | 'push' | 'both';

export interface ReminderDispatchItem {
  userId: string;
  subject: string;
  message: string;
  includeStudents?: boolean;
  studentIds?: string[];
}

export interface ReminderDispatchResult {
  channelUsed: ReminderChannel;
  email: {
    attempted: number;
    queued: number;
    simulated: number;
    simulatedMode: boolean;
    skippedNoEmail: number;
    estimatedSeconds: number;
  };
  push: {
    enabled: boolean;
    notificationsCreated: number;
    recipientCount: number;
    pushAttempted: number;
    pushDelivered: number;
  };
  message: string;
}

