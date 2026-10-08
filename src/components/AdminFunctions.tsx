import React, { useState, useMemo, useEffect } from 'react';
import {
  Wrench,
  Send,
  MessageSquare,
  Database,
  Upload,
  Download,
  Archive,
  Trash2,
  Plus,
  X,
  GraduationCap,
  CheckSquare,
  Square,
  Users,
  AlertTriangle,
  ExternalLink,
  DollarSign,
  Search,
  CheckCircle2,
  FileText,
  AlertCircle,
  Mail,
  Phone,
} from 'lucide-react';
import { User, Student, Transaction, SiteSettings } from '../types/ledger';
import { formatCurrency, exportCSV } from '../utils/formatters';
import { MultiSearchableSelect } from './SearchableSelect';

export interface SeniorRecord {
  id: string;
  studentId: string;
  studentName: string;
  parentName: string;
  userId: string;
  user: User;
  email: string;
  phone?: string;
  graduationYear: string | number;
  schoolLevel: string;
  studentBalance: number;
  userBalance: number;
  isUnpaid: boolean;
  unpaidDebt: number;
}

interface AdminFunctionsProps {
  users: User[];
  transactions: Transaction[];
  siteSettings: SiteSettings;
  creditCategories: string[];
  debitCategories: string[];
  onSaveTemplate: (template: string) => void;
  onSendEmail: (payload: { to: string; toName?: string; subject: string; message: string }) => Promise<void>;
  onImportUsers: (users: any[]) => Promise<void>;
  onImportTransactions: (txs: any[]) => Promise<void>;
  onAddCategory: (name: string, type: 'credit' | 'debit') => Promise<void>;
  onDeleteCategory: (name: string) => Promise<void>;
  onCloseoutSeniorClass: (onlyPaid: boolean) => Promise<void>;
  onGraduateMiddleSchool: (studentIds: string[]) => Promise<void>;
  onNavigateToUser?: (userId: string) => void;
  onWriteOffSenior?: (payload: { userId: string; studentId?: string | null; amount: number; description: string }) => Promise<void>;
  onBatchWriteOffSeniors?: (items: Array<{ userId: string; studentId?: string | null; amount: number; description?: string }>) => Promise<void>;
}

