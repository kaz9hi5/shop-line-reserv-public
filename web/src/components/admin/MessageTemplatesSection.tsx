"use client";

import { useState, useEffect } from "react";
import { Card } from "@/components/ui/Card";
import { BusyOverlay } from "@/components/ui/BusyOverlay";
import { MessageTemplatePreviewModal } from "./MessageTemplateModal";
import { MessageEditor } from "./MessageEditor";
import {
  type MessageTemplate,
  type MessageContent,
  getMessageTemplates,
  createMessageTemplate,
  updateMessageTemplate,
  setTemplateActive,
  lineMessageToContent,
  contentToLineMessage,
  textToContent,
} from "@/lib/message-templates";
import { INPUT_MAX_LENGTH } from "@/lib/input-validation";

type EditableSortOrder = 1 | 2 | 3;

/** テンプレート3（キャンセル完了）は text 型。利用する／しないは選ばない */
function isPlainTextTemplate(sortOrder: number): boolean {
  return sortOrder === 3;
}

export function MessageTemplatesSection() {
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingSortOrder, setEditingSortOrder] = useState<EditableSortOrder | null>(null);
  const [flash, setFlash] = useState<{ message: string; type: "success" | "error" } | null>(null);

  // 予約確定はテンプレート1か2のどちらか一方。3は常に有効
  const [activeSortOrder, setActiveSortOrder] = useState<1 | 2 | null>(null);
  const [savingActiveTemplate, setSavingActiveTemplate] = useState(false);

  // 編集状態
  const [content, setContent] = useState<MessageContent>([{ type: "text", content: "" }]);
  const [altText, setAltText] = useState("予約確定");
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    loadTemplates();
  }, []);

  useEffect(() => {
    if (flash) {
      const timer = setTimeout(() => setFlash(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [flash]);

  const dismissFlash = () => {
    setFlash(null);
  };

  const loadTemplates = async () => {
    try {
      setLoading(true);
      const data = await getMessageTemplates();
      setTemplates(data);
      // 有効なテンプレートを検出（sort_order=1または2のみ）
      const activeTemplate = data.find((t) => t.is_active && (t.sort_order === 1 || t.sort_order === 2));
      if (activeTemplate) {
        setActiveSortOrder(activeTemplate.sort_order as 1 | 2);
      } else {
        setActiveSortOrder(null);
      }
    } catch (error) {
      console.error("Failed to load templates:", error);
      setFlash({ message: `エラー: ${error instanceof Error ? error.message : "テンプレートの読み込みに失敗しました"}`, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (sortOrder: EditableSortOrder) => {
    const template = getTemplateForSortOrder(sortOrder);
    setEditingSortOrder(sortOrder);

    if (template) {
      const effectiveSortOrder = isPlainTextTemplate(sortOrder) ? 2 : sortOrder;
      const parsed = lineMessageToContent(template.message_json, effectiveSortOrder as 1 | 2);
      setContent(parsed.content);
      setAltText(parsed.altText || (sortOrder === 3 ? "キャンセル完了" : "予約確定"));
    } else {
      const defaultText = "【予約確定】\n{user_name}様\n\n予約日時: {reservation_date} {reservation_time}\n商品: {treatment_name}\n{treatment_quantity}\n価格: ¥{treatment_price}";

      setContent(textToContent(defaultText));
      setAltText("予約確定");
    }
  };

  const handleCancel = () => {
    setEditingSortOrder(null);
    setContent([{ type: "text", content: "" }]);
    setAltText("予約確定");
  };

  const handleSave = async () => {
    if (!editingSortOrder) {
      return;
    }

    // バリデーション
    if (editingSortOrder === 1) {
      // altTextが必須
      if (!altText.trim()) {
        setFlash({ message: "エラー: altTextを入力してください", type: "error" });
        return;
      }
      if (altText.trim().length > INPUT_MAX_LENGTH.messageTemplate.altText) {
        setFlash({ message: `エラー: altTextは${INPUT_MAX_LENGTH.messageTemplate.altText}文字以内で入力してください`, type: "error" });
        return;
      }
    }

    try {
      setSaving(true);

      const effectiveSortOrder = isPlainTextTemplate(editingSortOrder) ? 2 : editingSortOrder;
      const messageJson = contentToLineMessage(
        content,
        altText,
        effectiveSortOrder as 1 | 2
      );

      const template = getTemplateForSortOrder(editingSortOrder);
      if (template) {
        // Update existing template
        await updateMessageTemplate(template.id, {
          sort_order: editingSortOrder,
          message_json: messageJson,
          is_active: false, // 一時的に無効化（後で一括処理）
        });
      } else {
        // Create new template
        await createMessageTemplate(editingSortOrder, messageJson, false);
      }

      // テンプレート3は常に有効（利用する／しないは選ばない）
      if (isPlainTextTemplate(editingSortOrder)) {
        await setTemplateActive(editingSortOrder, true);
      } else {
        // sort_order=1または2の場合、選択されたテンプレートを有効にし、もう一方を無効にする
        if (activeSortOrder !== null) {
          // 選択されたテンプレートを有効化
          await setTemplateActive(activeSortOrder, true);
          // もう一方のテンプレートを無効化
          const otherSortOrder = activeSortOrder === 1 ? 2 : 1;
          await setTemplateActive(otherSortOrder, false);
        } else {
          // どちらも選択されていない場合は、両方無効化
          await setTemplateActive(1, false);
          await setTemplateActive(2, false);
        }
      }

      await loadTemplates();
      setFlash({ message: "テンプレートを保存しました", type: "success" });
      handleCancel();
    } catch (error) {
      console.error("Failed to save template:", error);
      setFlash({ message: `エラー: ${error instanceof Error ? error.message : "保存に失敗しました"}`, type: "error" });
    } finally {
      setSaving(false);
    }
  };

  const getTemplateForSortOrder = (sortOrder: EditableSortOrder): MessageTemplate | null => {
    // sortOrderを数値として比較（型の不一致を防ぐ）
    return templates.find((t) => Number(t.sort_order) === Number(sortOrder)) || null;
  };

  if (loading) {
    return (
      <Card>
        <div className="p-4 text-center text-slate-500">読み込み中...</div>
      </Card>
    );
  }

  return (
    <>
      <BusyOverlay active={saving || savingActiveTemplate} label="保存中..." />
      {flash ? (
        <div className="sticky top-3 z-40">
          <div className="mx-auto max-w-5xl px-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
              <div className="min-w-0 truncate">{flash.message}</div>
              <button
                type="button"
                onClick={dismissFlash}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                aria-label="閉じる"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <Card>
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">送信メッセージテンプレート管理</h2>
          </div>
          <p className="text-xs text-slate-500 mt-4">
            ※ 友だち登録したお客様にご予約の状況に合わせたメッセージを送ります。<br />
            新規の予約確定メッセージはテンプレート1/テンプレート2のいずれかを選択して使用します。有効にしたテンプレートが次回送信時に使用されます<br />
            予約変更の完了メッセージは、テンプレート1の保存内容を送ります。<br />
            予約キャンセル完了メッセージはテンプレート3で管理します。利用する／しないの選択はありません。<br />
          </p>
        </div>

        <div className="p-4 space-y-4">
          {([1, 2, 3] as const).map((sortOrder) => {
            const template = getTemplateForSortOrder(sortOrder);
            const isActive = template?.is_active || false;
            // 編集モードに入っているかどうか
            const isEditing = editingSortOrder === sortOrder;

            return (
              <div
                key={sortOrder}
                className="border border-slate-200 rounded-lg p-4 bg-slate-50"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-3">
                      {/* 予約確定メッセージ用のラジオボタン（sort_order=1と2のみ） */}
                      {(sortOrder === 1 || sortOrder === 2) && (
                        <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
                          <input
                            type="radio"
                            name="activeTemplate"
                            checked={activeSortOrder === sortOrder}
                            onChange={async () => {
                              const newActiveSortOrder = sortOrder as 1 | 2;
                              setActiveSortOrder(newActiveSortOrder);
                              try {
                                setSavingActiveTemplate(true);
                                setFlash(null);
                                // 選択されたテンプレートを有効化
                                await setTemplateActive(newActiveSortOrder, true);
                                // もう一方のテンプレートを無効化
                                const otherSortOrder = newActiveSortOrder === 1 ? 2 : 1;
                                await setTemplateActive(otherSortOrder, false);
                                // テンプレートを再読み込み
                                await loadTemplates();
                                setFlash({ message: `テンプレート${sortOrder}を有効にしました`, type: "success" });
                              } catch (error) {
                                console.error("Failed to save active template:", error);
                                setFlash({ message: `エラー: ${error instanceof Error ? error.message : "テンプレートの有効化に失敗しました"}`, type: "error" });
                                // エラー時は元の状態に戻す
                                await loadTemplates();
                              } finally {
                                setSavingActiveTemplate(false);
                              }
                            }}
                            disabled={savingActiveTemplate}
                            className="w-4 h-4 text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </label>
                      )}
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-700">テンプレート{sortOrder}</span>
                        <span className="text-xs text-slate-500">
                          {sortOrder === 1 && "（buttons型・予約確定メッセージ）"}
                          {sortOrder === 2 && "（text型・予約確定メッセージ）"}
                          {sortOrder === 3 && "（text型・キャンセル完了メッセージ）"}
                        </span>
                      </div>
                    </div>
                    {template && !isEditing && (
                      <div className="flex-shrink-0 ml-4">
                        {/* テンプレート型に合わせたプレビューイメージ */}
                        {sortOrder === 1 ? (
                          <div className="relative rounded-lg overflow-hidden border-2 border-blue-300" style={{
                            background: 'linear-gradient(180deg, #e3f2fd 0%, #bbdefb 50%, #90caf9 100%)',
                            width: '180px',
                            height: '120px',
                            padding: '10px',
                          }}>
                            <div className="relative flex justify-start h-full">
                              <div className="w-full rounded-2xl bg-white border border-slate-200 shadow-sm p-3 h-full flex flex-col">
                                <div className="flex-1 flex items-center justify-center">
                                  <div className="text-xs text-slate-500 text-center">メッセージテキスト</div>
                                </div>
                                <div className="space-y-1.5 pt-2 border-t border-slate-200">
                                  <div className="w-full px-2 py-1.5 text-[10px] font-medium text-blue-600 bg-blue-50 border border-blue-200 rounded text-center">
                                    ボタン1
                                  </div>
                                  <div className="w-full px-2 py-1.5 text-[10px] font-medium text-red-600 bg-red-50 border border-red-200 rounded text-center">
                                    ボタン2
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="relative rounded-lg overflow-hidden border-2 border-slate-300" style={{
                            background: 'linear-gradient(180deg, #e3f2fd 0%, #bbdefb 50%, #90caf9 100%)',
                            width: '180px',
                            height: '120px',
                            padding: '10px',
                          }}>
                            <div className="relative flex justify-start h-full">
                              <div className="w-full rounded-2xl bg-white border border-slate-200 shadow-sm p-3 h-full flex items-center justify-center">
                                <div className="text-xs text-slate-500 text-center">メッセージテキストのみ<br />（ボタンなし）</div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {isEditing ? (
                    <button
                      type="button"
                      onClick={handleCancel}
                      disabled={saving}
                      className="px-3 py-1.5 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      ❌ キャンセル
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleEdit(sortOrder)}
                      disabled={editingSortOrder !== null}
                      className="px-3 py-1.5 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {template ? "✏️ 編集" : "➕ 新規作成"}
                    </button>
                  )}
                </div>

                {template && !isEditing ? null : isEditing ? (
                  <div className="mt-4 space-y-4">
                    {/* sort_order=1の時のみaltTextを表示。3はtext型なので不要 */}
                    {sortOrder === 1 && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">
                          設定したaltTextが、LINE通知バナーに表示されます。（テンプレートの内容ではなく）
                        </label>
                        <input
                          type="text"
                          value={altText}
                          onChange={(e) => setAltText(e.target.value)}
                          maxLength={INPUT_MAX_LENGTH.messageTemplate.altText}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                          placeholder="予約確定"
                        />
                      </div>
                    )}

                    {/* 2行目: メッセージ本文（全幅） */}
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        メッセージ本文
                      </label>
                      <MessageEditor content={content} onChange={setContent} />
                    </div>

                    {sortOrder === 1 && (
                      <p className="text-sm text-slate-600">
                        変更ボタン「予約を変更」とキャンセルボタン「予約をキャンセル」が、このメッセージに付きます。
                      </p>
                    )}


                    {/* プレビューと保存ボタン */}
                    <div className="flex items-center justify-end gap-2 mt-4">
                      <button
                        type="button"
                        onClick={() => setShowPreview(true)}
                        className="px-3 py-1.5 text-sm font-medium text-purple-700 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100"
                      >
                        👁️ プレビュー
                      </button>
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        💾 保存
                      </button>
                    </div>

                  </div>
                ) : (
                  <div className="mt-3 text-sm text-slate-400">（未設定）</div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {showPreview && editingSortOrder && (
        <MessageTemplatePreviewModal
          content={content}
          altText={altText}
          sortOrder={isPlainTextTemplate(editingSortOrder) ? 2 : (editingSortOrder as 1 | 2)}
          onClose={() => setShowPreview(false)}
        />
      )}
    </>
  );
}

