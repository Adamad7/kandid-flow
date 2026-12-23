import React from "react";
import { ChevronUp, ChevronDown, Trash2, Plus } from "lucide-react";
import type { ProjectItem, ProjectsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";
import { CommaSeparatedInput } from "./CommaSeparatedInput";

export interface ProjectsSectionFormProps {
  block: ProjectsSectionBlock;
  onChange: (updated: ProjectsSectionBlock) => void;
}

export const ProjectsSectionForm: React.FC<ProjectsSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    const items = block.items || [];

    const handleUpdateItem = <K extends keyof ProjectItem>(
      index: number,
      field: K,
      value: ProjectItem[K]
    ) => {
      const newItems = [...items];
      if (newItems[index]) {
        newItems[index] = { ...newItems[index], [field]: value };
        onChange({ ...block, items: newItems });
      }
    };

    const handleMoveUp = (index: number) => {
      if (index <= 0) return;
      const newItems = [...items];
      const temp = newItems[index - 1];
      newItems[index - 1] = newItems[index];
      newItems[index] = temp;
      onChange({ ...block, items: newItems });
    };

    const handleMoveDown = (index: number) => {
      if (index >= items.length - 1) return;
      const newItems = [...items];
      const temp = newItems[index + 1];
      newItems[index + 1] = newItems[index];
      newItems[index] = temp;
      onChange({ ...block, items: newItems });
    };

    const handleRemoveItem = (index: number) => {
      onChange({
        ...block,
        items: items.filter((_, i) => i !== index),
      });
    };

    const handleAddItem = () => {
      const newItem: ProjectItem = {
        name: "",
        role: "",
        url: "",
        start_date: "",
        end_date: "",
        description: "",
        technologies: [],
      };
      onChange({
        ...block,
        items: [...items, newItem],
      });
    };

    return (
      <div className="space-y-4">
        <div className="divide-y divide-slate-100 dark:divide-neutral-800/80">
          {items.map((proj, idx) => (
            <div
              key={idx}
              data-cv-field={`section-item:${block.id}:${idx}`}
              className="py-4 first:pt-0 last:pb-0 text-xs space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-brand-50 dark:bg-brand-950/50 text-[11px] font-bold text-brand-700 dark:text-brand-300 shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-100 truncate">
                    {proj.name || `Projekt #${idx + 1}`}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMoveUp(idx)}
                    disabled={idx === 0}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-20 rounded-lg cursor-pointer disabled:cursor-not-allowed transition-colors"
                    title="Przesuń projekt w górę"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveDown(idx)}
                    disabled={idx === items.length - 1}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-20 rounded-lg cursor-pointer disabled:cursor-not-allowed transition-colors"
                    title="Przesuń projekt w dół"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(idx)}
                    className="p-1.5 text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer transition-colors"
                    title="Usuń projekt"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <Input
                label="Nazwa projektu"
                value={proj.name}
                onChange={(e) => handleUpdateItem(idx, "name", e.target.value)}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  label="Rola"
                  value={proj.role}
                  onChange={(e) => handleUpdateItem(idx, "role", e.target.value)}
                />
                <Input
                  label="Link URL"
                  value={proj.url}
                  onChange={(e) => handleUpdateItem(idx, "url", e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <DateInput
                  label="Początek"
                  value={proj.start_date}
                  onChange={(val) => handleUpdateItem(idx, "start_date", val)}
                />
                <DateInput
                  label="Koniec"
                  value={proj.end_date}
                  onChange={(val) => handleUpdateItem(idx, "end_date", val)}
                />
              </div>

              <Textarea
                label="Opis projektu"
                value={proj.description}
                onChange={(e) => handleUpdateItem(idx, "description", e.target.value)}
                rows={2}
              />

              <CommaSeparatedInput
                label="Technologie (rozdzielone przecinkami)"
                value={proj.technologies || []}
                onChange={(techs) => handleUpdateItem(idx, "technologies", techs)}
                placeholder="np. React, TypeScript, Tailwind"
              />
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-neutral-800/80">
          <Button
            size="sm"
            variant="outline"
            onClick={handleAddItem}
            className="text-xs h-8 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-brand-50 rounded-xl font-semibold"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj projekt
          </Button>
        </div>
      </div>
    );
  }
);

ProjectsSectionForm.displayName = "ProjectsSectionForm";
