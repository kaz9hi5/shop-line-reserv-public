# お客様画面 - 状態管理方法の提案

## 要件

1. **本番環境**: LINEアプリ内ブラウザで動作
2. **デバッグ環境**: 通常のWebブラウザ（Chrome、Safari等）で動作
3. **状態の保持**: 予約フロー中の選択状態を保持
4. **デバッグの利便性**: URLをコピーして共有・再現可能

## 提案: ハイブリッド方式（URLパラメータ + セッションストレージ + React Context）

### アーキテクチャ

```
┌─────────────────────────────────────────┐
│  React Context (UI更新用)               │
│  - リアクティブな状態管理                │
│  - コンポーネント間での状態共有          │
└─────────────────────────────────────────┘
           ↑ 同期 ↓
┌─────────────────────────────────────────┐
│  セッションストレージ (永続化)           │
│  - ページリロード時の復元用              │
│  - ブラウザバック時の復元用              │
└─────────────────────────────────────────┘
           ↑ 同期 ↓
┌─────────────────────────────────────────┐
│  URLパラメータ (LINEユーザーIDのみ)     │
│  - 必須パラメータ                        │
│  - デバッグ時の利便性                    │
└─────────────────────────────────────────┘
```

## 実装詳細

### 1. URLパラメータ（必須）

**保持するデータ:**

- `line_user_id`: LINEユーザーID（必須）

**理由:**

- LINEアプリから遷移する際に必須
- デバッグ時にURLをコピーして再現可能
- セキュリティ上、URLパラメータで渡すのが一般的

**例:**

```
/reserve?line_user_id=U1234567890abcdef
```

### 2. セッションストレージ（選択状態の永続化）

**保持するデータ:**

```typescript
interface ReservationState {
  lineUserId: string; // LINEユーザーID（URLパラメータから取得）
  treatmentId?: string; // 選択した商品ID
  date?: string; // 選択した日付（YYYY-MM-DD）
  time?: string; // 選択した時間（HH:mm）
  userName?: string; // 入力した名前
  timestamp: number; // 状態の更新時刻（有効期限チェック用）
}
```

**理由:**

- LINEアプリ内ブラウザでも利用可能
- ページリロード時に状態を復元可能
- ブラウザバック時に状態を保持
- タブを閉じると自動的に削除される（セキュリティ上安全）

**有効期限:**

- 30分間有効（`timestamp`で管理）
- 期限切れの場合は自動的にクリア

**キー名:**

```typescript
const STORAGE_KEY = "reservation_state";
```

### 3. React Context（UI更新用）

**目的:**

- リアクティブな状態管理
- コンポーネント間での状態共有
- UI更新のトリガー

**実装:**

```typescript
interface ReservationContextType {
  state: ReservationState;
  updateState: (updates: Partial<ReservationState>) => void;
  clearState: () => void;
  isComplete: boolean; // 商品・日付・時間がすべて選択されているか
}
```

**理由:**

- 状態変更時に自動的にUIが更新される
- コンポーネント間での状態共有が容易
- TypeScriptの型安全性を活用可能

## データフロー

### 1. 初期化（ページ読み込み時）

```
1. URLパラメータからline_user_idを取得
2. セッションストレージから状態を読み込み
3. 有効期限をチェック（30分以内か）
4. 有効な場合は状態を復元、無効な場合はクリア
5. React Contextに状態を設定
```

### 2. 状態更新時

```
1. React Contextの状態を更新
2. セッションストレージに保存
3. URLパラメータは更新しない（line_user_idのみ保持）
```

### 3. ページ遷移時

```
1. セッションストレージから状態を読み込み
2. React Contextに状態を設定
3. 必要に応じて画面を初期化
```

### 4. 予約完了時

```
1. セッションストレージをクリア
2. React Contextの状態をクリア
3. URLパラメータは保持（line_user_id）
```

## サーバー取得データ（営業日など）と状態管理

予約フローの **ReservationState（URL / セッションストレージ / Context）には含めない** データとして、営業日カレンダー用の `business_days` 取得がある。

