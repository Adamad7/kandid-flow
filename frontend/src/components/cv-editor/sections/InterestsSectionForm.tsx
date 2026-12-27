import React from "react";
import type { InterestsSectionBlock } from "../../../types";
import { CommaSeparatedInput } from "./CommaSeparatedInput";

export interface InterestsSectionFormProps {
  block: InterestsSectionBlock;
  onChange: (updated: InterestsSectionBlock) => void;
}

export const InterestsSectionForm: React.FC<InterestsSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    return (
      <div className="space-y-3" data-cv-field={`section-field:${block.id}:content`}>
        <CommaSeparatedInput
          label="Zainteresowania (zwięzłe tagi rozdzielone przecinkami)"
          value={block.items || []}
          onChange={(items) => onChange({ ...block, items })}
          placeholder="np. Kolarstwo, Druk 3D, Żeglarstwo"
        />
      </div>
    );
  }
);

InterestsSectionForm.displayName = "InterestsSectionForm";