export const AdminFunctions: React.FC<AdminFunctionsProps> = ({
  users,
  transactions,
  siteSettings,
  creditCategories,
  debitCategories,
  onSaveTemplate,
  onSendEmail,
  onImportUsers,
  onImportTransactions,
  onAddCategory,
  onDeleteCategory,
  onCloseoutSeniorClass,
  onGraduateMiddleSchool,
  onNavigateToUser,
  onWriteOffSenior,
  onBatchWriteOffSeniors,
}) => {
  const [activeTab, setActiveTab] = useState<'email' | 'data' | 'categories'>('email');

  // Email form state
  const [emailTarget, setEmailTarget] = useState<'negative' | 'gradYear' | 'custom' | 'all'>('negative');
  const [emailGradYear, setEmailGradYear] = useState('');
  const [selectedCustomUserIds, setSelectedCustomUserIds] = useState<string[]>([]);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Template state
  const [template, setTemplate] = useState(siteSettings.reminderTemplate);

  // Categories form
  const [newCreditCat, setNewCreditCat] = useState('');
  const [newDebitCat, setNewDebitCat] = useState('');

  // Closeout Year
  const currentYear = new Date().getFullYear().toString();
  const targetMsGradYear = (new Date().getFullYear() + 4).toString();

  const graduatingUsers = useMemo(() => {
    return users
      .filter(u => u.id !== 'system_master_account' && u.students?.some(s => String(s.graduationYear) === currentYear))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users, currentYear]);

  // Comprehensive Senior Records for Audit & Unpaid Collections
  const seniorRecords = useMemo<SeniorRecord[]>(() => {
    const list: SeniorRecord[] = [];
    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        const seniors = (u.students || []).filter(s => String(s.graduationYear).trim() === currentYear);
        seniors.forEach(s => {
          const sBal = s.balance !== undefined ? s.balance : u.balance;
          // An account has unpaid senior debt if either individual student balance is negative or family balance is negative
          const hasDebt = sBal < 0 || u.balance < 0;
          const debtAmount = sBal < 0 ? Math.abs(sBal) : (u.balance < 0 ? Math.abs(u.balance) : 0);

          list.push({
            id: s.id,
            studentId: s.id,
            studentName: s.name,
            parentName: u.name,
            userId: u.id,
            user: u,
            email: u.email,
            phone: u.phoneNumber,
            graduationYear: s.graduationYear,
            schoolLevel: s.schoolLevel || 'High School',
            studentBalance: sBal,
            userBalance: u.balance,
            isUnpaid: hasDebt && debtAmount > 0,
            unpaidDebt: debtAmount,
          });
        });
      });

    return list.sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [users, currentYear]);

  const unpaidSeniorRecords = useMemo(() => {
    return seniorRecords.filter(r => r.isUnpaid);
  }, [seniorRecords]);

  const settledSeniorRecords = useMemo(() => {
    return seniorRecords.filter(r => !r.isUnpaid);
  }, [seniorRecords]);

  const totalUnpaidSeniorDebt = useMemo(() => {
    return unpaidSeniorRecords.reduce((sum, r) => sum + r.unpaidDebt, 0);
  }, [unpaidSeniorRecords]);

  // Senior Closeout UI State
  const [seniorViewFilter, setSeniorViewFilter] = useState<'unpaid' | 'all'>('unpaid');
  const [seniorSearchQuery, setSeniorSearchQuery] = useState('');
  const [selectedSeniorWriteOffIds, setSelectedSeniorWriteOffIds] = useState<string[]>([]);
  const [writeOffModal, setWriteOffModal] = useState<{
    isOpen: boolean;
    record: SeniorRecord;
    amount: number;
    description: string;
  } | null>(null);
  const [batchWriteOffModalOpen, setBatchWriteOffModalOpen] = useState(false);
  const [batchWriteOffDesc, setBatchWriteOffDesc] = useState(
    `Senior Cohort Closeout - Batch Debt Write-Off (Class of ${currentYear})`
  );
  const [isProcessingWriteOff, setIsProcessingWriteOff] = useState(false);

  // If unpaid records are found on first load, prefer showing unpaid view
  useEffect(() => {
    if (unpaidSeniorRecords.length > 0) {
      setSeniorViewFilter('unpaid');
    }
  }, [unpaidSeniorRecords.length]);

  const displayedSeniorRecords = useMemo(() => {
    const base = seniorViewFilter === 'unpaid' ? unpaidSeniorRecords : seniorRecords;
    if (!seniorSearchQuery.trim()) return base;
    const q = seniorSearchQuery.toLowerCase();
    return base.filter(
      r =>
        r.studentName.toLowerCase().includes(q) ||
        r.parentName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.phone && r.phone.toLowerCase().includes(q))
    );
  }, [seniorViewFilter, unpaidSeniorRecords, seniorRecords, seniorSearchQuery]);

  const handleSelectAllSeniors = () => {
    setSelectedSeniorWriteOffIds(unpaidSeniorRecords.map(r => r.studentId));
  };

  const handleDeselectAllSeniors = () => {
    setSelectedSeniorWriteOffIds([]);
  };

  const handleToggleSeniorSelect = (id: string) => {
    setSelectedSeniorWriteOffIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleOpenWriteOffModal = (record: SeniorRecord) => {
    setWriteOffModal({
      isOpen: true,
      record,
      amount: record.unpaidDebt,
      description: `Senior Cohort Closeout - Debt Write-Off for ${record.studentName} (Class of ${currentYear})`,
    });
  };

  const handleConfirmWriteOff = async () => {
    if (!writeOffModal || !onWriteOffSenior) return;
    setIsProcessingWriteOff(true);
    setStatusNotice(null);
    try {
      await onWriteOffSenior({
        userId: writeOffModal.record.userId,
        studentId: writeOffModal.record.studentId,
        amount: Number(writeOffModal.amount),
        description: writeOffModal.description,
      });
      setStatusNotice({
        type: 'success',
        text: `Successfully wrote off $${Number(writeOffModal.amount).toFixed(2)} for ${writeOffModal.record.studentName}. Account settled.`,
      });
      setSelectedSeniorWriteOffIds(prev => prev.filter(id => id !== writeOffModal.record.studentId));
      setWriteOffModal(null);
    } catch (err: any) {
      setStatusNotice({
        type: 'error',
        text: err.message || 'Failed to write off balance.',
      });
    } finally {
      setIsProcessingWriteOff(false);
    }
  };

  const handleConfirmBatchWriteOff = async () => {
    if (selectedSeniorWriteOffIds.length === 0 || !onBatchWriteOffSeniors) return;
    setIsProcessingWriteOff(true);
    setStatusNotice(null);
    try {
      const itemsToBatch = unpaidSeniorRecords
        .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
        .map(r => ({
          userId: r.userId,
          studentId: r.studentId,
          amount: r.unpaidDebt,
          description: `${batchWriteOffDesc} - ${r.studentName}`,
        }));

      await onBatchWriteOffSeniors(itemsToBatch);
      setStatusNotice({
        type: 'success',
        text: `Successfully wrote off unpaid balances for ${itemsToBatch.length} senior accounts.`,
      });
      setSelectedSeniorWriteOffIds([]);
      setBatchWriteOffModalOpen(false);
    } catch (err: any) {
      setStatusNotice({
        type: 'error',
        text: err.message || 'Failed to batch write off balances.',
      });
    } finally {
      setIsProcessingWriteOff(false);
    }
  };

  // Graduate Middle School Students (Middle School with graduation year = currentYear + 4)
  const eligibleMsStudents = useMemo(() => {
    const list: Array<{
      studentId: string;
      studentName: string;
      parentName: string;
      userId: string;
      graduationYear: string | number;
      schoolLevel: string;
      balance: number;
    }> = [];

    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        (u.students || []).forEach(s => {
          const isMs = (s.schoolLevel || '').toLowerCase() === 'middle school';
          const isTargetGradYear = String(s.graduationYear).trim() === targetMsGradYear;
          if (isMs && isTargetGradYear) {
            list.push({
              studentId: s.id,
              studentName: s.name,
              parentName: u.name,
              userId: u.id,
              graduationYear: s.graduationYear,
              schoolLevel: s.schoolLevel,
              balance: s.balance ?? 0,
            });
          }
        });
      });

    return list.sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [users, targetMsGradYear]);

  // Selected MS students for batch move (default: all selected)
  const [selectedMsStudentIds, setSelectedMsStudentIds] = useState<string[]>([]);
  const [isGraduatingMs, setIsGraduatingMs] = useState(false);
  const [msSearchQuery, setMsSearchQuery] = useState('');

  // Whenever eligible list changes, default to selecting all
  useEffect(() => {
    setSelectedMsStudentIds(eligibleMsStudents.map(s => s.studentId));
  }, [eligibleMsStudents]);

  const filteredEligibleMsStudents = useMemo(() => {
    if (!msSearchQuery.trim()) return eligibleMsStudents;
    const q = msSearchQuery.toLowerCase();
    return eligibleMsStudents.filter(
      s =>
        s.studentName.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q)
    );
  }, [eligibleMsStudents, msSearchQuery]);

  const handleSelectAllMs = () => {
    setSelectedMsStudentIds(eligibleMsStudents.map(s => s.studentId));
  };

  const handleDeselectAllMs = () => {
    setSelectedMsStudentIds([]);
  };

  const handleToggleMsStudent = (id: string) => {
    setSelectedMsStudentIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleBatchGraduateMs = async () => {
    if (selectedMsStudentIds.length === 0) return;
    setIsGraduatingMs(true);
    setStatusNotice(null);
    try {
      await onGraduateMiddleSchool(selectedMsStudentIds);
      setStatusNotice({
        type: 'success',
        text: `Successfully graduated and moved ${selectedMsStudentIds.length} student(s) to High School.`,
      });
    } catch (err: any) {
      setStatusNotice({
        type: 'error',
        text: err.message || 'Failed to graduate Middle School students.',
      });
    } finally {
      setIsGraduatingMs(false);
    }
  };

  const handleSendEmailBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusNotice(null);
    if (!emailSubject.trim() || !emailBody.trim()) return;

    let targets: User[] = [];
    if (emailTarget === 'negative') {
      targets = users.filter(u => u.balance < 0 && u.id !== 'system_master_account');
    } else if (emailTarget === 'gradYear') {
      targets = users.filter(u => u.students?.some(s => String(s.graduationYear) === emailGradYear));
    } else if (emailTarget === 'custom') {
      targets = users.filter(u => selectedCustomUserIds.includes(u.id));
    } else {
      targets = users.filter(u => u.id !== 'system_master_account');
    }

    if (targets.length === 0) {
      setStatusNotice({ type: 'error', text: 'No recipients match the selected criteria.' });
      return;
    }

    setIsSending(true);
    try {
      for (const u of targets) {
        const personalized = emailBody
          .replace(/{name}/g, u.name)
          .replace(/{balance}/g, formatCurrency(u.balance))
          .replace(/{treasurerName}/g, siteSettings.treasurerName || 'Treasurer');

        await onSendEmail({
          to: u.email,
          toName: u.name,
          subject: emailSubject,
          message: personalized,
        });
      }
      setEmailSubject('');
      setEmailBody('');
      setSelectedCustomUserIds([]);
    } finally {
      setIsSending(false);
    }
  };

  const handleExportAllTxs = () => {
    const headers = ['Tx ID', 'Date', 'User Name', 'Applied Student', 'Type', 'Amount', 'Description'];
    const data = transactions.map(t => {
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId);
      return [
        t.id,
        t.date,
        u?.name || 'Unknown',
        st?.name || (t.userId === 'system_master_account' ? 'Master Account' : 'Specific Student'),
        t.type.toUpperCase(),
        formatCurrency(t.amount),
        t.description,
      ];
    });
    exportCSV('Complete_Transaction_History', headers, data);
  };

  const handleExportCloseout = (onlyNegative: boolean) => {
    const targets = onlyNegative ? unpaidSeniorRecords : seniorRecords;
    exportCSV(
      `Closeout_Class_${currentYear}_${onlyNegative ? 'Unpaid_Collections' : 'All_Seniors'}`,
      ['Student Name', 'Parent Name', 'Email', 'Phone', 'Graduation Year', 'Account Balance', 'Status'],
      targets.map(r => [
        r.studentName,
        r.parentName,
        r.email,
        r.phone || 'N/A',
        String(r.graduationYear),
        r.isUnpaid ? `-$${r.unpaidDebt.toFixed(2)}` : formatCurrency(r.studentBalance),
        r.isUnpaid ? 'Unpaid (Action Required)' : 'Settled',
      ])
    );
  };

  const handleCsvUsersUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async event => {
      try {
        const text = event.target?.result as string;
        const lines = text.split(/\r?\n/).filter(r => r.trim() !== '');
        if (lines.length < 2) return;
        const headers = lines[0].split(',').map(h => h.trim().toLowerCase());

        const usersMap: Record<string, any> = {};
        for (let i = 1; i < lines.length; i++) {
          const vals = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
          const row: any = {};
          headers.forEach((h, idx) => { row[h] = vals[idx] || ''; });
          const email = (row.email || '').toLowerCase();
          if (row.name && email) {
            if (!usersMap[email]) {
              usersMap[email] = {
                name: row.name,
                email,
                phoneNumber: row.phone || row.phonenumber || '',
                isAdmin: false,
                students: [],
              };
            }
            const stName = row.studentname || row.student || '';
            if (stName) {
              usersMap[email].students.push({
                name: stName,
                graduationYear: parseInt(row.graduationyear || row.gradyear) || null,
                section: row.section || '',
                schoolLevel: row.schoollevel || 'High School',
              });
            }
          }
        }
        await onImportUsers(Object.values(usersMap));
        setStatusNotice({ type: 'success', text: `Successfully parsed and imported accounts from CSV.` });
      } catch (err: any) {
        setStatusNotice({ type: 'error', text: 'Failed to parse CSV: ' + err.message });
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {statusNotice && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between animate-in fade-in ${
            statusNotice.type === 'error'
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            onClick={() => setStatusNotice(null)}
            className="p-1 hover:opacity-70 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Wrench className="w-6 h-6 text-slate-600" />
            <span>Administrative Tools & Operations</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Bulk messaging, data import/export, cohort closeouts, and category management
          </p>
        </div>

        <div className="bg-slate-200/60 p-1 rounded-xl flex gap-1">
          <button
            onClick={() => setActiveTab('email')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'email'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Communication
          </button>
          <button
            onClick={() => setActiveTab('data')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'data'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Data & Closeout
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'categories'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Categories
          </button>
        </div>
      </div>

      {/* Tab: Email */}
      {activeTab === 'email' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in">
          {/* Send Email Form */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Send className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-bold text-slate-800">Dispatch Email Notices</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Send targeted announcements or customized balance statements to specific cohorts.
              </p>

              <form onSubmit={handleSendEmailBatch} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Recipients
                  </label>
                  <select
                    value={emailTarget}
                    onChange={e => setEmailTarget(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white mb-2"
                  >
                    <option value="negative">Accounts with Negative Balances (Owed)</option>
                    <option value="gradYear">By Graduation Year Cohort</option>
                    <option value="custom">Select Specific Families</option>
                    <option value="all">All Enrolled Accounts</option>
                  </select>

                  {emailTarget === 'gradYear' && (
                    <input
                      type="number"
                      placeholder="Graduation Year (e.g. 2026)"
                      value={emailGradYear}
                      onChange={e => setEmailGradYear(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                    />
                  )}

                  {emailTarget === 'custom' && (
                    <MultiSearchableSelect
                      options={users
                        .filter(u => u.id !== 'system_master_account')
                        .map(u => ({
                          value: u.id,
                          label: u.name,
                          dropdownLabel: `${u.name} (${u.email})`,
                        }))}
                      values={selectedCustomUserIds}
                      onChange={setSelectedCustomUserIds}
                      placeholder="Search accounts..."
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={emailSubject}
                    onChange={e => setEmailSubject(e.target.value)}
                    placeholder="e.g. Important Ledger Balance Notice"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
                  <textarea
                    required
                    rows={6}
                    value={emailBody}
                    onChange={e => setEmailBody(e.target.value)}
                    placeholder="Enter message body... Supports {name}, {balance}, {treasurerName}"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none font-sans"
                  ></textarea>
                </div>

                <button
                  type="submit"
                  disabled={isSending}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSending ? 'Sending Notices...' : 'Send Notices'}</span>
                </button>
              </form>
            </div>
          </div>

          {/* Template Configuration */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <MessageSquare className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-800">Default Reminder Template</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                The standard message populated when clicking "Email Balance" or reminding individual accounts.
              </p>

              <div className="space-y-3">
                <textarea
                  rows={8}
                  value={template}
                  onChange={e => setTemplate(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-200 text-xs outline-none font-mono bg-slate-50/70"
                ></textarea>

                <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-100 text-xs text-indigo-900 leading-relaxed">
                  <span className="font-bold">Available Dynamic Variables:</span>
                  <ul className="list-disc list-inside mt-1 space-y-0.5 text-[11px] text-indigo-700">
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{name}"}</code>: Parent / Account Name</li>
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{balance}"}</code>: Current formatted balance (e.g. -$45.00)</li>
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{treasurerName}"}</code>: System Treasurer Name</li>
                  </ul>
                </div>
              </div>
            </div>

            <button
              onClick={() => onSaveTemplate(template)}
              className="w-full mt-4 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-sm"
            >
              Save Template Changes
            </button>
          </div>
        </div>
      )}

      {/* Tab: Data & Closeout */}
      {activeTab === 'data' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-in fade-in">
          {/* Export Full DB */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Database className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-800">Export All Data</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Download complete, unfiltered transaction records for external Excel audits.
              </p>
            </div>
            <button
              onClick={handleExportAllTxs}
              className="w-full py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export Complete Transaction CSV</span>
            </button>
          </div>

          {/* Import Users CSV */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between lg:col-span-2">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Upload className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-bold text-slate-800">Import Accounts CSV</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Bulk register families and students. Requires columns: <code>name</code>, <code>email</code>, <code>studentName</code>, <code>graduationYear</code>.
              </p>
            </div>
            <label className="w-full py-2.5 px-4 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Upload Accounts CSV</span>
              <input type="file" accept=".csv" onChange={handleCsvUsersUpload} className="hidden" />
            </label>
          </div>

          {/* Senior Cohort Closeout (Full Width) */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between lg:col-span-3">
            <div>
              {/* Header and Badges */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-100">
                    <Archive className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                      <span>Senior Cohort Closeout (Class of {currentYear})</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Audit graduating seniors, pursue collections on unpaid accounts, write off uncollectible debt, and archive settled accounts.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg">
                    Total: {seniorRecords.length} Senior{seniorRecords.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-100 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Settled: {settledSeniorRecords.length}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-lg border flex items-center gap-1 ${
                      unpaidSeniorRecords.length > 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    Unpaid: {unpaidSeniorRecords.length} account{unpaidSeniorRecords.length === 1 ? '' : 's'} (
                    {formatCurrency(totalUnpaidSeniorDebt)} owed)
                  </span>
                </div>
              </div>

              {/* View Switcher, Search, and Batch Selection Toolbar */}
              <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 p-3 rounded-xl border border-slate-200/80">
                {/* View Switcher Tabs */}
                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setSeniorViewFilter('unpaid')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                      seniorViewFilter === 'unpaid'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span>Unpaid Accounts</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                        seniorViewFilter === 'unpaid' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {unpaidSeniorRecords.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeniorViewFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                      seniorViewFilter === 'all'
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span>All Seniors</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                        seniorViewFilter === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {seniorRecords.length}
                    </span>
                  </button>
                </div>

                {/* Batch Selection (when in unpaid tab with unpaid records) */}
                {seniorViewFilter === 'unpaid' && unpaidSeniorRecords.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllSeniors}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-blue-600" /> Select All ({unpaidSeniorRecords.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllSeniors}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 text-slate-400" /> Deselect
                    </button>
                    {selectedSeniorWriteOffIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBatchWriteOffModalOpen(true)}
                        className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        Write-Off Selected ({selectedSeniorWriteOffIds.length})
                      </button>
                    )}
                  </div>
                )}

                {/* Search Bar */}
                <div className="w-full sm:w-64">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Filter student or parent..."
                      value={seniorSearchQuery}
                      onChange={e => setSeniorSearchQuery(e.target.value)}
                      className="w-full text-xs pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>
                </div>
              </div>

              {/* Explanatory Collections Callout in Unpaid Mode */}
              {seniorViewFilter === 'unpaid' && unpaidSeniorRecords.length > 0 && (
                <div className="mb-3 p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Collections & Closeout Workflow:</span> Click any{' '}
                    <span className="font-bold text-blue-700 underline">Student Name</span> or the{' '}
                    <span className="font-semibold text-blue-700">Dashboard</span> button to open their account dashboard to pursue collections (dispatch email statements, view phone/contact details, or record collected payments). If a debt cannot be collected, click{' '}
                    <span className="font-bold text-amber-800">Write-Off</span> to forgive the balance and settle the account before year-end archival.
                  </div>
                </div>
              )}

              {/* Records List / Table */}
              {displayedSeniorRecords.length === 0 ? (
                seniorViewFilter === 'unpaid' ? (
                  <div className="p-8 text-center bg-emerald-50/50 border border-emerald-100 rounded-xl my-3">
                    <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
                    <p className="text-sm font-bold text-emerald-800">All Senior Accounts Are Settled!</p>
                    <p className="text-xs text-emerald-600 max-w-md mx-auto mt-1">
                      There are currently zero unpaid graduating accounts in the Class of {currentYear}. All accounts hold a $0.00 or credit balance and are ready for closeout archiving.
                    </p>
                  </div>
                ) : (
                  <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl my-3">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">No Seniors Found</p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                      {seniorSearchQuery
                        ? 'No graduating seniors matched your search filter.'
                        : `No student accounts are currently registered with graduation year ${currentYear}.`}
                    </p>
                  </div>
                )
              ) : (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl bg-white shadow-inner divide-y divide-slate-100 mb-4">
                  <div className="bg-slate-50/90 px-4 py-2 sticky top-0 z-10 flex items-center justify-between text-2xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <div className="flex items-center gap-3">
                      {seniorViewFilter === 'unpaid' && <span className="w-5 text-center">✓</span>}
                      <span>Student (Click for Collections)</span>
                    </div>
                    <div className="flex items-center gap-6">
                      <span className="hidden sm:inline">Parent / Account</span>
                      <span>Balance</span>
                      <span className="text-right w-44">Actions</span>
                    </div>
                  </div>

                  {displayedSeniorRecords.map(record => {
                    const isChecked = selectedSeniorWriteOffIds.includes(record.studentId);
                    return (
                      <div
                        key={record.id}
                        className={`flex items-center justify-between px-4 py-2.5 text-xs transition-colors ${
                          record.isUnpaid ? 'hover:bg-rose-50/30' : 'hover:bg-slate-50'
                        } ${isChecked ? 'bg-amber-50/40' : ''}`}
                      >
                        {/* Left: Checkbox (if unpaid) & Student Link */}
                        <div className="flex items-center gap-3 min-w-0 pr-3">
                          {seniorViewFilter === 'unpaid' && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleSeniorSelect(record.studentId)}
                              className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer shrink-0"
                            />
                          )}

                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onNavigateToUser?.(record.userId)}
                              className="group flex items-center gap-1.5 text-left cursor-pointer"
                              title={`Go to ${record.studentName}'s dashboard to pursue collections`}
                            >
                              <span className="font-bold text-slate-800 group-hover:text-blue-600 group-hover:underline truncate">
                                {record.studentName}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 shrink-0" />
                            </button>
                            <div className="flex items-center gap-2 mt-0.5 text-2xs text-slate-400">
                              <span className="sm:hidden font-medium text-slate-600">
                                {record.parentName}
                              </span>
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-2xs font-medium bg-slate-100 text-slate-600">
                                Class of {record.graduationYear}
                              </span>
                              {record.phone && (
                                <span className="hidden md:inline font-mono text-slate-500">
                                  {record.phone}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Middle & Right: Parent, Balance, Action Buttons */}
                        <div className="flex items-center gap-4 shrink-0 text-right">
                          <div className="hidden sm:block text-left">
                            <span className="font-medium text-slate-700 block truncate max-w-44">
                              {record.parentName}
                            </span>
                            <span className="text-2xs text-slate-400 block truncate max-w-44">
                              {record.email}
                            </span>
                          </div>

                          <div className="text-right min-w-24">
                            <span
                              className={`font-bold block ${
                                record.isUnpaid ? 'text-rose-600 text-sm' : 'text-emerald-600'
                              }`}
                            >
                              {record.isUnpaid
                                ? `-${formatCurrency(record.unpaidDebt)}`
                                : formatCurrency(record.studentBalance)}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-2xs font-semibold ${
                                record.isUnpaid
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {record.isUnpaid ? 'Unpaid Debt' : 'Settled'}
                            </span>
                          </div>

                          {/* Quick Actions */}
                          <div className="flex items-center gap-1.5 w-44 justify-end">
                            {/* Student Dashboard (Pursue Collections) */}
                            <button
                              type="button"
                              onClick={() => onNavigateToUser?.(record.userId)}
                              className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                              title="Go to Student Dashboard to pursue collections"
                            >
                              <Users className="w-3 h-3" />
                              <span>Dashboard</span>
                            </button>

                            {/* Write-Off Option */}
                            {record.isUnpaid ? (
                              <button
                                type="button"
                                onClick={() => handleOpenWriteOffModal(record)}
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                                title="Write-off balance to settle account"
                              >
                                <DollarSign className="w-3 h-3" />
                                <span>Write-Off</span>
                              </button>
                            ) : (
                              <span className="text-2xs text-emerald-600 font-semibold px-2 py-1 bg-emerald-50 rounded-lg border border-emerald-100">
                                Settled
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Actions Toolbar */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportCloseout(false)}
                  className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV All Seniors
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCloseout(true)}
                  className="py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border border-amber-200 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV Unpaid Collections ({unpaidSeniorRecords.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {seniorViewFilter === 'unpaid' && selectedSeniorWriteOffIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBatchWriteOffModalOpen(true)}
                    className="py-2 px-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors shadow-2xs cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Batch Write-Off ({selectedSeniorWriteOffIds.length})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onCloseoutSeniorClass(true)}
                  className="py-2 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border border-rose-200 transition-colors cursor-pointer"
                  title="Archive senior accounts that have $0.00 or positive balances"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Archive Settled Accounts ({settledSeniorRecords.length})
                </button>
              </div>
            </div>
          </div>

          {/* Graduate Middle School to High School */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between lg:col-span-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-purple-50 text-purple-700 border border-purple-100">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-800">Graduate Middle School</h3>
                    <p className="text-xs text-slate-500">
                      Promote Middle School 8th graders in Class of {targetMsGradYear} (this year + 4) to High School in batch.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold px-2.5 py-1 bg-purple-50 text-purple-700 rounded-lg border border-purple-100">
                    Target Grad Year: Class of {targetMsGradYear}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-600 rounded-lg">
                    {eligibleMsStudents.length} eligible
                  </span>
                </div>
              </div>

              {eligibleMsStudents.length > 0 && (
                <div className="mt-3 mb-3 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 p-3 rounded-xl border border-slate-200/70">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllMs}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-blue-600" /> Select All ({eligibleMsStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllMs}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1"
                    >
                      <Square className="w-3.5 h-3.5 text-slate-400" /> Deselect All
                    </button>
                    <span className="text-xs font-medium text-slate-500 ml-1">
                      {selectedMsStudentIds.length} of {eligibleMsStudents.length} selected
                    </span>
                  </div>

                  <div className="w-full sm:w-64">
                    <input
                      type="text"
                      placeholder="Filter by student or parent..."
                      value={msSearchQuery}
                      onChange={e => setMsSearchQuery(e.target.value)}
                      className="w-full text-xs px-3 py-1.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500"
                    />
                  </div>
                </div>
              )}

              {eligibleMsStudents.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl my-3">
                  <GraduationCap className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700">No Eligible Middle School Students Found</p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                    There are currently no students set to "Middle School" with graduation year {targetMsGradYear} (this year + 4). 
                    When rising 8th graders are registered with graduation year {targetMsGradYear}, they will appear here.
                  </p>
                </div>
              ) : filteredEligibleMsStudents.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl my-3 text-xs text-slate-500">
                  No students match your filter query.
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl bg-white shadow-inner divide-y divide-slate-100 mb-4">
                  <div className="bg-slate-50/80 px-4 py-2 sticky top-0 z-10 flex items-center justify-between text-2xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <div className="flex items-center gap-3">
                      <span className="w-5 text-center">✓</span>
                      <span>Student Name</span>
                    </div>
                    <div className="flex items-center gap-6">
                      <span className="hidden sm:inline">Parent / Account</span>
                      <span>Current Level</span>
                      <span>Class</span>
                    </div>
                  </div>
                  {filteredEligibleMsStudents.map(student => {
                    const isChecked = selectedMsStudentIds.includes(student.studentId);
                    return (
                      <label
                        key={student.studentId}
                        className={`flex items-center justify-between px-4 py-2.5 text-xs cursor-pointer transition-colors ${
                          isChecked ? 'bg-purple-50/40 hover:bg-purple-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => handleToggleMsStudent(student.studentId)}
                            className="w-4 h-4 text-purple-600 rounded border-slate-300 focus:ring-purple-500 cursor-pointer"
                          />
                          <div>
                            <span className="font-semibold text-slate-800 block truncate">
                              {student.studentName}
                            </span>
                            <span className="text-2xs text-slate-400 sm:hidden">
                              Parent: {student.parentName}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0 text-right">
                          <span className="hidden sm:inline text-slate-600 font-medium">
                            {student.parentName}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-2xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            {student.schoolLevel}
                          </span>
                          <span className="text-slate-500 font-mono text-2xs">
                            {student.graduationYear}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Moving selected students changes their school level from <span className="font-semibold text-amber-700">Middle School</span> to <span className="font-semibold text-blue-700">High School</span>. All student balances and transaction histories are fully preserved.
              </div>
              <button
                type="button"
                disabled={selectedMsStudentIds.length === 0 || isGraduatingMs}
                onClick={handleBatchGraduateMs}
                className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                <GraduationCap className="w-4 h-4" />
                <span>
                  {isGraduatingMs
                    ? 'Graduating to High School...'
                    : `Graduate & Move to High School (${selectedMsStudentIds.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Categories */}
      {activeTab === 'categories' && (
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 animate-in fade-in">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-800">Master Ledger Category Management</h3>
            <p className="text-xs text-slate-500">
              Customize allowable credit and debit categories. Deleted categories cleanly reassign associated entries to "Uncategorized".
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Credit Categories */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100 inline-block">
                Credit Categories (Revenue & Inflows)
              </h4>
              <ul className="space-y-1.5 max-h-56 overflow-y-auto border border-slate-100 rounded-xl p-2.5 bg-slate-50/50">
                {creditCategories.map(c => (
                  <li
                    key={c}
                    className="flex justify-between items-center bg-white px-3.5 py-2 rounded-lg border border-slate-200 text-xs shadow-sm"
                  >
                    <span className="font-medium text-slate-800">{c}</span>
                    {c !== 'Fees' && (
                      <button
                        onClick={() => onDeleteCategory(c)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="Delete category"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (newCreditCat.trim()) {
                    onAddCategory(newCreditCat.trim(), 'credit');
                    setNewCreditCat('');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  placeholder="New Credit Category"
                  value={newCreditCat}
                  onChange={e => setNewCreditCat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700"
                >
                  <Plus className="w-4 h-4 inline" /> Add
                </button>
              </form>
            </div>

            {/* Debit Categories */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-100 inline-block">
                Debit Categories (Expenses & Outflows)
              </h4>
              <ul className="space-y-1.5 max-h-56 overflow-y-auto border border-slate-100 rounded-xl p-2.5 bg-slate-50/50">
                {debitCategories.map(c => (
                  <li
                    key={c}
                    className="flex justify-between items-center bg-white px-3.5 py-2 rounded-lg border border-slate-200 text-xs shadow-sm"
                  >
                    <span className="font-medium text-slate-800">{c}</span>
                    <button
                      onClick={() => onDeleteCategory(c)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title="Delete category"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (newDebitCat.trim()) {
                    onAddCategory(newDebitCat.trim(), 'debit');
                    setNewDebitCat('');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  placeholder="New Debit Category"
                  value={newDebitCat}
                  onChange={e => setNewDebitCat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-semibold hover:bg-rose-700"
                >
                  <Plus className="w-4 h-4 inline" /> Add
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Individual Write-Off Modal */}
      {writeOffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Write-Off Senior Account</h3>
                  <p className="text-2xs text-slate-400">Class of {currentYear} Closeout Adjustment</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWriteOffModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Account Details */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Student:</span>
                <span className="font-bold text-slate-800">{writeOffModal.record.studentName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Parent / Account:</span>
                <span className="font-medium text-slate-700">{writeOffModal.record.parentName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Contact:</span>
                <span className="font-mono text-slate-600 text-2xs">{writeOffModal.record.email}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200/60 pt-2">
                <span className="text-slate-700 font-bold">Outstanding Debt:</span>
                <span className="font-bold text-rose-600 text-sm">
                  -${formatCurrency(writeOffModal.record.unpaidDebt)}
                </span>
              </div>
            </div>

            {/* Write-off Form */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Write-Off Amount ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={writeOffModal.amount}
                  onChange={e =>
                    setWriteOffModal(prev => (prev ? { ...prev, amount: parseFloat(e.target.value) || 0 } : null))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <p className="text-2xs text-slate-400 mt-1">
                  Posting this credit will bring the balance to $0.00 and mark the account as settled.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ledger Description & Note
                </label>
                <input
                  type="text"
                  value={writeOffModal.description}
                  onChange={e =>
                    setWriteOffModal(prev => (prev ? { ...prev, description: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 text-2xs text-amber-900 leading-relaxed">
                <span className="font-semibold">Accounting Note:</span> Write-off transactions are classified under Category: <span className="font-bold">Write-Off</span>. They do not mirror as cash received in the Master Account and will be recorded in the system audit log.
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setWriteOffModal(null)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingWriteOff || writeOffModal.amount <= 0}
                onClick={handleConfirmWriteOff}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <DollarSign className="w-4 h-4" />
                <span>
                  {isProcessingWriteOff
                    ? 'Posting Write-Off...'
                    : `Confirm Write-Off ($${Number(writeOffModal.amount).toFixed(2)})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Write-Off Modal */}
      {batchWriteOffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    Batch Write-Off ({selectedSeniorWriteOffIds.length} Accounts)
                  </h3>
                  <p className="text-2xs text-slate-400">Class of {currentYear} Bulk Debt Forgiveness</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchWriteOffModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50 text-xs p-2">
              {unpaidSeniorRecords
                .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
                .map(r => (
                  <div key={r.id} className="flex justify-between py-1.5 px-2">
                    <div>
                      <span className="font-semibold text-slate-800">{r.studentName}</span>
                      <span className="text-slate-400 text-2xs block">{r.parentName}</span>
                    </div>
                    <span className="font-bold text-rose-600">-${formatCurrency(r.unpaidDebt)}</span>
                  </div>
                ))}
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-700">Total Debt to Write Off:</span>
              <span className="text-base font-extrabold text-rose-600">
                -${formatCurrency(
                  unpaidSeniorRecords
                    .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
                    .reduce((sum, r) => sum + r.unpaidDebt, 0)
                )}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Batch Description Note
              </label>
              <input
                type="text"
                value={batchWriteOffDesc}
                onChange={e => setBatchWriteOffDesc(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setBatchWriteOffModalOpen(false)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingWriteOff || selectedSeniorWriteOffIds.length === 0}
                onClick={handleConfirmBatchWriteOff}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <DollarSign className="w-4 h-4" />
                <span>
                  {isProcessingWriteOff
                    ? 'Processing Batch Write-Off...'
                    : `Confirm Batch Write-Off (${selectedSeniorWriteOffIds.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