### 方針

- **営業日はページ内のローカル state（または SWR 等）で保持**し、`getBusinessDays` 等で取得する。予約の選択状態（`treatmentId` / `date` / `time`）とは切り離す。
- **選択可能な日付の定義（方針A）**:
  - `business_days` はスタッフ別の行があるため、まず日付単位で `status=open` が1件以上ある日を候補とする。
  - 候補日ごとに、その日の営業時間ロジック＋空き枠判定ロジック（`getAvailableTimeSlots` + `checkReservationLimit`）を実行し、**1枠以上予約可能時間がある日だけ**カレンダーで選択可能にする。
  - 取得範囲の境界は JST の `YYYY-MM-DD` で揃える（`getBusinessDays` 内の範囲フィルタ）。
- **表示範囲（例: 現在表示中の2週間）に予約可能日が1日もない場合**:
  - 日付グリッドは出さず、案内文「申し訳ありません。営業日設定をおまちください」を表示する（曜日だけ・日付なしの空カレンダーを避ける）。
  - **予約可能日が無いからといって `ReservationState` をクリアしない**（商品選択は維持）。
- **取得エラー時**はコンソールログ等で扱い、必要なら別途トースト／エラー文言を検討する（本提案のスコープ外の場合は実装仕様書に追記する）。

## 実装例

### 1. Context Provider

```typescript
// web/src/contexts/ReservationContext.tsx
'use client';

import { createContext, useContext, useState, useEffect, useCallback } from 'react';

interface ReservationState {
  lineUserId: string;
  treatmentId?: string;
  date?: string;
  time?: string;
  userName?: string;
  timestamp: number;
}

interface ReservationContextType {
  state: ReservationState;
  updateState: (updates: Partial<ReservationState>) => void;
  clearState: () => void;
  isComplete: boolean;
}

const ReservationContext = createContext<ReservationContextType | undefined>(undefined);

const STORAGE_KEY = 'reservation_state';
const STATE_EXPIRY_MS = 30 * 60 * 1000; // 30分

export function ReservationProvider({
  children,
  initialLineUserId
}: {
  children: React.ReactNode;
  initialLineUserId: string;
}) {
  const [state, setState] = useState<ReservationState>(() => {
    // 初期化: セッションストレージから復元
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem(STORAGE_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as ReservationState;
          // 有効期限チェック
          const now = Date.now();
          if (parsed.timestamp && (now - parsed.timestamp) < STATE_EXPIRY_MS) {
            // LINEユーザーIDが一致するか確認
            if (parsed.lineUserId === initialLineUserId) {
              return parsed;
            }
          }
        } catch (e) {
          // パースエラーは無視
        }
      }
    }
    // デフォルト状態
    return {
      lineUserId: initialLineUserId,
      timestamp: Date.now()
    };
  });

  // セッションストレージに保存
  const saveToStorage = useCallback((newState: ReservationState) => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(newState));
    }
  }, []);

  // 状態更新
  const updateState = useCallback((updates: Partial<ReservationState>) => {
    setState(prev => {
      const newState = {
        ...prev,
        ...updates,
        timestamp: Date.now()
      };
      saveToStorage(newState);
      return newState;
    });
  }, [saveToStorage]);

  // 状態クリア
  const clearState = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem(STORAGE_KEY);
    }
    setState({
      lineUserId: initialLineUserId,
      timestamp: Date.now()
    });
  }, [initialLineUserId]);

  // 完了状態の判定
  const isComplete = Boolean(
    state.treatmentId &&
    state.date &&
    state.time
  );

  return (
    <ReservationContext.Provider value={{
      state,
      updateState,
      clearState,
      isComplete
    }}>
      {children}
    </ReservationContext.Provider>
  );
}

export function useReservation() {
  const context = useContext(ReservationContext);
  if (!context) {
    throw new Error('useReservation must be used within ReservationProvider');
  }
  return context;
}
```

### 2. ページでの使用例

