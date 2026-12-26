import { useState } from 'react';
import type { MergeResult, Recipe } from '../core';
import { ask } from './engine';
import { Balance } from './Result';

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

interface Props { result: MergeResult; recipeName: string; onReview(): void; onSaveRecipe(name: string): Recipe; onError(message: string): void }

export function Save({ result: r, recipeName, onReview, onSaveRecipe, onError }: Props) {
  const [name, setName] = useState(recipeName);
  const [saved, setSaved] = useState<Recipe | null>(null);
  const [busy, setBusy] = useState(false);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  async function save() {
    setBusy(true);
    try {
      const bytes = await ask({ type: 'write', result: r });
      download(`합친 결과 ${stamp}.xlsx`, bytes as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } catch (e) { onError((e as Error).message); }
    setBusy(false);
  }

  return (
    <>
      <header>
        <h2>엑셀 파일 하나로 받으세요</h2>
        <Balance r={r} />
        <p>결과, 확인할 목록, 변경 로그가 시트 세 개로 들어갑니다. 고친 값 {r.changes.length.toLocaleString()}개의 전과 후도 모두 적혀 있어요.</p>
      </header>
      <div className="row">
        <button className="main big" disabled={busy} onClick={save}>{busy ? '만드는 중' : '엑셀 받기'}</button>
        {r.review.length > 0 && <button onClick={onReview}>남은 {r.review.length.toLocaleString()}행 확인하기</button>}
      </div>
      <section className="recipe">
        <h3>다음에도 같은 방식으로 합치려면</h3>
        <p>짝지은 열과 종류를 레시피로 저장해 두면 다음 달 파일에 그대로 쓸 수 있어요. 데이터는 담기지 않습니다.</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) setSaved(onSaveRecipe(name.trim())); }}>
          <input value={name} placeholder="예: 월별 주문" aria-label="레시피 이름" onChange={(e) => { setName(e.target.value); setSaved(null); }} />
          <button disabled={!name.trim() || !!saved}>{saved ? '저장했어요' : '이 브라우저에 저장'}</button>
          {saved && <button type="button" onClick={() => download(`${name.trim()}.json`, JSON.stringify(saved, null, 2), 'application/json')}>파일로도 받기</button>}
        </form>
      </section>
    </>
  );
}
