import type { IsoDate, NoteBase, NoteId, TableRow, YearMonth } from './common';

/** 作業ログ表の1行。同じ日付・タスクの行は集計時に合算する */
export interface WorklogEntry extends TableRow {
	date: IsoDate;
	task: NoteId;
	/** 予定(h)。空欄は 0 */
	planned: number;
	/** 実績(h)。空欄は 0 */
	actual: number;
	memo: string;
}

/** 作業時間の表の1行。時刻は `HH:MM`（15分刻み、終わりは 24:00 まで） */
export interface WorkSlot extends TableRow {
	date: IsoDate;
	start: string;
	end: string;
	task: NoteId;
	memo: string;
}

/** 勤怠の表の1行（作業カレンダー）。時刻は `H:MM`。片方だけのときは、無い方が空文字 */
export interface Attendance extends TableRow {
	date: IsoDate;
	clockIn: string;
	clockOut: string;
}

/** 作業ログ（ファイル名 `USER-UUID_YYYY-MM`）。メンバー×月で1ファイル */
export interface Worklog extends NoteBase {
	type: 'worklog';
	member: NoteId;
	month: YearMonth;
	entries: WorklogEntry[];
	/** 作業カレンダーで置いた作業時間（設計書 9.17） */
	slots: WorkSlot[];
	/** 作業カレンダーで置いた出勤・退勤。1日1行 */
	attendance: Attendance[];
}
