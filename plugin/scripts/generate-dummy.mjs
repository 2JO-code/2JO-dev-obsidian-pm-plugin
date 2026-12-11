// 動作確認用のダミーデータを開発用Vaultに作る。生成ルールは docs/DUMMY_DATA.md（章番号はそこを指す）。
//
//   node scripts/generate-dummy.mjs            作る（すでにあれば消してから作り直す）
//   node scripts/generate-dummy.mjs --clean    消すだけ
//   オプション：--vault <パス>（既定は OBSIDIAN_VAULT か ../../dev-projectmanager-plugin-vault）、--seed <数>、
//             --today <YYYY-MM-DD>（基準日。既定は実行した日）
//
// 作るノートには frontmatter に `dummy: true` を入れ、消すときはそれが入ったファイルだけを消す（2章）。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
	const i = args.indexOf(name);
	return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const vault = path.resolve(root, option('--vault', process.env.OBSIDIAN_VAULT ?? '../../dev-projectmanager-plugin-vault'));
const clean = args.includes('--clean');
let seed = Number(option('--seed', '20261101'));

// ---- 規模（3章） ----
const MEMBER_COUNT = 50;
const RETIRED_COUNT = 3;
const EPICS_PER_PROJECT = [5, 8];
const TASKS_PER_EPIC = [40, 70];
/** 基準日（今日）。この日に開くと、わざと入れた警告だけが出る */
const TODAY = option('--today', localToday());
/** 作業ログを作る月（基準日の2か月前〜2か月後） */
const LOG_MONTHS = [-2, -1, 0, 1, 2].map((n) => addMonths(TODAY.slice(0, 7), n));

