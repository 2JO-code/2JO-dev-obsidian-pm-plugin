import { describe, expect, it } from 'vitest';
import type { WorkSlot } from '../model';
import { TABLE_SPEC } from '../parse/bodyTables';
import { applyTableEdits } from '../write/markdownTable';
import { slotEdits, slotMoveError, slotRows, validateSlot, worklogActualChanges, type SlotDraft } from './workSlots';
import { worklogRows } from './worklogTable';

const U = '0192f3a0-1234-7abc-8def-0123456789ab';
const TASK = `TASK-${U}`;
const TASK2 = `TASK-0192f3a0-1234-7abc-8def-0123456789ac`;
const title = (id: string) => (id === TASK ? 'モデリング' : '');

const slot = (date: string, start: string, end: string, task = TASK, line = 0): WorkSlot => ({ line, date, start, end, task, memo: '' });
const draft = (start: number, end: number, task = TASK): SlotDraft => ({ date: '2026-11-04', start, end, task, memo: '' });

const content = [
	'## 作業ログ',
	'| 日付 | タスク | 予定(h) | 実績(h) | メモ |',
	'| --- | --- | --- | --- | --- |',
	`| 2026-11-04 | [[${TASK}\\|モデリング]] | 4 | 3 | 作業中 |`,
	'',
	'## 作業時間',
	'| 日付 | 開始 | 終了 | タスク | メモ |',
	'| --- | --- | --- | --- | --- |',
	`| 2026-11-03 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] |  |`,
	`| 2026-11-04 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] | 朝 |`,
	`| 2026-11-05 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] |  |`,
	'',
].join('\n');

const slotTable = (text: string) => {
	const lines = text.split('\n');
	const head = lines.indexOf('## 作業時間');
	return lines.slice(head + 3).filter((l) => l !== '');
};

describe('作業時間の検証', () => {
	const label = () => 'モデリング';
	it('タスク・刻み・前後を確かめる', () => {
		expect(validateSlot(draft(540, 600, ''), [], label)).toEqual(['タスクを選んでください']);
		expect(validateSlot(draft(545, 600), [], label)).toEqual(['時刻は0:00〜24:00の15分刻みにしてください']);
		expect(validateSlot(draft(600, 600), [], label)).toEqual(['終了は開始より後にしてください']);
	});

	it('同じ日のほかの作業時間と重なれば誤り。接するだけならよい', () => {
		const others = [slot('2026-11-04', '10:00', '11:00')];
		expect(validateSlot(draft(540, 600), others, label)).toEqual([]);
		expect(validateSlot(draft(540, 615), others, label)).toEqual(['ほかの作業時間（10:00〜11:00 モデリング）と重なっています']);
	});
});

describe('作業時間の表の書き換え', () => {
	const rows = slotRows(content);
	const write = (edits: ReturnType<typeof slotEdits>) => applyTableEdits(content, TABLE_SPEC.slots, 'date', rows.snapshot, edits);

	it('足した作業時間は日付の順の位置に入れ、ほかの行は変えない', () => {
		const out = write(slotEdits(rows.rows, undefined, { ...draft(780, 840), memo: '午後' }, title));
		expect(slotTable(out)).toEqual([
			`| 2026-11-03 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] |  |`,
			`| 2026-11-04 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] | 朝 |`,
			`| 2026-11-04 | 13:00 | 14:00 | [[${TASK}\\|モデリング]] | 午後 |`,
			`| 2026-11-05 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] |  |`,
		]);
	});

	it('変えた作業時間はその行だけを書き換える', () => {
		const original = { ...slot('2026-11-04', '9:00', '10:00', TASK, 9), memo: '朝' };
		const out = write(slotEdits(rows.rows, original, { ...draft(540, 630), memo: '朝' }, title));
		expect(slotTable(out)[1]).toBe(`| 2026-11-04 | 9:00 | 10:30 | [[${TASK}\\|モデリング]] | 朝 |`);
	});

	it('消した作業時間は行を消す', () => {
		const out = write(slotEdits(rows.rows, slot('2026-11-04', '9:00', '10:00', TASK, 9), undefined, title));
		expect(slotTable(out)).toHaveLength(2);
	});

	it('画面に出したあとに行が変わっていたら書かない', () => {
		expect(() => slotEdits(rows.rows, slot('2026-11-04', '9:00', '11:00', TASK, 9), undefined, title)).toThrow(/変わっています/);
	});

	it('表が無ければ末尾に足す', () => {
		const text = '## 作業ログ\n| 日付 | タスク | 予定(h) | 実績(h) | メモ |\n| --- | --- | --- | --- | --- |\n';
		const out = applyTableEdits(text, TABLE_SPEC.slots, 'date', null, slotEdits([], undefined, draft(540, 600), title));
		expect(out).toContain(`## 作業時間\n| 日付 | 開始 | 終了 | タスク | メモ |\n| --- | --- | --- | --- | --- |\n| 2026-11-04 | 9:00 | 10:00 | [[${TASK}\\|モデリング]] |  |`);
	});
});

describe('作業ログの実績への反映', () => {
	const rows = worklogRows(content).rows;

	it('その日・タスクの作業時間の合計を実績にし、予定はそのまま', () => {
		const slots = [slot('2026-11-04', '9:00', '10:00'), slot('2026-11-04', '13:00', '14:30')];
		expect(worklogActualChanges(['2026-11-04'], [TASK], slots, rows)).toEqual([{ date: '2026-11-04', task: TASK, planned: '4', actual: '2.5' }]);
	});

	it('作業時間が無くなったタスクは実績を空にする。記録の無いタスクは足す', () => {
		const slots = [slot('2026-11-04', '9:00', '10:00', TASK2)];
		expect(worklogActualChanges(['2026-11-04'], [TASK, TASK2], slots, rows)).toEqual([
			{ date: '2026-11-04', task: TASK, planned: '4', actual: '' },
			{ date: '2026-11-04', task: TASK2, planned: '', actual: '1' },
		]);
	});

	it('実績が同じなら変えない', () => {
		const slots = [slot('2026-11-04', '9:00', '12:00')];
		expect(worklogActualChanges(['2026-11-04'], [TASK], slots, rows)).toEqual([]);
	});

	it('別の日へ移したら、元の日と移した先の日の両方を直す', () => {
		const slots = [slot('2026-11-04', '9:00', '11:00'), slot('2026-11-05', '9:00', '10:00')];
		expect(worklogActualChanges(['2026-11-04', '2026-11-05'], [TASK], slots, rows)).toEqual([
			{ date: '2026-11-04', task: TASK, planned: '4', actual: '2' },
			{ date: '2026-11-05', task: TASK, planned: '', actual: '1' },
		]);
	});
});

describe('別の日へ移す', () => {
	it('同じ月の中なら移せる', () => {
		expect(slotMoveError('2026-11-04', '2026-11-05')).toBeUndefined();
	});

	it('月をまたぐ日へは移さない', () => {
		expect(slotMoveError('2026-11-30', '2026-12-01')).toMatch(/月をまたいでは移せません/);
	});
});
