import { Notice, normalizePath, TFile } from 'obsidian';
import { monthOfDate } from '../calc/dates';
import type { ClockTimes } from '../calc/workSlots';
import { attendanceEdits, attendanceRows } from '../forms/attendance';
import { slotEdits, slotMoveError, slotRows, worklogActualChanges, type SlotDraft } from '../forms/workSlots';
import { worklogGridEdits } from '../forms/worklogGrid';
import { worklogRows } from '../forms/worklogTable';
import { worklogId } from '../id';
import type ProjectManagerPlugin from '../main';
import type { Attendance, IsoDate, NoteId, WorkSlot, YearMonth } from '../model';
import { parseWorkSlots, TABLE_SPEC } from '../parse/bodyTables';
import { FOLDERS } from '../settings';
import { toLink } from '../write/frontmatter';
import { createNoteFile } from '../write/frontmatterFile';
import { applyTableEdits, emptyTable } from '../write/markdownTable';

/**
 * 作業時間を1つ足す・変える・消す。同じ日の作業時間の合計を作業ログの実績に書く（設計書 9.17）。
 * original は変える・消す作業時間（足すなら無し）、next は新しい値（消すなら無し）。日付は同じ月の中でだけ変えられる
 */
export async function saveWorkSlot(plugin: ProjectManagerPlugin, member: NoteId, original: WorkSlot | undefined, next: SlotDraft | undefined): Promise<void> {
	const { store } = plugin;
	const date = next?.date ?? original?.date;
	if (!date) return;
	if (original && next) {
		const error = slotMoveError(original.date, next.date);
		if (error) throw new Error(error);
	}
	const month = monthOfDate(date);
	const title = (id: string) => store.index.title(id);
	const tasks = [original?.task, next?.task].filter((t): t is NoteId => t !== undefined);
	const dates = [original?.date, next?.date].filter((d): d is IsoDate => d !== undefined);

	// 書く時点の本文から行を読むので、開いたあとにほかの行が変わっていてもよい
	const apply = (content: string) => {
		const slots = slotRows(content);
		if (slots.error) throw new Error(`${month} の作業ログ：${slots.error}`);
		const written = applyTableEdits(content, TABLE_SPEC.slots, 'date', slots.snapshot, slotEdits(slots.rows, original, next, title));
		const log = worklogRows(written);
		if (log.error) throw new Error(`${month} の作業ログ：${log.error}`);
		const changes = worklogActualChanges(dates, tasks, parseWorkSlots(written, month).rows, log.rows);
		if (changes.length === 0) return written;
		return applyTableEdits(written, TABLE_SPEC.worklog, 'date', log.snapshot, worklogGridEdits(log.rows, changes, title).edits);
	};
	await processWorklog(plugin, member, month, apply, next !== undefined, '作業時間');
}

/**
 * その日の出勤・退勤を書く。両方無ければ勤怠の行を消す（設計書 9.17）
 * @param original 画面に出したときの勤怠（無ければ新しく足す）
 */
export async function saveAttendance(plugin: ProjectManagerPlugin, member: NoteId, date: IsoDate, original: Attendance | undefined, next: ClockTimes): Promise<void> {
	const month = monthOfDate(date);
	const apply = (content: string) => {
		const rows = attendanceRows(content);
		if (rows.error) throw new Error(`${month} の作業ログ：${rows.error}`);
		return applyTableEdits(content, TABLE_SPEC.attendance, 'date', rows.snapshot, attendanceEdits(rows.rows, date, original, next));
	};
	await processWorklog(plugin, member, month, apply, next.clockIn !== null || next.clockOut !== null, '勤怠');
}

/**
 * メンバー×月の作業ログのノートの本文を書き換える。無ければ create のときだけ作る
 * @param what 作ったノートのプロパティを書けなかったときの知らせに出す、書いたものの名前
 */
async function processWorklog(plugin: ProjectManagerPlugin, member: NoteId, month: YearMonth, apply: (content: string) => string, create: boolean, what: string): Promise<void> {
	const { app, store } = plugin;
	const id = worklogId(member, month);
	const path = normalizePath(`${FOLDERS.logs}/${id}.md`);
	// 作業ログのフォルダの外（アーカイブなど）にあってもそれを使う（設計書 4.3）
	const existing = app.vault.getFileByPath(store.index.pathOf(id) ?? path);
	if (existing instanceof TFile) {
		await app.vault.process(existing, apply);
		return;
	}
	if (!create) return;
	// 作業ログの表を先に置く（ノートの並びを作業ログの入力と同じにするため）
	const { frontmatterWritten } = await createNoteFile(app, path, apply(`${emptyTable(TABLE_SPEC.worklog)}\n`), 'worklog', {
		type: 'worklog',
		member: toLink(member),
		month,
	});
	if (!frontmatterWritten) new Notice(`${what}は書きましたが、作業ログのプロパティを書き込めませんでした（${path}）。警告一覧で確認してください`, 10000);
}
