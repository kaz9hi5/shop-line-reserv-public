"use client";

import {
  RESERVATION_CANCEL_BUTTON_LABEL,
  RESERVATION_CHANGE_BUTTON_LABEL,
  type MessageContent,
  replaceVariablesForPreview,
} from "@/lib/message-templates";

interface LineMessagePreviewProps {
  content: MessageContent;
  altText: string;
  sortOrder: 1 | 2 | 3;
}

export function LineMessagePreview({
  content,
  altText,
  sortOrder,
}: LineMessagePreviewProps) {
  const previewText = replaceVariablesForPreview(content);

  // sort_order=2または3 (text型)ではaltTextを表示しない
  const showAltText = sortOrder === 1;

  return (
    <div className="space-y-4">
      {/* LINE風の背景（青いグラデーションと雲のようなパターン） */}
      <div className="relative rounded-lg overflow-hidden" style={{
        background: 'linear-gradient(180deg, #e3f2fd 0%, #bbdefb 50%, #90caf9 100%)',
        minHeight: '400px',
        padding: '16px',
      }}>
        {/* 雲のようなパターン（CSSで実現） */}
        <div className="absolute inset-0 opacity-30" style={{
          backgroundImage: `
            radial-gradient(circle at 20% 30%, rgba(255, 255, 255, 0.3) 0%, transparent 50%),
            radial-gradient(circle at 80% 70%, rgba(255, 255, 255, 0.2) 0%, transparent 50%),
            radial-gradient(circle at 40% 80%, rgba(255, 255, 255, 0.25) 0%, transparent 50%),
            radial-gradient(circle at 60% 20%, rgba(255, 255, 255, 0.2) 0%, transparent 50%)
          `,
        }} />
        
        {/* メッセージバブル */}
        <div className="relative flex justify-start pt-4">
          <div className="max-w-[280px] rounded-2xl bg-white border border-slate-200 shadow-sm p-4">
            {/* LINE風のメッセージバブル */}
            <div className="space-y-3">
              <div className="text-sm text-slate-900 whitespace-pre-wrap break-words">
                {previewText}
              </div>
            {/* sort_order=1 (buttons型) */}
            {sortOrder === 1 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled
                  className="w-full px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 border border-blue-200 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {RESERVATION_CHANGE_BUTTON_LABEL}
                </button>
                <button
                  type="button"
                  disabled
                  className="w-full px-4 py-2 text-sm font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {RESERVATION_CANCEL_BUTTON_LABEL}
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
      {showAltText && <div className="text-xs text-slate-400">altText: {altText}</div>}
    </div>
  );
}

