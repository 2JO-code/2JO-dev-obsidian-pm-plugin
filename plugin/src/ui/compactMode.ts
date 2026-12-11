import type ProjectManagerPlugin from '../main';
import { openDocuments } from './kindColors';

/** コンパクト表示のとき body に付けるクラス（設計書 9.18） */
const COMPACT_CLASS = 'pm-compact';

/** コンパクト表示を画面に当てはめる。別ウィンドウを開いたときにも当てはめる */
export function registerCompactMode(plugin: ProjectManagerPlugin): void {
	applyCompactMode(plugin);
	plugin.registerEvent(plugin.app.workspace.on('window-open', (win) => win.doc.body.toggleClass(COMPACT_CLASS, plugin.personal.compact)));
	plugin.register(() => {
		for (const doc of openDocuments(plugin)) doc.body.removeClass(COMPACT_CLASS);
	});
}

/** 個人の設定のコンパクト表示を、開いているすべてのウィンドウに当てはめる */
export function applyCompactMode(plugin: ProjectManagerPlugin): void {
	for (const doc of openDocuments(plugin)) doc.body.toggleClass(COMPACT_CLASS, plugin.personal.compact);
}

/** コンパクト表示を切り替えて保存する */
export function toggleCompactMode(plugin: ProjectManagerPlugin): void {
	plugin.personal.compact = !plugin.personal.compact;
	plugin.savePersonal();
	applyCompactMode(plugin);
}
