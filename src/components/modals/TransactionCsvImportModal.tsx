import React, { useState, useMemo, useEffect } from 'react';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  X,
  ArrowRight,
  ArrowLeft,
  Download,
  Trash2,
  RefreshCw,
  Search,
  Check,
  HelpCircle,
  User as UserIcon,
  Filter,
  Eye,
  Code2,
  Table as TableIcon,
  Columns,
  Layers,
  ChevronDown,
  Sparkles,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { User, Student, Transaction, SiteSettings } from '../../types/ledger';
import { formatCurrency, formatDate, exportCSV, parseCSV } from '../../utils/formatters';

interface TransactionCsvImportModalProps {
  isOpen: boolean;
  users: User[];
  creditCategories: string[];
  debitCategories: string[];
  siteSettings?: SiteSettings;
  activeUser?: User | null;
  initialFile?: File | null;
  onClose: () => void;
  onImportTransactions: (
    transactions: Array<{
      userId: string;
      studentId?: string | null;
      type: 'credit' | 'debit';
      amount: number;
      date?: string;
      description: string;
      category?: string;
      entity?: string;
    }>
  ) => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface ColumnMapping {
  date: string;
  amount: string;
  type: string;
  account: string;
  student: string;
  description: string;
  category: string;
  entity: string;
  defaultType: 'credit' | 'debit' | 'auto';
  defaultCategory: string;
  defaultDescription: string;
}

export interface MissingFieldFlags {
  missingStudent: boolean;
  missingAmount: boolean;
  missingDate: boolean;
  missingAccount: boolean;
}

export interface MappedRowItem {
  id: string;
  originalIndex: number;
  raw: Record<string, string>;
  date: string;
  userId: string;
  studentId: string | null;
  type: 'credit' | 'debit';
  amount: number;
  description: string;
  category: string;
  entity: string;
  isValid: boolean;
  errors: string[];
  missingFields: MissingFieldFlags;
  // Raw source CSV values for mapping verification
  rawDate: string;
  rawAccount: string;
  rawStudent: string;
  rawType: string;
  rawAmount: string;
  rawCategory: string;
  rawDescription: string;
  rawEntity: string;
  accountMatchReason: string;
  studentMatchReason: string;
}

export const TransactionCsvImportModal: React.FC<TransactionCsvImportModalProps> = ({
  isOpen,
  users,
  creditCategories,
  debitCategories,
  siteSettings,
  activeUser,
  initialFile,
  onClose,
  onImportTransactions,
  showToast,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState('');
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState(0);

  // View modes in Step 3 Preview:
  // 'table': Transaction Structure Preview Table (with mapping verification sub-tags & inline edits)
  // 'compare': Side-by-Side Parsed CSV Data vs Generated Transaction Structure
  // 'raw': Raw Parsed CSV Grid
  const [previewViewMode, setPreviewViewMode] = useState<'table' | 'compare' | 'raw'>('table');
  const [previewFilter, setPreviewFilter] = useState<'all' | 'valid' | 'invalid' | 'missingStudent' | 'missingAmount' | 'missingDate'>('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [inspectedRowId, setInspectedRowId] = useState<string | null>(null);

  // Filter out system_master_account for normal student ledger matching
  const normalUsers = useMemo(() => users.filter(u => u.id !== 'system_master_account'), [users]);

  // Column mappings
  const [mapping, setMapping] = useState<ColumnMapping>({
    date: '',
    amount: '',
    type: '',
    account: '',
    student: '',
    description: '',
    category: '',
    entity: '',
    defaultType: 'auto',
    defaultCategory: creditCategories[0] || 'General',
    defaultDescription: 'Imported Transaction',
  });

  // Editable preview rows
  const [mappedRows, setMappedRows] = useState<MappedRowItem[]>([]);

  // Auto-detect column mappings when headers change
  const autoDetectMappings = (headers: string[]): ColumnMapping => {
    const findHeader = (patterns: RegExp[]): string => {
      for (const pattern of patterns) {
        const found = headers.find(h => pattern.test(h.toLowerCase().trim()));
        if (found) return found;
      }
      return '';
    };

    return {
      date: findHeader([/^date$/i, /trans.*date/i, /date.*time/i, /timestamp/i, /^time$/i]),
      amount: findHeader([/^amount$/i, /^total$/i, /^value$/i, /price/i, /sum/i, /fee/i, /trans.*amount/i]),
      type: findHeader([/^type$/i, /trans.*type/i, /credit.*debit/i, /action/i, /kind/i]),
      account: findHeader([/^account$/i, /^user.*id$/i, /^account.*id$/i, /^parent$/i, /^user$/i, /^email$/i, /^family$/i, /guardian/i, /account.*name/i, /parent.*name/i, /account.*email/i]),
      student: findHeader([/^student$/i, /^student.*id$/i, /student.*name/i, /^child$/i, /^pupil/i, /^member/i]),
      description: findHeader([/^description$/i, /^desc$/i, /^memo$/i, /^notes$/i, /^details$/i, /^reason$/i]),
      category: findHeader([/^category$/i, /^cat$/i, /^fund$/i, /^classification$/i]),
      entity: findHeader([/^entity$/i, /^vendor$/i, /from.*to/i, /^payee$/i, /^source$/i, /^recipient$/i]),
      defaultType: 'auto',
      defaultCategory: creditCategories[0] || 'General',
      defaultDescription: 'Imported Transaction',
    };
  };

  // Convert raw row to MappedRowItem with detailed mapping resolution trace and client-side validation
  const resolveRow = (
    rowArray: string[],
    index: number,
    currentMapping: ColumnMapping
  ): MappedRowItem => {
    const raw: Record<string, string> = {};
    rawHeaders.forEach((h, i) => {
      raw[h] = rowArray[i] !== undefined ? rowArray[i] : '';
    });

    const errors: string[] = [];

    // 1. Resolve Date
    const rawDate = currentMapping.date ? raw[currentMapping.date] || '' : '';
    let parsedDate = '';
    let missingDate = false;

    if (!rawDate.trim()) {
      missingDate = true;
      errors.push('Missing required transaction date');
      parsedDate = '';
    } else {
      const d = new Date(rawDate);
      if (isNaN(d.getTime())) {
        missingDate = true;
        errors.push(`Invalid transaction date format ("${rawDate}")`);
        parsedDate = '';
      } else {
        parsedDate = d.toISOString();
      }
    }

    // 2. Resolve Amount & Type
    const rawAmountStr = currentMapping.amount ? raw[currentMapping.amount] || '' : '';
    let isNegative = false;
    let missingAmount = false;
    let cleanAmountStr = rawAmountStr.replace(/[$ ]/g, '').replace(/,/g, '');
    if (cleanAmountStr.startsWith('(') && cleanAmountStr.endsWith(')')) {
      isNegative = true;
      cleanAmountStr = cleanAmountStr.slice(1, -1);
    } else if (cleanAmountStr.startsWith('-')) {
      isNegative = true;
      cleanAmountStr = cleanAmountStr.slice(1);
    }

    const parsedAmount = Math.abs(parseFloat(cleanAmountStr));
    if (!rawAmountStr.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
      missingAmount = true;
      errors.push('Missing or invalid transaction amount (> $0.00 required)');
    }

    // Determine Type
    let parsedType: 'credit' | 'debit' = 'credit';
    const rawTypeVal = (currentMapping.type ? raw[currentMapping.type] || '' : '').toLowerCase().trim();
    if (rawTypeVal.includes('deb') || rawTypeVal.includes('charge') || rawTypeVal.includes('fee') || rawTypeVal === 'out') {
      parsedType = 'debit';
    } else if (rawTypeVal.includes('cred') || rawTypeVal.includes('pay') || rawTypeVal.includes('deposit') || rawTypeVal === 'in') {
      parsedType = 'credit';
    } else if (currentMapping.defaultType === 'debit') {
      parsedType = 'debit';
    } else if (currentMapping.defaultType === 'credit') {
      parsedType = 'credit';
    } else if (isNegative) {
      parsedType = 'debit';
    }

    // 3. Resolve Account (User)
    const rawAccount = (currentMapping.account ? raw[currentMapping.account] || '' : '').trim();
    let matchedUser: User | undefined = undefined;
    let accountMatchReason = '';

    if (rawAccount) {
      const lowerAccount = rawAccount.toLowerCase();
      // Try ID match
      matchedUser = users.find(u => u.id === rawAccount);
      if (matchedUser) {
        accountMatchReason = `ID match (${matchedUser.id})`;
      }

      // Try exact email match
      if (!matchedUser) {
        matchedUser = users.find(u => u.email && u.email.toLowerCase() === lowerAccount);
        if (matchedUser) accountMatchReason = `Email match (${matchedUser.email})`;
      }

      // Try exact name match
      if (!matchedUser) {
        matchedUser = users.find(u => u.name.toLowerCase() === lowerAccount);
        if (matchedUser) accountMatchReason = `Name match (${matchedUser.name})`;
      }

      // Try reversed "Last, First" name match
      if (!matchedUser && rawAccount.includes(',')) {
        const parts = rawAccount.split(',').map(p => p.trim());
        if (parts.length === 2) {
          const rev = `${parts[1]} ${parts[0]}`.toLowerCase();
          matchedUser = users.find(u => u.name.toLowerCase() === rev);
          if (matchedUser) accountMatchReason = `Inverted name match (${matchedUser.name})`;
        }
      }

      // Try substring match on name
      if (!matchedUser) {
        matchedUser = normalUsers.find(u => u.name.toLowerCase().includes(lowerAccount));
        if (matchedUser) accountMatchReason = `Partial name match (${matchedUser.name})`;
      }
    }

    // 4. Resolve Student
    const rawStudent = (currentMapping.student ? raw[currentMapping.student] || '' : '').trim();
    let matchedStudentId: string | null = null;
    let studentMatchReason = '';

    // If account was not matched directly from rawAccount, try matching via student
    if (!matchedUser && rawStudent) {
      const lowerStudent = rawStudent.toLowerCase();
      for (const u of normalUsers) {
        const s = u.students?.find(st => {
          const sName = st.name.toLowerCase().trim();
          if (sName === lowerStudent) return true;
          if (rawStudent.includes(',')) {
            const parts = rawStudent.split(',').map(p => p.trim());
            if (parts.length === 2 && sName === `${parts[1]} ${parts[0]}`.toLowerCase()) return true;
          }
          return sName.includes(lowerStudent) || lowerStudent.includes(sName);
        });
        if (s) {
          matchedUser = u;
          matchedStudentId = s.id;
          accountMatchReason = `Resolved via student '${s.name}'`;
          studentMatchReason = `Exact student match (${s.name})`;
          break;
        }
      }
    }

    // If account is found, match student within user
    if (matchedUser && matchedUser.students && matchedUser.students.length > 0) {
      if (rawStudent && !matchedStudentId) {
        const lowerStudent = rawStudent.toLowerCase();
        // Exact student ID
        const byId = matchedUser.students.find(s => s.id === rawStudent);
        if (byId) {
          matchedStudentId = byId.id;
          studentMatchReason = `Student ID match (${byId.id})`;
        }
        // Exact name
        if (!matchedStudentId) {
          const byName = matchedUser.students.find(s => s.name.toLowerCase().trim() === lowerStudent);
          if (byName) {
            matchedStudentId = byName.id;
            studentMatchReason = `Student Name match (${byName.name})`;
          }
        }
        // Inverted "Last, First"
        if (!matchedStudentId && rawStudent.includes(',')) {
          const parts = rawStudent.split(',').map(p => p.trim());
          if (parts.length === 2) {
            const rev = `${parts[1]} ${parts[0]}`.toLowerCase();
            const byRev = matchedUser.students.find(s => s.name.toLowerCase().trim() === rev);
            if (byRev) {
              matchedStudentId = byRev.id;
              studentMatchReason = `Inverted student name (${byRev.name})`;
            }
          }
        }
        // Partial name
        if (!matchedStudentId) {
          const byPart = matchedUser.students.find(s =>
            s.name.toLowerCase().includes(lowerStudent) || lowerStudent.includes(s.name.toLowerCase())
          );
          if (byPart) {
            matchedStudentId = byPart.id;
            studentMatchReason = `Partial student name (${byPart.name})`;
          }
        }
      }

      // If student not explicitly matched, do not silently default so client-side validation flags missing student
      if (!matchedStudentId) {
        studentMatchReason = rawStudent ? `Unmatched student: "${rawStudent}"` : 'No student specified in CSV';
      }
    } else if (matchedUser && (!matchedUser.students || matchedUser.students.length === 0)) {
      studentMatchReason = 'General account record (no students on account)';
    }

    // Missing Field Flags & Required Validations
    const missingAccount = !matchedUser;
    if (missingAccount) {
      errors.push(`Missing or unresolvable account (${rawAccount || 'empty'})`);
    }

    const isMasterAccount = matchedUser?.id === 'system_master_account';
    const missingStudent = !isMasterAccount && !matchedStudentId;
    if (missingStudent) {
      errors.push(rawStudent ? `Unmatched student name ("${rawStudent}") — please assign student` : 'Missing required student name');
    }

    // Description & Category & Entity
    const rawDesc = currentMapping.description ? raw[currentMapping.description] || '' : '';
    const desc = rawDesc || currentMapping.defaultDescription || 'Imported Transaction';

    const rawCat = currentMapping.category ? raw[currentMapping.category] || '' : '';
    const cat = rawCat || currentMapping.defaultCategory || (parsedType === 'credit' ? 'Payment' : 'General');

    const rawEntity = currentMapping.entity ? raw[currentMapping.entity] || '' : '';

    return {
      id: `row_${index}_${Math.random().toString(36).substring(2, 7)}`,
      originalIndex: index,
      raw,
      date: parsedDate,
      userId: matchedUser?.id || '',
      studentId: matchedStudentId,
      type: parsedType,
      amount: isNaN(parsedAmount) ? 0 : parsedAmount,
      description: desc,
      category: cat,
      entity: rawEntity,
      isValid: errors.length === 0,
      errors,
      missingFields: {
        missingStudent,
        missingAmount,
        missingDate,
        missingAccount,
      },
      rawDate,
      rawAccount,
      rawStudent,
      rawType: rawTypeVal,
      rawAmount: rawAmountStr,
      rawCategory: rawCat,
      rawDescription: rawDesc,
      rawEntity,
      accountMatchReason: accountMatchReason || 'Not matched',
      studentMatchReason: studentMatchReason || 'None',
    };
  };

  // Handle uploaded file
  const processUploadedFile = (file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast?.('Please upload a valid .csv file', 'error');
      return;
    }

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const content = e.target?.result as string;
        const { headers, rows } = parseCSV(content);

        if (headers.length === 0 || rows.length === 0) {
          showToast?.('The uploaded CSV file is empty or missing headers.', 'error');
          return;
        }

        setRawHeaders(headers);
        setRawRows(rows);
        const detected = autoDetectMappings(headers);
        setMapping(detected);
        setStep(2);
      } catch (err: any) {
        showToast?.(`Failed to parse CSV: ${err.message}`, 'error');
      }
    };
    reader.readAsText(file);
  };

