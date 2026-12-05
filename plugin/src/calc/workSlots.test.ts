import { describe, expect, it } from 'vitest';
import { worklog } from './testData';
import {
	calendarDates,
	clockText,
	countOutside,
	DEFAULT_HOUR_RANGE,
	isInHourRange,
	memberSlots,
	parseHourRange,
	slotHours,
	slotHoursByKey,
	slotLanes,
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
