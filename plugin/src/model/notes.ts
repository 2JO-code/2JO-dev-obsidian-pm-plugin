import type { IsoDate, NoteId, TableRow, TitledNote, YearMonth } from './common';

export interface Milestone extends TableRow {
	name: string;
	date: IsoDate;
	/** 連動エピック（任意）。指定時はエピックの期限日を表示する */
	epic?: NoteId;
}

/** 工数配分表の1行：月×メンバーの配分工数 */
export interface Allocation extends TableRow {
	month: YearMonth;
	member: NoteId;
	hours: number;
}

export interface Project extends TitledNote {
	type: 'project';
	/** title は簡易プロジェクト名 */
	caseId: string;
	officialName: string;
	status: string;
	start?: IsoDate;
	due?: IsoDate;
	manager?: NoteId;
	/** 間接業務のプロジェクト。タスクは在籍者全員が作業ログ・作業時間に入れられる（要件 3.5） */
	indirect?: boolean;
	/** 進捗率と警告を出さない（配下のエピック・タスクも。要件 4.3, 4.4） */
	hideProgress?: boolean;
	milestones: Milestone[];
	allocations: Allocation[];
}

export interface Epic extends TitledNote {
	type: 'epic';
	project: NoteId;
	status: string;
	/** 担当者（1人） */
	owner?: NoteId;
	/** 例：`1.2`。表示順に使う。数値にしない（設計書 2章） */
	wbs?: string;
	start?: IsoDate;
	/** 期限日 */
	due?: IsoDate;
	inputs: string[];
	outputs: string[];
}

/** 本文のチェックリスト（サブタスク）の集計 */
export interface SubtaskCount {
	done: number;
	total: number;
}

export interface Task extends TitledNote {
	type: 'task';
	project: NoteId;
	epic?: NoteId;
	/** エピック内の連番（例：`3`）。表示は「エピックの WBS.連番」（設計書 11.17） */
	wbs?: string;
	/** スプリント（同じプロジェクトのもの1つ） */
	sprint?: NoteId;
	status: string;
	assignees: NoteId[];
	/** 見積工数(h)。0.25刻み */
	estimate?: number;
	/** 先行タスク */
	dependsOn: NoteId[];
	/** 開始日 */
	start?: IsoDate;
	/** 期限日（固定値） */
	due?: IsoDate;
	/** 終了日（実際に終わった日）。完了系のときだけ日程に使う */
	end?: IsoDate;
	/** 当初開始日（最初の計画。固定値） */
	planStart?: IsoDate;
	/** 当初終了日（最初の計画。固定値）。見込み終了日と比べて遅れを出す */
	planEnd?: IsoDate;
	subtasks: SubtaskCount;
}

/** スプリント。プロジェクトごとに作る。状態は期間から計算する（ファイルに持たない） */
export interface Sprint extends TitledNote {
	type: 'sprint';
	project: NoteId;
	start?: IsoDate;
	/** 終了日（最終日を含む） */
	end?: IsoDate;
	/** ゴール（1行） */
	goal?: string;
}

/** 個人休日の表の1行（印を出すだけで計算には使わない。要件3.5） */
export interface PersonalHoliday extends TableRow {
	date: IsoDate;
	memo: string;
}

export interface Member extends TitledNote {
	type: 'user';
	// title は氏名（姓・名とは別に入力する）
	/** 姓。入力しなおす前の古いメンバーには無い（設計書 4.5） */
	familyName?: string;
	/** 名 */
	givenName?: string;
	dailyHours: number;
	loadLimitPct: number;
	active: boolean;
	/** 既定の出勤・退勤（`H:MM`）。作業カレンダーで勤怠の無い日に出す。両方あるときだけ */
	workStart?: string;
	workEnd?: string;
	/** 本文の「個人休日」の表 */
	holidays: PersonalHoliday[];
}

/** USER の既定値（要件3.5） */
export const MEMBER_DEFAULTS = {
	dailyHours: 8,
	loadLimitPct: 120,
	active: true,
} as const satisfies Pick<Member, 'dailyHours' | 'loadLimitPct' | 'active'>;
