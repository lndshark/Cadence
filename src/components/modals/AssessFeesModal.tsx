import React, { useState, useMemo, useEffect } from 'react';
import {
  Layers,
  X,
  CheckSquare,
  Square,
  Search,
  GraduationCap,
  Users,
  Music,
  ChevronDown,
  ChevronUp,
  Tag,
  Calendar,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { User, Student, SiteSettings, Transaction } from '../../types/ledger';
import { formatCurrency } from '../../utils/formatters';
import {
  CohortSchoolYearMode,
  getOffsetSchoolYearInfo,
  getStudentCohortLevelForSchoolYear,
} from '../../utils/schoolYear';
import {
  formatFiscalYearLabel,
  getFiscalYearOptions,
  getFiscalYearStartYearForDate,
} from '../../utils/fiscalYear';

interface EnrichedStudent extends Student {
  parentName: string;
  parentEmail: string;
  userId: string;
  familyBalance: number;
}

interface AssessFeesModalProps {
  isOpen: boolean;
  users: User[];
  transactions?: Transaction[];
  siteSettings?: SiteSettings;
  categories?: string[];
  onClose: () => void;
  onSubmit: (data: {
    targetLevel: string;
    targetCohort: string;
    targetSection: string;
    cohortSchoolYear: CohortSchoolYearMode;
    studentIds: string[];
    amount: number;
    description: string;
    category?: string;
    date: string;
    fiscalYear?: number | null;
  }) => Promise<void>;
}

export const AssessFeesModal: React.FC<AssessFeesModalProps> = ({
  isOpen,
  users,
  transactions = [],
  siteSettings,
  categories = ['Fees', 'Uniform & Gear', 'Equipment', 'Travel'],
  onClose,
  onSubmit,
}) => {
  const [cohortSchoolYear, setCohortSchoolYear] = useState<CohortSchoolYearMode>('current');
  const [targetLevel, setTargetLevel] = useState<string>('Both');
  const [targetCohort, setTargetCohort] = useState<string>('all');
  const [targetSection, setTargetSection] = useState<string>('all');
  const [amount, setAmount] = useState<string>('');
  const [category, setCategory] = useState<string>('Fee Assessment');
  const [description, setDescription] = useState<string>('');
  const [userEditedDesc, setUserEditedDesc] = useState<boolean>(false);
  const [date, setDate] = useState<string>(() => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 16);
  });
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [showStudentList, setShowStudentList] = useState<boolean>(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const schoolYearStart = siteSettings?.schoolYearStart || '08-01';

  const fiscalYearStart = siteSettings?.fiscalYearStart || '07-01';

  const dateDefaultFy = useMemo(
    () => getFiscalYearStartYearForDate(date, fiscalYearStart),
    [date, fiscalYearStart]
  );
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number>(() =>
    getFiscalYearStartYearForDate(new Date(), fiscalYearStart)
  );
  const [hasManualFyOverride, setHasManualFyOverride] = useState<boolean>(false);

  useEffect(() => {
    if (!hasManualFyOverride) {
      setSelectedFiscalYear(dateDefaultFy);
    }
  }, [dateDefaultFy, hasManualFyOverride]);

  const fiscalYearOptions = useMemo(
    () =>
      getFiscalYearOptions({
        fiscalYearStart,
        dateDefaultFy,
        selectedFy: selectedFiscalYear,
        existingTransactions: transactions,
      }),
    [fiscalYearStart, dateDefaultFy, selectedFiscalYear, transactions]
  );

  const isFyOverridden = selectedFiscalYear !== dateDefaultFy;

  // Current and Next School Year definitions anchored to today's academic calendar
  const currentSchoolYearInfo = useMemo(
    () => getOffsetSchoolYearInfo(schoolYearStart, 0),
    [schoolYearStart]
  );
  const nextSchoolYearInfo = useMemo(
    () => getOffsetSchoolYearInfo(schoolYearStart, 1),
    [schoolYearStart]
  );
  const activeSchoolYearInfo =
    cohortSchoolYear === 'next' ? nextSchoolYearInfo : currentSchoolYearInfo;

  // Flatten all enrolled students across accounts (excluding master account)
  const allStudents = useMemo<EnrichedStudent[]>(() => {
    const list: EnrichedStudent[] = [];
    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        (u.students || [])
          .filter(s => !s.isInactive)
          .forEach(s => {
            list.push({
              ...s,
              parentName: u.name,
              parentEmail: u.email || '',
              userId: u.id,
              familyBalance: u.balance,
            });
          });
      });
    return list;
  }, [users]);

  // Helper to check whether a student matches the active School Level Scope & Cohort
  const matchesLevelAndCohort = (
    student: EnrichedStudent,
    levelScope: string,
    cohortFilter: string
  ): boolean => {
    const studentLevel = getStudentCohortLevelForSchoolYear(
      student.graduationYear,
      activeSchoolYearInfo.endYear
    );
    const matchesCohort =
      cohortFilter === 'all' ||
      String(student.graduationYear).trim() === String(cohortFilter).trim();
    if (!matchesCohort) return false;

    if (levelScope === 'High School') return studentLevel === 'High School';
    if (levelScope === 'Middle School') return studentLevel === 'Middle School';

    // 'Both' (All Levels): include active High School & Middle School students;
    // exclude Graduated students unless their specific class year is explicitly chosen.
    if (cohortFilter !== 'all') return true;
    return studentLevel !== 'Graduated';
  };

  // Cohort options with student counts and friendly academic labels for the chosen school year
  const cohortOptions = useMemo(() => {
    const seniorYear = parseInt(activeSchoolYearInfo.seniorGradYear, 10);
    const cohortYearSet = new Set<string>();

    // Add standard high school & middle school cohort years for the selected school year
    if (!isNaN(seniorYear)) {
      for (let i = 0; i <= 5; i++) {
        cohortYearSet.add(String(seniorYear + i));
      }
    }

    // Add any graduation years present among registered students
    allStudents.forEach(s => {
      if (s.graduationYear !== undefined && s.graduationYear !== null && String(s.graduationYear).trim()) {
        cohortYearSet.add(String(s.graduationYear).trim());
      }
    });

    const sortedYears = Array.from(cohortYearSet).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

    return sortedYears.map(yr => {
      const yrNum = parseInt(yr, 10);
      let roleLabel = '';
      if (!isNaN(seniorYear)) {
        const diff = yrNum - seniorYear;
        if (diff < 0) roleLabel = 'Graduated';
        else if (diff === 0) roleLabel = 'Seniors';
        else if (diff === 1) roleLabel = 'Juniors';
        else if (diff === 2) roleLabel = 'Sophomores';
        else if (diff === 3) roleLabel = 'Freshmen';
        else if (diff === 4) roleLabel = '8th Grade / Middle School';
        else if (diff === 5) roleLabel = '7th Grade / Middle School';
        else if (diff === 6) roleLabel = '6th Grade / Middle School';
      }

      const count = allStudents.filter(s => String(s.graduationYear).trim() === yr).length;
      const label = roleLabel ? `Class of ${yr} (${roleLabel})` : `Class of ${yr}`;

      return {
        year: yr,
        label,
        count,
      };
    });
  }, [allStudents, activeSchoolYearInfo]);

  // Live counts per School Level Scope (within selected cohort) for instant feedback when toggling school year
  const levelCounts = useMemo(() => {
    let all = 0;
    let highSchool = 0;
    let middleSchool = 0;
    let graduatedExcluded = 0;

    allStudents.forEach(s => {
      const matchesCohort =
        targetCohort === 'all' ||
        String(s.graduationYear).trim() === String(targetCohort).trim();
      if (!matchesCohort) return;

      const lvl = getStudentCohortLevelForSchoolYear(s.graduationYear, activeSchoolYearInfo.endYear);
      if (lvl === 'High School') {
        highSchool++;
        all++;
      } else if (lvl === 'Middle School') {
        middleSchool++;
        all++;
      } else {
        graduatedExcluded++;
        if (targetCohort !== 'all') {
          all++;
        }
      }
    });

    return { all, highSchool, middleSchool, graduatedExcluded };
  }, [allStudents, targetCohort, activeSchoolYearInfo.endYear]);

  // Available sections within the currently selected cohort, level, and school year
  const sectionOptions = useMemo(() => {
    const cohortStudents = allStudents.filter(s =>
      matchesLevelAndCohort(s, targetLevel, targetCohort)
    );

    const sectionCounts: Record<string, number> = {};
    let unassignedCount = 0;

    cohortStudents.forEach(s => {
      const sec = (s.section || '').trim();
      if (!sec) {
        unassignedCount++;
      } else {
        sectionCounts[sec] = (sectionCounts[sec] || 0) + 1;
      }
    });

    const sortedSections = Object.keys(sectionCounts).sort((a, b) => a.localeCompare(b));

    return {
      totalCount: cohortStudents.length,
      sections: sortedSections.map(sec => ({
        name: sec,
        count: sectionCounts[sec],
      })),
      unassignedCount,
    };
  }, [allStudents, targetLevel, targetCohort, activeSchoolYearInfo.endYear]);

  // If the selected section is no longer present in the updated cohort, reset to 'all'
  useEffect(() => {
    if (targetSection !== 'all' && targetSection !== '__unassigned__') {
      const exists = sectionOptions.sections.some(s => s.name.toLowerCase() === targetSection.toLowerCase());
      if (!exists) {
        setTargetSection('all');
      }
    } else if (targetSection === '__unassigned__' && sectionOptions.unassignedCount === 0) {
      setTargetSection('all');
    }
  }, [sectionOptions, targetSection]);

  // Compute matching students based on cohortSchoolYear, targetLevel, targetCohort, and targetSection
  const matchingStudents = useMemo(() => {
    return allStudents.filter(s => {
      if (!matchesLevelAndCohort(s, targetLevel, targetCohort)) return false;
      if (targetSection !== 'all') {
        if (targetSection === '__unassigned__') {
          return !s.section || !s.section.trim();
        }
        return (s.section || '').trim().toLowerCase() === targetSection.trim().toLowerCase();
      }
      return true;
    });
  }, [allStudents, targetLevel, targetCohort, targetSection, activeSchoolYearInfo.endYear]);

  // Automatically select all matching students whenever cohort/section/level criteria change
  useEffect(() => {
    setSelectedStudentIds(matchingStudents.map(s => s.id));
  }, [matchingStudents]);

  // Smart auto-generate description if user has not entered a custom one
  useEffect(() => {
    if (userEditedDesc) return;

    const parts: string[] = [];
    if (targetCohort !== 'all') {
      parts.push(`Class of ${targetCohort}`);
    } else if (targetLevel !== 'Both') {
      parts.push(targetLevel);
    }

    if (targetSection !== 'all') {
      if (targetSection === '__unassigned__') {
        parts.push('Unassigned Section');
      } else {
        parts.push(targetSection);
      }
    }

    if (parts.length === 0) {
      setDescription('Annual Program Fee Assessment');
    } else {
      setDescription(`${parts.join(' - ')} Fee Assessment`);
    }
  }, [targetCohort, targetSection, targetLevel, userEditedDesc]);

  // Filtered matching students for the preview drawer search
  const previewMatchingStudents = useMemo(() => {
    if (!studentSearchQuery.trim()) return matchingStudents;
    const q = studentSearchQuery.toLowerCase().trim();
    return matchingStudents.filter(
      s =>
        s.name.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q) ||
        (s.section && s.section.toLowerCase().includes(q)) ||
        String(s.graduationYear || '').includes(q)
    );
  }, [matchingStudents, studentSearchQuery]);

  const handleToggleStudent = (id: string) => {
    setSelectedStudentIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    setSelectedStudentIds(matchingStudents.map(s => s.id));
  };

  const handleDeselectAll = () => {
    setSelectedStudentIds([]);
  };

  const numAmount = parseFloat(amount) || 0;
  const totalCharge = numAmount * selectedStudentIds.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0 || selectedStudentIds.length === 0) return;

    setSubmitting(true);
    try {
      await onSubmit({
        targetLevel,
        targetCohort,
        targetSection,
        cohortSchoolYear,
        studentIds: selectedStudentIds,
        amount: numAmount,
        description: description.trim() || 'Fee Assessment',
        category,
        date,
        fiscalYear: selectedFiscalYear === dateDefaultFy ? null : selectedFiscalYear,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-100 text-purple-700 rounded-xl shadow-2xs">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <span>Global Fee Assessment</span>
              </h3>
              <p className="text-xs text-slate-500">
                Assess fees targeted by Cohort (Class) and Section within cohorts.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-lg p-1.5 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* Target Scope Card */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-purple-600" />
                <span>Target Cohort & Section Selection</span>
              </span>
              <span className="text-[11px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                {matchingStudents.length} matching student{matchingStudents.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Cohort School Year Basis (Current vs Next School Year) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Determine Cohorts By School Year</span>
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  {
                    id: 'current' as CohortSchoolYearMode,
                    title: 'Current School Year',
                    sublabel: currentSchoolYearInfo.schoolYearLabel,
                  },
                  {
                    id: 'next' as CohortSchoolYearMode,
                    title: 'Next School Year',
                    sublabel: nextSchoolYearInfo.schoolYearLabel,
                  },
                ].map(opt => {
                  const isActive = cohortSchoolYear === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCohortSchoolYear(opt.id)}
                      className={`py-2 px-3 rounded-xl font-semibold border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isActive
                          ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate">{opt.title}</span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {opt.sublabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Target Cohort Dropdown */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                  <span>Target Cohort (Class Year)</span>
                </label>
                <select
                  value={targetCohort}
                  onChange={e => setTargetCohort(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium text-slate-800 focus:ring-2 focus:ring-purple-500 cursor-pointer shadow-2xs"
                >
                  <option value="all">
                    All Active Cohorts ({activeSchoolYearInfo.schoolYearLabel} —{' '}
                    {allStudents.filter(
                      s =>
                        getStudentCohortLevelForSchoolYear(
                          s.graduationYear,
                          activeSchoolYearInfo.endYear
                        ) !== 'Graduated'
                    ).length}{' '}
                    students)
                  </option>
                  {cohortOptions.map(opt => (
                    <option key={opt.year} value={opt.year}>
                      {opt.label} — {opt.count} student{opt.count === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Target Section within Cohort Dropdown */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <Music className="w-3.5 h-3.5 text-slate-400" />
                  <span>Section within Cohort</span>
                </label>
                <select
                  value={targetSection}
                  onChange={e => setTargetSection(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium text-slate-800 focus:ring-2 focus:ring-purple-500 cursor-pointer shadow-2xs"
                >
                  <option value="all">
                    All Sections in Cohort ({sectionOptions.totalCount} students)
                  </option>
                  {sectionOptions.sections.map(s => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.count} student{s.count === 1 ? '' : 's'})
                    </option>
                  ))}
                  {sectionOptions.unassignedCount > 0 && (
                    <option value="__unassigned__">
                      Unassigned Section ({sectionOptions.unassignedCount} student{sectionOptions.unassignedCount === 1 ? '' : 's'})
                    </option>
                  )}
                </select>
              </div>
            </div>

            {/* Optional Cohort Level (High School / Middle School) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                School Level Scope ({activeSchoolYearInfo.schoolYearLabel})
              </label>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { id: 'Both', label: 'All Levels', count: levelCounts.all },
                  { id: 'High School', label: 'High School', count: levelCounts.highSchool },
                  { id: 'Middle School', label: 'Middle School', count: levelCounts.middleSchool },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTargetLevel(opt.id)}
                    className={`py-1.5 px-2 rounded-xl font-semibold border text-center transition-all cursor-pointer ${
                      targetLevel === opt.id
                        ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}{' '}
                    <span className={targetLevel === opt.id ? 'text-purple-100' : 'text-slate-400'}>
                      ({opt.count})
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-2.5 flex items-start gap-2 p-2.5 rounded-xl bg-purple-50/80 border border-purple-200/70 text-2xs text-purple-900 leading-relaxed">
                <Info className="w-3.5 h-3.5 text-purple-600 shrink-0 mt-0.5" />
                <span>
                  {cohortSchoolYear === 'next' ? (
                    <>
                      <strong>Next School Year ({activeSchoolYearInfo.schoolYearLabel}):</strong>{' '}
                      High School includes Classes of {activeSchoolYearInfo.endYear}–
                      {activeSchoolYearInfo.endYear + 3} (including rising 8th graders), Middle School
                      includes Class of {activeSchoolYearInfo.endYear + 4}+.
                      {levelCounts.graduatedExcluded > 0 && targetCohort === 'all' && (
                        <>
                          {' '}
                          {levelCounts.graduatedExcluded} graduating student
                          {levelCounts.graduatedExcluded === 1 ? '' : 's'} (Class of{' '}
                          {activeSchoolYearInfo.endYear - 1} &amp; earlier) excluded.
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <strong>Current School Year ({activeSchoolYearInfo.schoolYearLabel}):</strong>{' '}
                      High School includes Classes of {activeSchoolYearInfo.endYear}–
                      {activeSchoolYearInfo.endYear + 3}, and Middle School includes Class of{' '}
                      {activeSchoolYearInfo.endYear + 4}+. Switch to Next School Year above to
                      preview or assess rising cohorts.
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Targeted Students Review Drawer */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-2xs">
            <div
              onClick={() => setShowStudentList(prev => !prev)}
              className="px-4 py-2.5 bg-slate-50 hover:bg-slate-100/80 cursor-pointer transition-colors flex items-center justify-between text-xs font-bold text-slate-700 select-none"
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-600" />
                <span>
                  Targeted Students: <strong className="text-purple-700">{selectedStudentIds.length}</strong> of {matchingStudents.length} selected
                </span>
                {selectedStudentIds.length < matchingStudents.length && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full border border-amber-200">
                    {matchingStudents.length - selectedStudentIds.length} exempt
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-slate-500 text-2xs font-normal">
                <span>{showStudentList ? 'Hide student list' : 'Review & customize students'}</span>
                {showStudentList ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </div>

            {showStudentList && (
              <div className="p-3 border-t border-slate-200 space-y-2.5 animate-in fade-in">
                {/* Search & Select/Deselect Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search student or parent name..."
                      value={studentSearchQuery}
                      onChange={e => setStudentSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-slate-50 focus:bg-white"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <CheckSquare className="w-3 h-3 text-purple-600" /> Select All
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAll}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-2xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Square className="w-3 h-3 text-slate-400" /> Deselect All
                    </button>
                  </div>
                </div>

                {/* Students Scrollable List */}
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-slate-50/50">
                  {previewMatchingStudents.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No students matched your search filter.
                    </div>
                  ) : (
                    previewMatchingStudents.map(student => {
                      const isChecked = selectedStudentIds.includes(student.id);
                      return (
                        <div
                          key={student.id}
                          onClick={() => handleToggleStudent(student.id)}
                          className={`flex items-center justify-between px-3 py-2 text-xs transition-colors cursor-pointer ${
                            isChecked ? 'bg-purple-50/50 hover:bg-purple-50' : 'hover:bg-slate-100/60 opacity-60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 pr-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {}} // handled by parent onClick
                              className="w-4 h-4 text-purple-600 rounded border-slate-300 focus:ring-purple-500 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <span className="font-bold text-slate-800 truncate block">
                                {student.name}
                              </span>
                              <span className="text-[11px] text-slate-400 truncate block">
                                {student.parentName}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {student.section ? (
                              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-2xs font-medium">
                                {student.section}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-400 text-2xs font-medium">
                                Unassigned
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 text-2xs font-semibold">
                              Class of {student.graduationYear || '—'}
                            </span>
                            {(() => {
                              const studentLevel = getStudentCohortLevelForSchoolYear(
                                student.graduationYear,
                                activeSchoolYearInfo.endYear
                              );
                              const badgeClass =
                                studentLevel === 'Graduated'
                                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                                  : studentLevel === 'Middle School'
                                  ? 'bg-teal-50 border-teal-200 text-teal-700'
                                  : 'bg-indigo-50 border-indigo-200 text-indigo-700';
                              return (
                                <span className={`px-2 py-0.5 rounded-md border text-2xs font-medium ${badgeClass}`}>
                                  {studentLevel}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Assessment Fee Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-slate-400" />
                <span>Amount ($ / student)</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none font-bold text-slate-900 focus:ring-2 focus:ring-purple-500 shadow-2xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Assessment Date & Time</span>
              </label>
              <input
                type="datetime-local"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-purple-500 shadow-2xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Fiscal Year</label>
                {isFyOverridden && (
                  <button
                    type="button"
                    onClick={() => {
                      setHasManualFyOverride(false);
                      setSelectedFiscalYear(dateDefaultFy);
                    }}
                    className="text-[10px] font-semibold text-purple-600 hover:text-purple-700 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
              <select
                value={selectedFiscalYear}
                onChange={e => {
                  const chosen = Number(e.target.value);
                  setSelectedFiscalYear(chosen);
                  setHasManualFyOverride(chosen !== dateDefaultFy);
                }}
                aria-label="Apply Assessment to Fiscal Year"
                className={`w-full px-3 py-2 rounded-xl border text-xs outline-none bg-white font-medium focus:ring-2 focus:ring-purple-500 shadow-2xs cursor-pointer ${
                  isFyOverridden
                    ? 'border-purple-300 bg-purple-50/40 text-purple-900'
                    : 'border-slate-200 text-slate-800'
                }`}
              >
                {fiscalYearOptions.map(opt => (
                  <option key={opt.year} value={opt.year}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {isFyOverridden && (
            <p className="text-[11px] text-purple-700 -mt-2">
              Manually applied to {formatFiscalYearLabel(selectedFiscalYear, fiscalYearStart)} (assessment date falls in {formatFiscalYearLabel(dateDefaultFy, fiscalYearStart)}).
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-slate-400" />
                <span>Ledger Category</span>
              </label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium text-slate-800 focus:ring-2 focus:ring-purple-500 shadow-2xs cursor-pointer"
              >
                <option value="Fee Assessment">Fee Assessment</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Statement Description
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Class of 2027 Percussion Assessment Fee"
                value={description}
                onChange={e => {
                  setDescription(e.target.value);
                  setUserEditedDesc(true);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-purple-500 shadow-2xs"
              />
            </div>
          </div>

          {/* Impact preview summary card */}
          {selectedStudentIds.length > 0 && numAmount > 0 && (
            <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-purple-50 rounded-2xl border border-purple-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-2xs animate-in fade-in">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                  <span className="font-bold text-slate-900">
                    Ready to Apply Global Assessment
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 pl-6">
                  {selectedStudentIds.length} student{selectedStudentIds.length === 1 ? '' : 's'} × {formatCurrency(numAmount)} per student
                  {cohortSchoolYear === 'next' && ` • Next SY (${activeSchoolYearInfo.schoolYearLabel})`}
                  {targetCohort !== 'all' && ` • Class of ${targetCohort}`}
                  {targetSection !== 'all' && ` • ${targetSection === '__unassigned__' ? 'Unassigned Section' : targetSection}`}
                  {isFyOverridden && ` • ${formatFiscalYearLabel(selectedFiscalYear, fiscalYearStart)}`}
                </p>
              </div>
              <div className="text-right sm:pl-4 sm:border-l sm:border-purple-200">
                <span className="text-[10px] font-semibold text-slate-500 block uppercase tracking-wider">
                  Total Assessment Sum
                </span>
                <span className="text-base font-extrabold text-purple-700">
                  {formatCurrency(totalCharge)}
                </span>
              </div>
            </div>
          )}

          {selectedStudentIds.length === 0 && (
            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                No students currently selected. Please adjust your cohort or section criteria, or select students above.
              </span>
            </div>
          )}

          {/* Submit button */}
          <button
            type="submit"
            disabled={submitting || selectedStudentIds.length === 0 || numAmount <= 0}
            className="w-full py-3 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-sm hover:shadow cursor-pointer flex items-center justify-center gap-2 mt-2"
          >
            <Layers className="w-4 h-4" />
            <span>
              {submitting
                ? 'Applying Assessment to Student Ledgers...'
                : `Assess ${formatCurrency(numAmount)} to ${selectedStudentIds.length} Student${selectedStudentIds.length === 1 ? '' : 's'}`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
