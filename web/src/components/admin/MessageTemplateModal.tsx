"use client";

import { Modal } from "@/components/ui/Modal";
import { LineMessagePreview } from "./LineMessagePreview";
import type { MessageContent } from "@/lib/message-templates";

interface MessageTemplatePreviewModalProps {
  content: MessageContent;
  altText: string;
  sortOrder: 1 | 2 | 3;
  onClose: () => void;
}

export function MessageTemplatePreviewModal({
  content,
  altText,
  sortOrder,
  onClose,
}: MessageTemplatePreviewModalProps) {
  return (
    <Modal
      title="プレビュー"
      onClose={onClose}
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            閉じる
          </button>
        </div>
      }
    >
      <div>
        <LineMessagePreview
          content={content}
          altText={altText}
          sortOrder={sortOrder}
        />
      </div>
    </Modal>
  );
}

