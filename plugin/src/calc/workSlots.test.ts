import { describe, expect, it } from 'vitest';
import { worklog } from './testData';
import {
	attendanceMinutes,
	dutyOf,
	calendarDates,
	clockText,
	countOutside,
	DEFAULT_HOUR_RANGE,
	isInHourRange,
	memberAttendance,
	memberSlots,
	overwrittenActuals,
	parseHourRange,
	slotHours,
	slotHoursByKey,
	slotLanes,
	slotMismatches,
	snapMinutes,
} from './workSlots';
import type { WorkSlot } from '../model';

const U = '0192f3a0-1234-7abc-8def-0123456789ab';
const TASK = `TASK-${U}`;
const TASK2 = `TASK-0192f3a0-1234-7abc-8def-0123456789ac`;
const USER = `USER-${U}`;
const USER2 = `USER-0192f3a0-1234-7abc-8def-0123456789ac`;

const slot = (date: string, start: string, end: string, task = TASK, line = 0): WorkSlot => ({ line, date, start, end, task, memo: '' });

describe('時刻', () => {
	it('分を H:MM にする', () => {
		expect(clockText(570)).toBe('9:30');
		expect(clockText(0)).toBe('0:00');
		expect(clockText(1440)).toBe('24:00');
	});

	it('刻みにそろえ、0〜24:00 に収める', () => {
		expect(snapMinutes(547)).toBe(540);
		expect(snapMinutes(553)).toBe(555);
		expect(snapMinutes(-20)).toBe(0);
		expect(snapMinutes(1500)).toBe(1440);
	});

	it('作業時間の長さ(h)', () => {
		expect(slotHours(slot('2026-11-04', '9:00', '10:45'))).toBe(1.75);
	});
});

describe('表示の範囲', () => {
	it('読めない値は初めの範囲（9〜18時）', () => {
		expect(parseHourRange(undefined)).toEqual(DEFAULT_HOUR_RANGE);
		expect(parseHourRange({ start: 10, end: 8 })).toEqual(DEFAULT_HOUR_RANGE);
		expect(parseHourRange({ start: 7, end: 22 })).toEqual({ start: 7, end: 22 });
	});

	it('範囲に少しも入らない作業時間を数える', () => {
		const slots = [slot('2026-11-04', '7:00', '9:00'), slot('2026-11-04', '8:00', '9:30'), slot('2026-11-04', '18:00', '19:00')];
		expect(countOutside(slots, { start: 9, end: 18 })).toBe(2);
	});

	it('時刻が範囲に入るか（始まりと終わりちょうどは入れる）', () => {
		const range = { start: 9, end: 18 };
		expect(isInHourRange(540, range)).toBe(true);
		expect(isInHourRange(1080, range)).toBe(true);
		expect(isInHourRange(539, range)).toBe(false);
		expect(isInHourRange(1081, range)).toBe(false);
	});
});

describe('並べる日', () => {
	const isWorkday = (d: string) => !['2026-11-07', '2026-11-08', '2026-11-03'].includes(d);
	it('週の稼働日と、作業時間のある休日', () => {
		expect(calendarDates('2026-11-02', isWorkday, new Set(['2026-11-07']), false)).toEqual([
			'2026-11-02',
			'2026-11-04',
			'2026-11-05',
			'2026-11-06',
			'2026-11-07',
		]);
	});

	it('休日も表示なら7日すべて', () => {
		expect(calendarDates('2026-11-02', isWorkday, new Set(), true)).toHaveLength(7);
	});
});

describe('メンバーの作業時間', () => {
	it('その人・その日付だけを、日付と開始の順に並べる。月をまたいでもよい', () => {
		const a = { ...worklog(USER, '2026-11', []), slots: [slot('2026-11-30', '13:00', '14:00'), slot('2026-11-30', '9:00', '10:00')] };
		const b = { ...worklog(USER, '2026-12', []), slots: [slot('2026-12-01', '9:00', '10:00')] };
		const other = { ...worklog(USER2, '2026-11', []), slots: [slot('2026-11-30', '9:00', '10:00')] };
		const result = memberSlots([b, a, other], USER, ['2026-11-30', '2026-12-01']);
		expect(result.map((s) => `${s.date} ${s.start}`)).toEqual(['2026-11-30 9:00', '2026-11-30 13:00', '2026-12-01 9:00']);
	});

	it('日付・タスクごとに合計する', () => {
		const sums = slotHoursByKey([slot('2026-11-04', '9:00', '10:00'), slot('2026-11-04', '13:00', '13:30'), slot('2026-11-04', '10:00', '11:00', TASK2)]);
		expect(sums.get(`2026-11-04 ${TASK}`)).toBe(1.5);
		expect(sums.get(`2026-11-04 ${TASK2}`)).toBe(1);
	});
});

describe('重なりの段', () => {
	it('重ならなければ1段', () => {
		expect(slotLanes([slot('d', '9:00', '10:00'), slot('d', '10:00', '11:00')])).toEqual([
			{ lane: 0, lanes: 1 },
			{ lane: 0, lanes: 1 },
		]);
	});

	it('重なる組は横に並べ、組ごとに段の数を持つ', () => {
		const result = slotLanes([slot('d', '9:00', '11:00'), slot('d', '10:00', '12:00'), slot('d', '11:00', '12:00'), slot('d', '13:00', '14:00')]);
		expect(result).toEqual([
			{ lane: 0, lanes: 2 },
			{ lane: 1, lanes: 2 },
			{ lane: 0, lanes: 2 },
			{ lane: 0, lanes: 1 },
		]);
	});
});

