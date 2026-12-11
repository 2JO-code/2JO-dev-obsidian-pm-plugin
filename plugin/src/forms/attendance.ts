import { clockText, DAY_MINUTES, SLOT_STEP, type ClockTimes } from '../calc/workSlots';
import type { Attendance, IsoDate } from '../model';
import { TABLE_SPEC } from '../parse/bodyTables';
import type { TableEdit } from '../write/markdownTable';
import { readRows, type TableRows } from './tableRows';

/** 作業カレンダーの出勤・退勤の入力：検証・勤怠の表の書き換え（設計書 9.17） */

/** 勤怠の表の1行（書き換え用。値は表の文字のまま） */
export interface AttendanceRow {
	line: number;
	date: string;
	clockIn: string;
	clockOut: string;
}

export function attendanceRows(content: string): TableRows<AttendanceRow> {
	return readRows(content, TABLE_SPEC.attendance, (get, line) => ({
		line,
		date: get('date').trim(),
		clockIn: get('clockIn').trim(),
		clockOut: get('clockOut').trim(),
	}));
}

/** 出勤・退勤の誤り */
export function validateAttendance(times: ClockTimes): string[] {
	const step = (m: number | null) => m === null || (Number.isInteger(m) && m % SLOT_STEP === 0 && m >= 0 && m <= DAY_MINUTES);
	if (!step(times.clockIn) || !step(times.clockOut)) return ['時刻は0:00〜24:00の15分刻みにしてください'];
	if (times.clockIn !== null && times.clockOut !== null && times.clockOut <= times.clockIn) return ['退勤は出勤より後にしてください'];
	return [];
}

/**
 * その日の勤怠の追加・変更・削除を、勤怠の表の書き換えにする。ほかの行は1文字も変えない。
 * original は画面に出したときの勤怠（無ければ追加）。出勤・退勤が両方無ければ行を消す
 */
export function attendanceEdits(rows: readonly AttendanceRow[], date: IsoDate, original: Attendance | undefined, next: ClockTimes): TableEdit[] {
	const target = rows.find((r) => r.date === date);
	const same = original ? target?.line === original.line && target.clockIn === original.clockIn && target.clockOut === original.clockOut : !target;
	if (!same) throw new Error('勤怠が、画面に出したあとに変わっています。表示を新しくしてからやり直してください');
	const remove = next.clockIn === null && next.clockOut === null;
	const cells = {
		date,
		clockIn: next.clockIn === null ? '' : clockText(next.clockIn),
		clockOut: next.clockOut === null ? '' : clockText(next.clockOut),
	};
	const edits: TableEdit[] = [];
	for (const row of rows) {
		if (row !== target) edits.push({ line: row.line, changed: false, cells: {} });
		else if (!remove) edits.push({ line: row.line, changed: true, cells });
	}
	if (!target && !remove) edits.push({ changed: true, cells });
	return edits;
}