  // Watch for initialFile if passed in props
  useEffect(() => {
    if (isOpen && initialFile) {
      processUploadedFile(initialFile);
    }
  }, [isOpen, initialFile]);

  // Reset state when closed
  useEffect(() => {
    if (!isOpen) {
      setStep(1);
      setFileName('');
      setRawHeaders([]);
      setRawRows([]);
      setMappedRows([]);
      setSearchFilter('');
      setPreviewFilter('all');
      setInspectedRowId(null);
      setImportedCount(0);
    }
  }, [isOpen]);

  // Live preview rows in Step 2 (First 5 rows to verify mappings in real-time)
  const step2LivePreviewRows = useMemo(() => {
    if (step !== 2 || rawRows.length === 0) return [];
    const sample = rawRows.slice(0, 5);
    return sample.map((r, i) => resolveRow(r, i, mapping));
  }, [step, rawRows, mapping, users]);

  // Build full mapped rows when moving to Step 3 Preview
  const handleProceedToPreview = () => {
    const rows = rawRows.map((r, i) => resolveRow(r, i, mapping));
    setMappedRows(rows);
    setStep(3);
  };

  // Update a mapped row inline in Step 3 Preview
  const updateRow = (id: string, updates: Partial<MappedRowItem>) => {
    setMappedRows(prev =>
      prev.map(r => {
        if (r.id !== id) return r;
        const updated = { ...r, ...updates };

        // Re-validate against Transaction structure requirements
        const errors: string[] = [];

        // Missing Date check
        const missingDate = !updated.date || isNaN(new Date(updated.date).getTime());
        if (missingDate) {
          errors.push('Missing or invalid transaction date');
        }

        // Missing Amount check
        const missingAmount = updated.amount <= 0 || isNaN(updated.amount);
        if (missingAmount) {
          errors.push('Missing or invalid transaction amount (> $0.00 required)');
        }

        // Missing Account check
        const missingAccount = !updated.userId;
        if (missingAccount) {
          errors.push('Missing required user account (userId)');
        }

        // Missing Student check
        const isMaster = updated.userId === 'system_master_account';
        const missingStudent = !isMaster && !updated.studentId;
        if (missingStudent) {
          errors.push('Missing required student name / studentId');
        }

        return {
          ...updated,
          isValid: errors.length === 0,
          errors,
          missingFields: {
            missingStudent,
            missingAmount,
            missingDate,
            missingAccount,
          },
        };
      })
    );
  };

