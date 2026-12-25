import React, { useState } from 'react';
import {
  Bell,
  BellRing,
  BellPlus,
  CheckCheck,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  MailOpen,
  Mail,
  ExternalLink,
  AlertTriangle,
  Calendar,
  TrendingUp,
  UserCheck,
  FolderOpen,
  DollarSign,
  Package,
  Megaphone,
  Loader2,
  X,
} from 'lucide-react';
import { UserNotification } from '../types/ledger';
import { formatDateTime } from '../utils/formatters';

export const NOTIFICATION_CATEGORY_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  general: {
    label: 'Announcement',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-blue-600',
  },
  event: {
    label: 'Event',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  volunteer: {
    label: 'Volunteer',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    dotClass: 'bg-teal-500',
  },
  fundraising: {
    label: 'Fundraising',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  financial: {
    label: 'Financial',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    dotClass: 'bg-blue-600',
  },
  asset: {
    label: 'Assets',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dotClass: 'bg-indigo-500',
  },
  document: {
    label: 'Document',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    dotClass: 'bg-sky-500',
  },
  urgent: {
    label: 'Urgent',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export function getNotificationCategoryIcon(category: string) {
  switch (category) {
    case 'event':
      return <Calendar className="w-3.5 h-3.5" />;
    case 'volunteer':
      return <UserCheck className="w-3.5 h-3.5" />;
    case 'fundraising':
      return <TrendingUp className="w-3.5 h-3.5" />;
    case 'financial':
      return <DollarSign className="w-3.5 h-3.5" />;
    case 'asset':
      return <Package className="w-3.5 h-3.5" />;
    case 'document':
      return <FolderOpen className="w-3.5 h-3.5" />;
    case 'urgent':
      return <AlertTriangle className="w-3.5 h-3.5" />;
    default:
      return <Megaphone className="w-3.5 h-3.5" />;
  }
}

export function getActionViewLabel(actionView?: string | null): string {
  switch (actionView) {
    case 'calendar':
      return 'Open Calendar';
    case 'volunteer':
      return 'Open Volunteer';
    case 'fundraising':
      return 'Open Fundraising';
    case 'documents':
      return 'Open Documents';
    case 'musicLibrary':
      return 'Open Music Library';
    case 'user':
      return 'View My Account';
    default:
      return 'Open';
  }
}

interface NotificationsCardProps {
  notifications: UserNotification[];
  unreadCount: number;
  isPushSupported: boolean;
  isPushSubscribed: boolean;
  isSubscribingPush?: boolean;
  onEnablePush?: () => Promise<void>;
  onMarkRead: (id: string, isRead: boolean) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onOpenAllNotifications: () => void;
  onNavigateActionView?: (view: string) => void;
  canCompose?: boolean;
  onOpenCompose?: () => void;
  maxItems?: number;
  onClose?: () => void;
}

export const NotificationsCard: React.FC<NotificationsCardProps> = ({
  notifications,
  unreadCount,
  isPushSupported,
  isPushSubscribed,
  isSubscribingPush = false,
  onEnablePush,
  onMarkRead,
  onMarkAllRead,
  onOpenAllNotifications,
  onNavigateActionView,
  canCompose = false,
  onOpenCompose,
  maxItems = 5,
  onClose,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const visibleItems = notifications.slice(0, maxItems);

  const handleToggleExpand = async (item: UserNotification) => {
    const nextExpanded = expandedId === item.id ? null : item.id;
    setExpandedId(nextExpanded);
    if (nextExpanded && !item.isRead) {
      await onMarkRead(item.id, true);
    }
  };

  const handleMarkAll = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              unreadCount > 0
                ? 'bg-blue-50 text-blue-600'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {unreadCount > 0 ? (
              <BellRing className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Messages & Notifications
              </h3>
              {unreadCount > 0 ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500 text-white tabular-nums">
                  {unreadCount} unread
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                  All caught up
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              {notifications.length === 0
                ? 'Organization announcements and updates appear here'
                : `Showing ${Math.min(visibleItems.length, notifications.length)} of ${notifications.length} message${notifications.length === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {isPushSupported && !isPushSubscribed && onEnablePush && (
            <button
              type="button"
              onClick={onEnablePush}
              disabled={isSubscribingPush}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSubscribingPush ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BellPlus className="w-3.5 h-3.5" />
              )}
              <span>Enable Push</span>
            </button>
          )}

          {canCompose && onOpenCompose && (
            <button
              type="button"
              onClick={onOpenCompose}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Send Message</span>
            </button>
          )}

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={markingAll}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAllNotifications}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 transition-colors cursor-pointer"
          >
            <span>Message History</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Hide notifications"
              aria-label="Hide notifications"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {visibleItems.length === 0 ? (
        <div className="px-5 py-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center text-slate-400 shrink-0">
              <MailOpen className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-700">No messages yet</p>
              <p className="text-xs text-slate-500 mt-0.5">
                {isPushSubscribed
                  ? 'Push alerts are active on this device. New announcements will appear here automatically.'
                  : 'Turn on browser push notifications to get instant alerts when announcements are sent.'}
              </p>
            </div>
          </div>
          {isPushSupported && !isPushSubscribed && onEnablePush && (
            <button
              type="button"
              onClick={onEnablePush}
              disabled={isSubscribingPush}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer shrink-0 disabled:opacity-60"
            >
              {isSubscribingPush ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BellPlus className="w-3.5 h-3.5" />
              )}
              <span>Turn On Push Alerts</span>
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {visibleItems.map(item => {
            const isExpanded = expandedId === item.id;
            const meta = NOTIFICATION_CATEGORY_META[item.category] || NOTIFICATION_CATEGORY_META.general;
            const isUrgent = item.priority === 'high' || item.category === 'urgent';

            return (
              <div
                key={item.id}
                className={`transition-colors ${
                  !item.isRead
                    ? 'bg-blue-50/35 hover:bg-blue-50/60'
                    : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => handleToggleExpand(item)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleToggleExpand(item);
                    }
                  }}
                  className="px-5 py-3.5 flex items-start gap-3 cursor-pointer"
                >
                  {/* Unread Dot */}
                  <div className="pt-1.5 shrink-0">
                    <span
                      className={`block w-2 h-2 rounded-full ${
                        !item.isRead
                          ? isUrgent
                            ? 'bg-rose-500'
                            : 'bg-blue-600'
                          : 'bg-slate-200'
                      }`}
                      title={item.isRead ? 'Read' : 'Unread'}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span
                          className={`text-sm truncate ${
                            !item.isRead
                              ? 'font-bold text-slate-900'
                              : 'font-medium text-slate-700'
                          }`}
                        >
                          {item.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        {isUrgent && item.category !== 'urgent' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-semibold">
                            High Priority
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                        <span className="hidden sm:inline">{formatDateTime(item.createdAt)}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </div>

                    <p
                      className={`text-xs mt-1 leading-relaxed ${
                        isExpanded
                          ? 'text-slate-700 whitespace-pre-wrap'
                          : 'text-slate-500 line-clamp-1'
                      }`}
                    >
                      {item.body}
                    </p>

                    {isExpanded && (
                      <div
                        className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                          <span>From <strong className="text-slate-600 font-medium">{item.senderName}</strong></span>
                          <span>·</span>
                          <span>{formatDateTime(item.createdAt)}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          {item.actionView &&
                            item.actionView !== 'notifications' &&
                            onNavigateActionView && (
                              <button
                                type="button"
                                onClick={() => onNavigateActionView(item.actionView!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{getActionViewLabel(item.actionView)}</span>
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => onMarkRead(item.id, !item.isRead)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            {item.isRead ? (
                              <>
                                <Mail className="w-3 h-3" />
                                <span>Mark unread</span>
                              </>
                            ) : (
                              <>
                                <MailOpen className="w-3 h-3" />
                                <span>Mark read</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
