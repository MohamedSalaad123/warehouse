import { Check, ChevronDown, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  rightText?: string;
  searchText?: string;
  disabled?: boolean;
}

interface DropdownCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchPlaceholder,
  emptyText = 'No matches found',
  required = false,
  disabled = false,
  allowClear = false,
  className = '',
  inputClassName = '',
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  required?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
  inputClassName?: string;
  id?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((opt) => {
      const haystack = [opt.label, opt.sublabel, opt.rightText, opt.searchText]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [options, query]);

  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(280, openUpward ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, 220);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);

    setCoords({
      top: openUpward ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, maxLeft),
      width,
      maxHeight,
      openUpward,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !containerRef.current?.contains(target) &&
        !listRef.current?.contains(target)
      ) {
        setIsOpen(false);
        setQuery('');
      }
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const selectedIdx = filteredOptions.findIndex((opt) => opt.value === value && !opt.disabled);
    if (selectedIdx >= 0 && !query) {
      setHighlightIndex(selectedIdx);
    } else {
      const firstEnabled = filteredOptions.findIndex((opt) => !opt.disabled);
      setHighlightIndex(firstEnabled >= 0 ? firstEnabled : 0);
    }
  }, [isOpen, query, filteredOptions, value]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-opt-idx="${highlightIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightIndex, isOpen]);

  const openDropdown = () => {
    if (disabled) return;
    if (!isOpen) {
      setQuery('');
      setIsOpen(true);
    }
  };

  const commitSelection = (opt: SearchableOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setIsOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (filteredOptions.length === 0) return;
      let next = highlightIndex;
      for (let i = 0; i < filteredOptions.length; i++) {
        next = (next + 1) % filteredOptions.length;
        if (!filteredOptions[next].disabled) {
          setHighlightIndex(next);
          break;
        }
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (filteredOptions.length === 0) return;
      let prev = highlightIndex;
      for (let i = 0; i < filteredOptions.length; i++) {
        prev = (prev - 1 + filteredOptions.length) % filteredOptions.length;
        if (!filteredOptions[prev].disabled) {
          setHighlightIndex(prev);
          break;
        }
      }
    } else if (e.key === 'Enter') {
      if (isOpen) {
        e.preventDefault();
        const candidate = filteredOptions[highlightIndex];
        if (candidate && !candidate.disabled) {
          commitSelection(candidate);
        }
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setQuery('');
      }
    } else if (e.key === 'Tab') {
      setIsOpen(false);
      setQuery('');
    }
  };

  const displayValue = isOpen ? query : selectedOption?.label || '';
  const effectivePlaceholder = isOpen
    ? selectedOption?.label || searchPlaceholder || placeholder
    : placeholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="opacity-0 pointer-events-none absolute inset-0 w-full h-full"
        />
      )}

      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={displayValue}
          placeholder={effectivePlaceholder}
          onFocus={openDropdown}
          onClick={openDropdown}
          onChange={(e) => {
            if (!isOpen) setIsOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pl-3 ${
            allowClear && value && !disabled ? 'pr-14' : 'pr-8'
          } py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E4E79]/30 focus:border-[#1E4E79] disabled:opacity-60 disabled:cursor-not-allowed ${inputClassName}`}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {allowClear && value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
                setQuery('');
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
              aria-label="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => {
              e.preventDefault();
              if (disabled) return;
              if (isOpen) {
                setIsOpen(false);
                setQuery('');
              } else {
                inputRef.current?.focus();
                openDropdown();
              }
            }}
            className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Toggle options"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen &&
        coords &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              transform: coords.openUpward ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200 rounded-md shadow-lg overflow-y-auto py-1"
          >
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500 text-center">{emptyText}</div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightIndex;
                return (
                  <button
                    key={opt.value || `__empty_${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-opt-idx={idx}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitSelection(opt);
                    }}
                    className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                      opt.disabled
                        ? 'opacity-45 cursor-not-allowed text-slate-400'
                        : isHighlighted
                        ? 'bg-slate-100 text-slate-900'
                        : isSelected
                        ? 'bg-slate-50 text-[#1E4E79]'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                          {opt.label}
                        </span>
                      </div>
                      {opt.sublabel && (
                        <div className="text-[11px] text-slate-500 truncate font-mono mt-0.5">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {opt.rightText && (
                        <span className="text-[11px] font-mono text-slate-600 whitespace-nowrap">
                          {opt.rightText}
                        </span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#1E4E79] shrink-0" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
