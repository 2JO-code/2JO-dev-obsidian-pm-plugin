import { describe, expect, it } from 'vitest';
import type { Attendance } from '../model';
import { TABLE_SPEC } from '../parse/bodyTables';
import { applyTableEdits } from '../write/markdownTable';
import { attendanceEdits, attendanceRows, validateAttendance } from './attendance';

const content = [
	'## 作業ログ',
	'| 日付 | タスク | 予定(h) | 実績(h) | メモ |',
	'| --- | --- | --- | --- | --- |',
	'',
	'## 勤怠',
	'| 日付 | 出勤 | 退勤 |',
	'| --- | --- | --- |',
	'| 2026-11-03 | 9:00 | 18:00 |',
	'| 2026-11-05 |  | 17:30 |',
	'',
].join('\n');

const shown = (date: string, clockIn: string, clockOut: string, line: number): Attendance => ({ line, date, clockIn, clockOut });

describe('出勤・退勤の検証', () => {
	it('刻みと前後を確かめる。片方だけならよい', () => {
		expect(validateAttendance({ clockIn: 540, clockOut: null })).toEqual([]);
		expect(validateAttendance({ clockIn: 545, clockOut: null })).toEqual(['時刻は0:00〜24:00の15分刻みにしてください']);
		expect(validateAttendance({ clockIn: 600, clockOut: 600 })).toEqual(['退勤は出勤より後にしてください']);
	});
});

describe('勤怠の表の書き換え', () => {
	const rows = attendanceRows(content);
	const write = (edits: ReturnType<typeof attendanceEdits>) => applyTableEdits(content, TABLE_SPEC.attendance, 'date', rows.snapshot, edits);
	const table = (text: string) => {
		const lines = text.split('\n');
		return lines.slice(lines.indexOf('## 勤怠') + 3).filter((l) => l !== '');
	};

	it('足した日は日付の順の位置に入れ、ほかの行は変えない', () => {
		const out = write(attendanceEdits(rows.rows, '2026-11-04', undefined, { clockIn: 540, clockOut: null }));
		expect(table(out)).toEqual(['| 2026-11-03 | 9:00 | 18:00 |', '| 2026-11-04 | 9:00 |  |', '| 2026-11-05 |  | 17:30 |']);
	});

	it('変える日の行だけを書き換える', () => {
		const out = write(attendanceEdits(rows.rows, '2026-11-05', shown('2026-11-05', '', '17:30', 8), { clockIn: 555, clockOut: 1050 }));
		expect(table(out)).toEqual(['| 2026-11-03 | 9:00 | 18:00 |', '| 2026-11-05 | 9:15 | 17:30 |']);
	});

	it('両方無くすと行を消す', () => {
		const out = write(attendanceEdits(rows.rows, '2026-11-03', shown('2026-11-03', '9:00', '18:00', 7), { clockIn: null, clockOut: null }));
		expect(table(out)).toEqual(['| 2026-11-05 |  | 17:30 |']);
	});

	it('画面に出したあとに行が変わっていたら止める', () => {
		expect(() => attendanceEdits(rows.rows, '2026-11-03', shown('2026-11-03', '9:00', '17:00', 7), { clockIn: 540, clockOut: 1080 })).toThrow(/変わっています/);
		expect(() => attendanceEdits(rows.rows, '2026-11-03', undefined, { clockIn: 540, clockOut: null })).toThrow(/変わっています/);
	});

	it('表が無ければ末尾に作る', () => {
		const text = '## 作業ログ\n| 日付 | タスク | 予定(h) | 実績(h) | メモ |\n| --- | --- | --- | --- | --- |\n';
		const out = applyTableEdits(text, TABLE_SPEC.attendance, 'date', null, attendanceEdits([], '2026-11-04', undefined, { clockIn: null, clockOut: 1080 }));
		expect(out.endsWith('## 勤怠\n| 日付 | 出勤 | 退勤 |\n| --- | --- | --- |\n| 2026-11-04 |  | 18:00 |\n')).toBe(true);
	});
});
