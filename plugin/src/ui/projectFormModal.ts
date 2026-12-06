import { type App, Setting } from 'obsidian';
import { projectFormToUpdate, type ProjectForm } from '../forms/projectForm';
import type { WorkCalendar } from '../calc/workdays';
import type { Member, StatusDef } from '../model';
import { FormModal, type FormNote } from './formModal';
import { dateSetting, errorBox, memberSetting, statusSetting } from './formParts';

export interface ProjectFormModalOptions {
	note: FormNote;
	form: ProjectForm;
	members: readonly Member[];
	statuses: StatusDef[];
	/** 期限日が休日かを確かめる */
	calendar: WorkCalendar;
}

/** プロジェクトの入力補助フォーム（設計書 4.5） */
export class ProjectFormModal extends FormModal {
	private readonly form: ProjectForm;

	constructor(
		app: App,
		private readonly options: ProjectFormModalOptions,
	) {
		super(app);
		this.form = { ...options.form };
	}

	onOpen(): void {
		this.setTitle('プロジェクトを編集');
		this.render();
	}

	protected render(): void {
		const { contentEl, form, options } = this;
		contentEl.empty();
		contentEl.addClass('pm-task-form');
		errorBox(contentEl, this.errors);

		new Setting(contentEl).setName('簡易プロジェクト名').addText((t) => t.setValue(form.title).onChange((v) => (form.title = v)));
		new Setting(contentEl).setName('正式案件名').addText((t) => t.setValue(form.officialName).onChange((v) => (form.officialName = v)));
		new Setting(contentEl).setName('案件ID').addText((t) => t.setValue(form.caseId).onChange((v) => (form.caseId = v)));
		statusSetting(contentEl, options.statuses, form.status, (v) => (form.status = v));
		dateSetting(contentEl, '開始日', '任意', form.start, (v) => (form.start = v));
		dateSetting(contentEl, '期限日', '任意', form.due, (v) => (form.due = v), options.calendar);
		memberSetting(contentEl, '責任者', '任意。1人', options.members, form.manager, (v) => (form.manager = v));
		new Setting(contentEl)
			.setName('間接業務')
			.setDesc('会議・事務など。タスクは担当者でなくても、在籍者全員が作業ログ・作業カレンダーに入れられます')
			.addToggle((t) =>
				t.setValue(form.indirect).onChange((v) => {
					form.indirect = v;
					// 間接業務にしたら、初めは進捗率・警告を出さない
					if (v && !form.hideProgress) {
						form.hideProgress = true;
						this.render();
					}
				}),
			);
		new Setting(contentEl)
			.setName('進捗率・警告を出さない')
			.setDesc('このプロジェクトと配下のエピック・タスクの進捗率と警告（期限超過・工数超過・配分超過など）を出しません。メンバーの負荷の警告は出ます')
			.addToggle((t) => t.setValue(form.hideProgress).onChange((v) => (form.hideProgress = v)));

		this.footer(
			() => void this.save(),
			new Setting(contentEl).setDesc('マイルストーン・工数配分は、プロジェクト状況のそれぞれの「編集」から変えます'),
		);
	}

	private async save(): Promise<void> {
		const { options } = this;
		await this.submitNote(
			options.note,
			() => projectFormToUpdate(this.form, options.statuses),
			(result) => result.update,
		);
	}
}
