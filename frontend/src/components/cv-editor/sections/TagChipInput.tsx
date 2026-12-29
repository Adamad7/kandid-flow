import React, { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "../../../lib/utils";

export interface TagChipInputProps {
  label?: string;
  value: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  className?: string;
}

function parseTagTokens(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export const TagChipInput: React.FC<TagChipInputProps> = React.memo(
  ({
    label,
    value,
    onChange,
    placeholder = "Wpisz i naciśnij Enter lub przecinek...",
    className,
  }) => {
    const inputId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState("");

    const items = value || [];

    const commitTokens = (raw: string) => {
      const tokens = parseTagTokens(raw);
      if (tokens.length === 0) return;

      const existingLower = new Set(items.map((item) => item.toLowerCase()));
      const next = [...items];
      let added = false;

      for (const token of tokens) {
        const key = token.toLowerCase();
        if (!existingLower.has(key)) {
          existingLower.add(key);
          next.push(token);
          added = true;
        }
      }

      if (added) {
        onChange(next);
      }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextVal = e.target.value;
      if (nextVal.includes(",") || nextVal.includes(";")) {
        const parts = nextVal.split(/[,;]/);
        const remainder = parts.pop() ?? "";
        commitTokens(parts.join(","));
        setDraft(remainder.trimStart());
      } else {
        setDraft(nextVal);
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (draft.trim().length > 0) {
          commitTokens(draft);
          setDraft("");
        }
      } else if (e.key === "Backspace" && draft.length === 0 && items.length > 0) {
        onChange(items.slice(0, -1));
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = e.clipboardData.getData("text");
      if (pasted && /[,;\n]/.test(pasted)) {
        e.preventDefault();
        commitTokens(`${draft},${pasted}`);
        setDraft("");
      }
    };

    const handleBlur = () => {
      if (draft.trim().length > 0) {
        commitTokens(draft);
        setDraft("");
      }
    };

    const handleRemoveAt = (index: number) => {
      onChange(items.filter((_, i) => i !== index));
      inputRef.current?.focus();
    };

    return (
      <div className={cn("w-full space-y-1.5", className)}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300"
          >
            {label}
          </label>
        )}

        <div
          onClick={() => inputRef.current?.focus()}
          className="min-h-[42px] w-full rounded-xl border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 px-2.5 py-2 flex flex-wrap items-center gap-1.5 cursor-text transition-colors focus-within:bg-white dark:focus-within:bg-neutral-950 focus-within:border-brand-500 dark:focus-within:border-brand-500/50 focus-within:ring-2 focus-within:ring-brand-500/20 dark:focus-within:ring-brand-500/40"
        >
          {items.map((tag, idx) => (
            <span
              key={`${tag}-${idx}`}
              className="inline-flex items-center gap-1 max-w-full rounded-lg border border-slate-200/90 dark:border-transparent bg-white dark:bg-neutral-800 px-2 py-0.5 text-xs font-medium text-slate-800 dark:text-neutral-100 leading-snug"
            >
              <span className="break-words">{tag}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemoveAt(idx);
                }}
                aria-label={`Usuń tag ${tag}`}
                title="Usuń"
                className="p-0.5 -mr-0.5 rounded text-slate-400 hover:text-rose-600 dark:text-neutral-400 dark:hover:text-rose-400 transition-colors cursor-pointer shrink-0 outline-none focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-500"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}

          <input
            id={inputId}
            ref={inputRef}
            type="text"
            value={draft}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onBlur={handleBlur}
            placeholder={items.length === 0 ? placeholder : "Dodaj..."}
            className="flex-1 min-w-[110px] bg-transparent px-1 py-0.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 outline-none focus:outline-none"
          />
        </div>
      </div>
    );
  }
);

TagChipInput.displayName = "TagChipInput";
