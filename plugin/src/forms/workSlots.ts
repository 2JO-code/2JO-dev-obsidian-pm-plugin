import { monthOfDate } from '../calc/dates';
import { clockText, DAY_MINUTES, SLOT_STEP, slotHoursByKey, slotMinutes } from '../calc/workSlots';
import { EMPTY_HOURS, gridKey, normalizeHours, type GridHours } from '../calc/worklogCells';
import type { IsoDate, NoteId, WorkSlot } from '../model';
import { TABLE_SPEC } from '../parse/bodyTables';
import { parseHours, parseLinkId } from '../parse/values';
import { tableCell, type TableEdit } from '../write/markdownTable';
import { link } from './formValues';
import { linkCell, readRows, type TableRows } from './tableRows';
import type { GridChange } from './worklogGrid';
import type { WorklogRow } from './worklogTable';

/** 作業カレンダーの作業時間の入力：検証・作業時間の表と作業ログの表の書き換え（設計書 9.17） */

/** 画面で決めた作業時間。時刻は0時からの分 */
export interface SlotDraft {
	date: IsoDate;
	start: number;
	end: number;
	task: NoteId;
	memo: string;
}

/** 作業時間の表の1行（書き換え用。値は表の文字のまま） */
export interface SlotRow {
	line: number;
	date: string;
	start: string;
	end: string;
	/** タスクの ID。読めない値は元の文字列のまま */
	task: string;
	memo: string;
}

export function slotRows(content: string): TableRows<SlotRow> {
	return readRows(content, TABLE_SPEC.slots, (get, line) => ({
		line,
		date: get('date').trim(),
		start: get('start').trim(),
		end: get('end').trim(),
		task: link(get('task'), 'task'),
		memo: get('memo'),
	}));
}

/**
 * 作業時間の誤り。others は同じ日の、ほかの作業時間（重なりを調べる）
 * @param label タスクの名前
 */
export function validateSlot(draft: SlotDraft, others: readonly WorkSlot[], label: (task: NoteId) => string): string[] {
	const errors: string[] = [];
	if (draft.task === '') errors.push('タスクを選んでください');
	const step = (m: number) => Number.isInteger(m) && m % SLOT_STEP === 0 && m >= 0 && m <= DAY_MINUTES;
	if (!step(draft.start) || !step(draft.end)) errors.push('時刻は0:00〜24:00の15分刻みにしてください');
	else if (draft.end <= draft.start) errors.push('終了は開始より後にしてください');
	else {
		for (const o of others) {
			const { start, end } = slotMinutes(o);
			if (start < draft.end && draft.start < end) errors.push(`ほかの作業時間（${o.start}〜${o.end} ${label(o.task)}）と重なっています`);
		}
	}
	return errors;
}

/** 作業時間を別の日へ移せないときの理由。月をまたぐと書くファイルが2つになるため移さない（設計書 9.17） */
export function slotMoveError(from: IsoDate, to: IsoDate): string | undefined {
	return monthOfDate(from) === monthOfDate(to) ? undefined : '作業時間は月をまたいでは移せません。入力画面で消してから、移す先で足してください';
}

/** 表の行が、読み込んだときの作業時間と同じか（開いたあとにほかで変わっていないか） */
function sameSlot(row: SlotRow, slot: WorkSlot): boolean {
	return row.date === slot.date && row.start === slot.start && row.end === slot.end && parseLinkId(row.task, 'task') === slot.task;
}

/**
 * 1つの作業時間の追加・変更・削除を、作業時間の表の書き換えにする。ほかの行は1文字も変えない。
 * original は変える・消す作業時間（追加なら無し）、next は新しい値（削除なら無し）
 */
export function slotEdits(rows: readonly SlotRow[], original: WorkSlot | undefined, next: SlotDraft | undefined, title: (id: string) => string): TableEdit[] {
	const target = original ? rows.find((r) => r.line === original.line) : undefined;
	if (original && (!target || !sameSlot(target, original))) {
		throw new Error('作業時間が、画面に出したあとに変わっています。表示を新しくしてからやり直してください');
	}
	const cells = (d: SlotDraft, memo: string) => ({
		date: d.date,
		start: clockText(d.start),
		end: clockText(d.end),
		task: linkCell(d.task, 'task', title),
		memo: tableCell(memo),
	});
	const edits: TableEdit[] = [];
	for (const row of rows) {
		if (row !== target) {
			edits.push({ line: row.line, changed: false, cells: {} });
			continue;
		}
		if (next) edits.push({ line: row.line, changed: true, cells: cells(next, next.memo) });
	}
	if (next && !target) edits.push({ changed: true, cells: cells(next, next.memo) });
	return edits;
}

/**
 * 作業時間の合計を、作業ログの実績にする変更（設計書 9.17）。
 * dates×tasks の日付・タスクごとに、実績＝その日の作業時間の合計。予定は今の作業ログの値のまま。値が同じなら変えない
 * @param slots 書き換えたあとの作業時間
 */
export function worklogActualChanges(dates: readonly IsoDate[], tasks: readonly NoteId[], slots: readonly WorkSlot[], rows: readonly WorklogRow[]): GridChange[] {
	const sums = slotHoursByKey(slots.filter((s) => dates.includes(s.date)));
	const current = new Map<string, { planned: number; actual: number }>();
	for (const row of rows) {
		const key = gridKey(row.date.trim(), row.task);
		const sum = current.get(key) ?? { planned: 0, actual: 0 };
		sum.planned += parseHours(row.planned.trim() === '' ? '0' : row.planned) ?? 0;
		sum.actual += parseHours(row.actual.trim() === '' ? '0' : row.actual) ?? 0;
		current.set(key, sum);
	}
	const changes: GridChange[] = [];
	for (const date of new Set(dates)) {
		for (const task of new Set(tasks)) {
			const key = gridKey(date, task);
			const now = current.get(key);
			const before: GridHours = now ? { planned: normalizeHours(String(now.planned)), actual: normalizeHours(String(now.actual)) } : EMPTY_HOURS;
			const actual = normalizeHours(String(sums.get(key) ?? 0));
			if (actual === before.actual) continue;
			changes.push({ date, task, planned: before.planned, actual });
		}
	}
	return changes;
}
