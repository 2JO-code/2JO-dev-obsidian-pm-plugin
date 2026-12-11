import { addDays } from './dates';
import { gridKey } from './worklogCells';
import type { Attendance, IsoDate, NoteId, Worklog, WorklogEntry, WorkSlot } from '../model';
import { field, parseClock } from '../parse/values';

/** 作業カレンダー（列＝週の日、行＝時刻）の値と並べ方（設計書 9.17, 11.25） */

/** 時刻の刻み（分）。作業ログの0.25h刻みに合わせる */
export const SLOT_STEP = 15;
/** 1日の分 */
export const DAY_MINUTES = 24 * 60;

/** 表示する時刻の範囲（時）。end は含まない */
export interface HourRange {
	start: number;
	end: number;
}

export const DEFAULT_HOUR_RANGE: HourRange = { start: 9, end: 18 };

/** 保存されていた範囲を読む。読めなければ初めの範囲 */
export function parseHourRange(value: unknown): HourRange {
	const start = field(value, 'start');
	const end = field(value, 'end');
	const ok = (h: unknown): h is number => typeof h === 'number' && Number.isInteger(h) && h >= 0 && h <= 24;
	return ok(start) && ok(end) && start < end ? { start, end } : { ...DEFAULT_HOUR_RANGE };
}

/** 0時からの分を `H:MM` にする */
export function clockText(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return `${h}:${String(m).padStart(2, '0')}`;
}

/** 作業時間の始まりと終わり（分） */
export function slotMinutes(slot: Pick<WorkSlot, 'start' | 'end'>): { start: number; end: number } {
	return { start: parseClock(slot.start) ?? 0, end: parseClock(slot.end) ?? 0 };
}

/** 作業時間の長さ(h) */
export function slotHours(slot: Pick<WorkSlot, 'start' | 'end'>): number {
	const { start, end } = slotMinutes(slot);
	return Math.max(0, end - start) / 60;
}

/** メンバーの、その日付の作業時間。日付・開始の順 */
export function memberSlots(logs: readonly Worklog[], member: NoteId, dates: readonly IsoDate[]): WorkSlot[] {
	const days = new Set(dates);
	const slots = logs.filter((l) => l.member === member).flatMap((l) => l.slots.filter((s) => days.has(s.date)));
	return slots.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : slotMinutes(a).start - slotMinutes(b).start));
}

/** 日付・タスクごとの作業時間の合計(h)。キーは作業ログのマスと同じ */
export function slotHoursByKey(slots: readonly WorkSlot[]): Map<string, number> {
	const sums = new Map<string, number>();
	for (const s of slots) {
		const key = gridKey(s.date, s.task);
		sums.set(key, (sums.get(key) ?? 0) + slotHours(s));
	}
	return sums;
}

/**
 * 列に並べる日：週（月曜〜日曜）の稼働日と、作業時間のある日。showHolidays なら7日すべて
 * @param weekStart 週の月曜
 */
export function calendarDates(weekStart: IsoDate, isWorkday: (date: IsoDate) => boolean, slotDates: ReadonlySet<IsoDate>, showHolidays: boolean): IsoDate[] {
	const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
	return week.filter((d) => showHolidays || isWorkday(d) || slotDates.has(d));
}

/** 表示する範囲の外にかかる作業時間の数（範囲に一部でも入るものは数えない） */
export function countOutside(slots: readonly WorkSlot[], range: HourRange): number {
	return slots.filter((s) => {
		const { start, end } = slotMinutes(s);
		return end <= range.start * 60 || start >= range.end * 60;
	}).length;
}

/** 時刻（分）が表示の範囲に入るか（範囲の終わりちょうどは入れる） */
export function isInHourRange(minutes: number, range: HourRange): boolean {
	return minutes >= range.start * 60 && minutes <= range.end * 60;
}

/** 刻みにそろえた分（四捨五入）。0〜24:00 に収める */
export function snapMinutes(minutes: number): number {
	const snapped = Math.round(minutes / SLOT_STEP) * SLOT_STEP;
	return Math.min(DAY_MINUTES, Math.max(0, snapped));
}

/**
 * 重なる作業時間を横に並べる段。同じ日の中で、前から空いている段に入れる
 * @returns 作業時間ごとの段（0始まり）と、重なりの組ごとの段の数
 */
export function slotLanes(slots: readonly Pick<WorkSlot, 'start' | 'end'>[]): { lane: number; lanes: number }[] {
	const order = slots.map((s, i) => ({ i, ...slotMinutes(s) })).sort((a, b) => a.start - b.start || a.end - b.end);
	const result = slots.map(() => ({ lane: 0, lanes: 1 }));
	let group: typeof order = [];
	let groupEnd = -1;
	let laneEnds: number[] = [];
	const close = () => {
		for (const g of group) {
			const r = result[g.i];
			if (r) r.lanes = laneEnds.length;
		}
	};
	for (const s of order) {
		if (s.start >= groupEnd) {
			close();
			group = [];
			laneEnds = [];
		}
		let lane = laneEnds.findIndex((end) => end <= s.start);
		if (lane < 0) lane = laneEnds.length;
		laneEnds[lane] = s.end;
		const r = result[s.i];
		if (r) r.lane = lane;
		group.push(s);
		groupEnd = Math.max(groupEnd, s.end);
	}
	close();
	return result;
}

/** 作業ログの実績と作業時間の合計がずれている日・タスク(h) */
export interface SlotMismatch {
	date: IsoDate;
	task: NoteId;
	actual: number;
	slotted: number;
}