```typescript
// web/src/app/reserve/page.tsx
'use client';

import { useSearchParams } from 'next/navigation';
import { ReservationProvider, useReservation } from '@/contexts/ReservationContext';

export default function ReservePage() {
  const searchParams = useSearchParams();
  const lineUserId = searchParams.get('line_user_id');

  if (!lineUserId) {
    return <div>LINEユーザーIDが取得できませんでした</div>;
  }

  return (
    <ReservationProvider initialLineUserId={lineUserId}>
      <ReservePageContent />
    </ReservationProvider>
  );
}

function ReservePageContent() {
  const { state, updateState, isComplete } = useReservation();

  // 商品選択
  const handleTreatmentSelect = (treatmentId: string) => {
    updateState({ treatmentId });
  };

  // 日付選択
  const handleDateSelect = (date: string) => {
    updateState({ date });
  };

  // 時間選択
  const handleTimeSelect = (time: string) => {
    updateState({ time });
  };

  return (
    <div>
      {/* 商品選択セクション */}
      {!state.treatmentId && <TreatmentSelector onSelect={handleTreatmentSelect} />}

      {/* 日付選択セクション */}
      {state.treatmentId && !state.date && (
        <DateSelector onSelect={handleDateSelect} />
      )}

      {/* 時間選択セクション */}
      {state.treatmentId && state.date && !state.time && (
        <TimeSelector
          treatmentId={state.treatmentId}
          date={state.date}
          onSelect={handleTimeSelect}
        />
      )}

      {/* 次へボタン */}
      {isComplete && (
        <button onClick={() => router.push('/reserve/name')}>
          次へ
        </button>
      )}
    </div>
  );
}
```

## デバッグ時の利便性

### 1. URLの共有

デバッグ時に、以下のURLをコピーして共有可能：

```
http://localhost:3000/reserve?line_user_id=U1234567890abcdef
```

### 2. 状態の確認

ブラウザの開発者ツールでセッションストレージを確認可能：

```javascript
// ブラウザコンソールで実行
JSON.parse(sessionStorage.getItem("reservation_state"));
```

### 3. 状態のリセット

デバッグ時に状態をリセット可能：

```javascript
// ブラウザコンソールで実行
sessionStorage.removeItem("reservation_state");
location.reload();
```

## メリット・デメリット

### メリット

1. **LINEアプリ内ブラウザ対応**: セッションストレージはLINEアプリ内ブラウザでも利用可能
2. **デバッグの利便性**: URLパラメータでLINEユーザーIDを指定可能
3. **状態の永続化**: ページリロード時にも状態を復元可能
4. **セキュリティ**: タブを閉じると自動的に削除される
5. **リアクティブ**: React ContextでUIが自動的に更新される

### デメリット

1. **実装の複雑さ**: 3つの仕組みを組み合わせる必要がある
2. **同期の必要性**: 状態を3箇所で管理するため、同期ロジックが必要

## 代替案との比較

### 案1: URLパラメータのみ

**メリット:**

- シンプル
- デバッグ時にURLをコピーして再現可能

**デメリット:**

- URLが長くなる可能性がある
- ブラウザの履歴に残る（セキュリティ上の懸念）

### 案2: セッションストレージのみ

**メリット:**

- URLがシンプル
- 状態の永続化が可能

**デメリット:**

- デバッグ時にURLをコピーしても状態が再現できない
- LINEユーザーIDの受け渡しが困難

### 案3: React Contextのみ

**メリット:**

- シンプル
- リアクティブ

**デメリット:**

- ページリロード時に状態が失われる
- ブラウザバック時に状態が失われる

## 推奨: ハイブリッド方式

上記の3つの方式を組み合わせたハイブリッド方式を推奨します。

**理由:**

1. LINEアプリ内ブラウザでも動作する
2. デバッグ時にURLをコピーして再現可能
3. ページリロード時にも状態を復元可能
4. セキュリティ上の懸念が少ない

---

**作成日**: 2026年1月26日
**バージョン**: 1.0
