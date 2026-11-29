"use client";

import { useState, useRef, useEffect } from "react";
import {
  type MessageContent,
  type VariableName,
  VARIABLE_PLACEHOLDERS,
  canInsertVariable,
  getUsedVariables,
  LINE_EMOJIS,
  UNICODE_EMOJI_CATEGORIES,
  textToContent,
} from "@/lib/message-templates";
import { INPUT_MAX_LENGTH } from "@/lib/input-validation";

const MAX_TEXT_LENGTH = INPUT_MAX_LENGTH.messageTemplate.bodyText;

interface MessageEditorProps {
  content: MessageContent;
  onChange: (content: MessageContent) => void;
  maxLength?: number;
  onInsertVariable?: () => void;
  onInsertEmoji?: () => void;
}

export function MessageEditor({
  content,
  onChange,
  maxLength = MAX_TEXT_LENGTH,
  onInsertVariable,
  onInsertEmoji,
}: MessageEditorProps) {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiPickerCategory, setEmojiPickerCategory] = useState<"line" | "unicode">("line");
  const [unicodeEmojiCategoryIndex, setUnicodeEmojiCategoryIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // MessageContentからテキストと絵文字情報を取得
  const getTextAndEmojis = (content: MessageContent) => {
    let text = "";
    const emojis: Array<{ index: number; productId: string; emojiId: string }> = [];
    let textIndex = 0;

    content.forEach((item) => {
      if (item.type === "text") {
        text += item.content;
        textIndex += item.content.length;
      } else if (item.type === "variable") {
        text += `{${item.content}}`;
        textIndex += `{${item.content}}`.length;
      } else if (item.type === "emoji") {
        emojis.push({
          index: textIndex,
          productId: item.productId,
          emojiId: item.emojiId,
        });
        text += "$";
        textIndex += 1;
      }
    });

    return { text, emojis };
  };

  const { text: initialText, emojis: initialEmojis } = getTextAndEmojis(content);
  const [textValue, setTextValue] = useState(initialText);
  const [emojis, setEmojis] = useState(initialEmojis);
  const prevTextValueRef = useRef(initialText);

  // contentが変更されたときにtextValueとemojisを更新（外部からの変更のみ）
  useEffect(() => {
    const { text, emojis: newEmojis } = getTextAndEmojis(content);
    if (text !== prevTextValueRef.current) {
      setTextValue(text);
      setEmojis(newEmojis);
      prevTextValueRef.current = text;
    }
  }, [content]);

  const usedVariables = getUsedVariables(content);

  // 挿入候補。cancel_url / change_url はボタン側。reservation_date_md は保存済み本文用で、新規は reservation_date（同じ月日）だけ
  const allVariables: VariableName[] = Object.keys(VARIABLE_PLACEHOLDERS)
    .filter(
      (key) => key !== "cancel_url" && key !== "change_url" && key !== "reservation_date_md"
    ) as VariableName[];

  const availableVariables: VariableName[] = allVariables.filter((key) => 
    canInsertVariable(content, key as VariableName)
  );

  // 変数を追加する関数（>ボタン）
  const handleAddVariable = (variableName: VariableName) => {
    if (!canInsertVariable(content, variableName)) {
      return;
    }

    const textarea = textareaRef.current;
    if (!textarea) return;

    const cursorPos = textarea.selectionStart;
    const beforeText = textValue.substring(0, cursorPos);
    const afterText = textValue.substring(cursorPos);
    const newText = beforeText + `{${variableName}}` + afterText;

    setTextValue(newText);
    prevTextValueRef.current = newText;

    const adjustedEmojis = emojis.map((emoji) => {
      if (emoji.index >= cursorPos) {
        return { ...emoji, index: emoji.index + `{${variableName}}`.length };
      }
      return emoji;
    });

    setEmojis(adjustedEmojis);
    const newContent = textToContent(newText, adjustedEmojis);
    onChange(newContent);

    setTimeout(() => {
      if (textarea) {
        const newPos = cursorPos + `{${variableName}}`.length;
        textarea.setSelectionRange(newPos, newPos);
        textarea.focus();
      }
    }, 0);

    onInsertVariable?.();
  };

  // 変数を削除する関数（<ボタン）
  const handleRemoveVariable = (variableName: VariableName) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    // textarea内の`{variableName}`をすべて削除
    const variablePattern = `{${variableName}}`;
    const newText = textValue.replace(new RegExp(variablePattern.replace(/[{}]/g, '\\$&'), 'g'), '');
    
    // 削除された変数の位置を検出して、その後の絵文字の位置を調整
    let adjustedEmojis = [...emojis];
    let searchIndex = 0;
    
    while (true) {
      const index = textValue.indexOf(variablePattern, searchIndex);
      if (index === -1) break;
      
      // この変数の後の絵文字の位置を調整
      adjustedEmojis = adjustedEmojis.map((emoji) => {
        if (emoji.index > index) {
          return { ...emoji, index: emoji.index - variablePattern.length };
        }
        return emoji;
      });
      
      searchIndex = index + variablePattern.length;
    }

    setTextValue(newText);
    prevTextValueRef.current = newText;
    setEmojis(adjustedEmojis);
    
    const newContent = textToContent(newText, adjustedEmojis);
    onChange(newContent);

    setTimeout(() => {
      if (textarea) {
        textarea.focus();
      }
    }, 0);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = e.target.value;
    const oldText = prevTextValueRef.current;
    
    if (newText === oldText) {
      return;
    }

    if (newText.length > maxLength) {
      return;
    }

    setTextValue(newText);
    prevTextValueRef.current = newText;

    const cursorPos = e.target.selectionStart;

    // テキストの変更を検出して絵文字位置を調整
    let adjustedEmojis = [...emojis];
    
    if (newText.length < oldText.length) {
      const deletedLength = oldText.length - newText.length;
      const deletedStart = Math.max(0, cursorPos - deletedLength);
      
      adjustedEmojis = adjustedEmojis.filter((emoji) => {
        return emoji.index < deletedStart || emoji.index >= cursorPos;
      });
      
      adjustedEmojis = adjustedEmojis.map((emoji) => {
        if (emoji.index >= cursorPos) {
          return { ...emoji, index: emoji.index - deletedLength };
        }
        return emoji;
      });
    } else if (newText.length > oldText.length) {
      const addedLength = newText.length - oldText.length;
      const addedStart = cursorPos - addedLength;
      
      adjustedEmojis = adjustedEmojis.map((emoji) => {
        if (emoji.index >= addedStart) {
          return { ...emoji, index: emoji.index + addedLength };
        }
        return emoji;
      });
    }

    // $マーカーが存在しない絵文字を削除
    const dollarPositions = new Set<number>();
    for (let i = 0; i < newText.length; i++) {
      if (newText[i] === "$") {
        dollarPositions.add(i);
      }
    }
    
    adjustedEmojis = adjustedEmojis.filter((emoji) => dollarPositions.has(emoji.index));

    setEmojis(adjustedEmojis);
    
    // textToContentでテキストを解析してMessageContentに変換
    try {
      const newContent = textToContent(newText, adjustedEmojis);
      onChange(newContent);
    } catch (error) {
      // エラーが発生した場合は、前回のcontentを保持
      console.error("Failed to parse text:", error);
    }
  };

  const handleInsertEmoji = (emoji: { productId: string; emojiId: string }) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const cursorPos = textarea.selectionStart;
    const beforeText = textValue.substring(0, cursorPos);
    const afterText = textValue.substring(cursorPos);
    const newText = beforeText + "$" + afterText;

    setTextValue(newText);
    prevTextValueRef.current = newText;

    const newEmoji = {
      index: cursorPos,
      productId: emoji.productId,
      emojiId: emoji.emojiId,
    };
    const adjustedEmojis = emojis
      .map((e) => {
        if (e.index >= cursorPos) {
          return { ...e, index: e.index + 1 };
        }
        return e;
      })
      .concat(newEmoji)
      .sort((a, b) => a.index - b.index);

    setEmojis(adjustedEmojis);
    const newContent = textToContent(newText, adjustedEmojis);
    onChange(newContent);

    setTimeout(() => {
      if (textarea) {
        const newPos = cursorPos + 1;
        textarea.setSelectionRange(newPos, newPos);
        textarea.focus();
      }
    }, 0);

    setShowEmojiPicker(false);
    onInsertEmoji?.();
  };

  const handleInsertUnicodeEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const cursorPos = textarea.selectionStart;
    const beforeText = textValue.substring(0, cursorPos);
    const afterText = textValue.substring(cursorPos);
    const newText = beforeText + emoji + afterText;

    setTextValue(newText);
    prevTextValueRef.current = newText;

    const adjustedEmojis = emojis.map((e) => {
      if (e.index >= cursorPos) {
        return { ...e, index: e.index + emoji.length };
      }
      return e;
    });

    setEmojis(adjustedEmojis);
    const newContent = textToContent(newText, adjustedEmojis);
    onChange(newContent);

    setTimeout(() => {
      if (textarea) {
        const newPos = cursorPos + emoji.length;
        textarea.setSelectionRange(newPos, newPos);
        textarea.focus();
      }
    }, 0);

    setShowEmojiPicker(false);
    onInsertEmoji?.();
  };

  return (
    <div className="space-y-3">
      {/* ヘルプテキスト */}
      <div className="text-xs text-slate-500 bg-slate-50 px-3 py-2 rounded-lg">
        💡 ヒント: テキストを直接編集できます。左側のリストから{">"}ボタンで変数を追加、{"<"}ボタンで変数を削除できます。
      </div>

      {/* 絵文字ピッカーボタン */}
      <div className="flex gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowEmojiPicker(!showEmojiPicker);
            }}
            className="px-3 py-1.5 text-sm font-medium text-purple-700 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100"
          >
            絵文字 📩 ▼
          </button>
          {showEmojiPicker && (
            <div className="absolute top-full left-0 mt-1 z-50 w-[440px] bg-white border border-slate-200 rounded-xl shadow-lg max-h-96 overflow-hidden flex flex-col">
              {/* タブ切り替え */}
              <div className="flex border-b border-slate-200 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setEmojiPickerCategory("line")}
                  className={`flex-1 px-3 py-2 text-xs font-medium ${
                    emojiPickerCategory === "line"
                      ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  LINE絵文字
                </button>
                <button
                  type="button"
                  onClick={() => setEmojiPickerCategory("unicode")}
                  className={`flex-1 px-3 py-2 text-xs font-medium ${
                    emojiPickerCategory === "unicode"
                      ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Unicode絵文字
                </button>
              </div>

              {/* LINE絵文字 */}
              {emojiPickerCategory === "line" && (
                <div className="p-2 flex-1 overflow-hidden flex flex-col min-h-0">
                  <div className="text-xs font-semibold text-slate-600 mb-2 px-1 flex-shrink-0">LINE絵文字</div>
                  <div className="grid grid-cols-6 gap-1 overflow-y-auto flex-1">
                    {LINE_EMOJIS.map((emoji) => (
                      <button
                        key={`${emoji.productId}-${emoji.emojiId}`}
                        type="button"
                        onClick={() => handleInsertEmoji(emoji)}
                        className="h-10 w-10 rounded-lg hover:bg-slate-100 text-xl flex items-center justify-center transition-colors"
                        title={emoji.displayName}
                      >
                        {emoji.emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Unicode絵文字 */}
              {emojiPickerCategory === "unicode" && (
                <div className="flex flex-col flex-1 overflow-hidden min-h-0">
                  <div className="flex border-b border-slate-200 overflow-x-auto overflow-y-hidden flex-shrink-0 h-10">
                    {UNICODE_EMOJI_CATEGORIES.map((category, index) => (
                      <button
                        key={category.name}
                        type="button"
                        onClick={() => setUnicodeEmojiCategoryIndex(index)}
                        className={`px-3 py-2 text-xs font-medium whitespace-nowrap flex-shrink-0 h-full ${
                          unicodeEmojiCategoryIndex === index
                            ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                            : "text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {category.name}
                      </button>
                    ))}
                  </div>
                  <div className="overflow-y-auto flex-1 p-2 min-h-0">
                    <div className="grid grid-cols-8 gap-1">
                      {UNICODE_EMOJI_CATEGORIES[unicodeEmojiCategoryIndex]?.emojis.map((item, idx) => (
                        <button
                          key={`${unicodeEmojiCategoryIndex}-${idx}`}
                          type="button"
                          onClick={() => handleInsertUnicodeEmoji(item.emoji)}
                          className="h-10 w-10 rounded-lg hover:bg-slate-100 text-xl flex items-center justify-center transition-colors"
                          title={item.name}
                        >
                          {item.emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 変数リストとtextareaを横並びに配置 */}
      <div className="flex gap-4">
        {/* 左側: 変数リスト */}
        <div className="w-64 flex-shrink-0 border border-slate-200 rounded-lg bg-white">
          <div className="p-2 border-b border-slate-200 bg-slate-50">
            <div className="text-xs font-semibold text-slate-700">予約内容から置換する変数</div>
          </div>
          <div className="max-h-[200px] overflow-y-auto">
            {/* 使用可能な変数 */}
            {availableVariables.length > 0 && (
              <div className="p-2">
                <div className="text-xs font-medium text-slate-600 mb-1 px-1">使用可能</div>
                <div className="space-y-1">
                  {availableVariables.map((variableName) => (
                    <div
                      key={variableName}
                      className="flex items-center justify-between px-2 py-1.5 hover:bg-slate-50 rounded"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">
                          {VARIABLE_PLACEHOLDERS[variableName]}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{`{${variableName}}`}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddVariable(variableName)}
                        className="ml-2 px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 border border-blue-200 rounded"
                        title="追加"
                      >
                        {">"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 使用中の変数 */}
            {usedVariables.length > 0 && (
              <div className="p-2 border-t border-slate-200">
                <div className="text-xs font-medium text-slate-600 mb-1 px-1">使用中</div>
                <div className="space-y-1">
                  {usedVariables.map((variableName) => (
                    <div
                      key={variableName}
                      className="flex items-center justify-between px-2 py-1.5 hover:bg-red-50 rounded"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">
                          {VARIABLE_PLACEHOLDERS[variableName]}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{`{${variableName}}`}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveVariable(variableName)}
                        className="ml-2 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 border border-red-200 rounded"
                        title="削除"
                      >
                        {"<"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {availableVariables.length === 0 && usedVariables.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-500">
                使用可能な変数がありません
              </div>
            )}
          </div>
        </div>

        {/* 右側: textarea */}
        <div className="flex-1 min-h-[200px] border border-slate-200 rounded-lg p-3 bg-white">
          <div className="text-xs font-semibold text-slate-700">メッセージ本文</div>
          <textarea
            ref={textareaRef}
            value={textValue}
            onChange={handleTextChange}
            maxLength={maxLength}
            className="w-full min-h-[200px] px-2 py-1 text-sm bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            placeholder="メッセージを入力してください"
          />
        </div>
      </div>
    </div>
  );
}
