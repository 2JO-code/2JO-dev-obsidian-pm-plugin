import { type App, DropdownComponent, Setting, TextComponent } from 'obsidian';
import { clockText, DAY_MINUTES, SLOT_STEP } from '../calc/workSlots';
import { validateSlot, type SlotDraft } from '../forms/workSlots';
import type { NoteId, WorkSlot } from '../model';
import { FormModal } from './formModal';
import { errorBox, formField, formSection } from './formParts';

export interface WorkSlotModalOptions {
	/** 画面の見出しに出す日付とメンバー */
	heading: string;
	draft: SlotDraft;
	/** 変える作業時間（足すときは無し） */
	original?: WorkSlot;
	/** 選べるタスク（並べる順）。名前は「プロジェクト / タスク」 */
	tasks: readonly { id: NoteId; label: string }[];
	/** 同じ日の、ほかの作業時間 */
	others: readonly WorkSlot[];
	taskLabel: (id: NoteId) => string;
	/** 書き込む。next が無ければ消す。取りやめたら false（画面を閉じない） */
	save: (next: SlotDraft | undefined) => Promise<boolean | void>;
}

/** 時刻の選択肢（15分刻み） */
function clockOptions(d: DropdownComponent, from: number, to: number): void {
	for (let m = from; m <= to; m += SLOT_STEP) d.addOption(String(m), clockText(m));
}

/** 作業時間の入力画面（設計書 9.17）。タスク・開始・終了・メモを決める */
export class WorkSlotModal extends FormModal {
	private readonly draft: SlotDraft;

	constructor(
		app: App,
		private readonly options: WorkSlotModalOptions,
	) {
		super(app);
		this.draft = { ...options.draft };
	}

	onOpen(): void {
		this.setTitle(`${this.options.original ? '作業時間を編集' : '作業時間を追加'}（${this.options.heading}）`);
		this.render();
	}

	protected render(): void {
		const { contentEl, draft, options } = this;
		contentEl.empty();
		contentEl.addClass('pm-task-form');
		errorBox(contentEl, this.errors);

		const grid = formSection(contentEl, '', 2);
		const task = new DropdownComponent(formField(grid, 'タスク', { full: true, hint: '担当の未完了タスク' }));
		task.addOption('', '選んでください');
		const list = options.tasks.some((t) => t.id === draft.task) || draft.task === '' ? options.tasks : [{ id: draft.task, label: options.taskLabel(draft.task) }, ...options.tasks];
		for (const t of list) task.addOption(t.id, t.label);
		task.setValue(draft.task).onChange((v) => (draft.task = v));

		const start = new DropdownComponent(formField(grid, '開始'));
		clockOptions(start, 0, DAY_MINUTES - SLOT_STEP);
		start.setValue(String(draft.start)).onChange((v) => (draft.start = Number(v)));
		const end = new DropdownComponent(formField(grid, '終了'));
		clockOptions(end, SLOT_STEP, DAY_MINUTES);
		end.setValue(String(draft.end)).onChange((v) => (draft.end = Number(v)));
		new TextComponent(formField(grid, 'メモ（任意）', { full: true })).setValue(draft.memo).onChange((v) => (draft.memo = v));

		const buttons = new Setting(contentEl);
		if (options.original) {
			buttons.addButton((b) =>
				b
					.setButtonText('削除')
					.setWarning()
					.onClick(() => void this.submit(() => ({ errors: [], warnings: [] }), () => options.save(undefined))),
			);
		}
		this.footer(
			() =>
				void this.submit(
					() => ({ errors: validateSlot(draft, options.others, options.taskLabel), warnings: [] }),
					() => options.save(draft),
				),
			buttons,
		);
	}
}