/** 0.25h 刻みの値として同じか */
function sameHours(a: number, b: number): boolean {
	return Math.abs(a - b) < 1e-9;
}

/** 日付・タスクごとの作業ログの実績(h)の合計。キーは作業ログのマスと同じ */
function actualByKey(entries: readonly Pick<WorklogEntry, 'date' | 'task' | 'actual'>[], dates: ReadonlySet<IsoDate>): Map<string, { date: IsoDate; task: NoteId; hours: number }> {
	const sums = new Map<string, { date: IsoDate; task: NoteId; hours: number }>();
	for (const e of entries) {
		if (!dates.has(e.date)) continue;
		const key = gridKey(e.date, e.task);
		const sum = sums.get(key) ?? { date: e.date, task: e.task, hours: 0 };
		sum.hours += e.actual;
		sums.set(key, sum);
	}
	return sums;
}

/**
 * 作業ログの実績と作業時間の合計が合わない日・タスク（設計書 11.25）。日付・タスクの順
 * @param entries そのメンバーの作業ログの行
 * @param slots そのメンバーの作業時間
 */
export function slotMismatches(entries: readonly Pick<WorklogEntry, 'date' | 'task' | 'actual'>[], slots: readonly WorkSlot[], dates: readonly IsoDate[]): SlotMismatch[] {
	const days = new Set(dates);
	const actuals = actualByKey(entries, days);
	const slotted = slotHoursByKey(slots.filter((s) => days.has(s.date)));
	const keys = new Map<string, { date: IsoDate; task: NoteId }>();
	for (const [key, a] of actuals) keys.set(key, a);
	for (const s of slots) if (days.has(s.date)) keys.set(gridKey(s.date, s.task), { date: s.date, task: s.task });
	const result: SlotMismatch[] = [];
	for (const [key, { date, task }] of keys) {
		const actual = actuals.get(key)?.hours ?? 0;
		const hours = slotted.get(key) ?? 0;
		if (!sameHours(actual, hours)) result.push({ date, task, actual, slotted: hours });
	}
	return result.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.task < b.task ? -1 : a.task > b.task ? 1 : 0));
}

/** 作業時間を変えたとき、作業ログの実績が作業時間の合計で上書きされる日・タスク */
export interface OverwrittenActual {
	date: IsoDate;
	task: NoteId;
	/** 今の作業ログの実績(h) */
	from: number;
	/** 書いたあとの実績＝作業時間の合計(h) */
	to: number;
}

/**
 * 作業時間を変えると、作業時間とずれていた作業ログの実績が変わる日・タスク（設計書 9.17）。
 * ずれていなかったもの（作業時間どおりの実績）は、作業時間に合わせて変わるだけなので含めない
 * @param before 変える前の作業時間、after 変えたあとの作業時間
 */
export function overwrittenActuals(entries: readonly Pick<WorklogEntry, 'date' | 'task' | 'actual'>[], before: readonly WorkSlot[], after: readonly WorkSlot[], dates: readonly IsoDate[], tasks: readonly NoteId[]): OverwrittenActual[] {
	const days = new Set(dates);
	const actuals = actualByKey(entries, days);
	const sumBefore = slotHoursByKey(before.filter((s) => days.has(s.date)));
	const sumAfter = slotHoursByKey(after.filter((s) => days.has(s.date)));
	const result: OverwrittenActual[] = [];
	for (const date of days) {
		for (const task of new Set(tasks)) {
			const key = gridKey(date, task);
			const from = actuals.get(key)?.hours ?? 0;
			const to = sumAfter.get(key) ?? 0;
			if (sameHours(from, sumBefore.get(key) ?? 0) || sameHours(from, to)) continue;
			result.push({ date, task, from, to });
		}
	}
	return result;
}

/** メンバーの、その日付の勤怠（日付から引く） */
export function memberAttendance(logs: readonly Worklog[], member: NoteId, dates: readonly IsoDate[]): Map<IsoDate, Attendance> {
	const days = new Set(dates);
	const result = new Map<IsoDate, Attendance>();
	for (const log of logs) {
		if (log.member !== member) continue;
		for (const a of log.attendance) if (days.has(a.date) && !result.has(a.date)) result.set(a.date, a);
	}
	return result;
}

/** 出勤・退勤の時刻（0時からの分）。無い方は null */
export interface ClockTimes {
	clockIn: number | null;
	clockOut: number | null;
}

/** 勤怠の行の時刻（分） */
export function attendanceMinutes(a: Pick<Attendance, 'clockIn' | 'clockOut'>): ClockTimes {
	return { clockIn: a.clockIn === '' ? null : parseClock(a.clockIn), clockOut: a.clockOut === '' ? null : parseClock(a.clockOut) };
}

/** その日に出す出勤・退勤。isDefault はメンバーの既定の勤務時間から出したもの（ファイルには無い） */
export interface Duty extends ClockTimes {
	isDefault: boolean;
}

/**
 * その日に出す出勤・退勤（設計書 9.17）。勤怠の行があればそれ、無ければ勤務日だけ既定の勤務時間
 * @param dutyDay 稼働日で、そのメンバーの個人休日でない日か
 */
export function dutyOf(row: Attendance | undefined, dutyDay: boolean, member: { workStart?: string; workEnd?: string }): Duty | undefined {
	if (row) return { ...attendanceMinutes(row), isDefault: false };
	if (!dutyDay || member.workStart === undefined || member.workEnd === undefined) return undefined;
	return { ...attendanceMinutes({ clockIn: member.workStart, clockOut: member.workEnd }), isDefault: true };
}
