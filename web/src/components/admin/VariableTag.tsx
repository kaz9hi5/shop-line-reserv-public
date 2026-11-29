"use client";

import { VARIABLE_PLACEHOLDERS, type VariableName } from "@/lib/message-templates";

interface VariableTagProps {
  variableName: VariableName;
  onRemove: () => void;
}

export function VariableTag({ variableName, onRemove }: VariableTagProps) {
  const displayName = VARIABLE_PLACEHOLDERS[variableName] || variableName;

  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-800 rounded-md text-sm font-medium">
      {displayName}
      <button
        type="button"
        onClick={onRemove}
        className="ml-1 text-blue-600 hover:text-blue-800 hover:bg-blue-200 rounded px-1"
        aria-label={`${displayName}を削除`}
      >
        ✕
      </button>
    </span>
  );
}

