import React from 'react';
import { Mail, Bell, Layers } from 'lucide-react';
import { ReminderChannel } from '../types/ledger';

export function getDefaultReminderChannel(opts: {
  emailAvailable: boolean;
  pushAvailable: boolean;
  smtpConfigured?: boolean;
}): ReminderChannel {
  const { emailAvailable, pushAvailable, smtpConfigured } = opts;
  if (emailAvailable && pushAvailable) {
    return smtpConfigured === false ? 'push' : 'both';
  }
  if (pushAvailable) return 'push';
  return 'email';
}

interface ReminderChannelSelectorProps {
  value: ReminderChannel;
  onChange: (channel: ReminderChannel) => void;
  emailAvailable: boolean;
  pushAvailable: boolean;
  smtpConfigured?: boolean;
  emailSummary?: string;
  pushSummary?: string;
  label?: string;
}

export const ReminderChannelSelector: React.FC<ReminderChannelSelectorProps> = ({
  value,
  onChange,
  emailAvailable,
  pushAvailable,
  smtpConfigured = true,
  emailSummary,
  pushSummary,
  label = 'Delivery Method',
}) => {
  const bothAvailable = emailAvailable && pushAvailable;

  const options: Array<{
    id: ReminderChannel;
    label: string;
    sublabel: string;
    icon: React.ReactNode;
    disabled: boolean;
    disabledReason?: string;
  }> = [
    {
      id: 'email',
      label: 'Email',
      sublabel: !emailAvailable
        ? 'No email on file'
        : emailSummary || (smtpConfigured ? 'Standard email' : 'SMTP not set'),
      icon: <Mail className="w-3.5 h-3.5 shrink-0" />,
      disabled: !emailAvailable,
      disabledReason: 'No recipient email address is on file.',
    },
    {
      id: 'push',
      label: 'Push',
      sublabel: !pushAvailable
        ? 'Disabled in Settings'
        : pushSummary || 'Push + inbox',
      icon: <Bell className="w-3.5 h-3.5 shrink-0" />,
      disabled: !pushAvailable,
      disabledReason: 'Push notifications are disabled in Settings.',
    },
    {
      id: 'both',
      label: 'Both',
      sublabel: bothAvailable
        ? 'Email + Push'
        : !emailAvailable
        ? 'Needs email'
        : 'Push disabled',
      icon: <Layers className="w-3.5 h-3.5 shrink-0" />,
      disabled: !bothAvailable,
      disabledReason: !emailAvailable
        ? 'No recipient email address is on file.'
        : 'Push notifications are disabled in Settings.',
    },
  ];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        {emailAvailable && !smtpConfigured && (value === 'email' || value === 'both') && (
          <span className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
            SMTP not configured (email simulated)
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
        {options.map(opt => {
          const selected = value === opt.id && !opt.disabled;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={opt.disabled}
              title={opt.disabled ? opt.disabledReason : undefined}
              onClick={() => {
                if (!opt.disabled) onChange(opt.id);
              }}
              className={`px-2.5 py-2 rounded-xl border text-left transition-all flex flex-col gap-0.5 ${
                opt.disabled
                  ? 'border-slate-100 bg-slate-50 text-slate-400 cursor-not-allowed opacity-65'
                  : selected
                  ? 'border-blue-500 bg-blue-50/70 text-blue-900 ring-2 ring-blue-500/15 cursor-pointer'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <span className={selected ? 'text-blue-600' : opt.disabled ? 'text-slate-300' : 'text-slate-500'}>
                  {opt.icon}
                </span>
                <span className="truncate">{opt.label}</span>
              </div>
              <span className="text-[10px] text-slate-500 truncate">{opt.sublabel}</span>
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500 leading-snug">
        {value === 'both' && bothAvailable
          ? 'Queues individualized emails (under 25/min) and sends instant browser push alerts + dashboard inbox messages.'
          : value === 'push' && pushAvailable
          ? 'Sends instant browser push alerts to subscribed devices and saves to each recipient’s Messages inbox.'
          : emailAvailable
          ? smtpConfigured
            ? 'Queues individualized emails paced automatically under 25 emails/minute.'
            : 'SMTP is not configured on the server; emails will be logged in simulated mode.'
          : 'No delivery channel is available for the selected recipients.'}
      </p>
    </div>
  );
};
