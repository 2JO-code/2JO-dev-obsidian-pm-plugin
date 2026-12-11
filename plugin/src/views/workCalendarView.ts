import { Menu, Notice } from 'obsidian';
import type { CalcContext } from '../calc/context';
import { monthDayText, WEEKDAYS, dayOfWeek, addDays, localToday } from '../calc/dates';
import { hoursText } from '../calc/format';
import { periodStartOf } from '../calc/worklogCells';
import {
	dutyOf,
	calendarDates,
	clockText,
	DAY_MINUTES,
	countOutside,
	DEFAULT_HOUR_RANGE,
	isInHourRange,
	memberAttendance,
	memberSlots,
	overwrittenActuals,
	parseHourRange,
	slotHours,
	slotLanes,
	slotMismatches,
	slotMinutes,
	SLOT_STEP,
	snapMinutes,
	type ClockTimes,
	type Duty,
	type HourRange,
	type SlotMismatch,
} from '../calc/workSlots';
import { MEMBER_KEY, openWorklogModal } from '../commands/worklog';
import { saveAttendance, saveWorkSlot } from '../commands/workSlot';
import { findStatus, isFinished } from '../config/status';
import { validateAttendance } from '../forms/attendance';
import { canRecord, indirectProjects } from '../forms/worklogGrid';
import { slotMoveError, validateSlot, type SlotDraft } from '../forms/workSlots';
import type ProjectManagerPlugin from '../main';
import type { Attendance, IsoDate, NoteId, WorklogEntry, WorkSlot } from '../model';
import { field } from '../parse/values';
import { projectLabel } from '../settings';
import { confirm } from '../ui/confirmModal';
import { checkbox, periodNavOptions, stepNav } from '../ui/controls';
import { notifyError } from '../ui/notify';
import { WorkSlotModal } from '../ui/workSlotModal';
import { actionButtons } from './actions';
import { PmView } from './baseView';
import { singleSelect } from './filterBar';
import { openView } from './openView';
import { WORK_CALENDAR_VIEW_TYPE } from './viewTypes';

/** 1時間の高さ(px)。マウスの位置から時刻を出すのにも使う */
const HOUR_PX = 48;
/** これより動かさなければ、押しただけとみなす(px) */
const DRAG_THRESHOLD = 4;
/** 押しただけで足すときの長さ（分） */
const DEFAULT_SLOT_MINUTES = 60;
/** 現在時刻の線を動かす間隔(ms) */
const NOW_INTERVAL_MS = 30_000;

/** 作業カレンダーのビューと、開くコマンドを登録する */
export function registerWorkCalendarView(plugin: ProjectManagerPlugin): void {
	plugin.registerView(WORK_CALENDAR_VIEW_TYPE, (leaf) => new WorkCalendarView(leaf, plugin));
	plugin.addCommand({
		id: 'open-work-calendar',
		name: '作業カレンダーを開く',
		callback: () => void openView(plugin.app, WORK_CALENDAR_VIEW_TYPE),
	});
}

/**
 * ドラッグ中の動き。create は空いた所から足す、move は枠を動かす（別の日へも）、resize は下の端を動かす。
 * clockIn・clockOut は出勤・退勤の線を動かす（時刻は start に持つ）
 */
interface Drag {
	kind: 'create' | 'move' | 'resize' | 'clockIn' | 'clockOut';
	/** 押した日と列 */
	date: IsoDate;
	column: HTMLElement;
	/** 置く先の日。move だけ別の日になる */
	to: IsoDate;
	ghost: HTMLElement;
	/** 押したときのマウスの位置(px) */
	x0: number;
	y0: number;
	/** 押したときの時刻（分） */
	anchor: number;
	slot?: WorkSlot;
	start: number;
	end: number;
	moved: boolean;
}

