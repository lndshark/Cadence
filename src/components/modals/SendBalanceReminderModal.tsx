import React, { useState, useEffect, useMemo } from 'react';
import { X, Send, Mail, Bell, Loader2 } from 'lucide-react';
import { User, SiteSettings, ReminderChannel } from '../../types/ledger';
import { getParentEmailRecipients } from '../../utils/parentEmails';
import { formatCurrency } from '../../utils/formatters';
import { apiDispatchReminders } from '../../services/api';
import {
  ReminderChannelSelector,
  getDefaultReminderChannel,
} from '../ReminderChannelSelector';

interface SendBalanceReminderModalProps {
  isOpen: boolean;
  users: User[];
  siteSettings: SiteSettings;
  onClose: () => void;
  onSent?: (summaryMessage: string, isInfo?: boolean) => void;
  onError?: (message: string) => void;
}

export const SendBalanceReminderModal: React.FC<SendBalanceReminderModalProps> = ({
  isOpen,
  users,
  siteSettings,
  onClose,
  onSent,
  onError,
}) => {
  const isBatch = users.length > 1;
  const pushAvailable = siteSettings.pushNotificationsEnabled !== false;
  const smtpConfigured = siteSettings.smtpConfigured !== false;

  const recipientStats = useMemo(() => {
    let accountsWithEmail = 0;
    let totalParentEmails = 0;
    for (const u of users) {
      const emails = getParentEmailRecipients(u);
      if (emails.length > 0) {
        accountsWithEmail++;
        totalParentEmails += emails.length;
      }
    }
    return {
      totalAccounts: users.length,
      accountsWithEmail,
      accountsWithoutEmail: users.length - accountsWithEmail,
      totalParentEmails,
    };
  }, [users]);

  const emailAvailable = recipientStats.totalParentEmails > 0;

  const [channel, setChannel] = useState<ReminderChannel>(() =>
    getDefaultReminderChannel({ emailAvailable, pushAvailable, smtpConfigured })
  );
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (!isOpen || users.length === 0) return;

    const defaultChannel = getDefaultReminderChannel({
      emailAvailable,
      pushAvailable,
      smtpConfigured,
    });
    setChannel(defaultChannel);
    setSubject(`Student Account Statement - ${siteSettings.title || 'Cadence'}`);

    if (users.length === 1) {
      const target = users[0];
      const rendered = (siteSettings.reminderTemplate || '')
        .replace(/\{name\}/g, target.name)
        .replace(/\{balance\}/g, formatCurrency(target.balance))
        .replace(/\{treasurerName\}/g, siteSettings.treasurerName || 'Treasurer');
      setMessage(rendered);
    } else {
      setMessage(siteSettings.reminderTemplate || '');
    }
  }, [isOpen, users, emailAvailable, pushAvailable, smtpConfigured, siteSettings]);

  // Keep selected channel valid if availability changes
  useEffect(() => {
    if (!isOpen) return;
    if (channel === 'both' && (!emailAvailable || !pushAvailable)) {
      setChannel(pushAvailable ? 'push' : 'email');
    } else if (channel === 'email' && !emailAvailable && pushAvailable) {
      setChannel('push');
    } else if (channel === 'push' && !pushAvailable && emailAvailable) {
      setChannel('email');
    }
  }, [isOpen, channel, emailAvailable, pushAvailable]);

  if (!isOpen || users.length === 0) return null;

  const firstUser = users[0];
  const batchPreview = isBatch
    ? message
        .replace(/\{name\}/g, firstUser.name)
        .replace(/\{balance\}/g, formatCurrency(firstUser.balance))
        .replace(/\{treasurerName\}/g, siteSettings.treasurerName || 'Treasurer')
    : '';

  const canSend =
    Boolean(subject.trim() && message.trim()) &&
    ((channel === 'email' && emailAvailable) ||
      (channel === 'push' && pushAvailable) ||
      (channel === 'both' && emailAvailable && pushAvailable));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || isSending) return;
    setIsSending(true);
    try {
      const items = users.map(u => {
        const renderedBody = isBatch
          ? message
              .replace(/\{balance\}/g, formatCurrency(u.balance))
              .replace(/\{treasurerName\}/g, siteSettings.treasurerName || 'Treasurer')
          : message;
        return {
          userId: u.id,
          subject: subject.trim(),
          message: renderedBody,
          includeStudents: false,
        };
      });

      const res = await apiDispatchReminders({
        channel,
        category: 'financial',
        actionView: 'user',
        items,
      });

      const isSimulatedOnly =
        res.channelUsed === 'email' && res.email.simulatedMode && res.push.recipientCount === 0;
      onSent?.(res.message, isSimulatedOnly);
      onClose();
    } catch (err: any) {
      onError?.(err.message || 'Failed to send balance reminder');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            {channel === 'push' ? (
              <Bell className="w-4 h-4 text-blue-600" />
            ) : (
              <Mail className="w-4 h-4 text-blue-600" />
            )}
            <h2 className="text-base font-bold text-slate-900">
              {isBatch
                ? `Send Balance Reminders (${users.length} Accounts)`
                : 'Send Balance Reminder'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Recipient Summary */}
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-xs space-y-1">
            {isBatch ? (
              <>
                <div className="font-bold text-slate-900">
                  {recipientStats.totalAccounts} overdue account
                  {recipientStats.totalAccounts === 1 ? '' : 's'} selected
                </div>
                <div className="text-[11px] text-blue-900">
                  {recipientStats.accountsWithEmail} account
                  {recipientStats.accountsWithEmail === 1 ? '' : 's'} with email (
                  {recipientStats.totalParentEmails} parent email
                  {recipientStats.totalParentEmails === 1 ? '' : 's'})
                  {recipientStats.accountsWithoutEmail > 0 && (
                    <span className="text-amber-800 font-medium">
                      {' '}
                      · {recipientStats.accountsWithoutEmail} without email
                      {pushAvailable ? ' (reachable via Push)' : ''}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{firstUser.name}</span>
                  <span
                    className={`font-bold tabular-nums ${
                      firstUser.balance < 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(firstUser.balance)}
                  </span>
                </div>
                <div className="text-[11px] text-blue-900">
                  {recipientStats.totalParentEmails > 0 ? (
                    <>
                      Email{recipientStats.totalParentEmails === 1 ? '' : 's'}:{' '}
                      <span className="font-mono">
                        {getParentEmailRecipients(firstUser)
                          .map(r => r.email)
                          .join(', ')}
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-800 font-medium">
                      No parent email address on file
                      {pushAvailable ? ' — can still notify via Push' : ''}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Delivery Channel Selector */}
          <ReminderChannelSelector
            value={channel}
            onChange={setChannel}
            emailAvailable={emailAvailable}
            pushAvailable={pushAvailable}
            smtpConfigured={smtpConfigured}
            emailSummary={
              emailAvailable
                ? `${recipientStats.totalParentEmails} email${recipientStats.totalParentEmails === 1 ? '' : 's'}`
                : undefined
            }
            pushSummary={
              pushAvailable
                ? `${recipientStats.totalAccounts} account${recipientStats.totalAccounts === 1 ? '' : 's'}`
                : undefined
            }
          />

          {/* Subject / Title */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Subject / Notification Title
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={subject}
              onChange={e => setSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
            />
          </div>

          {/* Message Body */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Message</label>
              {isBatch && (
                <span className="text-[10px] text-slate-400">
                  Supports {'{name}'}, {'{balance}'}, {'{treasurerName}'}
                </span>
              )}
            </div>
            <textarea
              rows={isBatch ? 5 : 7}
              required
              maxLength={2000}
              value={message}
              onChange={e => setMessage(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono focus:border-blue-500 outline-none bg-slate-50/60"
            />
          </div>

          {/* Batch First-Recipient Preview */}
          {isBatch && batchPreview && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-[11px] font-semibold text-slate-600">
                Preview ({firstUser.name} · {formatCurrency(firstUser.balance)})
              </div>
              <pre className="text-[11px] text-slate-600 whitespace-pre-wrap font-mono bg-white p-2.5 rounded-lg border border-slate-200 max-h-28 overflow-y-auto">
                {batchPreview}
              </pre>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSend || isSending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer"
            >
              {isSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {isSending
                  ? 'Sending...'
                  : isBatch
                  ? `Send to ${users.length} Account${users.length === 1 ? '' : 's'}`
                  : 'Send Reminder'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