describe('作業ログの実績とのずれ', () => {
	const entry = (date: string, actual: number, task = TASK) => ({ date, task, actual });
	const dates = ['2026-11-04', '2026-11-05'];

	it('作業時間の無い実績、作業時間より多い・少ない実績を出す。合っていれば出さない', () => {
		const entries = [entry('2026-11-04', 3), entry('2026-11-04', 1, TASK2), entry('2026-11-05', 1)];
		const slots = [slot('2026-11-04', '9:00', '10:00'), slot('2026-11-04', '10:00', '11:00', TASK2), slot('2026-11-05', '9:00', '11:00')];
		expect(slotMismatches(entries, slots, dates)).toEqual([
			{ date: '2026-11-04', task: TASK, actual: 3, slotted: 1 },
			{ date: '2026-11-05', task: TASK, actual: 1, slotted: 2 },
		]);
	});

	it('同じ日・タスクの行は合算し、範囲の外の日は見ない', () => {
		const entries = [entry('2026-11-04', 0.5), entry('2026-11-04', 0.5), entry('2026-11-06', 2)];
		expect(slotMismatches(entries, [slot('2026-11-04', '9:00', '10:00')], dates)).toEqual([]);
	});

	it('作業時間はあるのに実績が無いものも出す', () => {
		expect(slotMismatches([], [slot('2026-11-04', '9:00', '9:30')], dates)).toEqual([{ date: '2026-11-04', task: TASK, actual: 0, slotted: 0.5 }]);
	});
});

describe('上書きされる実績', () => {
	const entry = (date: string, actual: number, task = TASK) => ({ date, task, actual });

	it('作業時間とずれていた実績が変わるなら出す', () => {
		const after = [slot('2026-11-04', '9:00', '10:00')];
		expect(overwrittenActuals([entry('2026-11-04', 3)], [], after, ['2026-11-04'], [TASK])).toEqual([{ date: '2026-11-04', task: TASK, from: 3, to: 1 }]);
	});

	it('作業時間どおりの実績は、作業時間に合わせて変わっても出さない', () => {
		const before = [slot('2026-11-04', '9:00', '10:00')];
		const after = [slot('2026-11-04', '9:00', '11:00')];
		expect(overwrittenActuals([entry('2026-11-04', 1)], before, after, ['2026-11-04'], [TASK])).toEqual([]);
	});

	it('書いたあとに実績と同じになるなら出さない', () => {
		const after = [slot('2026-11-04', '9:00', '12:00')];
		expect(overwrittenActuals([entry('2026-11-04', 3)], [], after, ['2026-11-04'], [TASK])).toEqual([]);
	});

	it('別の日へ移すと、移した先の日のずれも出す', () => {
		const before = [slot('2026-11-04', '9:00', '10:00')];
		const after = [slot('2026-11-05', '9:00', '10:00')];
		const entries = [entry('2026-11-04', 1), entry('2026-11-05', 2)];
		expect(overwrittenActuals(entries, before, after, ['2026-11-04', '2026-11-05'], [TASK])).toEqual([{ date: '2026-11-05', task: TASK, from: 2, to: 1 }]);
	});
});

describe('メンバーの勤怠', () => {
	const att = (date: string, clockIn: string, clockOut: string) => ({ line: 0, date, clockIn, clockOut });
	it('その人・その日付だけを日付から引く。月をまたいでもよい', () => {
		const a = { ...worklog(USER, '2026-11', []), attendance: [att('2026-11-30', '9:00', '18:00'), att('2026-11-20', '9:00', '')] };
		const b = { ...worklog(USER, '2026-12', []), attendance: [att('2026-12-01', '', '17:00')] };
		const other = { ...worklog(USER2, '2026-11', []), attendance: [att('2026-11-30', '8:00', '')] };
		const result = memberAttendance([other, a, b], USER, ['2026-11-30', '2026-12-01']);
		expect([...result.keys()].sort()).toEqual(['2026-11-30', '2026-12-01']);
		expect(result.get('2026-11-30')?.clockIn).toBe('9:00');
	});

	it('時刻を分にする。無い方は null', () => {
		expect(attendanceMinutes(att('2026-11-30', '9:00', ''))).toEqual({ clockIn: 540, clockOut: null });
	});
});

describe('その日の出勤・退勤', () => {
	const hours = { workStart: '9:00', workEnd: '18:00' };
	it('勤怠の行があればそれを使う。休日でも出す', () => {
		expect(dutyOf({ line: 0, date: '2026-11-04', clockIn: '10:00', clockOut: '' }, false, hours)).toEqual({ clockIn: 600, clockOut: null, isDefault: false });
	});

	it('行が無ければ、勤務日だけ既定の勤務時間', () => {
		expect(dutyOf(undefined, true, hours)).toEqual({ clockIn: 540, clockOut: 1080, isDefault: true });
		expect(dutyOf(undefined, false, hours)).toBeUndefined();
		expect(dutyOf(undefined, true, {})).toBeUndefined();
	});
});
