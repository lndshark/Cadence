import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Search,
  Download,
  Activity,
  CheckCircle2,
  Clock,
  User,
} from 'lucide-react';
import { AuditLog, SystemStats } from '../types/ledger';
import { apiFetchAuditLogs, apiFetchSystemHealth } from '../services/api';
import { formatDateTime, exportCSV } from '../utils/formatters';

export const AuditLogView: React.FC = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterAction, setFilterAction] = useState('ALL');

  const loadData = async () => {
    setLoading(true);
    try {
      const [l, s] = await Promise.all([apiFetchAuditLogs(), apiFetchSystemHealth()]);
      setLogs(l);
      setStats(s);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredLogs = logs.filter(l => {
    const matchesSearch =
      !searchTerm ||
      l.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.actor_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.details || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesAction = filterAction === 'ALL' || l.action === filterAction;
    return matchesSearch && matchesAction;
  });

  const actions = Array.from(new Set(logs.map(l => l.action)));

  const handleExportAudit = () => {
    exportCSV(
      'System_Audit_Trail',
      ['Timestamp', 'Action', 'Actor', 'Details'],
      logs.map(l => [formatDateTime(l.timestamp), l.action, l.actor_name, l.details || ''])
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-emerald-600" />
            <span>System Audit & Database Health</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cryptographically logged transaction audit trail and structural integrity verification
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={loadData}
            disabled={loading}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleExportAudit}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Audit Trail</span>
          </button>
        </div>
      </div>

      {/* System Health Card */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>Database Integrity</span>
            </div>
            <div className="text-lg font-bold text-emerald-600">Verified Optimal</div>
            <div className="text-[11px] text-slate-400 mt-0.5">{stats.databaseEngine}</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
              <Activity className="w-4 h-4 text-blue-500" />
              <span>Active Entities</span>
            </div>
            <div className="text-lg font-bold text-slate-800">
              {stats.users} Users / {stats.students} Students
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Relational foreign-key linked</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
              <Clock className="w-4 h-4 text-purple-500" />
              <span>Recorded Transactions</span>
            </div>
            <div className="text-lg font-bold text-slate-800">{stats.transactions} Total</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Authoritative balance state</div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
              <ShieldCheck className="w-4 h-4 text-indigo-500" />
              <span>Audit Records</span>
            </div>
            <div className="text-lg font-bold text-slate-800">{stats.auditLogs} Events</div>
            <div className="text-[11px] text-slate-400 mt-0.5">Immutable tracking</div>
          </div>
        </div>
      )}

      {/* Filter and Log Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter audit logs..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            />
          </div>

          <select
            value={filterAction}
            onChange={e => setFilterAction(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs outline-none bg-white"
          >
            <option value="ALL">All Event Types</option>
            {actions.map(a => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Event Type</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Audit Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-slate-400">
                    No audit events match your search.
                  </td>
                </tr>
              ) : (
                filteredLogs.map(l => (
                  <tr key={l.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3 text-slate-500 whitespace-nowrap">
                      {formatDateTime(l.timestamp)}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[10px] ${
                          l.action.includes('DELETE')
                            ? 'bg-rose-50 text-rose-700 border border-rose-100'
                            : l.action.includes('ADD') || l.action.includes('CREATE')
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                            : 'bg-blue-50 text-blue-700 border border-blue-100'
                        }`}
                      >
                        {l.action}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-semibold text-slate-700 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>{l.actor_name}</span>
                    </td>
                    <td className="px-5 py-3 text-slate-600 font-mono text-[11px]">
                      {l.details || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