/** 作業カレンダー（設計書 9.17）。列＝週の稼働日、行＝時刻。メンバーの作業時間を置き、合計を作業ログの実績に書く */
export class WorkCalendarView extends PmView {
	private member: NoteId = '';
	private hours: HourRange = { ...DEFAULT_HOUR_RANGE };
	private showHolidays = false;
	/** 表示している週の月曜。保存せず、開くたびに今週にする */
	private start: IsoDate | null = null;
	private drag: Drag | null = null;
	private saving = false;
	/** 描いた日の列。枠を別の日へ動かすときに、マウスの下の列を探す */
	private columns: { date: IsoDate; el: HTMLElement }[] = [];
	/** 描いた週の作業時間。移す先の日の重なりを調べる */
	private weekSlots: readonly WorkSlot[] = [];
	/** 描いた週の作業ログの行。作業時間を変えたときに上書きされる実績を調べる */
	private weekEntries: readonly WorklogEntry[] = [];
	/** 描いた週の勤怠（日付から引く） */
	private weekAttendance = new Map<IsoDate, Attendance>();
	/** 描いた週の、日ごとに出す出勤・退勤（勤怠の行か、既定の勤務時間） */
	private weekDuty = new Map<IsoDate, Duty>();
	/** 今日の列の現在時刻の線と、時刻の列に出す時刻。今日が表示の週に無ければ無し */
	private now: { line: HTMLElement; label: HTMLElement } | null = null;
	/** 描いたときの今日。日付が変わったら描き直す */
	private drawnToday: IsoDate | null = null;

	async onOpen(): Promise<void> {
		await super.onOpen();
		this.registerInterval(window.setInterval(() => this.tick(), NOW_INTERVAL_MS));
	}

	/** 現在時刻の線を動かす。日付が変わっていたら描き直す（ドラッグ中は待つ） */
	private tick(): void {
		if (this.drag) return;
		if (this.drawnToday !== null && this.drawnToday !== localToday()) {
			this.redraw();
			return;
		}
		this.placeNow();
	}

	/** 現在時刻の線を今の時刻の位置に置く。表示の範囲の外なら隠す */
	private placeNow(): void {
		if (!this.now) return;
		const d = new Date();
		const minutes = d.getHours() * 60 + d.getMinutes();
		const visible = isInHourRange(minutes, this.hours);
		this.now.line.toggle(visible);
		this.now.label.toggle(visible);
		if (!visible) return;
		const top = `${((minutes - this.hours.start * 60) / 60) * HOUR_PX}px`;
		this.now.line.setCssProps({ '--pm-now-top': top });
		this.now.label.setCssProps({ '--pm-now-top': top });
		this.now.label.setText(clockText(minutes));
		this.now.line.setAttr('aria-label', `現在 ${clockText(minutes)}`);
	}

	getViewType(): string {
		return WORK_CALENDAR_VIEW_TYPE;
	}

	getDisplayText(): string {
		return '作業カレンダー';
	}

	getIcon(): string {
		return 'calendar-clock';
	}

	protected getDescription(): string {
		return '1週間の作業時間を時刻で置きます。合計は作業ログの実績に入ります';
	}

	getState(): Record<string, unknown> {
		return { ...super.getState(), member: this.member, hours: this.hours, showHolidays: this.showHolidays };
	}

	protected readState(state: unknown): void {
		const member = field(state, 'member');
		this.member = typeof member === 'string' ? member : '';
		this.hours = parseHourRange(field(state, 'hours'));
		this.showHolidays = field(state, 'showHolidays') === true;
	}

	private changed(): void {
		this.saveState();
		this.redraw();
	}

	/** 表示するメンバー。選んでいなければ作業ログで前回選んだ人、それも無ければ在籍の最初の人 */
	private currentMember(ctx: CalcContext, active: readonly { id: NoteId }[]): NoteId {
		if (this.member && ctx.members.has(this.member)) return this.member;
		const stored: unknown = this.app.loadLocalStorage(MEMBER_KEY);
		if (typeof stored === 'string' && ctx.members.has(stored)) return stored;
		return active[0]?.id ?? '';
	}

