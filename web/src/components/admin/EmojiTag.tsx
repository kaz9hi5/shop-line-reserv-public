"use client";

import { getEmojiByProductAndId, type LineEmoji } from "@/lib/message-templates";

interface EmojiTagProps {
  productId: string;
  emojiId: string;
  onRemove: () => void;
}

export function EmojiTag({ productId, emojiId, onRemove }: EmojiTagProps) {
  const emoji = getEmojiByProductAndId(productId, emojiId);
  const displayName = emoji?.displayName || `${productId}:${emojiId}`;
  const emojiChar = emoji?.emoji || "?";

  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-800 rounded-md text-sm font-medium">
      <span>{emojiChar}</span>
      <span>{displayName}</span>
      <button
        type="button"
        onClick={onRemove}
        className="ml-1 text-purple-600 hover:text-purple-800 hover:bg-purple-200 rounded px-1"
        aria-label={`${displayName}を削除`}
      >
        ✕
      </button>
    </span>
  );
}

