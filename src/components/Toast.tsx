import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-md w-full pointer-events-none">
      {toasts.map(t => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center justify-between p-4 rounded-xl shadow-xl text-white text-sm font-medium transition-all transform animate-in slide-in-from-bottom-5 ${
            t.type === 'error'
              ? 'bg-rose-700 border border-rose-800'
              : t.type === 'info'
              ? 'bg-slate-800 border border-slate-700'
              : 'bg-emerald-700 border border-emerald-800'
          }`}
        >
          <div className="flex items-center gap-3">
            {t.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-200 shrink-0" />}
            {t.type === 'info' && <Info className="w-5 h-5 text-blue-200 shrink-0" />}
            {t.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />}
            <span>{t.message}</span>
          </div>
          <button
            onClick={() => onDismiss(t.id)}
            className="text-white/70 hover:text-white p-1 ml-3 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