	protected draw(el: HTMLElement, ctx: CalcContext): void {
		el.addClass('pm-calendar-view');
		this.now = null;
		this.drawnToday = ctx.today;
		this.columns = [];
		this.weekSlots = [];
		this.weekEntries = [];
		this.weekAttendance = new Map();
		this.weekDuty = new Map();
		const { summary, settings, actions, notes, body } = this.shell(el);
		const active = ctx.index
			.members()
			.filter((m) => m.active)
			.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
		const member = this.currentMember(ctx, active);
		const weekStart = periodStartOf(this.start ?? ctx.today, 'week');

		const choices = active.map((m) => ({ value: m.id, label: m.title }));
		const current = ctx.members.get(member);
		if (current && !current.active) choices.unshift({ value: member, label: `${current.title}（退職）` });
		if (choices.length > 0) {
			singleSelect(settings, 'メンバー', member, choices, (m) => {
				this.member = m;
				this.changed();
			});
		}
		stepNav(
			settings,
			periodNavOptions(weekStart, 'week', ctx.today, (s) => {
				this.start = s;
				this.redraw();
			}),
		);
		const hourChoices = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: `${from + i}:00` }));
		singleSelect(settings, '表示', String(this.hours.start), hourChoices(0, 23), (v) => {
			const start = Number(v);
			this.hours = { start, end: Math.max(this.hours.end, start + 1) };
			this.changed();
		});
		singleSelect(settings, '〜', String(this.hours.end), hourChoices(1, 24), (v) => {
			const end = Number(v);
			this.hours = { start: Math.min(this.hours.start, end - 1), end };
			this.changed();
		});
		checkbox(settings, '休日も表示', this.showHolidays, (on) => {
			this.showHolidays = on;
			this.changed();
		});
		if (member) {
			actionButtons(actions, [
				{
					text: '作業ログを入力',
					tooltip: 'この週の作業ログ（予定・実績）をマス目で入力',
					onClick: () => openWorklogModal(this.plugin, undefined, { member, date: weekStart, mode: 'actual' }),
				},
			]);
		}

		if (!member) {
			body.createDiv({ cls: 'pm-view-empty', text: '在籍のメンバーがいません' });
			return;
		}

		const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
		const slots = memberSlots(ctx.index.worklogs(), member, week);
		this.weekSlots = slots;
		const days = new Set(week);
		const entries = ctx.index
			.worklogs()
			.filter((l) => l.member === member)
			.flatMap((l) => l.entries.filter((e) => days.has(e.date)));
		this.weekEntries = entries;
		const mismatches = slotMismatches(entries, slots, week);
		this.weekAttendance = memberAttendance(ctx.index.worklogs(), member, week);
		const personal = new Set(current?.holidays.map((h) => h.date) ?? []);
		for (const date of week) {
			const duty = dutyOf(this.weekAttendance.get(date), ctx.calendar.isWorkday(date) && !personal.has(date), current ?? {});
			if (duty) this.weekDuty.set(date, duty);
		}
		const shown = new Set([...slots.map((s) => s.date), ...mismatches.map((m) => m.date), ...this.weekAttendance.keys()]);
		const dates = calendarDates(weekStart, (d) => ctx.calendar.isWorkday(d), shown, this.showHolidays);
		const total = slots.reduce((sum, s) => sum + slotHours(s), 0);
		summary.setText(`${current?.title ?? ''}・作業時間 ${hoursText(total)}h`);
		notes.createDiv({
			cls: 'pm-note pm-help',
			text: '空いている所を押すかドラッグすると作業時間を足します。枠は押すと編集、動かすと時刻を変え、下の端で長さを変えます。日ごと・タスクごとの合計は作業ログの実績(h)に入ります。出勤・退勤は右クリックで置き、線を動かすと時刻を変えます',
		});
		const outside = countOutside(slots, this.hours);
		if (outside > 0) notes.createDiv({ cls: 'pm-note pm-text-warning', text: `表示の時刻の外に作業時間が ${outside} 件あります。表示の範囲を広げると見られます` });
		if (mismatches.length > 0) {
			const items = mismatches.map((m) => this.mismatchText(m)).join('、');
			notes.createDiv({ cls: 'pm-note pm-text-warning', text: `作業ログの実績が時間割と合わないものが ${mismatches.length} 件あります：${items}` });
		}

		this.drawGrid(body, ctx, member, dates, slots, mismatches);
	}

	/** 見出し（日付と日の合計）・時刻の列・日の列と作業時間の枠 */
	private drawGrid(body: HTMLElement, ctx: CalcContext, member: NoteId, dates: readonly IsoDate[], slots: readonly WorkSlot[], mismatches: readonly SlotMismatch[]): void {
		const { start, end } = this.hours;
		const grid = body.createDiv({ cls: 'pm-calendar' });
		grid.setCssProps({ '--pm-calendar-days': String(dates.length), '--pm-calendar-hour': `${HOUR_PX}px`, '--pm-calendar-hours': String(end - start) });
		grid.createDiv({ cls: 'pm-calendar-corner' });
		for (const date of dates) {
			const head = grid.createDiv({ cls: 'pm-calendar-day-head' });
			if (!ctx.calendar.isWorkday(date)) head.addClass('is-holiday');
			if (date === ctx.today) head.addClass('is-today');
			const label = head.createSpan({ text: `${monthDayText(date)}（${WEEKDAYS[dayOfWeek(date)] ?? ''}）` });
			const duty = this.weekDuty.get(date);
			if (duty) {
				const text = (m: number | null) => (m === null ? '' : clockText(m));
				const el = label.createSpan({ cls: 'pm-calendar-day-duty', text: `${text(duty.clockIn)}〜${text(duty.clockOut)}` });
				if (duty.isDefault) el.addClass('is-default');
				el.setAttr('aria-label', duty.isDefault ? '既定の勤務時間（線を動かすか右クリックで、この日の勤怠として保存します）' : '勤怠');
			}
			const sum = slots.filter((s) => s.date === date).reduce((acc, s) => acc + slotHours(s), 0);
			const totals = head.createSpan({ cls: 'pm-calendar-day-total', text: sum > 0 ? `${hoursText(sum)}h` : '' });
			const off = mismatches.filter((m) => m.date === date);
			if (off.length > 0) {
				const logged = this.weekEntries.filter((e) => e.date === date).reduce((acc, e) => acc + e.actual, 0);
				totals.createSpan({ cls: 'pm-calendar-day-log pm-text-warning', text: `作業ログ ${hoursText(logged)}h` });
				totals.setAttr('aria-label', `時間割と合わない作業ログ：${off.map((m) => this.mismatchText(m)).join('、')}`);
			}
		}
		const times = grid.createDiv({ cls: 'pm-calendar-times' });
		for (let h = start; h < end; h++) times.createDiv({ cls: 'pm-calendar-time', text: `${h}:00` });
		for (const date of dates) {
			const column = grid.createDiv({ cls: 'pm-calendar-day' });
			this.columns.push({ date, el: column });
			if (!ctx.calendar.isWorkday(date)) column.addClass('is-holiday');
			this.drawAttendance(column, date);
			const daySlots = slots.filter((s) => s.date === date);
			const lanes = slotLanes(daySlots);
			daySlots.forEach((slot, i) => this.drawSlot(column, ctx, slot, lanes[i] ?? { lane: 0, lanes: 1 }));
			if (date === ctx.today) {
				column.addClass('is-today');
				this.now = { line: column.createDiv({ cls: 'pm-calendar-now' }), label: times.createDiv({ cls: 'pm-calendar-now-time' }) };
				this.placeNow();
			}
			column.addEventListener('pointerdown', (evt) => this.beginDrag(evt, column, date, 'create'));
			column.addEventListener('pointermove', (evt) => this.moveDrag(evt));
			column.addEventListener('pointerup', (evt) => this.endDrag(evt, ctx, member));
			column.addEventListener('pointercancel', () => this.cancelDrag());
			column.addEventListener('contextmenu', (evt) => this.openClockMenu(evt, column, member, date));
		}
	}

	/** 勤務時間の外（出勤より前・退勤より後）をグレーにし、出勤・退勤の線を置く。表示の範囲の外は描かない */
	private drawAttendance(column: HTMLElement, date: IsoDate): void {
		const duty = this.weekDuty.get(date);
		if (!duty) return;
		const { clockIn, clockOut } = duty;
		const shade = (from: number, to: number) => {
			const top = Math.max(from, this.hours.start * 60);
			const bottom = Math.min(to, this.hours.end * 60);
			if (bottom > top) this.place(column.createDiv({ cls: 'pm-calendar-off-duty' }), top, bottom);
		};
		if (clockIn !== null) shade(0, clockIn);
		if (clockOut !== null) shade(clockOut, DAY_MINUTES);
		const line = (kind: 'clockIn' | 'clockOut', minutes: number | null) => {
			if (minutes === null || !isInHourRange(minutes, this.hours)) return;
			const name = kind === 'clockIn' ? '出勤' : '退勤';
			const el = column.createDiv({ cls: `pm-calendar-clock is-${kind === 'clockIn' ? 'in' : 'out'}` });
			if (duty.isDefault) el.addClass('is-default');
			this.placeClock(el, minutes);
			el.createSpan({ cls: 'pm-calendar-clock-label', text: `${name} ${clockText(minutes)}` });
			el.setAttr('aria-label', duty.isDefault ? `既定の${name} ${clockText(minutes)}（動かすと、この日の勤怠として保存します）` : `${name} ${clockText(minutes)}（上下に動かすと時刻を変えます。右クリックで消せます）`);
			el.addEventListener('pointerdown', (evt) => {
				evt.stopPropagation();
				this.beginClockDrag(evt, column, date, kind, minutes);
			});
		};
		line('clockIn', clockIn);
		line('clockOut', clockOut);
	}

	/** 出勤・退勤の線を時刻（分）の位置に置く */
	private placeClock(el: HTMLElement, minutes: number): void {
		el.setCssProps({ '--pm-clock-top': `${((minutes - this.hours.start * 60) / 60) * HOUR_PX}px` });
	}

	/** 右クリックの位置の時刻で、出勤・退勤を置く・消すメニュー */
	private openClockMenu(evt: MouseEvent, column: HTMLElement, member: NoteId, date: IsoDate): void {
		evt.preventDefault();
		if (this.saving || this.drag) return;
		const at = snapMinutes(this.minutesAt(column, evt.clientY));
		const duty = this.weekDuty.get(date);
		const now: ClockTimes = { clockIn: duty?.clockIn ?? null, clockOut: duty?.clockOut ?? null };
		const menu = new Menu();
		const item = (title: string, icon: string, next: ClockTimes) =>
			menu.addItem((i) =>
				i
					.setTitle(title)
					.setIcon(icon)
					.onClick(() => this.saveClock(member, date, next)),
			);
		item(`出勤を ${clockText(at)} にする`, 'log-in', { ...now, clockIn: at });
		item(`退勤を ${clockText(at)} にする`, 'log-out', { ...now, clockOut: at });
		// 既定の勤務時間は保存していないので消せない。メンバーの画面で変える
		if (duty?.isDefault) return void menu.showAtMouseEvent(evt);
		if (now.clockIn !== null) item('出勤を消す', 'x', { ...now, clockIn: null });
		if (now.clockOut !== null) item('退勤を消す', 'x', { ...now, clockOut: null });
		menu.showAtMouseEvent(evt);
	}

	/** 出勤・退勤を書く。誤りなら知らせて書かない */
	private async saveClock(member: NoteId, date: IsoDate, next: ClockTimes): Promise<void> {
		const errors = validateAttendance(next);
		if (errors.length > 0) {
			new Notice(errors.join('\n'), 6000);
			return;
		}
		this.saving = true;
		try {
			await saveAttendance(this.plugin, member, date, this.weekAttendance.get(date), next);
		} catch (e) {
			notifyError(e, '勤怠を保存できませんでした');
		} finally {
			this.saving = false;
		}
	}

	/** 出勤・退勤の線をつかむ。動かした先の時刻は start に持つ */
	private beginClockDrag(evt: PointerEvent, column: HTMLElement, date: IsoDate, kind: 'clockIn' | 'clockOut', minutes: number): void {
		if (evt.button !== 0 || this.saving) return;
		evt.preventDefault();
		column.setPointerCapture(evt.pointerId);
		const ghost = column.createDiv({ cls: 'pm-calendar-clock is-ghost' });
		this.placeClock(ghost, minutes);
		ghost.hide();
		this.drag = { kind, date, column, to: date, ghost, x0: evt.clientX, y0: evt.clientY, anchor: minutes, start: minutes, end: minutes, moved: false };
	}

	/** ずれの1件の文字。例：12/4 モデリング（作業ログ 3h・時間割 1h） */
	private mismatchText(m: SlotMismatch): string {
		const slotted = m.slotted > 0 ? `時間割 ${hoursText(m.slotted)}h` : '時間割なし';
		return `${monthDayText(m.date)} ${this.plugin.store.index.title(m.task)}（作業ログ ${hoursText(m.actual)}h・${slotted}）`;
	}

	/**
	 * 作業時間を変えると、時間割とずれていた作業ログの実績が上書きされるなら確かめる（設計書 9.17）。
	 * 上書きが無いか、上書きしてよければ true
	 */
	private async confirmOverwrite(original: WorkSlot | undefined, next: SlotDraft | undefined): Promise<boolean> {
		const before = this.weekSlots;
		const after = before.filter((s) => s !== original);
		if (next) after.push({ line: -1, date: next.date, start: clockText(next.start), end: clockText(next.end), task: next.task, memo: next.memo });
		const dates = [original?.date, next?.date].filter((d): d is IsoDate => d !== undefined);
		const tasks = [original?.task, next?.task].filter((t): t is NoteId => t !== undefined);
		const list = overwrittenActuals(this.weekEntries, before, after, dates, tasks);
		if (list.length === 0) return true;
		const title = (id: NoteId) => this.plugin.store.index.title(id);
		return confirm(this.app, {
			title: '作業ログの実績を上書きします',
			details: [
				...list.map((o) => `${monthDayText(o.date)} ${title(o.task)}：作業ログの実績 ${hoursText(o.from)}h → ${o.to > 0 ? `${hoursText(o.to)}h` : '空'}`),
				'作業ログの実績は、その日・タスクの時間割の合計になります。時間割に無い分は消えます',
			],
			confirmText: '上書きする',
			danger: true,
		});
	}

	/** 作業時間の枠。表示の範囲で切って置く */
	private drawSlot(column: HTMLElement, ctx: CalcContext, slot: WorkSlot, lane: { lane: number; lanes: number }): void {
		const { start, end } = slotMinutes(slot);
		const top = Math.max(start, this.hours.start * 60);
		const bottom = Math.min(end, this.hours.end * 60);
		if (bottom <= top) return;
		const task = ctx.index.get(slot.task);
		const title = task?.type === 'task' ? task.title : '（見つからないタスク）';
		const el = column.createDiv({ cls: 'pm-calendar-slot' });
		this.place(el, top, bottom);
		el.setCssProps({ '--pm-slot-lane': String(lane.lane), '--pm-slot-lanes': String(lane.lanes) });
		el.setAttr('aria-label', `${title} ${slot.start}〜${slot.end}（押すと編集）`);
		el.createDiv({ cls: 'pm-calendar-slot-title', text: title });
		el.createDiv({ cls: 'pm-calendar-slot-time', text: `${slot.start}〜${slot.end}` });
		if (slot.memo) el.createDiv({ cls: 'pm-calendar-slot-memo', text: slot.memo });
		const handle = el.createDiv({ cls: 'pm-calendar-slot-handle' });
		el.addEventListener('pointerdown', (evt) => {
			evt.stopPropagation();
			this.beginDrag(evt, column, slot.date, evt.target === handle ? 'resize' : 'move', slot);
		});
	}

	/** 時刻（分）の範囲に合わせて縦の位置と高さを決める */
	private place(el: HTMLElement, start: number, end: number): void {
		const px = (m: number) => ((m - this.hours.start * 60) / 60) * HOUR_PX;
		el.setCssProps({ '--pm-slot-top': `${px(start)}px`, '--pm-slot-height': `${px(end) - px(start)}px` });
	}

	/** 列の中のマウスの位置の時刻（分） */
	private minutesAt(column: HTMLElement, clientY: number): number {
		const y = clientY - column.getBoundingClientRect().top;
		return this.hours.start * 60 + (y / HOUR_PX) * 60;
	}

	private beginDrag(evt: PointerEvent, column: HTMLElement, date: IsoDate, kind: Drag['kind'], slot?: WorkSlot): void {
		if (evt.button !== 0 || this.saving) return;
		evt.preventDefault();
		column.setPointerCapture(evt.pointerId);
		const at = this.minutesAt(column, evt.clientY);
		const range = slot ? slotMinutes(slot) : { start: Math.floor(at / SLOT_STEP) * SLOT_STEP, end: Math.floor(at / SLOT_STEP) * SLOT_STEP + SLOT_STEP };
		const ghost = column.createDiv({ cls: 'pm-calendar-slot is-ghost' });
		this.place(ghost, range.start, range.end);
		ghost.hide();
		this.drag = { kind, date, column, to: date, ghost, x0: evt.clientX, y0: evt.clientY, anchor: range.start, ...(slot ? { slot } : {}), start: range.start, end: range.end, moved: false };
	}

	/** 枠を動かしているとき、マウスの下の日の列に置き先を移す。月をまたぐ日なら置けない印を付ける */
	private followColumn(d: Drag, clientX: number): void {
		const hit = this.columns.find(({ el }) => {
			const rect = el.getBoundingClientRect();
			return clientX >= rect.left && clientX < rect.right;
		});
		if (!hit || hit.date === d.to) return;
		d.to = hit.date;
		hit.el.appendChild(d.ghost);
		d.ghost.toggleClass('is-invalid', slotMoveError(d.date, d.to) !== undefined);
	}

	private moveDrag(evt: PointerEvent): void {
		const d = this.drag;
		if (!d) return;
		if (!d.moved && Math.abs(evt.clientY - d.y0) < DRAG_THRESHOLD && Math.abs(evt.clientX - d.x0) < DRAG_THRESHOLD) return;
		d.moved = true;
		if (d.kind === 'move') this.followColumn(d, evt.clientX);
		const at = snapMinutes(this.minutesAt(d.column, evt.clientY));
		if (d.kind === 'clockIn' || d.kind === 'clockOut') {
			d.start = at;
			d.ghost.show();
			d.ghost.setText(`${d.kind === 'clockIn' ? '出勤' : '退勤'} ${clockText(at)}`);
			this.placeClock(d.ghost, at);
			return;
		}
		const delta = Math.round(((evt.clientY - d.y0) / HOUR_PX) * 60 / SLOT_STEP) * SLOT_STEP;
		const original = d.slot ? slotMinutes(d.slot) : { start: d.anchor, end: d.anchor };
		if (d.kind === 'create') {
			d.start = Math.min(d.anchor, at);
			d.end = Math.max(d.anchor + SLOT_STEP, at);
		} else if (d.kind === 'resize') {
			d.end = Math.max(original.start + SLOT_STEP, original.end + delta);
		} else {
			const length = original.end - original.start;
			d.start = Math.min(24 * 60 - length, Math.max(0, original.start + delta));
			d.end = d.start + length;
		}
		d.end = Math.min(24 * 60, d.end);
		d.ghost.show();
		d.ghost.setText(`${clockText(d.start)}〜${clockText(d.end)}`);
		this.place(d.ghost, d.start, d.end);
	}

	private cancelDrag(): void {
		this.drag?.ghost.remove();
		this.drag = null;
	}

	private endDrag(evt: PointerEvent, ctx: CalcContext, member: NoteId): void {
		const d = this.drag;
		if (!d) return;
		this.moveDrag(evt);
		this.cancelDrag();
		if (d.kind === 'clockIn' || d.kind === 'clockOut') {
			if (!d.moved || d.start === d.anchor) return;
			const duty = this.weekDuty.get(d.date);
			const now: ClockTimes = { clockIn: duty?.clockIn ?? null, clockOut: duty?.clockOut ?? null };
			void this.saveClock(member, d.date, { ...now, [d.kind]: d.start });
			return;
		}
		const others =this.weekSlots.filter((s) => s.date === d.to && s !== d.slot);
		const draft: SlotDraft = { date: d.to, start: d.start, end: d.end, task: d.slot?.task ?? '', memo: d.slot?.memo ?? '' };
		if (d.kind === 'create') {
			if (!d.moved) draft.end = Math.min(24 * 60, d.start + DEFAULT_SLOT_MINUTES);
			this.openSlotModal(ctx, member, draft, others);
			return;
		}
		if (!d.slot) return;
		if (!d.moved) {
			this.openSlotModal(ctx, member, draft, others, d.slot);
			return;
		}
		const original = slotMinutes(d.slot);
		if (original.start === d.start && original.end === d.end && d.slot.date === d.to) return;
		const moveError = slotMoveError(d.slot.date, d.to);
		if (moveError) {
			new Notice(moveError, 6000);
			return;
		}
		const errors = validateSlot(draft, others, (id) => this.plugin.store.index.title(id));
		if (errors.length > 0) {
			new Notice(errors.join('\n'), 6000);
			return;
		}
		void this.save(member, d.slot, draft);
	}

	/** ドラッグで変えた時刻を書く。書いている間はほかの操作を受け付けない */
	private async save(member: NoteId, original: WorkSlot, draft: SlotDraft): Promise<void> {
		this.saving = true;
		try {
			if (!(await this.confirmOverwrite(original, draft))) return;
			await saveWorkSlot(this.plugin, member, original, draft);
		} catch (e) {
			notifyError(e, '作業時間を保存できませんでした');
		} finally {
			this.saving = false;
		}
	}

	/** 作業時間の入力画面を開く */
	private openSlotModal(ctx: CalcContext, member: NoteId, draft: SlotDraft, others: readonly WorkSlot[], original?: WorkSlot): void {
		const mode = this.plugin.personal.projectDisplayName;
		const label = (id: NoteId) => {
			const t = ctx.index.get(id);
			if (t?.type !== 'task') return '（見つからないタスク）';
			const project = ctx.projects.get(t.project);
			return project ? `${projectLabel(project, mode)} / ${t.title}` : t.title;
		};
		const indirect = indirectProjects([...ctx.projects.values()]);
		const tasks = ctx.index
			.tasks()
			.filter((t) => canRecord(t, member, indirect) && !isFinished(findStatus(ctx.statuses.task, t.status)?.category))
			.map((t) => ({ id: t.id, label: label(t.id) }))
			.sort((a, b) => a.label.localeCompare(b.label, 'ja'));
		const name = ctx.members.get(member)?.title ?? '';
		new WorkSlotModal(this.app, {
			heading: `${monthDayText(draft.date)}（${WEEKDAYS[dayOfWeek(draft.date)] ?? ''}）${name}`,
			draft,
			...(original ? { original } : {}),
			tasks,
			others,
			taskLabel: label,
			save: async (next) => {
				if (!(await this.confirmOverwrite(original, next))) return false;
				await saveWorkSlot(this.plugin, member, original, next);
				return true;
			},
		}).open();
	}
}