  // Remove a row from batch in Preview
  const removeRow = (id: string) => {
    setMappedRows(prev => prev.filter(r => r.id !== id));
  };

  // Bulk action: assign primary students to unassigned accounts
  const handleAutoAssignPrimaryStudents = () => {
    let count = 0;
    setMappedRows(prev =>
      prev.map(r => {
        if (!r.studentId && r.userId && r.userId !== 'system_master_account') {
          const user = users.find(u => u.id === r.userId);
          if (user?.students && user.students.length > 0) {
            count++;
            const newStudentId = user.students[0].id;
            const updated = {
              ...r,
              studentId: newStudentId,
              studentMatchReason: `Batch assigned to ${user.students[0].name}`,
            };

            // Recompute validation flags
            const missingStudent = false;
            const missingAmount = updated.amount <= 0 || isNaN(updated.amount);
            const missingDate = !updated.date || isNaN(new Date(updated.date).getTime());
            const missingAccount = !updated.userId;

            const errors: string[] = [];
            if (missingDate) errors.push('Missing or invalid transaction date');
            if (missingAmount) errors.push('Missing or invalid transaction amount (> $0.00 required)');
            if (missingAccount) errors.push('Missing required user account (userId)');

            return {
              ...updated,
              isValid: errors.length === 0,
              errors,
              missingFields: {
                missingStudent,
                missingAmount,
                missingDate,
                missingAccount,
              },
            };
          }
        }
        return r;
      })
    );
    showToast?.(`Assigned primary student to ${count} transactions`, 'info');
  };

  // Bulk action: delete all invalid rows
  const handleRemoveAllInvalid = () => {
    const invalidCount = mappedRows.filter(r => !r.isValid).length;
    setMappedRows(prev => prev.filter(r => r.isValid));
    showToast?.(`Removed ${invalidCount} invalid rows`, 'info');
  };

  // Download sample CSV template matching expected Transaction schema
  const downloadSampleTemplate = () => {
    const headers = [
      'Date',
      'Account',
      'Student',
      'Type',
      'Amount',
      'Category',
      'Description',
      'Entity',
    ];
    const nonMaster = users.filter(u => u.id !== 'system_master_account');
    const u1 = nonMaster.find(u => u.students && u.students.length > 0) || nonMaster[0];
    const u2 = nonMaster.find(u => u.id !== u1?.id) || u1;

    const todayStr = new Date().toISOString().slice(0, 10);
    const datePast3 = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const datePast7 = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

    const email1 = u1?.email || 'parent@example.com';
    const student1 = u1?.students?.[0]?.name || 'Alex Moody';
    const email2 = u2?.email || 'jane@example.com';
    const student2 = u2?.students?.[0]?.name || 'Jordan Smith';

    const sampleRows = [
      [
        todayStr,
        email1,
        student1,
        'Credit',
        '150.00',
        creditCategories[0] || 'Payment',
        'Fall Season Band Registration',
        u1?.name || siteSettings?.title || 'Band Booster Club',
      ],
      [
        datePast3,
        email1,
        student1,
        'Debit',
        '45.00',
        debitCategories[0] || 'Equipment',
        'Marching Shoes & Gloves',
        'Music Supply Co.',
      ],
      [
        datePast7,
        email2,
        student2,
        'Credit',
        '75.00',
        creditCategories[1] || 'Fundraising',
        'Cookie Dough Sales Credit',
        'Fundraiser Sponsor',
      ],
    ];

    exportCSV('sample_transactions_template', headers, sampleRows);
    showToast?.('Downloaded sample transaction CSV template', 'success');
  };

  // Metrics for Preview step
  const validRows = useMemo(() => mappedRows.filter(r => r.isValid), [mappedRows]);
  const invalidRows = useMemo(() => mappedRows.filter(r => !r.isValid), [mappedRows]);

  // Validation breakdown metrics for missing required fields
  const missingStudentRows = useMemo(() => mappedRows.filter(r => r.missingFields?.missingStudent), [mappedRows]);
  const missingAmountRows = useMemo(() => mappedRows.filter(r => r.missingFields?.missingAmount), [mappedRows]);
  const missingDateRows = useMemo(() => mappedRows.filter(r => r.missingFields?.missingDate), [mappedRows]);

  const totalCredits = useMemo(
    () => validRows.filter(r => r.type === 'credit').reduce((s, r) => s + r.amount, 0),
    [validRows]
  );
  const totalDebits = useMemo(
    () => validRows.filter(r => r.type === 'debit').reduce((s, r) => s + r.amount, 0),
    [validRows]
  );

  // Filtered rows for table rendering
  const displayedRows = useMemo(() => {
    return mappedRows.filter(r => {
      if (previewFilter === 'valid' && !r.isValid) return false;
      if (previewFilter === 'invalid' && r.isValid) return false;
      if (previewFilter === 'missingStudent' && !r.missingFields?.missingStudent) return false;
      if (previewFilter === 'missingAmount' && !r.missingFields?.missingAmount) return false;
      if (previewFilter === 'missingDate' && !r.missingFields?.missingDate) return false;
      if (searchFilter.trim()) {
        const query = searchFilter.toLowerCase();
        const user = users.find(u => u.id === r.userId);
        const matchUser = user?.name.toLowerCase().includes(query) || (user?.email ? user.email.toLowerCase().includes(query) : false);
        const matchStudent = user?.students?.some(s => s.name.toLowerCase().includes(query));
        const matchDesc = r.description.toLowerCase().includes(query);
        const matchCat = r.category.toLowerCase().includes(query);
        const matchEntity = r.entity.toLowerCase().includes(query);
        const matchRaw = Object.values(r.raw).some(v => v.toLowerCase().includes(query));
        return matchUser || matchStudent || matchDesc || matchCat || matchEntity || matchRaw;
      }
      return true;
    });
  }, [mappedRows, previewFilter, searchFilter, users]);

