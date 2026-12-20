import { Asset, SiteSettings, User } from '../types/ledger';
import { formatDate } from './formatters';

export const DEFAULT_ASSET_REMINDER_SUBJECT =
  'Asset Return Reminder: {assetName} ({assetTag})';

export const DEFAULT_ASSET_REMINDER_TEMPLATE =
  'Dear {name},\n\nThis is a friendly reminder regarding the {category} checked out to {studentName}:\n\n• Asset: {assetName} ({assetTag})\n• Checked Out: {checkedOutDate}\n• Return Due Date: {dueDate}\n• Condition: {condition}\n\nPlease return this item to {location} or reply to let us know if you need an extension.\n\nThank you,\n{treasurerName}';

export const ASSET_REMINDER_VARIABLES: Array<{ token: string; label: string }> = [
  { token: '{name}', label: 'Parent / Account Name' },
  { token: '{studentName}', label: 'Student Name' },
  { token: '{assetTag}', label: 'Asset ID' },
  { token: '{assetName}', label: 'Asset Name' },
  { token: '{category}', label: 'Category' },
  { token: '{checkedOutDate}', label: 'Checked Out Date' },
  { token: '{dueDate}', label: 'Due Date' },
  { token: '{location}', label: 'Storage Location' },
  { token: '{condition}', label: 'Condition' },
  { token: '{treasurerName}', label: 'Treasurer Name' },
  { token: '{organization}', label: 'Organization Name' },
];

export function renderAssetReminderEmail(params: {
  asset: Asset;
  accountUser?: User | null;
  siteSettings: SiteSettings;
  subjectTemplate?: string;
  bodyTemplate?: string;
}): { subject: string; message: string } {
  const { asset, accountUser, siteSettings, subjectTemplate, bodyTemplate } = params;

  const rawSubject =
    (subjectTemplate !== undefined
      ? subjectTemplate
      : siteSettings.assetReminderSubject) || DEFAULT_ASSET_REMINDER_SUBJECT;
  const rawBody =
    (bodyTemplate !== undefined
      ? bodyTemplate
      : siteSettings.assetReminderTemplate) || DEFAULT_ASSET_REMINDER_TEMPLATE;

  const replacements: Record<string, string> = {
    '{name}': accountUser?.name || asset.checkedOutParentName || 'Parent / Guardian',
    '{studentName}': asset.checkedOutStudentName || 'Student',
    '{assetTag}': asset.assetTag || '',
    '{assetName}': asset.name || '',
    '{category}': asset.category || 'Asset',
    '{checkedOutDate}': asset.checkedOutAt ? formatDate(asset.checkedOutAt) : 'N/A',
    '{dueDate}': asset.dueDate ? formatDate(asset.dueDate) : 'No due date set',
    '{location}': asset.location?.trim() || 'the storage room',
    '{condition}': asset.condition || 'Good',
    '{treasurerName}': siteSettings.treasurerName || 'System Admin',
    '{organization}': siteSettings.title || 'LedgerSystem',
  };

  const applyTokens = (input: string) => {
    let out = input;
    for (const [token, value] of Object.entries(replacements)) {
      out = out.split(token).join(value);
    }
    return out;
  };

  return {
    subject: applyTokens(rawSubject),
    message: applyTokens(rawBody),
  };
}
