import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, X } from 'lucide-react';

interface SelectOption {
  value: string;
  label: string;
  dropdownLabel?: string;
  searchString?: string;
}

interface SearchableSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select...',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedOption = options.find(o => o.value === value);
  const displayValue = isOpen ? search : selectedOption ? selectedOption.label : '';
  const filteredOptions = options.filter(o =>
    (o.searchString || o.label).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="relative">
        <input
          type="text"
          placeholder={selectedOption ? selectedOption.label : placeholder}
          value={displayValue}
          onChange={e => {
            setSearch(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => {
            setIsOpen(true);
            setSearch('');
          }}
          className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 bg-white outline-none text-sm pr-10 transition-all text-slate-800"
        />
        {value && !isOpen && (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              onChange('');
            }}
            className="absolute right-7 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none opacity-60" />
      </div>
      {isOpen && (
        <div className="absolute z-50 w-full mt-1.5 max-h-52 overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl">
          {filteredOptions.length > 0 ? (
            filteredOptions.map(o => (
              <div
                key={o.value}
                className={`px-4 py-2.5 hover:bg-blue-50 cursor-pointer text-sm transition-colors ${
                  value === o.value
                    ? 'bg-blue-50/70 font-semibold text-blue-700'
                    : 'text-slate-700'
                }`}
                onClick={() => {
                  onChange(o.value);
                  setIsOpen(false);
                  setSearch('');
                }}
              >
                {o.dropdownLabel || o.label}
              </div>
            ))
          ) : (
            <div className="px-4 py-3 text-slate-400 text-sm text-center">No options match</div>
          )}
        </div>
      )}
    </div>
  );
};

interface MultiSearchableSelectProps {
  options: SelectOption[];
  values: string[];
  onChange: (vals: string[]) => void;
  placeholder?: string;
}

export const MultiSearchableSelect: React.FC<MultiSearchableSelectProps> = ({
  options,
  values,
  onChange,
  placeholder = 'Search & select multiple...',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unselectedOptions = options.filter(o => !values.includes(o.value));
  const filteredOptions = unselectedOptions.filter(o =>
    (o.searchString || o.label).toLowerCase().includes(search.toLowerCase())
  );

  const handleRemove = (valToRemove: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(values.filter(v => v !== valToRemove));
  };

  const handleSelect = (valToAdd: string) => {
    onChange([...values, valToAdd]);
    setSearch('');
    setIsOpen(true);
    inputRef.current?.focus();
  };

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div
        className="w-full min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 focus-within:ring-2 focus-within:ring-purple-500 bg-white flex flex-wrap gap-1.5 items-center cursor-text transition-all pr-9"
        onClick={() => {
          setIsOpen(true);
          inputRef.current?.focus();
        }}
      >
        {values.map(val => {
          const opt = options.find(o => o.value === val);
          return opt ? (
            <span
              key={val}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-purple-50 text-purple-700 text-xs font-semibold rounded-lg border border-purple-200"
            >
              {opt.label}
              <button
                type="button"
                onClick={e => handleRemove(val, e)}
                className="hover:text-purple-900 rounded-full hover:bg-purple-200 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ) : null;
        })}
        <input
          ref={inputRef}
          type="text"
          placeholder={values.length === 0 ? placeholder : ''}
          value={search}
          onChange={e => {
            setSearch(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          className="flex-1 min-w-[130px] bg-transparent outline-none text-sm py-1 text-slate-800"
        />
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none opacity-60" />
      </div>
      {isOpen && (
        <div className="absolute z-50 w-full mt-1.5 max-h-52 overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl">
          {filteredOptions.length > 0 ? (
            filteredOptions.map(o => (
              <div
                key={o.value}
                className="px-4 py-2.5 hover:bg-purple-50 cursor-pointer text-sm text-slate-700 transition-colors"
                onClick={() => handleSelect(o.value)}
              >
                {o.dropdownLabel || o.label}
              </div>
            ))
          ) : (
            <div className="px-4 py-3 text-slate-400 text-sm text-center">
              {unselectedOptions.length === 0
                ? 'All available targets selected'
                : 'No matching targets found'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface CategoryComboboxProps {
  value?: string;
  options: string[];
  onChange: (val: string) => void;
  className?: string;
  disabled?: boolean;
}

export const CategoryCombobox: React.FC<CategoryComboboxProps> = ({
  value,
  options,
  onChange,
  className,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filtered = options.filter(o => o.toLowerCase().includes(search.toLowerCase()));
  const isExact = options.some(o => o.toLowerCase() === search.toLowerCase());

  return disabled ? (
    <div
      className={`px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-sm flex items-center justify-between text-slate-500 ${
        className || ''
      }`}
    >
      <span className="truncate">{value || 'Uncategorized'}</span>
    </div>
  ) : (
    <div ref={wrapperRef} className="relative w-full min-w-[140px]">
      <div
        onClick={() => {
          setIsOpen(true);
          setSearch('');
        }}
        className={`px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm cursor-pointer flex items-center justify-between hover:border-blue-400 transition-colors ${
          className || ''
        }`}
      >
        <span className="truncate text-slate-800 font-medium">{value || 'Uncategorized'}</span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-1.5" />
      </div>
      {isOpen && (
        <div className="absolute z-50 w-full min-w-[200px] mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden right-0">
          <input
            type="text"
            autoFocus
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search or add..."
            className="w-full px-3 py-2 border-b border-slate-100 outline-none text-sm bg-slate-50 text-slate-800"
          />
          <div className="max-h-40 overflow-auto">
            {filtered.map(o => (
              <div
                key={o}
                onClick={() => {
                  onChange(o);
                  setIsOpen(false);
                }}
                className="px-3.5 py-2 hover:bg-blue-50 text-sm cursor-pointer text-slate-700"
              >
                {o}
              </div>
            ))}
            {!isExact && search.trim() !== '' && (
              <div
                onClick={() => {
                  onChange(search.trim());
                  setIsOpen(false);
                }}
                className="px-3.5 py-2 hover:bg-emerald-50 text-sm cursor-pointer text-emerald-700 font-semibold border-t border-slate-100"
              >
                + Add "{search.trim()}"
              </div>
            )}
            {filtered.length === 0 && search.trim() === '' && (
              <div className="px-3.5 py-2 text-sm text-slate-400 italic">No categories</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