function localToday() {
	const d = new Date();
	const pad = (n) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function addMonths(month, n) {
	const [y, m] = month.split('-').map(Number);
	const i = y * 12 + (m - 1) + n;
	return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

// ---- 乱数（seed 固定） ----
function random() {
	seed = (seed * 1664525 + 1013904223) % 4294967296;
	return seed / 4294967296;
}
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;
const q4 = (h) => Math.round(h * 4) / 4;
const floor4 = (h) => Math.floor(h * 4) / 4;
function sample(list, n) {
	const copy = [...list];
	const result = [];
	while (result.length < n && copy.length > 0) result.push(copy.splice(Math.floor(random() * copy.length), 1)[0]);
	return result;
}
const shuffle = (list) => sample(list, list.length);
const sum = (list) => list.reduce((a, b) => a + b, 0);

// ---- UUID v7（src/id/uuid7.ts と同じ形式） ----
let clock = Date.UTC(2026, 9, 1);
function uuid7() {
	const bytes = new Uint8Array(16);
	let ms = clock++;
	for (let i = 5; i >= 0; i--) {
		bytes[i] = ms % 256;
		ms = Math.floor(ms / 256);
	}
	for (let i = 6; i < 16; i++) bytes[i] = Math.floor(random() * 256);
	bytes[6] = (bytes[6] & 0x0f) | 0x70;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ---- 日付・時刻 ----
const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => fmt(new Date(toDate(s).getTime() + n * 86400000));
const weekday = (s) => toDate(s).getUTCDay();
const LOG_FROM = `${LOG_MONTHS[0]}-01`;
const LOG_TO = addDays(`${addMonths(LOG_MONTHS[4], 1)}-01`, -1);
/** その週の月曜 */
const monday = (s) => addDays(s, -((weekday(s) + 6) % 7));
const hm = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const toMin = (s) => {
	const [h, m] = s.split(':').map(Number);
	return h * 60 + m;
};

// ---- frontmatter の書き出し（プラグインが書く形にそろえる。設計書 4.1） ----
function yamlValue(v) {
	if (typeof v === 'number' || typeof v === 'boolean') return String(v);
	if (/^\d{1,2}:\d{2}$/.test(v)) return v;
	// リンク・数字に見える文字列・記号を含む文字列は引用符で囲む
	if (/^\[\[|^[\d.]+$|^(true|false|null|yes|no)$|[:#[\]{},&*!|>'"%@`]|^[-?\s]|\s$/.test(v)) return JSON.stringify(v);
	return v;
}
/** 項目は FRONTMATTER_KEYS（src/model/frontmatter.ts）の順に渡す */
function frontmatter(fields) {
	const lines = ['---'];
	for (const [key, value] of Object.entries(fields)) {
		if (value === undefined || value === null) continue;
		if (Array.isArray(value)) {
			if (value.length === 0) continue;
			lines.push(`${key}:`);
			for (const item of value) lines.push(`  - ${yamlValue(item)}`);
		} else {
			lines.push(`${key}: ${yamlValue(value)}`);
		}
	}
	lines.push('dummy: true', '---');
	return lines.join('\n');
}
const link = (id) => `[[${id}]]`;
const cellLink = (id, title) => `[[${id}\\|${title}]]`;
const table = (heading, columns, rows) => [`## ${heading}`, `| ${columns.join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...rows];

// ---- Vault ----
if (!existsSync(path.join(vault, '.obsidian'))) {
	console.error(`Vault が見つかりません: ${vault}`);
	process.exit(1);
}
const settingsPath = path.join(vault, '.obsidian', 'plugins', 'project-manager', 'data.json');
const folders = {
	projects: 'Projects',
	epics: 'Epics',
	tasks: 'Tasks',
	members: 'Members',
	logs: 'Members/Logs',
	sprints: 'Sprints',
	config: '_pm',
	...(existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')).folders : {}),
};

/** dummy: true のファイルを消す */
function removeDummy() {
	let count = 0;
	const walk = (dir) => {
		if (!existsSync(dir)) return;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const p = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!entry.name.startsWith('.')) walk(p);
			} else if (entry.name.endsWith('.md') && /^---\r?\n[\s\S]*?\r?\ndummy: true\r?\n---/.test(readFileSync(p, 'utf8'))) {
				rmSync(p);
				count++;
			}
		}
	};
	walk(vault);
	return count;
}

const removed = removeDummy();
console.log(`ダミーデータを ${removed} 件消しました`);
if (clean) process.exit(0);

const files = new Map();
const write = (folder, id, content) => files.set(path.join(vault, folder, `${id}.md`), `${content}\n`);

// ---- 稼働日（_pm/calendar.json を読むだけ。2章） ----
const calendarPath = path.join(vault, folders.config, 'calendar.json');
const calendar = existsSync(calendarPath) ? JSON.parse(readFileSync(calendarPath, 'utf8')) : { weekendsOff: true, holidays: [] };
const holidays = new Set((calendar.holidays ?? []).map((h) => h.date));
const isWorkday = (s) => {
	const day = weekday(s);
	return !(calendar.weekendsOff && (day === 0 || day === 6)) && !holidays.has(s);
};
/** 稼働日の並び。日程は「何番目の稼働日か」で組み立ててから日付にする */
const WORKDAYS = [];
for (let d = addDays(TODAY, -1500); d <= addDays(TODAY, 1500); d = addDays(d, 1)) if (isWorkday(d)) WORKDAYS.push(d);
/** その日か次の稼働日の番号 */
function wdIndex(s) {
	let lo = 0;
	let hi = WORKDAYS.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (WORKDAYS[mid] < s) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}
const wd = (i) => WORKDAYS[i];
const TODAY_INDEX = wdIndex(TODAY);

// ---- メンバー（4章） ----
const FAMILY = ['佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤', '吉田', '山田', '佐々木', '山口', '松本', '井上', '木村', '林', '清水', '山崎'];
const GIVEN = ['翔', '陽菜', '蓮', '結衣', '大和', '葵', '悠真', '凛', '湊', 'さくら', '樹', '美咲', '颯太', '花', '陸'];
const HOLIDAY_MEMOS = ['有給', '有給', '有給', '代休', '通院'];
const members = Array.from({ length: MEMBER_COUNT }, (_, i) => {
	const familyName = `【ダミー】${FAMILY[i % FAMILY.length]}`;
	const givenName = GIVEN[(i * 7) % GIVEN.length];
	const dailyHours = chance(0.1) ? 6 : 8;
	const r = random();
	const work = dailyHours === 6 ? ['9:00', '16:00'] : r < 0.7 ? ['9:00', '18:00'] : r < 0.9 ? ['10:00', '19:00'] : [undefined, undefined];
	const active = i < MEMBER_COUNT - RETIRED_COUNT;
	/** 個人休日：日付 → メモ */
	const personal = new Map();
	if (active && i % 2 === 0) {
		for (const month of LOG_MONTHS) {
			const days = WORKDAYS.filter((d) => d.startsWith(month));
			for (const d of sample(days, int(0, 2))) personal.set(d, pick(HOLIDAY_MEMOS));
		}
	}
	return {
		id: `USER-${uuid7()}`,
		title: `${familyName} ${givenName}`,
		familyName,
		givenName,
		dailyHours,
		loadLimitPct: pick([100, 120, 120, 120, 120, 150]),
		active,
		workStart: work[0],
		workEnd: work[1],
		personal,
		brokenHolidayRow: null,
	};
});
const activeMembers = members.filter((m) => m.active);
const retiredMembers = members.filter((m) => !m.active);
const memberWorkday = (m, d) => isWorkday(d) && !m.personal.has(d);

// ---- 業務の種類ごとの語彙（5.1） ----
const GENRES = [
	{
		names: ['新型カメラ紹介映像', '展示会用製品CG', '取扱説明アニメーション'],
		official: '制作業務',
		final: '納品',
		objects: ['本体', '外装パーツ', '内部機構', '操作パネル', '付属品', 'パッケージ', '背景セット', '人物', 'ロゴ', '展示台', '照明器具', 'ケーブル類', 'ディスプレイ', 'レンズ'],
		phases: [
			['企画・設計', ['の資料整理', 'の構成案', 'の絵コンテ', 'の仕様確認']],
			['モデリング', ['のモデリング', 'のリトポロジー', 'のUV展開', 'の形状修正']],
			['マテリアル', ['の質感設定', 'のテクスチャ作成', 'の色合わせ']],
			['アニメーション', ['の動き付け', 'のカメラ設定', 'のタイミング調整']],
			['ライティング', ['のライティング', 'の影の調整', 'の反射調整']],
			['レンダリング', ['のテストレンダリング', 'の本番レンダリング', 'のレンダー設定']],
			['合成・編集', ['の合成', 'の色調整', 'のテロップ入れ']],
			['納品準備', ['の最終チェック', 'の書き出し', 'の修正対応']],
		],
		checklist: ['参考資料を確認する', '作業データを作る', '社内チェックを受ける', '指摘を反映する', '共有フォルダに保存する', '責任者に報告する'],
	},
	{
		names: ['販売管理システム刷新', '在庫管理システム構築', '受発注のWeb化'],
		official: '開発業務',
		final: '本番稼働',
		objects: ['ログイン', '受注登録', '在庫照会', '出荷指示', '請求書発行', '顧客マスタ', '商品マスタ', '売上集計', '権限管理', '帳票出力', 'データ連携', '操作ログ', '通知メール', '検索画面'],
		phases: [
			['要件定義', ['の要件整理', 'の業務フロー作成', 'の要件レビュー']],
			['基本設計', ['の画面設計', 'のテーブル設計', 'のIF設計', 'の基本設計レビュー']],
			['詳細設計', ['の詳細設計', 'の処理設計', 'の詳細設計レビュー']],
			['実装', ['の実装', 'のコードレビュー', 'の不具合修正']],
			['単体テスト', ['の単体テスト仕様', 'の単体テスト', 'の単体テスト結果確認']],
			['結合テスト', ['の結合テスト仕様', 'の結合テスト', 'の障害対応']],
			['移行', ['のデータ移行', 'の移行リハーサル', 'の移行手順書']],
			['運用準備', ['の運用手順書', 'の利用者向け説明', 'の引き継ぎ']],
		],
		checklist: ['前工程の成果物を読む', '作業する', 'セルフチェックする', 'レビューを依頼する', '指摘を直す', '成果物を登録する'],
	},
	{
		names: ['耐熱樹脂の開発', '軽量合金の評価', '表面コーティングの研究'],
		official: '共同研究',
		final: '最終報告',
		objects: ['試料A', '試料B', '試料C', '比較材', '耐熱材', '樹脂系', '金属系', '薄膜', '粉体', '複合材', '表面処理品', '標準試料'],
		phases: [
			['文献調査', ['の文献収集', 'の先行研究整理', 'の調査まとめ']],
			['試料作製', ['の配合検討', 'の試作', 'の前処理', 'の試料作製']],
			['測定', ['の強度測定', 'の熱特性測定', 'の顕微鏡観察', 'の組成分析']],
			['解析', ['のデータ整理', 'の統計解析', 'の結果考察']],
			['追加試験', ['の再現試験', 'の条件変更試験', 'の耐久試験']],
			['報告書', ['の報告書作成', 'の図表作成', 'の社内報告']],
			['特許調査', ['の特許調査', 'の権利範囲確認']],
			['評価', ['の評価', 'の評価会資料', 'の総合評価']],
		],
		checklist: ['手順書を確認する', '装置を予約する', '作業する', '記録を残す', 'データを共有フォルダに置く', '結果を報告する'],
	},
];
const DESCRIPTIONS = ['前工程の成果物を確認してから始める。', '終わったらレビューを依頼する。', '不明点は責任者に確認する。', '成果物は共有フォルダに置く。', '前回の指摘を反映する。'];
const ESTIMATES = [4, 6, 8, 8, 10, 12, 12, 16, 16, 20, 24, 32, 40];

// ---- プロジェクトの並び（5.1） ----
const PLANS = [
	{ status: '進行中', startAgo: [90, 130], sprints: true },
	{ status: '進行中', startAgo: [60, 100], sprints: true },
	{ status: '進行中', startAgo: [100, 150] },
	{ status: '進行中', startAgo: [40, 70] },
	{ status: '進行中', startAgo: [60, 110], hideProgress: true },
	{ status: '受注', startAhead: [14, 14] },
	{ status: '保留', startAgo: [120, 160], stopAgo: 30 },
	{ status: 'クローズ', endAgo: 60 },
	{ status: '提案中', startAhead: [40, 60] },
	{ status: '進行中', indirect: true },
];
const IN_PROGRESS = ['進行中', '進行中', '進行中', 'レビュー待ち', '差し戻し'];
const ACTIVE_STATUSES = new Set(['進行中', 'レビュー待ち', '差し戻し']);

const projects = [];
const tasks = [];
const taskById = new Map();

for (const [p, plan] of PLANS.entries()) {
	const id = `PJT-${uuid7()}`;
	if (plan.indirect) {
		projects.push(makeIndirectProject(id, p));
		continue;
	}
	const genre = GENRES[p % GENRES.length];
	const name = genre.names[Math.floor(p / GENRES.length)];
	const title = `【ダミー】${name}`;
	const closed = plan.status === 'クローズ';
	const team = closed ? [...sample(activeMembers, int(6, 9)), ...retiredMembers] : sample(activeMembers, int(10, 16));
	const project = {
		id,
		index: p,
		plan,
		genre,
		title,
		status: plan.status,
		team,
		manager: team.find((m) => m.active),
		epics: [],
		hideProgress: !!plan.hideProgress,
	};

	// 日程は「プロジェクトの開始から何番目の稼働日か」で組む（5.3）
	// 1人が同時に持つのは2件まで。lanes はそれぞれの手が空く日（番号）
	const lanes = new Map(team.map((m) => [m, [0, 0]]));
	const free = (m) => Math.min(...lanes.get(m));
	const epicCount = int(...EPICS_PER_PROJECT);
	let epicEarliest = 0;
	for (let e = 0; e < epicCount; e++) {
		const [phase, verbs] = genre.phases[e];
		const epic = { id: `EPIC-${uuid7()}`, title: `【ダミー】${phase}`, phase, wbs: String(e + 1), project, sub: [], tasks: [] };
		// 工程のメンバーは、手の空く日が早い人から選ぶ
		epic.sub = shuffle(team)
			.sort((a, b) => free(a) - free(b))
			.slice(0, int(3, 5));
		const titles = shuffle(genre.objects.flatMap((o) => verbs.map((v) => `${o}${v}`)));
		const count = int(...TASKS_PER_EPIC);
		for (let t = 0; t < count; t++) {
			const base = titles[t % titles.length];
			const round = Math.floor(t / titles.length);
			// 担当は工程のメンバーのうち、いちばん早く手が空く人
			const assignee = shuffle(epic.sub).reduce((a, b) => (free(b) < free(a) ? b : a));
			const estimate = Math.max(2, q4(pick(ESTIMATES) * (0.8 + random() * 0.4)));
			const days = Math.max(1, Math.ceil(estimate / (assignee.dailyHours * (0.4 + random() * 0.3))));
			const prevInEpic = epic.tasks[t - 1];
			const prevEpic = project.epics[e - 1];
			const pred = t > 0 ? (chance(0.4) ? prevInEpic : null) : prevEpic && chance(0.2) ? prevEpic.tasks[prevEpic.tasks.length - 1] : null;
			const startOff = Math.max(epicEarliest + int(0, 5), free(assignee) + (chance(0.3) ? 1 : 0), pred ? pred.endOff + 1 + int(0, 1) : 0);
			const task = {
				id: `TASK-${uuid7()}`,
				title: `【ダミー】${base}${round > 0 ? `（その${round + 1}）` : ''}`,
				project,
				epic,
				wbs: String(t + 1),
				assignee,
				estimate,
				dependsOn: pred ? [pred] : [],
				successors: [],
				startOff,
				endOff: startOff + days - 1,
				checklist: sample(genre.checklist, int(0, 5)).sort((a, b) => genre.checklist.indexOf(a) - genre.checklist.indexOf(b)),
				description: `${base}を行う。${pick(DESCRIPTIONS)}`,
			};
			if (pred) pred.successors.push(task);
			const own = lanes.get(assignee);
			own[own.indexOf(free(assignee))] = task.endOff + 1;
			epic.tasks.push(task);
			tasks.push(task);
			taskById.set(task.id, task);
		}
		epicEarliest += int(8, 12);
		project.epics.push(epic);
	}

	// 開始日を決めて日付にする
	const lastOff = Math.max(...project.epics.flatMap((e) => e.tasks.map((t) => t.endOff)));
	const anchor = closed
		? wdIndex(addDays(TODAY, -plan.endAgo)) - lastOff
		: plan.startAhead
			? wdIndex(addDays(TODAY, int(...plan.startAhead)))
			: wdIndex(addDays(TODAY, -int(...plan.startAgo)));
	project.anchor = anchor;
	project.stop = plan.stopAgo ? addDays(TODAY, -plan.stopAgo) : null;
	for (const epic of project.epics) for (const t of epic.tasks) scheduleTask(t, anchor);
	projects.push(project);
}

/** 日程・ステータス・終了日・当初を決める（5.3） */
function scheduleTask(t, anchor) {
	const { project } = t;
	t.startIndex = anchor + t.startOff;
	t.start = wd(t.startIndex);
	t.due = wd(anchor + t.endOff);
	const pastStatus = chance(0.05) ? '中止' : '完了';
	if (project.status === '提案中') t.status = '未着手';
	else if (project.status === 'クローズ') t.status = pastStatus;
	else if (project.status === '保留') t.status = t.due < project.stop ? pastStatus : '保留';
	else if (t.due < TODAY) t.status = pastStatus;
	else if (t.start <= TODAY) t.status = pick(IN_PROGRESS);
	else t.status = chance(0.05) ? '保留' : '未着手';
	if (t.status === '完了') t.end = wd(Math.max(t.startIndex, wdIndex(t.due) - int(0, 2)));
	if (chance(0.8)) {
		const r = random();
		const shift = r < 0.7 ? 0 : r < 0.9 ? -int(1, 5) : int(1, 3);
		t.planStart = wd(wdIndex(t.start) + shift);
		t.planEnd = wd(wdIndex(t.due) + shift);
	}
}

/** 間接業務のプロジェクト（5.1・5.3）。タスクは担当者・期限日なしで、ずっと進行中 */
function makeIndirectProject(id, p) {
	const project = { id, index: p, plan: PLANS[p], title: '【ダミー】間接業務', status: '進行中', team: activeMembers, manager: activeMembers[0], epics: [], indirect: true };
	const groups = [
		['会議', ['定例会議', '部内ミーティング', '1on1']],
		['事務', ['週報', '経費精算', '勤怠の締め']],
		['教育', ['社内研修', '勉強会']],
	];
	for (const [e, [phase, names]] of groups.entries()) {
		const epic = { id: `EPIC-${uuid7()}`, title: `【ダミー】${phase}`, phase, wbs: String(e + 1), project, sub: [activeMembers[0]], tasks: [] };
		for (const [t, name] of names.entries()) {
			const task = {
				id: `TASK-${uuid7()}`,
				title: `【ダミー】${name}`,
				project,
				epic,
				wbs: String(t + 1),
				status: '進行中',
				dependsOn: [],
				successors: [],
				checklist: [],
				description: `${name}の時間を記録する。`,
				indirect: true,
			};
			epic.tasks.push(task);
			tasks.push(task);
			taskById.set(task.id, task);
		}
		project.epics.push(epic);
	}
	return project;
}
const indirectProject = projects.find((p) => p.indirect);
const meetingTask = indirectProject.epics[0].tasks[0];
const weeklyReportTask = indirectProject.epics[1].tasks[0];

// ---- 作業ログ（6.1） ----
/** `member.id|date` → 行の一覧 { task, planned, actual } */
const days = new Map();
const dayRows = (m, d) => {
	const key = `${m.id}|${d}`;
	if (!days.has(key)) days.set(key, []);
	return days.get(key);
};
/** タスク → 実績の合計 */
const actualUsed = new Map();
const remaining = (t) => (t.estimate ?? Infinity) - (actualUsed.get(t) ?? 0);
const addActual = (t, h) => actualUsed.set(t, (actualUsed.get(t) ?? 0) + h);

/** タスクの期間のうち、担当者の勤務日の数（見積を割り振る日数） */
function taskWorkdays(t) {
	let n = 0;
	for (let d = t.start; d <= t.due; d = addDays(d, 1)) if (memberWorkday(t.assignee, d) && loggable(t, d)) n++;
	return n;
}
/** その日に予定を入れるタスクか */
function loggable(t, d) {
	const { project } = t;
	if (project.status === '提案中') return false;
	// 保留のプロジェクトは止めた日まで作業した。ほかの保留のタスクは作業しない
	if (project.stop) return d < project.stop;
	return t.status !== '保留';
}
const tasksByMember = new Map(members.map((m) => [m, []]));
for (const t of tasks) if (t.assignee) tasksByMember.get(t.assignee).push(t);
for (const t of tasks) if (t.assignee) t.perDay = t.estimate / Math.max(1, taskWorkdays(t));

for (const m of members) {
	const mine = tasksByMember.get(m);
	for (let d = LOG_FROM; d <= LOG_TO; d = addDays(d, 1)) {
		if (!memberWorkday(m, d)) continue;
		const rows = [];
		// 間接業務：水曜に定例会議1h、その週の最後の勤務日に週報0.5h（退職者は無し）
		if (m.active) {
			if (weekday(d) === 3) rows.push({ task: meetingTask, planned: 1 });
			const nextWorkdayInWeek = [1, 2, 3, 4].map((n) => addDays(d, n)).find((x) => monday(x) === monday(d) && memberWorkday(m, x));
			if (!nextWorkdayInWeek) rows.push({ task: weeklyReportTask, planned: 0.5 });
		}
		const indirectHours = sum(rows.map((r) => r.planned));
		const work = mine.filter((t) => t.start <= d && d <= t.due && loggable(t, d));
		const cap = m.dailyHours * 0.9 - indirectHours;
		const total = sum(work.map((t) => t.perDay));
		const scale = total > cap ? cap / total : 1;
		for (const t of work) rows.push({ task: t, planned: Math.max(0.25, floor4(t.perDay * scale)) });
		trim(rows, m.dailyHours, 'planned');
		if (rows.length === 0) continue;
		// 実績は基準日より前だけ。予定の0.8〜1.1倍で、見積と1日の通常稼働時間を超えない
		if (d < TODAY) {
			for (const r of rows) {
				const a = r.task.indirect ? r.planned : Math.min(q4(r.planned * (0.8 + random() * 0.3)), floor4(remaining(r.task)));
				r.actual = Math.max(0, a);
			}
			trim(rows, m.dailyHours, 'actual');
			for (const r of rows) addActual(r.task, r.actual);
		}
		dayRows(m, d).push(...rows);
	}
}

/** 行の合計が limit を超えないよう、大きい行から0.25ずつ減らす */
function trim(rows, limit, key) {
	while (sum(rows.map((r) => r[key] ?? 0)) > limit) {
		const big = rows.reduce((a, b) => ((b[key] ?? 0) > (a[key] ?? 0) ? b : a));
		big[key] -= 0.25;
	}
}

// ---- わざと入れる警告（7.1） ----
const injected = [];
const note = (where, kind, what) => injected.push(`${where}：${kind}「${what}」`);
const workProjects = projects.filter((p) => !p.indirect);
const byIndex = (i) => projects[i];
const ownTasks = (p) => p.epics.flatMap((e) => e.tasks);
const epicLastEnd = (epic) => epic.tasks.map((t) => t.due).sort().pop();

// 期限超過：並び1〜5（5 は hide_progress）。エピックの期限日が先のものから選ぶ（上位の警告を出さないため）
for (const i of [0, 1, 2, 3, 4]) {
	const p = byIndex(i);
	const t = pick(ownTasks(p).filter((x) => x.status === '完了' && x.due < TODAY && x.due >= addDays(TODAY, -20) && epicLastEnd(x.epic) > addDays(TODAY, 7)));
	if (!t) continue;
	t.status = '進行中';
	t.end = undefined;
	t.injected = true;
	note(p.title, '期限超過', t.title);
}
// 工数超過：並び1〜5
for (const i of [0, 1, 2, 3, 4]) {
	const p = byIndex(i);
	const t = pick(ownTasks(p).filter((x) => !x.injected && (actualUsed.get(x) ?? 0) >= 4));
	if (!t) continue;
	t.estimate = Math.max(0.25, floor4(actualUsed.get(t) * 0.7));
	t.injected = true;
	note(p.title, '工数超過', t.title);
}
// 期限超過見込み：並び1〜4・6。期限日を開始日より前にする。先行の無いものから選ぶ（スプリントの順番違いを出さないため）
for (const i of [0, 1, 2, 3, 5]) {
	const p = byIndex(i);
	const t = pick(ownTasks(p).filter((x) => !x.injected && x.status === '未着手' && x.dependsOn.length === 0 && x.start >= addDays(TODAY, 7)));
	if (!t) continue;
	t.due = wd(wdIndex(t.start) - int(1, 3));
	t.planStart = undefined;
	t.planEnd = undefined;
	t.injected = true;
	note(p.title, '期限超過見込み', t.title);
}

// エピックの期限日・ステータス（5.2）
for (const p of projects) {
	for (const epic of p.epics) {
		if (p.indirect) {
			epic.status = '進行中';
			continue;
		}
		epic.start = epic.tasks.map((t) => t.start).sort()[0];
		epic.due = wd(wdIndex(epicLastEnd(epic)) + int(0, 5));
		epic.status = epicStatus(epic.tasks.map((t) => t.status));
	}
}
function epicStatus(statuses) {
	if (statuses.every((s) => s === '完了' || s === '中止')) return statuses.includes('完了') ? '完了' : '中止';
	if (statuses.some((s) => ACTIVE_STATUSES.has(s))) return '進行中';
	if (statuses.some((s) => s === '保留') && !statuses.includes('未着手')) return '保留';
	if (statuses.includes('完了')) return '進行中';
	return '未着手';
}
// 上位の期限超過見込み：並び2のエピック1つ。期限日を配下の見込み終了日より前（ただし今日より後）にする
{
	const p = byIndex(1);
	const epic = pick(
		p.epics.filter((e) => {
			const open = e.tasks.filter((t) => t.status !== '完了' && t.status !== '中止' && t.status !== '保留' && !t.injected);
			return open.length > 0 && wdIndex(open.map((t) => t.due).sort().pop()) > TODAY_INDEX + 10;
		}),
	);
	if (epic) {
		epic.due = wd(wdIndex(epicLastEnd(epic)) - 3);
		note(p.title, '上位の期限超過見込み', epic.title);
	}
}

// 負荷注意2人・負荷警告1人：来週の予定を増やす（7.1）
{
	const week = Array.from({ length: 7 }, (_, n) => addDays(monday(addDays(TODAY, 7)), n));
	const busy = (m) => week.filter((d) => memberWorkday(m, d)).every((d) => (days.get(`${m.id}|${d}`) ?? []).some((r) => !r.task.indirect));
	const candidates = shuffle(activeMembers.filter(busy));
	const warn = candidates.find((m) => m.loadLimitPct >= 120);
	const cautions = candidates.filter((m) => m !== warn).slice(0, 2);
	const raise = (m, ratio, kind) => {
		for (const d of week.filter((x) => memberWorkday(m, x))) {
			const rows = days.get(`${m.id}|${d}`);
			const target = q4(m.dailyHours * ratio);
			const fixed = sum(rows.filter((r) => r.task.indirect).map((r) => r.planned));
			const work = rows.filter((r) => !r.task.indirect);
			const current = sum(work.map((r) => r.planned));
			for (const r of work) r.planned = Math.max(0.25, floor4((r.planned * (target - fixed)) / current));
			work[0].planned += target - fixed - sum(work.map((r) => r.planned));
		}
		note(m.title, kind, `${week[0]} の週`);
	};
	for (const m of cautions) raise(m, 1.1, '負荷注意');
	if (warn) raise(warn, (warn.loadLimitPct / 100) * 1.1, '負荷警告');
}

// 休日稼働2人：過去の土日に1回、個人休日に1回（7.1）
{
	const recent = Array.from({ length: 21 }, (_, n) => addDays(TODAY, -n - 1));
	const activeTask = (m, d, h) => tasksByMember.get(m).find((t) => t.start <= d && d <= t.due && loggable(t, d) && remaining(t) >= h);
	const putHoliday = (m, d, h, kind) => {
		const t = activeTask(m, d, h);
		dayRows(m, d).push({ task: t, planned: h, actual: h });
		addActual(t, h);
		note(m.title, kind, `${d} ${t.title}`);
	};
	const weekendDay = shuffle(activeMembers)
		.flatMap((m) => recent.filter((d) => !isWorkday(d)).map((d) => [m, d]))
		.find(([m, d]) => activeTask(m, d, 2));
	if (weekendDay) putHoliday(weekendDay[0], weekendDay[1], 2, '休日稼働（土日）');
	const personalDay = shuffle(activeMembers.filter((m) => m !== weekendDay?.[0]))
		.flatMap((m) => [...m.personal.keys()].filter((d) => d < TODAY && d >= LOG_FROM && isWorkday(d)).map((d) => [m, d]))
		.find(([m, d]) => activeTask(m, d, 3));
	if (personalDay) putHoliday(personalDay[0], personalDay[1], 3, '休日稼働（個人休日）');
}

// ---- スプリント（5.4・7.2） ----
const sprints = [];
for (const p of workProjects.filter((x) => x.plan.sprints)) {
	const own = ownTasks(p);
	const last = own.map((t) => t.due).sort().pop();
	const list = [];
	for (let start = wd(p.anchor), n = 1; start <= last; start = addDays(start, 14), n++) {
		list.push({ id: `SPRINT-${uuid7()}`, title: `【ダミー】スプリント ${n}`, project: p, start, end: addDays(start, 13), tasks: [] });
	}
	const horizon = addDays(TODAY, 28);
	for (const t of own) {
		if (t.due > horizon) continue;
		const s = list.find((x) => x.start <= t.due && t.due <= x.end);
		if (s) t.sprint = s;
	}
	p.sprints = list;
	sprints.push(...list);
}
{
	// 期限日がスプリントの外：並び1。後続の無いタスクを1つ後のスプリントへ
	const p = byIndex(0);
	const t = pick(ownTasks(p).filter((x) => x.sprint && ACTIVE_STATUSES.has(x.status) && x.successors.length === 0 && !x.injected));
	const next = t && p.sprints[p.sprints.indexOf(t.sprint) + 1];
	if (next) {
		t.sprint = next;
		note(p.title, '期限日がスプリントの外', t.title);
	}
}
{
	// 順番違い：並び2。後続が1つだけの先行タスクを未割り当てにする
	const p = byIndex(1);
	const open = (x) => x.status === '未着手' || ACTIVE_STATUSES.has(x.status);
	const t = pick(ownTasks(p).filter((x) => x.sprint && open(x) && !x.injected && x.successors.length === 1 && x.successors[0].sprint && open(x.successors[0])));
	if (t) {
		t.sprint = undefined;
		note(p.title, '順番違い', `${t.title} → ${t.successors[0].title}`);
	}
}
for (const s of sprints) {
	const own = ownTasks(s.project).filter((t) => t.sprint === s);
	const phases = own.map((t) => t.epic.phase);
	const top = phases.sort((a, b) => phases.filter((x) => x === b).length - phases.filter((x) => x === a).length)[0];
	s.goal = top ? `${top}を予定どおり進める` : undefined;
}

// ---- 作業時間・勤怠（6.2・7.2） ----
const timeMembers = sample(
	activeMembers.filter((m) => m.workStart !== '10:00'),
	10,
);
/** `member.id|date` → { times: [{start, end, task}], attendance: {in, out} } */
const calendarDays = new Map();
const TIME_FROM = addDays(monday(TODAY), -14);
for (const m of timeMembers) {
	for (let d = TIME_FROM; d < TODAY; d = addDays(d, 1)) {
		const rows = (days.get(`${m.id}|${d}`) ?? []).filter((r) => r.actual > 0);
		if (rows.length === 0) continue;
		const times = [];
		let cursor = 9 * 60;
		for (const r of rows) {
			let left = r.actual * 60;
			while (left > 0) {
				if (cursor >= 12 * 60 && cursor < 13 * 60) cursor = 13 * 60;
				const until = cursor < 12 * 60 ? Math.min(cursor + left, 12 * 60) : cursor + left;
				times.push({ start: cursor, end: until, task: r.task });
				left -= until - cursor;
				cursor = until;
			}
		}
		const attendance = { in: 9 * 60 - pick([0, 15, 30]), out: Math.max(cursor, toMin(m.workEnd ?? '18:00')) + pick([0, 15, 30]) };
		calendarDays.set(`${m.id}|${d}`, { member: m, date: d, times, attendance, rows });
	}
}
{
	const entries = shuffle([...calendarDays.values()]);
	const dayActual = (c) => sum((days.get(`${c.member.id}|${c.date}`) ?? []).map((r) => r.actual ?? 0));
	// 実績と作業時間の不一致：作業ログの実績だけ0.5h増やす
	const mismatch = entries.find((c) => isWorkday(c.date) && dayActual(c) <= c.member.dailyHours - 0.5 && c.rows.some((r) => !r.task.indirect && remaining(r.task) >= 0.5));
	if (mismatch) {
		const r = mismatch.rows.find((x) => !x.task.indirect && remaining(x.task) >= 0.5);
		r.actual += 0.5;
		addActual(r.task, 0.5);
		note(mismatch.member.title, '実績と作業時間の不一致', `${mismatch.date} ${r.task.title}`);
	}
	// 表示範囲外の作業時間：19:00〜20:00 に置き、実績も同じだけ増やす
	const late = entries.find((c) => c !== mismatch && isWorkday(c.date) && dayActual(c) <= c.member.dailyHours - 1 && c.rows.some((r) => !r.task.indirect && remaining(r.task) >= 1));
	if (late) {
		const r = late.rows.find((x) => !x.task.indirect && remaining(x.task) >= 1);
		r.actual += 1;
		addActual(r.task, 1);
		late.times.push({ start: 19 * 60, end: 20 * 60, task: r.task });
		late.attendance.out = 20 * 60;
		note(late.member.title, '表示範囲外の作業時間', `${late.date} 19:00〜20:00`);
	}
}

// ---- 工数配分（5.1）。予定の1.1倍を5h単位で切り上げ。月の勤務時間を超えるなら予定ちょうど（負荷注意を出さないため） ----
/** `project.id|month|member.id` → 予定の合計 */
const plannedBy = new Map();
for (const [key, rows] of days) {
	const [memberId, date] = key.split('|');
	for (const r of rows) {
		const k = `${r.task.project.id}|${date.slice(0, 7)}|${memberId}`;
		plannedBy.set(k, (plannedBy.get(k) ?? 0) + r.planned);
	}
}
const allocation = new Map();
for (const m of members) {
	for (const month of LOG_MONTHS) {
		const cells = projects.map((p) => [p, plannedBy.get(`${p.id}|${month}|${m.id}`) ?? 0]).filter(([, h]) => h > 0);
		const capacity = WORKDAYS.filter((d) => d.startsWith(month) && memberWorkday(m, d)).length * m.dailyHours;
		let hours = cells.map(([, h]) => Math.ceil((h * 1.1) / 5) * 5);
		if (sum(hours) > capacity) hours = cells.map(([, h]) => Math.ceil(h));
		cells.forEach(([p, h], i) => allocation.set(`${p.id}|${month}|${m.id}`, { project: p, month, member: m, planned: h, hours: hours[i] }));
	}
}
// 配分超過：並び2・4。予定のある1か所を予定の8割にする
for (const i of [1, 3]) {
	const p = byIndex(i);
	const cell = pick([...allocation.values()].filter((c) => c.project === p && c.planned >= 10));
	if (!cell) continue;
	cell.hours = Math.floor(cell.planned * 0.8);
	note(p.title, '配分超過', `${cell.month} ${cell.member.title}`);
}

// ---- ノートを書く ----
for (const p of projects) {
	const own = ownTasks(p);
	const lastEpicDue = p.indirect ? undefined : p.epics.map((e) => e.due).sort().pop();
	p.start = p.indirect ? undefined : wd(p.anchor);
	p.due = p.indirect ? undefined : wd(wdIndex(lastEpicDue) + int(5, 15));
	for (const epic of p.epics) {
		write(
			folders.epics,
			epic.id,
			`${frontmatter({
				type: 'epic',
				title: epic.title,
				aliases: [epic.title],
				project: link(p.id),
				status: epic.status,
				owner: p.indirect ? undefined : link(epic.sub[0].id),
				wbs: epic.wbs,
				start: epic.start,
				due: epic.due,
				inputs: p.indirect ? undefined : [epic.wbs === '1' ? '依頼内容' : `${p.epics[Number(epic.wbs) - 2].phase}の成果物`],
				outputs: p.indirect ? undefined : [`${epic.phase}の成果物`],
			})}\n${epic.phase}の工程。`,
		);
	}
	for (const t of own) {
		const done = t.status === '完了';
		const elapsed = t.start && ACTIVE_STATUSES.has(t.status) ? (TODAY_INDEX - t.startIndex + 1) / (wdIndex(t.due) - t.startIndex + 1) : 0;
		const checked = done ? t.checklist.length : Math.round(t.checklist.length * Math.min(1, Math.max(0, elapsed)));
		const checklist = t.checklist.map((c, i) => `- [${i < checked ? 'x' : ' '}] ${c}`);
		write(
			folders.tasks,
			t.id,
			`${frontmatter({
				type: 'task',
				title: t.title,
				aliases: [t.title],
				project: link(p.id),
				epic: link(t.epic.id),
				wbs: t.wbs,
				sprint: t.sprint ? link(t.sprint.id) : undefined,
				status: t.status,
				assignees: t.assignee ? [link(t.assignee.id)] : [],
				estimate: t.estimate,
				depends_on: t.dependsOn.map((d) => link(d.id)),
				start: t.start,
				due: t.due,
				end: done ? t.end : undefined,
				plan_start: t.planStart,
				plan_end: t.planEnd,
			})}\n${t.description}${checklist.length ? `\n\n${checklist.join('\n')}` : ''}`,
		);
	}
	const body = [];
	if (!p.indirect) {
		const middle = p.epics[Math.floor(p.epics.length / 2)];
		body.push(
			'',
			...table(
				'マイルストーン',
				['名前', '日付', '連動エピック'],
				[`| キックオフ | ${p.start} |  |`, `| ${middle.phase}完了 | ${middle.due} | ${cellLink(middle.id, middle.title)} |`, `| ${p.genre.final} | ${p.due} |  |`],
			),
		);
	}
	const cells = [...allocation.values()].filter((c) => c.project === p).sort((a, b) => a.month.localeCompare(b.month) || members.indexOf(a.member) - members.indexOf(b.member));
	body.push('', ...table('工数配分', ['月', 'メンバー', '配分(h)'], cells.map((c) => `| ${c.month} | ${cellLink(c.member.id, c.member.title)} | ${c.hours} |`)));
	write(
		folders.projects,
		p.id,
		[
			frontmatter({
				type: 'project',
				title: p.title,
				aliases: [p.title],
				case_id: `P2026-${String(p.index + 1).padStart(3, '0')}`,
				official_name: p.indirect ? '【ダミー】部内の間接業務' : `【ダミー】${String.fromCharCode(65 + p.index)}社 ${p.title.replace('【ダミー】', '')} ${p.genre.official}`,
				status: p.status,
				start: p.start,
				due: p.due,
				manager: link(p.manager.id),
				indirect: p.indirect ? true : undefined,
				hide_progress: p.hideProgress ? true : undefined,
			}),
			'ダミーデータです。',
			...body,
		].join('\n'),
	);
}

for (const s of sprints) {
	write(
		folders.sprints,
		s.id,
		`${frontmatter({ type: 'sprint', title: s.title, aliases: [s.title], project: link(s.project.id), start: s.start, end: s.end, goal: s.goal })}\nダミーデータです。`,
	);
}

// ---- 健全性チェックの確認用に、わざと誤りを入れる（7.3） ----
const firstProject = link(workProjects[0].id);
const broken = [
	['存在しない担当者', { status: '未着手', project: firstProject, assignees: [link(`USER-${uuid7()}`)] }],
	['設定に無いステータス', { status: '検討中', project: firstProject }],
	['プロジェクトなし', { status: '未着手' }],
	['見積が0.25刻みでない', { status: '未着手', project: firstProject, estimate: 1.1 }],
	['日付の書式違い', { status: '未着手', project: firstProject, due: '2026/12/01' }],
];
const brokenIds = new Map();
for (const [name, fields] of broken) {
	const id = `TASK-${uuid7()}`;
	const title = `【ダミー・誤り】${name}`;
	brokenIds.set(name, { id, title });
	const ordered = { type: 'task', title, aliases: [title], project: fields.project, status: fields.status, assignees: fields.assignees, estimate: fields.estimate, due: fields.due };
	write(folders.tasks, id, `${frontmatter(ordered)}\n健全性チェックの確認用に、わざと誤りを入れたダミーデータです。`);
	injected.push(`健全性チェック：タスク「${title}」`);
}
const month = TODAY.slice(0, 7);
const brokenTarget = brokenIds.get('プロジェクトなし');
const brokenCell = cellLink(brokenTarget.id, brokenTarget.title);
const brokenLogMember = activeMembers.find((m) => !timeMembers.includes(m));
const brokenLogRows = [`| ${addMonths(month, 1)}-01 | ${brokenCell} | 4 |  | わざと対象月の外 |`, `| ${month}-02 | ${brokenCell} | 1.1 |  | わざと0.25刻みでない |`];
injected.push(`健全性チェック：作業ログの行2件（${brokenLogMember.title} の ${month}）`);
const brokenHolidayMember = activeMembers.find((m) => m.personal.size > 0);
brokenHolidayMember.brokenHolidayRow = `| ${TODAY.replaceAll('-', '/')} | わざと日付の書式違い |`;
injected.push(`健全性チェック：個人休日の行1件（${brokenHolidayMember.title}）`);

// ---- メンバー ----
for (const m of members) {
	const holidayRows = [...m.personal.entries()].sort().map(([d, memo]) => `| ${d} | ${memo} |`);
	if (m.brokenHolidayRow) holidayRows.push(m.brokenHolidayRow);
	write(
		folders.members,
		m.id,
		[
			frontmatter({
				type: 'user',
				title: m.title,
				aliases: [m.title],
				family_name: m.familyName,
				given_name: m.givenName,
				daily_hours: m.dailyHours,
				load_limit_pct: m.loadLimitPct,
				active: m.active,
				work_start: m.workStart,
				work_end: m.workEnd,
			}),
			'ダミーデータです。',
			'',
			...table('個人休日', ['日付', 'メモ'], holidayRows),
		].join('\n'),
	);
}

// ---- 作業ログのノート（メンバー×月） ----
let entryCount = 0;
let timeCount = 0;
for (const m of members) {
	for (const mon of LOG_MONTHS) {
		const logRows = [];
		const timeRows = [];
		const attendanceRows = [];
		for (let d = `${mon}-01`; d.startsWith(mon); d = addDays(d, 1)) {
			for (const r of days.get(`${m.id}|${d}`) ?? []) {
				logRows.push(`| ${d} | ${cellLink(r.task.id, r.task.title)} | ${r.planned} | ${r.actual || ''} |  |`);
			}
			const c = calendarDays.get(`${m.id}|${d}`);
			if (c) {
				for (const t of c.times) timeRows.push(`| ${d} | ${hm(t.start)} | ${hm(t.end)} | ${cellLink(t.task.id, t.task.title)} |  |`);
				attendanceRows.push(`| ${d} | ${hm(c.attendance.in)} | ${hm(c.attendance.out)} |`);
			}
		}
		if (m === brokenLogMember && mon === month) logRows.push(...brokenLogRows);
		if (logRows.length === 0) continue;
		entryCount += logRows.length;
		timeCount += timeRows.length;
		const body = [frontmatter({ type: 'worklog', member: link(m.id), month: mon }), ...table('作業ログ', ['日付', 'タスク', '予定(h)', '実績(h)', 'メモ'], logRows)];
		if (timeRows.length) body.push('', ...table('作業時間', ['日付', '開始', '終了', 'タスク', 'メモ'], timeRows));
		if (attendanceRows.length) body.push('', ...table('勤怠', ['日付', '出勤', '退勤'], attendanceRows));
		write(folders.logs, `${m.id}_${mon}`, body.join('\n'));
	}
}

for (const [file, content] of files) {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
}
console.log(
	`ダミーデータを ${files.size} 件作りました（メンバー ${members.length}、プロジェクト ${projects.length}、エピック ${sum(projects.map((p) => p.epics.length))}、` +
		`タスク ${tasks.length}＋誤り ${broken.length}、スプリント ${sprints.length}、作業ログの行 ${entryCount}、作業時間の行 ${timeCount}）`,
);
console.log(`基準日: ${TODAY}（この日に開くと、わざと入れた警告だけが出ます。日がたつと期限超過が増えます）`);
console.log(`作業カレンダーのデータがあるメンバー: ${timeMembers.map((m) => m.title).join('、')}`);
console.log(`わざと入れた警告・誤り ${injected.length} 件:\n  ${injected.join('\n  ')}`);
console.log(`場所: ${vault}`);