  // Current inspected row
  const inspectedRow = useMemo(
    () => mappedRows.find(r => r.id === inspectedRowId),
    [mappedRows, inspectedRowId]
  );

  // Execute batch import
  const handleExecuteBatchImport = async () => {
    if (validRows.length === 0) {
      showToast?.('No valid rows ready for batch processing', 'error');
      return;
    }

    setImporting(true);
    try {
      const payload = validRows.map(r => ({
        userId: r.userId,
        studentId: r.studentId,
        type: r.type,
        amount: r.amount,
        date: r.date,
        description: r.description,
        category: r.category,
        entity: r.entity || undefined,
      }));

      await onImportTransactions(payload);
      setImportedCount(payload.length);
      setStep(4);
    } catch (err: any) {
      showToast?.(`Import failed: ${err.message}`, 'error');
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 md:p-6">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                <span>Import Transactions from CSV</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 uppercase tracking-wider">
                  Batch Processing
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Parse uploaded ledger records, verify mapping to Transaction structure, and batch process into student accounts.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="px-6 py-2.5 bg-slate-100/70 border-b border-slate-200/60 flex items-center justify-between text-xs">
          <div className="flex items-center gap-5">
            <div className={`flex items-center gap-1.5 font-semibold ${step >= 1 ? 'text-emerald-700' : 'text-slate-400'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${step >= 1 ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'}`}>
                1
              </span>
              <span>Upload CSV</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
            <div className={`flex items-center gap-1.5 font-semibold ${step >= 2 ? 'text-emerald-700' : 'text-slate-400'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${step >= 2 ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'}`}>
                2
              </span>
              <span>Map Columns</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
            <div className={`flex items-center gap-1.5 font-semibold ${step >= 3 ? 'text-emerald-700' : 'text-slate-400'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${step >= 3 ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'}`}>
                3
              </span>
              <span>Preview & Verify Schema</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
            <div className={`flex items-center gap-1.5 font-semibold ${step >= 4 ? 'text-emerald-700' : 'text-slate-400'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-2xs ${step >= 4 ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'}`}>
                4
              </span>
              <span>Process Batch</span>
            </div>
          </div>
          {fileName && step < 4 && (
            <span className="text-slate-500 font-mono text-2xs truncate max-w-xs bg-white px-2 py-0.5 rounded border border-slate-200">
              {fileName} ({rawRows.length} rows parsed)
            </span>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {/* STEP 1: Upload CSV File */}
          {step === 1 && (
            <div className="space-y-6 max-w-2xl mx-auto py-4">
              <div
                onDragOver={e => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={e => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files[0];
                  if (file) processUploadedFile(file);
                }}
                className={`border-2 border-dashed rounded-2xl p-10 text-center transition-all ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-50/50 scale-[1.01]'
                    : 'border-slate-300 hover:border-emerald-400 bg-slate-50/50 hover:bg-slate-50'
                }`}
              >
                <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-emerald-100/70 text-emerald-700 flex items-center justify-center">
                  <Upload className="w-7 h-7" />
                </div>
                <h4 className="text-base font-bold text-slate-800 mb-1">
                  Drag and drop your Transaction CSV here
                </h4>
                <p className="text-xs text-slate-500 mb-5">
                  Supports standard CSV files exported from Excel, Google Sheets, QuickBooks, or banks.
                </p>

                <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Browse CSV File</span>
                  <input
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) processUploadedFile(file);
                    }}
                  />
                </label>
              </div>

              {/* Guidance & Sample Template Download */}
              <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/80 flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <HelpCircle className="w-4 h-4 text-indigo-600" />
                    <span>Expected Transaction Schema</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    You can map columns to the Transaction structure:
                    <span className="font-semibold text-slate-800"> Date</span>,
                    <span className="font-semibold text-slate-800"> Account (userId)</span>,
                    <span className="font-semibold text-slate-800"> Student (studentId)</span>,
                    <span className="font-semibold text-slate-800"> Type (credit/debit)</span>,
                    <span className="font-semibold text-slate-800"> Amount</span>,
                    <span className="font-semibold text-slate-800"> Category</span>,
                    <span className="font-semibold text-slate-800"> Description</span>, and
                    <span className="font-semibold text-slate-800"> Entity</span>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadSampleTemplate}
                  className="shrink-0 px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                  title="Download a properly formatted template matching the transaction schema"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Download Sample CSV</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Map Columns + Live Preview Table */}
          {step === 2 && (
            <div className="space-y-6">
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3.5 text-xs text-emerald-900 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <span className="font-bold">Columns Auto-Detected: </span>
                    We auto-mapped matching headers from your file to the Transaction schema. Adjust below and check the live preview.
                  </div>
                </div>
                <button
                  onClick={() => setMapping(autoDetectMappings(rawHeaders))}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-100 text-emerald-800 rounded-lg text-2xs font-bold flex items-center gap-1 border border-emerald-200 transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" /> Re-detect
                </button>
              </div>

              {/* Column Mapping Configuration Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Account / Parent (Transaction.userId) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Account / Parent <span className="text-rose-600">*</span>
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      userId
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Matches family by Email, Name, or ID.
                  </p>
                  <select
                    value={mapping.account}
                    onChange={e => setMapping({ ...mapping, account: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value="">-- Select Column --</option>
                    {rawHeaders.map(h => (
                      <option key={h} value={h}>
                        {h} {h === mapping.account ? '(Auto-Matched)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Student (Transaction.studentId) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Student Column
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      studentId
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Matches student by Name or Student ID.
                  </p>
                  <select
                    value={mapping.student}
                    onChange={e => setMapping({ ...mapping, student: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value="">-- Auto-pick Account Student --</option>
                    {rawHeaders.map(h => (
                      <option key={h} value={h}>
                        {h} {h === mapping.student ? '(Auto-Matched)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Amount (Transaction.amount) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Amount Column <span className="text-rose-600">*</span>
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      amount
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Parses $, commas, and negative signs.
                  </p>
                  <select
                    value={mapping.amount}
                    onChange={e => setMapping({ ...mapping, amount: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none focus:ring-1 focus:ring-emerald-500"
                  >
                    <option value="">-- Select Column --</option>
                    {rawHeaders.map(h => (
                      <option key={h} value={h}>
                        {h} {h === mapping.amount ? '(Auto-Matched)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 4. Type (Transaction.type) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Type (Credit/Debit)
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      type
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Maps column or applies fallback rule.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={mapping.type}
                      onChange={e => setMapping({ ...mapping, type: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                    >
                      <option value="">-- None --</option>
                      {rawHeaders.map(h => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                    <select
                      value={mapping.defaultType}
                      onChange={e => setMapping({ ...mapping, defaultType: e.target.value as any })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                    >
                      <option value="auto">Auto (+/-)</option>
                      <option value="credit">All Credit</option>
                      <option value="debit">All Debit</option>
                    </select>
                  </div>
                </div>

                {/* 5. Date (Transaction.date) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Date Column
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      date
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Parses ISO, MM/DD/YYYY, or YYYY-MM-DD.
                  </p>
                  <select
                    value={mapping.date}
                    onChange={e => setMapping({ ...mapping, date: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                  >
                    <option value="">-- Use Current Date --</option>
                    {rawHeaders.map(h => (
                      <option key={h} value={h}>
                        {h} {h === mapping.date ? '(Auto-Matched)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 6. Description (Transaction.description) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Description
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      description
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Memo or reason for the ledger record.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={mapping.description}
                      onChange={e => setMapping({ ...mapping, description: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                    >
                      <option value="">-- Fallback --</option>
                      {rawHeaders.map(h => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Default description"
                      value={mapping.defaultDescription}
                      onChange={e => setMapping({ ...mapping, defaultDescription: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs outline-none"
                    />
                  </div>
                </div>

                {/* 7. Category (Transaction.category) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Category
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      category
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Classification category.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={mapping.category}
                      onChange={e => setMapping({ ...mapping, category: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                    >
                      <option value="">-- Default --</option>
                      {rawHeaders.map(h => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                    <select
                      value={mapping.defaultCategory}
                      onChange={e => setMapping({ ...mapping, defaultCategory: e.target.value })}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                    >
                      <option value="General">General</option>
                      <option value="Payment">Payment</option>
                      {creditCategories.concat(debitCategories).map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 8. Entity / Vendor (Transaction.entity) */}
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">
                      Entity / Vendor
                    </label>
                    <span className="font-mono text-3xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      entity
                    </span>
                  </div>
                  <p className="text-3xs text-slate-500">
                    Source or destination vendor/payee name.
                  </p>
                  <select
                    value={mapping.entity}
                    onChange={e => setMapping({ ...mapping, entity: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium outline-none"
                  >
                    <option value="">-- None --</option>
                    {rawHeaders.map(h => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* LIVE PREVIEW TABLE: Shows how the first 5 rows map to the Transaction structure */}
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TableIcon className="w-4 h-4 text-emerald-600" />
                    <span className="text-xs font-bold text-slate-800">
                      Live Mapping Preview (First 5 Rows to Transaction Structure)
                    </span>
                    <span className="text-3xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                      Live Preview
                    </span>
                  </div>
                  <span className="text-2xs text-slate-500">
                    Verify how your parsed CSV columns map to Transaction fields in real-time
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 font-bold text-2xs uppercase">
                      <tr>
                        <th className="px-3 py-2 w-10 text-center">Status</th>
                        <th className="px-3 py-2 w-12">#</th>
                        <th className="px-3 py-2 min-w-[100px]">Date (date)</th>
                        <th className="px-3 py-2 min-w-[150px]">Account (userId)</th>
                        <th className="px-3 py-2 min-w-[130px]">Student (studentId)</th>
                        <th className="px-3 py-2 w-20">Type (type)</th>
                        <th className="px-3 py-2 w-24">Amount (amount)</th>
                        <th className="px-3 py-2 min-w-[110px]">Category</th>
                        <th className="px-3 py-2 min-w-[140px]">Description</th>
                        <th className="px-3 py-2 min-w-[100px]">Entity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {step2LivePreviewRows.map((r, i) => {
                        const user = users.find(u => u.id === r.userId);
                        const student = user?.students?.find(s => s.id === r.studentId);
                        return (
                          <tr key={`live_${i}`} className={`hover:bg-slate-50/70 ${!r.isValid ? 'bg-rose-50/30' : ''}`}>
                            <td className="px-3 py-2 text-center">
                              {r.isValid ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mx-auto" />
                              ) : (
                                <span title={r.errors.join(', ')}>
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 mx-auto" />
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-400 font-mono text-2xs">{i + 1}</td>
                            <td className="px-3 py-2 text-slate-700 font-mono text-2xs">{formatDate(r.date)}</td>
                            <td className="px-3 py-2">
                              {user ? (
                                <span className="font-semibold text-slate-800">{user.name}</span>
                              ) : (
                                <span className="text-rose-600 font-semibold italic text-2xs">Unmatched</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-600 text-2xs">
                              {student ? student.name : r.userId === 'system_master_account' ? 'Master' : '—'}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`px-1.5 py-0.5 rounded text-3xs font-bold ${
                                  r.type === 'credit'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {r.type.toUpperCase()}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-slate-800">
                              {formatCurrency(r.amount)}
                            </td>
                            <td className="px-3 py-2 text-slate-600 text-2xs truncate max-w-[120px]">{r.category}</td>
                            <td className="px-3 py-2 text-slate-600 text-2xs truncate max-w-[150px]">{r.description}</td>
                            <td className="px-3 py-2 text-slate-500 text-2xs truncate max-w-[110px]">{r.entity || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: PREVIEW TABLE & SCHEMA VERIFICATION (Before Final Submission) */}
          {step === 3 && (
            <div className="space-y-4">
              {/* Metrics & Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
                <div>
                  <div className="text-slate-400 font-medium text-2xs uppercase">Parsed Rows</div>
                  <div className="text-lg font-bold text-slate-800">{mappedRows.length}</div>
                </div>
                <div>
                  <div className="text-emerald-600 font-medium text-2xs uppercase flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Valid Rows
                  </div>
                  <div className="text-lg font-bold text-emerald-700">{validRows.length}</div>
                </div>
                <div>
                  <div className="text-rose-600 font-medium text-2xs uppercase flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> Needs Attention
                  </div>
                  <div className="text-lg font-bold text-rose-700">{invalidRows.length}</div>
                </div>
                <div>
                  <div className="text-slate-500 font-medium text-2xs uppercase">Total Credits In</div>
                  <div className="text-lg font-bold text-emerald-600">+{formatCurrency(totalCredits)}</div>
                </div>
                <div>
                  <div className="text-slate-500 font-medium text-2xs uppercase">Total Debits Out</div>
                  <div className="text-lg font-bold text-rose-600">-{formatCurrency(totalDebits)}</div>
                </div>
              </div>

              {/* Client-Side Validation Alert Banner (Flags missing required fields before final submission) */}
              {invalidRows.length > 0 ? (
                <div className="bg-amber-50/90 border border-amber-300 rounded-xl px-4 py-3 text-xs shadow-2xs">
                  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-amber-900 flex items-center gap-2">
                          <span>Client-Side Validation: Flagged {invalidRows.length} Row{invalidRows.length === 1 ? '' : 's'} with Missing Required Fields</span>
                          <span className="bg-rose-100 text-rose-800 text-3xs font-extrabold px-2 py-0.5 rounded-full border border-rose-200">
                            Action Needed Before Submission
                          </span>
                        </div>
                        <p className="text-amber-800 text-2xs mt-0.5">
                          Before final submission, all transactions require a valid date, student name, account, and amount. You can edit cells directly in the preview table or use quick actions:
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-2">
                          {missingStudentRows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPreviewFilter('missingStudent')}
                              className="text-3xs font-bold px-2 py-0.5 rounded-full bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Filter table to rows missing student name"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                              <span>{missingStudentRows.length} Missing Student Name</span>
                            </button>
                          )}
                          {missingAmountRows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPreviewFilter('missingAmount')}
                              className="text-3xs font-bold px-2 py-0.5 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Filter table to rows missing transaction amount"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                              <span>{missingAmountRows.length} Missing Amount</span>
                            </button>
                          )}
                          {missingDateRows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPreviewFilter('missingDate')}
                              className="text-3xs font-bold px-2 py-0.5 rounded-full bg-blue-100 hover:bg-blue-200 text-blue-900 border border-blue-300 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Filter table to rows missing date"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
                              <span>{missingDateRows.length} Missing Date</span>
                            </button>
                          )}
                          {mappedRows.filter(r => r.missingFields?.missingAccount).length > 0 && (
                            <span className="text-3xs font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-800">
                              {mappedRows.filter(r => r.missingFields?.missingAccount).length} Missing Account
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end md:self-center shrink-0">
                      <button
                        type="button"
                        onClick={handleAutoAssignPrimaryStudents}
                        className="px-2.5 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-2xs font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                        title="Automatically assign primary student to rows with an account but unassigned student"
                      >
                        <UserIcon className="w-3 h-3 text-amber-700" />
                        <span>Auto-Assign Primary Students</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRemoveAllInvalid}
                        className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-2xs font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                        title="Remove rows that fail validation from batch"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove Flagged ({invalidRows.length})</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Schema Mapping Verification Header Banner */
                <div className="bg-emerald-50/50 border border-emerald-200/80 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <span className="font-bold">Transaction Structure Mapping Verified: </span>
                      All {mappedRows.length} rows pass required field validation (date, student, account, amount) and map to{' '}
                      <code className="bg-white px-1 py-0.5 rounded text-2xs font-mono font-bold text-emerald-800">
                        Transaction {'{ date, userId, studentId, type, amount, category, description, entity }'}
                      </code>
                    </span>
                  </div>
                </div>
              )}

              {/* View Switcher, Filter, and Search Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* View Mode Tabs */}
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode('table')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        previewViewMode === 'table'
                          ? 'bg-white text-slate-800 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <TableIcon className="w-3.5 h-3.5" />
                      <span>Transaction Mapping Table</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode('compare')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        previewViewMode === 'compare'
                          ? 'bg-white text-slate-800 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Columns className="w-3.5 h-3.5" />
                      <span>CSV vs Structure Comparison</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode('raw')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                        previewViewMode === 'raw'
                          ? 'bg-white text-slate-800 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Raw Parsed CSV</span>
                    </button>
                  </div>

                  {/* Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        previewFilter === 'all'
                          ? 'bg-white text-slate-800 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      All ({mappedRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('valid')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        previewFilter === 'valid'
                          ? 'bg-white text-emerald-700 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Valid ({validRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('invalid')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        previewFilter === 'invalid'
                          ? 'bg-white text-rose-700 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Needs Attention ({invalidRows.length})
                    </button>
                    {missingStudentRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('missingStudent')}
                        className={`px-2 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                          previewFilter === 'missingStudent'
                            ? 'bg-rose-600 text-white shadow-2xs'
                            : 'text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200'
                        }`}
                        title="Filter to rows missing student name"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        <span>Missing Student ({missingStudentRows.length})</span>
                      </button>
                    )}
                    {missingAmountRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('missingAmount')}
                        className={`px-2 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                          previewFilter === 'missingAmount'
                            ? 'bg-amber-600 text-white shadow-2xs'
                            : 'text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200'
                        }`}
                        title="Filter to rows missing transaction amount"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        <span>Missing Amount ({missingAmountRows.length})</span>
                      </button>
                    )}
                    {missingDateRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPreviewFilter('missingDate')}
                        className={`px-2 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                          previewFilter === 'missingDate'
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200'
                        }`}
                        title="Filter to rows missing transaction date"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        <span>Missing Date ({missingDateRows.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Search Box */}
                <div className="relative min-w-[240px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search accounts, students, memos..."
                    value={searchFilter}
                    onChange={e => setSearchFilter(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* VIEW 1: FULL TRANSACTION STRUCTURE PREVIEW TABLE */}
              {previewViewMode === 'table' && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[48vh] bg-white shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600 font-bold uppercase text-2xs z-10">
                      <tr>
                        <th className="px-3 py-2.5 w-10 text-center">Status</th>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5 min-w-[120px]">
                          <div>Date</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.date</div>
                        </th>
                        <th className="px-3 py-2.5 min-w-[180px]">
                          <div>Account (Parent)</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.userId</div>
                        </th>
                        <th className="px-3 py-2.5 min-w-[160px]">
                          <div>Student</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.studentId</div>
                        </th>
                        <th className="px-3 py-2.5 w-24">
                          <div>Type</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.type</div>
                        </th>
                        <th className="px-3 py-2.5 w-28">
                          <div>Amount</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.amount</div>
                        </th>
                        <th className="px-3 py-2.5 min-w-[130px]">
                          <div>Category</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.category</div>
                        </th>
                        <th className="px-3 py-2.5 min-w-[180px]">
                          <div>Description</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.description</div>
                        </th>
                        <th className="px-3 py-2.5 min-w-[130px]">
                          <div>Entity / Vendor</div>
                          <div className="text-3xs font-mono font-normal text-slate-400 lowercase">Transaction.entity</div>
                        </th>
                        <th className="px-3 py-2.5 w-16 text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-normal">
                      {displayedRows.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="px-4 py-8 text-center text-slate-400 italic">
                            No rows match the current filter or search criteria.
                          </td>
                        </tr>
                      ) : (
                        displayedRows.map(r => {
                          const currentUser = users.find(u => u.id === r.userId);
                          const availableStudents = currentUser?.students || [];

                          return (
                            <tr
                              key={r.id}
                              className={`hover:bg-slate-50/80 transition-colors ${
                                !r.isValid ? 'bg-rose-50/40' : ''
                              }`}
                            >
                              {/* Status Icon */}
                              <td className="px-3 py-2 text-center">
                                {r.isValid ? (
                                  <div className="flex flex-col items-center gap-0.5" title="Valid Transaction structure">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                    <span className="text-3xs font-bold text-emerald-700 uppercase">Valid</span>
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-center gap-0.5" title={r.errors.join('; ')}>
                                    <AlertCircle className="w-4 h-4 text-rose-600" />
                                    <span className="text-3xs font-bold text-rose-700 uppercase">Flagged</span>
                                    <div className="flex flex-col gap-0.5 items-center mt-0.5">
                                      {r.missingFields?.missingStudent && (
                                        <span className="text-3xs bg-rose-100 text-rose-800 px-1 py-0.2 rounded font-bold" title="Missing Student Name">
                                          Student
                                        </span>
                                      )}
                                      {r.missingFields?.missingAmount && (
                                        <span className="text-3xs bg-amber-100 text-amber-900 px-1 py-0.2 rounded font-bold" title="Missing Transaction Amount">
                                          Amount
                                        </span>
                                      )}
                                      {r.missingFields?.missingDate && (
                                        <span className="text-3xs bg-blue-100 text-blue-900 px-1 py-0.2 rounded font-bold" title="Missing Transaction Date">
                                          Date
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>

                              {/* Row Index */}
                              <td className="px-3 py-2 text-slate-400 font-mono text-2xs">
                                {r.originalIndex + 1}
                              </td>

                              {/* Date (Editable with missing date validation flag) */}
                              <td className="px-3 py-2">
                                <div className="flex flex-col gap-1">
                                  <input
                                    type="date"
                                    value={r.date ? r.date.slice(0, 10) : ''}
                                    onChange={e => {
                                      const val = e.target.value;
                                      const newIso = val ? new Date(val + 'T12:00:00Z').toISOString() : '';
                                      updateRow(r.id, { date: newIso });
                                    }}
                                    className={`px-2 py-1 rounded border text-xs font-mono outline-none ${
                                      r.missingFields?.missingDate
                                        ? 'border-rose-400 bg-rose-50 text-rose-800 font-semibold ring-1 ring-rose-200'
                                        : 'border-slate-200 bg-white text-slate-700'
                                    }`}
                                  />
                                  {r.missingFields?.missingDate ? (
                                    <span className="inline-flex items-center gap-1 text-3xs font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 w-fit">
                                      <AlertCircle className="w-2.5 h-2.5" /> Missing Date
                                    </span>
                                  ) : r.rawDate ? (
                                    <span className="text-3xs text-slate-400 truncate max-w-[120px]" title={`Raw CSV: ${r.rawDate}`}>
                                      CSV: {r.rawDate}
                                    </span>
                                  ) : null}
                                </div>
                              </td>

                              {/* Account Selector & Raw Trace */}
                              <td className="px-3 py-2">
                                <div className="flex flex-col gap-1">
                                  <select
                                    value={r.userId}
                                    onChange={e => {
                                      const newUid = e.target.value;
                                      const newU = users.find(u => u.id === newUid);
                                      const autoSid = newU?.students?.[0]?.id || null;
                                      updateRow(r.id, { userId: newUid, studentId: autoSid });
                                    }}
                                    className={`w-full px-2 py-1 rounded border text-xs outline-none ${
                                      r.missingFields?.missingAccount || !r.userId
                                        ? 'border-rose-400 bg-rose-50 text-rose-800 font-semibold ring-1 ring-rose-200'
                                        : 'border-slate-200 bg-white text-slate-800'
                                    }`}
                                  >
                                    <option value="">-- Select Account (Required) --</option>
                                    {users.map(u => (
                                      <option key={u.id} value={u.id}>
                                        {u.name} {u.email ? `(${u.email})` : '(No email)'}
                                      </option>
                                    ))}
                                  </select>
                                  {r.missingFields?.missingAccount || !r.userId ? (
                                    <span className="inline-flex items-center gap-1 text-3xs font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 w-fit">
                                      <AlertCircle className="w-2.5 h-2.5" /> Missing Account
                                    </span>
                                  ) : (
                                    <div className="flex items-center gap-1 text-3xs text-slate-400">
                                      <span className="truncate max-w-[120px]" title={`Raw CSV Account: ${r.rawAccount}`}>
                                        CSV: "{r.rawAccount || '—'}"
                                      </span>
                                      <span className="text-emerald-600 text-3xs font-medium">
                                        • {r.accountMatchReason}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Student Selector & Raw Trace (Flags missing student name) */}
                              <td className="px-3 py-2">
                                {r.userId === 'system_master_account' ? (
                                  <span className="text-2xs italic text-slate-500 font-medium">Master Revenue</span>
                                ) : (
                                  <div className="flex flex-col gap-1">
                                    <select
                                      value={r.studentId || ''}
                                      onChange={e => updateRow(r.id, { studentId: e.target.value || null })}
                                      className={`w-full px-2 py-1 rounded border text-xs outline-none ${
                                        r.missingFields?.missingStudent
                                          ? 'border-rose-400 bg-rose-50 text-rose-800 font-semibold ring-1 ring-rose-200'
                                          : 'border-slate-200 bg-white text-slate-800'
                                      }`}
                                    >
                                      <option value="">
                                        {availableStudents.length === 0
                                          ? '-- No Students on Account --'
                                          : '-- Select Student (Required) --'}
                                      </option>
                                      {availableStudents.map(s => (
                                        <option key={s.id} value={s.id}>
                                          {s.name} ({s.graduationYear || '—'})
                                        </option>
                                      ))}
                                    </select>
                                    {r.missingFields?.missingStudent ? (
                                      <span className="inline-flex items-center gap-1 text-3xs font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 w-fit">
                                        <AlertCircle className="w-2.5 h-2.5" /> Missing Student Name
                                      </span>
                                    ) : r.rawStudent ? (
                                      <div className="text-3xs text-slate-400 truncate max-w-[140px]" title={`Raw CSV Student: ${r.rawStudent}`}>
                                        CSV: "{r.rawStudent}" • {r.studentMatchReason}
                                      </div>
                                    ) : null}
                                  </div>
                                )}
                              </td>

                              {/* Type Toggle */}
                              <td className="px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateRow(r.id, { type: r.type === 'credit' ? 'debit' : 'credit' })
                                  }
                                  className={`px-2 py-0.5 rounded-md font-bold text-2xs cursor-pointer border block w-full text-center ${
                                    r.type === 'credit'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {r.type.toUpperCase()}
                                </button>
                                {r.rawType && (
                                  <span className="text-3xs text-slate-400 block text-center mt-0.5">
                                    CSV: {r.rawType}
                                  </span>
                                )}
                              </td>

                              {/* Amount Input (Flags missing amount) */}
                              <td className="px-3 py-2">
                                <div className="flex flex-col gap-1">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={r.amount || ''}
                                    placeholder="0.00"
                                    onChange={e => updateRow(r.id, { amount: parseFloat(e.target.value) || 0 })}
                                    className={`w-full px-2 py-1 rounded border text-xs font-mono font-semibold outline-none ${
                                      r.missingFields?.missingAmount || r.amount <= 0
                                        ? 'border-rose-400 bg-rose-50 text-rose-800 ring-1 ring-rose-200'
                                        : 'border-slate-200 text-slate-800 bg-white'
                                    }`}
                                  />
                                  {r.missingFields?.missingAmount || r.amount <= 0 ? (
                                    <span className="inline-flex items-center gap-1 text-3xs font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 w-fit">
                                      <AlertCircle className="w-2.5 h-2.5" /> Missing Amount
                                    </span>
                                  ) : r.rawAmount ? (
                                    <span className="text-3xs text-slate-400 block font-mono">
                                      CSV: {r.rawAmount}
                                    </span>
                                  ) : null}
                                </div>
                              </td>

                              {/* Category */}
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={r.category}
                                  onChange={e => updateRow(r.id, { category: e.target.value })}
                                  className="w-full px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 outline-none"
                                />
                                {r.rawCategory && (
                                  <span className="text-3xs text-slate-400 block mt-0.5 truncate max-w-[120px]">
                                    CSV: {r.rawCategory}
                                  </span>
                                )}
                              </td>

                              {/* Description */}
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={r.description}
                                  onChange={e => updateRow(r.id, { description: e.target.value })}
                                  className="w-full px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 outline-none"
                                />
                                {r.rawDescription && (
                                  <span className="text-3xs text-slate-400 block mt-0.5 truncate max-w-[170px]">
                                    CSV: {r.rawDescription}
                                  </span>
                                )}
                              </td>

                              {/* Entity / Vendor */}
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={r.entity}
                                  onChange={e => updateRow(r.id, { entity: e.target.value })}
                                  placeholder="Vendor or Entity"
                                  className="w-full px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 outline-none"
                                />
                                {r.rawEntity && (
                                  <span className="text-3xs text-slate-400 block mt-0.5 truncate max-w-[120px]">
                                    CSV: {r.rawEntity}
                                  </span>
                                )}
                              </td>

                              {/* Actions */}
                              <td className="px-3 py-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setInspectedRowId(r.id)}
                                    className="text-slate-400 hover:text-emerald-700 p-1 rounded-md transition-colors cursor-pointer"
                                    title="Inspect CSV mapping to Transaction JSON"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeRow(r.id)}
                                    className="text-slate-400 hover:text-rose-600 p-1 rounded-md transition-colors cursor-pointer"
                                    title="Remove row from batch"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* VIEW 2: SIDE-BY-SIDE CSV VS TRANSACTION STRUCTURE COMPARISON */}
              {previewViewMode === 'compare' && (
                <div className="space-y-3 max-h-[48vh] overflow-y-auto pr-1">
                  {displayedRows.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 italic bg-slate-50 rounded-xl">
                      No rows match the filter criteria.
                    </div>
                  ) : (
                    displayedRows.map(r => {
                      const user = users.find(u => u.id === r.userId);
                      const student = user?.students?.find(s => s.id === r.studentId);

                      return (
                        <div
                          key={r.id}
                          className={`border rounded-xl p-3.5 bg-white shadow-2xs transition-all ${
                            r.isValid ? 'border-slate-200' : 'border-rose-300 bg-rose-50/20'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                              {r.isValid ? (
                                <span className="flex items-center gap-1 text-2xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 className="w-3 h-3" /> Valid Transaction
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-2xs font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full">
                                  <AlertCircle className="w-3 h-3" /> {r.errors.join(', ')}
                                </span>
                              )}
                              <span className="font-mono text-2xs text-slate-400 font-bold">
                                CSV Row #{r.originalIndex + 1}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setInspectedRowId(r.id)}
                                className="text-2xs text-slate-600 hover:text-emerald-700 flex items-center gap-1 px-2 py-1 rounded bg-slate-50 border border-slate-200 cursor-pointer"
                              >
                                <Code2 className="w-3 h-3" /> Inspect JSON
                              </button>
                              <button
                                type="button"
                                onClick={() => removeRow(r.id)}
                                className="text-2xs text-rose-600 hover:text-rose-800 p-1 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                            {/* Left Column: Parsed CSV Original Data */}
                            <div className="bg-slate-50/70 p-3 rounded-lg border border-slate-200/80">
                              <div className="text-2xs font-bold uppercase text-slate-500 mb-2 flex items-center gap-1">
                                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
                                <span>Parsed CSV Data (Source)</span>
                              </div>
                              <div className="space-y-1.5 text-2xs">
                                {Object.entries(r.raw).map(([key, val]) => (
                                  <div key={key} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1">
                                    <span className="text-slate-500 font-semibold">{key}:</span>
                                    <span className="text-slate-800 font-mono text-right truncate max-w-[200px]" title={val}>
                                      {val || '—'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Right Column: Generated Transaction Structure */}
                            <div className="bg-emerald-50/30 p-3 rounded-lg border border-emerald-200/60">
                              <div className="text-2xs font-bold uppercase text-emerald-800 mb-2 flex items-center gap-1">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Mapped Transaction Structure (Target)</span>
                              </div>
                              <div className="space-y-1.5 text-2xs font-mono">
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.date:</span>
                                  {r.missingFields?.missingDate ? (
                                    <span className="text-rose-700 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-rose-600" /> Missing Date
                                    </span>
                                  ) : (
                                    <span className="text-slate-800 font-bold">{formatDate(r.date)}</span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.userId:</span>
                                  {r.missingFields?.missingAccount || !r.userId ? (
                                    <span className="text-rose-700 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-rose-600" /> Missing Account
                                    </span>
                                  ) : (
                                    <span className="text-emerald-800 font-bold truncate max-w-[180px]">
                                      {user?.name || 'Unmatched'} ({r.userId})
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.studentId:</span>
                                  {r.missingFields?.missingStudent ? (
                                    <span className="text-rose-700 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-rose-600" /> Missing Student Name
                                    </span>
                                  ) : (
                                    <span className="text-slate-800">
                                      {student ? `${student.name} (${student.id})` : r.userId === 'system_master_account' ? 'Master' : 'null'}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.type:</span>
                                  <span className={`font-bold ${r.type === 'credit' ? 'text-emerald-700' : 'text-rose-700'}`}>
                                    '{r.type}'
                                  </span>
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.amount:</span>
                                  {r.missingFields?.missingAmount || r.amount <= 0 ? (
                                    <span className="text-rose-700 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-rose-600" /> Missing Amount ($0.00)
                                    </span>
                                  ) : (
                                    <span className="text-slate-900 font-bold">{formatCurrency(r.amount)} ({r.amount})</span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.category:</span>
                                  <span className="text-slate-800 font-semibold truncate max-w-[180px]">{r.category}</span>
                                </div>
                                <div className="flex items-center justify-between border-b border-emerald-100 pb-1">
                                  <span className="text-slate-500">Transaction.description:</span>
                                  <span className="text-slate-800 truncate max-w-[180px]" title={r.description}>
                                    {r.description}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-slate-500">Transaction.entity:</span>
                                  <span className="text-slate-800 truncate max-w-[180px]">{r.entity || 'undefined'}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* VIEW 3: RAW PARSED CSV DATA GRID */}
              {previewViewMode === 'raw' && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-[48vh] bg-white shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600 font-bold uppercase text-2xs z-10">
                      <tr>
                        <th className="px-3 py-2 w-12 text-center">Row</th>
                        {rawHeaders.map(h => (
                          <th key={h} className="px-3 py-2 min-w-[120px] font-mono">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-2xs">
                      {rawRows.map((r, rowIdx) => (
                        <tr key={`raw_${rowIdx}`} className="hover:bg-slate-50">
                          <td className="px-3 py-1.5 text-center text-slate-400 bg-slate-50">{rowIdx + 1}</td>
                          {rawHeaders.map((_, colIdx) => (
                            <td key={`cell_${rowIdx}_${colIdx}`} className="px-3 py-1.5 text-slate-800 whitespace-nowrap">
                              {r[colIdx] || ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Success & Confirmation */}
          {step === 4 && (
            <div className="py-12 text-center max-w-lg mx-auto space-y-4">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto mb-2 animate-in zoom-in-75">
                <Check className="w-8 h-8 stroke-[3]" />
              </div>
              <h4 className="text-xl font-bold text-slate-800">
                Batch Import Completed!
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                Successfully processed and mapped <span className="font-bold text-emerald-700">{importedCount} transactions</span> into the ledger database. All student and master balances have been recalculated.
              </p>
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-700 flex justify-around">
                <div>
                  <span className="text-slate-400 block text-2xs uppercase">Processed</span>
                  <span className="font-bold text-base text-slate-800">{importedCount}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-2xs uppercase">Total Credits</span>
                  <span className="font-bold text-base text-emerald-600">+{formatCurrency(totalCredits)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-2xs uppercase">Total Debits</span>
                  <span className="font-bold text-base text-rose-600">-{formatCurrency(totalDebits)}</span>
                </div>
              </div>
              <button
                onClick={onClose}
                className="mt-4 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {step < 4 && (
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex justify-between items-center">
            <div>
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((step - 1) as any)}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-slate-600 hover:text-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>

              {step === 2 && (
                <button
                  type="button"
                  onClick={handleProceedToPreview}
                  disabled={!mapping.amount}
                  className={`px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all shadow-xs cursor-pointer ${
                    mapping.amount
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span>Preview & Verify Schema ({rawRows.length} Rows)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {step === 3 && (
                <div className="flex items-center gap-3">
                  {invalidRows.length > 0 ? (
                    <div className="hidden sm:flex items-center gap-2 text-2xs text-amber-800 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>
                        <strong>{invalidRows.length} row{invalidRows.length === 1 ? '' : 's'} flagged</strong> with missing required fields (
                        {[
                          missingStudentRows.length > 0 ? `${missingStudentRows.length} student` : null,
                          missingAmountRows.length > 0 ? `${missingAmountRows.length} amount` : null,
                          missingDateRows.length > 0 ? `${missingDateRows.length} date` : null,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        )
                      </span>
                    </div>
                  ) : (
                    <div className="hidden sm:flex items-center gap-1.5 text-2xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>All {mappedRows.length} rows pass validation</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={validRows.length === 0 || importing}
                    onClick={handleExecuteBatchImport}
                    className={`px-6 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all shadow-xs cursor-pointer ${
                      validRows.length > 0 && !importing
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold'
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {importing ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Processing Batch Import...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Process Batch Import ({validRows.length} of {mappedRows.length} Valid Rows)</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* INSPECT TRANSACTION MODAL: Deep dive verification for any single row */}
      {inspectedRow && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-60 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-emerald-600" />
                <h4 className="text-sm font-bold text-slate-800">
                  Transaction Structure Verification — Row #{inspectedRow.originalIndex + 1}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setInspectedRowId(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">Validation Status: </span>
                  {inspectedRow.isValid ? (
                    <span className="text-emerald-700 font-bold">✓ Valid (Ready for submission)</span>
                  ) : (
                    <span className="text-rose-700 font-bold">⚠ Failed: {inspectedRow.errors.join(', ')}</span>
                  )}
                </div>
                <div className="text-2xs text-slate-500">
                  Account: {inspectedRow.accountMatchReason}
                </div>
              </div>

              {/* Source CSV Record */}
              <div>
                <h5 className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                  <span>Parsed CSV Source Values:</span>
                </h5>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs font-mono space-y-1">
                  {Object.entries(inspectedRow.raw).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span className="text-slate-500">{k}:</span>
                      <span className="text-slate-900 font-semibold">{v || '""'}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Target Transaction Structure JSON */}
              <div>
                <h5 className="text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Mapped Transaction Payload (Submitted to Database):</span>
                </h5>
                <pre className="bg-slate-900 text-emerald-400 p-3.5 rounded-xl text-2xs font-mono overflow-x-auto">
                  {JSON.stringify(
                    {
                      userId: inspectedRow.userId,
                      studentId: inspectedRow.studentId,
                      type: inspectedRow.type,
                      amount: inspectedRow.amount,
                      date: inspectedRow.date,
                      description: inspectedRow.description,
                      category: inspectedRow.category,
                      entity: inspectedRow.entity || undefined,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectedRowId(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
