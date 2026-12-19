'use strict';

console.log('🔵 sidepanel.js 로드됨 - 버전: 2026-10-14-v8-auto');

// 로드 시 선제 ITSM 세션 체크는 하지 않는다. ONE360로 시작했는데도 current_user를
// 때려 ensureSession('itsm')→500ms×90초 폴링(sys_user 401 난사)에 빠지던 원인이었다.
// ITSM 세션은 사용자가 실제 ITSM 조회(doSearch→Case)를 할 때 itsmFetch가 lazy 확보한다.

// Safari Extension 호환성 레이어
const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

// ── 상수 ─────────────────────────────────────────────────────────────
const ITSM_BASE = 'https://itsm.services.sap';
const DEFAULT_AI_BASE = 'https://csm-case-dashboard.cfapps.ap12.hana.ondemand.com';
const MCC_CATALOG_SYS_ID = 'fdac23381b5629105f03dcef9b4bcb7f';
const MCC_PORTAL_ID = '712616f01bc6295036ac10e69b4bcb80';

// 🔧 2026-12-15: ITSM 컴포넌트 정의(u_sap_component 기능영역) 기반 통합 매핑 — report-builder·consumption 스킬과 동일.
//   접두어는 하이픈 경계 매칭(componentBucket): 'DAS' 는 DAS/DAS-HUB 만, DASH 는 아님.
//   결정: AI 서비스(CA-ML·CA-GAIF)=BTP, 온프렘 BW·일반 HANA(HAN-DB)·EIM·Sybase·LOD-HCI-DS(Big Data EIM)=Other.
const COMPONENTS = {
  BDC: ['BDC', 'DS', 'LOD-ANA', 'CA-DI', 'HAN-CLS', 'DAS', 'BW4-DS', 'HAN-DP-SDI-DS'],
  BTP: ['BC-CP', 'BC-AI', 'BC-IAM', 'BC-NEO', 'BC-XS', 'CA-BAS', 'CA-LCA', 'CA-EB', 'BPI-PA',
        'EP-WZ', 'EP-CPP', 'MOB-CLD', 'MOB-MBT', 'MOB-SDK-IOS', 'MOB-SDK-ADR',
        'CA-ML', 'CA-JOULE', 'CA-GAIF', 'LOD-HCI-PI', 'LOD-HCI-IC', 'OPU-API', 'LOD-OCN', 'LOD-CHB']
};
function componentBucket(comp) {
  const c = String(comp || '').toUpperCase().trim();
  if (!c) return 'OTHER';
  const hit = (p) => c === p || c.startsWith(p + '-');
  if (COMPONENTS.BDC.some(hit)) return 'BDC';
  if (COMPONENTS.BTP.some(hit)) return 'BTP';
  return 'OTHER';
}

const DEFAULT_OWNERS = [
  { key: 'musig',    name: 'Musig Kim',     ids: ['1132804','50252316','1160926','7159632','1111210','1204702','1140223'] },
  { key: 'lena',     name: 'Lena Kim',      ids: ['163611','1246058','12893127','1165964','1099120','50451167'] },
  { key: 'woosuk',   name: 'WooSuk Jung',   ids: ['163611','1219179','1099120','50031003','1234020','1204702','50503273','1225691'] },
  { key: 'minju',    name: 'Minju Kim',     ids: ['50252316','1233326','1132266','207184','1118974'] },
  { key: 'jeongkyu', name: 'Jeongkyu Choi', ids: ['1132804','164813','1165964','1128327','1246058','50451167'] }
];
// 🔢 DEFAULT_OWNERS 버전 — 담당자/고객 재배정으로 위 목록을 바꿀 때마다 +1 할 것.
//   storage 에 저장된 ownersVersion 이 이 값보다 낮으면 mergeOwners 로 병합 마이그레이션 수행
//   (시스템 추가/제거는 코드 기준 반영, 사용자가 UI로 추가한 고객은 유지). 🚨 목록 수정 시 bump 필수.
//   v2(2026-12-07): Musig +KEB Hana(1140223), Jeongkyu 17753797(오기)→1128327(SK Telecom).
//   v3(2026-12-08): Lena +Hyundai Autoever2(50451167), Jeongkyu +Hyundai Autoever(1246058)·Autoever2(50451167).
//     (one360.md·relay/claude-scripts one360-owners.js 와 정합 — owners-sync.test.js 가 문서와 대조)
//   🚨 ext(csm-dashboard-ext)의 DEFAULT_OWNERS/OWNERS_VERSION 과 일치시킬 것(크롬/사파리 동형).
const OWNERS_VERSION = 3;

// 담당자 목록 버전 병합(순수). SSOT=코드(DEFAULT_OWNERS)지만 사용자 UI 커스텀은 보존.
//   defaults        : 최신 코드 DEFAULT_OWNERS
//   stored          : storage 에 저장된 owners (= 이전 시스템분 + 사용자 추가분). null/[] 이면 defaults.
//   storedSystemIds : 이전 버전 저장 시 함께 저장한 "그 시점 시스템 ids 스냅샷" {key: [ids]}.
//                     null 이면(구버전) 근사: "stored ids 중 현재 defaults 에 없는 것 = 사용자 추가분".
//   반환 { owners, systemIds } — owners=병합결과, systemIds=이번 defaults 스냅샷(다음 역산용, 재저장).
//   🚨 알려진 한계(의도적 수용): storedSystemIds=null(구버전 최초 마이그레이션)이면 "이전 시스템 ids"를
//      몰라 현재 defaults 로 근사 → "이전엔 시스템이었다 지금 제거된 고객"을 역산 못 해 유지됨(안전측).
//      v2→v3부터는 스냅샷 저장돼 정확. (ext 와 동일 로직.)
function mergeOwners(defaults, stored, storedSystemIds) {
  const systemIds = {};
  defaults.forEach(o => { systemIds[o.key] = [...o.ids]; });
  if (!Array.isArray(stored) || stored.length === 0) {
    return { owners: defaults.map(o => ({ ...o, ids: [...o.ids] })), systemIds };
  }
  const storedByKey = {};
  stored.forEach(o => {
    if (!o || o.key == null) return;
    // 같은 key owner 가 여러 개면 ids 합산(나중 항목 덮어쓰면 사용자 추가분 유실 방지).
    if (storedByKey[o.key]) {
      const merged = [...(storedByKey[o.key].ids || []), ...(Array.isArray(o.ids) ? o.ids : [])];
      storedByKey[o.key] = { ...storedByKey[o.key], ids: merged };
    } else {
      storedByKey[o.key] = { ...o, ids: Array.isArray(o.ids) ? [...o.ids] : [] };
    }
  });
  const merged = defaults.map(d => {
    const sIds = d.ids;
    const st = storedByKey[d.key];
    let userAdded = [];
    if (st && Array.isArray(st.ids)) {
      const prevSystem = (storedSystemIds && Array.isArray(storedSystemIds[d.key])) ? storedSystemIds[d.key] : d.ids;
      const prevSet = new Set(prevSystem);
      userAdded = st.ids.filter(id => !prevSet.has(id));
    }
    const out = [];
    const seen = new Set();
    for (const id of [...sIds, ...userAdded]) { if (!seen.has(id)) { seen.add(id); out.push(id); } }
    return { ...d, ids: out };
  });
  const defKeys = new Set(defaults.map(d => d.key));
  stored.forEach(o => { if (o && o.key != null && !defKeys.has(o.key)) merged.push({ ...o, ids: [...(o.ids || [])] }); });
  return { owners: merged, systemIds };
}

// ── 런타임 설정 (browserAPI.storage에서 로드, 없으면 기본값) ──────────────
let _owners = DEFAULT_OWNERS;
let _aiBase = DEFAULT_AI_BASE;
// ONE360 캐시 토큰(개인 봇 토큰). iOS Safari 는 HttpOnly 쿠키를 못 읽어 쿠키 인증 불가 →
//   사용자가 설정에 넣은 이 토큰을 one360CacheQuery 가 x-cache-token 헤더로 보내 relay 가 인증.
//   🚨 원문 로그 금지.
let _one360CacheToken = '';

function getAiInsightUrl() { return `${_aiBase}/api/ai/insight`; }
function getUsageInsightUrl() { return `${_aiBase}/api/ai/usage-insight`; }
function getMccGenerateUrl() { return `${_aiBase}/api/mcc/generate`; }

// ── i18n ─────────────────────────────────────────────────────────────
const STRINGS = {
  ko: {
    searchPlaceholder: '고객사 / 케이스 번호 검색…',
    period1m: '1개월', period3m: '3개월', period6m: '6개월',
    search: '조회', tabAll: '전체', tabNotifications: '🔔 Notifications',
    settingsTitle: '설정', settingsResetOwnersTitle: '기본값(한국팀)으로 초기화',
    settingsLanguage: '언어', settingsTheme: '테마',
    settingsStartTab: '시작 탭', settingsFavBackup: 'Favourite 백업',
    favExport: '⬆ 내보내기', favImport: '⬇ 불러오기',
    noCases: '케이스가 없습니다.', noAccounts: '고객사가 없습니다.',
    account: '고객사', assignedTo: '담당자', createdOn: '생성일',
    relatedLinks: '관련 링크', noRelatedLinks: '관련 Jira/INC 없음',
    aiAnalyze: '✨ AI 분석', aiAnalyzing: '분석 중…',
    aiAutoRun: '케이스를 선택하면 AI 분석이 자동 실행됩니다.',
    aiCustomerInquiry: '고객 질의', aiCurrentState: '현재 상황·진행', aiRequiredAction: '필요 액션',
    copyForEmail: ' 전체 복사 (고객 메일용)',
    copyTimeline: ' 타임라인 복사',
    addMemo: '메모 추가', add: '추가',
    memoInternal: 'Internal memo — ITSM 내부에만 표시 (고객 미공개)',
    memoExternal: 'External memo — 고객에게 공개됩니다.',
    memoPlaceholder: '메모 내용을 입력하세요…',
    timelineLoading: '타임라인 로드 중…',
    timelineEmpty: 'AI 분석을 실행하면 진행 타임라인이 표시됩니다.',
    selectFile: '파일 선택', upload: '업로드',
    watchNoOne: 'Watch 중인 사람이 없습니다.',
    watchAdding: '+ 추가', watchViewing: '👁 보는 중',
    watchSearch: '이름 또는 이메일 검색…',
    noAccount: '고객사를 찾을 수 없습니다',
    noMappedAccount: '매핑된 고객사가 없습니다. korea-accounts.json을 확인하세요.',
    selectStatus: 'Status를 하나 이상 선택하세요.',
    aiError: 'AI 분석 실패', copied: '클립보드에 복사되었습니다.',
    memoAdded: '메모가 추가되었습니다.',
    memoFailed: '메모 저장 실패',
    mccAlreadyEscalated: '은(는) 이미 MCC 에스컬레이션이 등록되어 있습니다.',
    mccGenerating: 'AI가 에스컬레이션 내용을 생성 중…',
    mccExpectedAction: 'Expected Action',
    mccCancel: '취소', mccSubmit: '⚡ 제출', mccSubmitting: '제출 중…',
    mccSuccess: 'MCC Escalation 제출 완료', mccFailed: '제출 실패',
    mccUnknownError: '알 수 없는 오류',
    watchMe: '나', tlViewFull: '전체 원문은 ServiceNow에서 보기 →',
    sourceEntryLabel: '최근 업데이트',
    watchAdding2: '추가 중…', watchFailed: '검색 실패',
    favEmpty: '즐겨찾기가 없습니다.', favEmptyHint: '고객사 또는 케이스의 ⭐ 버튼을 눌러 추가하세요.',
    favSectionAccount: '고객사', favSectionCase: '케이스',
    favRemove: 'Favourite 해제', favAdd: 'Favourite 추가',
    favUndo: '다시 클릭하면 취소',
    watchUpdateFailed: 'Watch list 업데이트 실패',
    loginError: 'ITSM 로그인 정보를 확인할 수 없습니다.',
    caseFetchFailed: '케이스 조회 실패',
    searchNoResult: '검색 결과 없음',
    itsmFetchFailed: 'ITSM 조회 실패',
    itsmPartialFail: '⚠️ 일부 실패',
    itsmFetching: 'ITSM 조회 중…',
    itsmError: '조회 중 오류 발생',
    timelineLoadFailed: '타임라인 로드 실패',
    kbaLabel: 'KBA',
    watchRemove: '제거',
    watchSearching: '검색 중…',
    watchNoResult: '검색 결과 없음',
    watchAddBtn: '+ 추가',
    ssoStart: 'SSO 인증 중…',
    ssoIdp: 'SAP SSO 인증 중…',
    ssoAccountSelect: '계정을 선택하세요 (여러 계정 로그인)…',
    itsmReturn: 'ITSM 세션 확립 중…',
    sessionChecking: '세션 확인 중…',
    favImportInvalid: '올바른 Favourite 백업 파일이 아닙니다.',
    favImportDone: '복원 완료',
    favImportAdded: '건 추가됨 (총',
    favImportTotal: '건)',
    favImportError: '파일 읽기 오류',
    uploadProgress: '업로드 중…',
    uploadFailed: '업로드 실패',
    fileReadFailed: '파일 읽기 실패',
    notifChecking: '변경사항 확인 중…',
    notifEmpty: '새로운 알림이 없습니다.',
    notifTitle: '케이스 업데이트',
    notifClearAll: 'Clear All',
    notifTypeState: '상태 변경',
    notifTypeJournal: '저널 업데이트',
    notifTypePriority: '우선순위 변경',
    filesCount: '개 파일',
    copied2: '✅ 복사됨',
    caseLabel: '케이스',
    titleLabel: '제목',
    statusPriorityLabel: '상태/우선순위',
    incLabel: '관련 INC',
    timeAgoMins: '분 전',
    timeAgoHours: '시간 전',
    timeAgoDays: '일 전',
    timeAgoMonths: '개월 전',
    actorCustomer: '고객',
    actorBoth: '양측',
    copyCustomerInquiry: '[고객 질의]',
    copyCurrentState: '[현재 상황·진행]',
    copyRequiredAction: '[필요 액션]',
    copyTimeline2: '[진행 타임라인]',
    caseSearchLabel: '🔍 케이스 검색',
    caseSearchHint: 'ITSM 케이스 번호로 조회',
    searchDirectLabel: '검색',
    searchDirectHint: '케이스 번호로 조회',
    searchUnifiedLabel: '통합 검색',
    searchUnifiedHint: '고객사 + 케이스 함께 조회',
    searchSectionAccount: '🏢 고객사',
    searchSectionCase: '📋 케이스',
    crmIdNotFound: '에 해당하는 고객사명을 찾을 수 없습니다.',
    retry: '재시도',
    aiServerError: 'AI 서버 오류',
    bcpDesc: 'SAP 백엔드 인시던트(BCP) — 근본원인 티켓',
    copyLink: '링크 복사',
  },
  en: {
    searchPlaceholder: 'Account / Case number search…',
    period1m: '1 Month', period3m: '3 Months', period6m: '6 Months',
    search: 'Search', tabAll: 'All', tabNotifications: '🔔 Notifications',
    settingsTitle: 'Settings', settingsResetOwnersTitle: 'Reset to default (Korea team)',
    settingsLanguage: 'Language', settingsTheme: 'Theme',
    settingsStartTab: 'Start Tab', settingsFavBackup: 'Favourite Backup',
    favExport: '⬆ Export', favImport: '⬇ Import',
    noCases: 'No cases found.', noAccounts: 'No accounts.',
    account: 'Account', assignedTo: 'Assigned To', createdOn: 'Created On',
    relatedLinks: 'Related Links', noRelatedLinks: 'No related Jira/INC',
    aiAnalyze: '✨ AI Analyze', aiAnalyzing: 'Analyzing…',
    aiAutoRun: 'Select a case to auto-run AI analysis.',
    aiCustomerInquiry: 'Customer Inquiry', aiCurrentState: 'Current State', aiRequiredAction: 'Required Action',
    copyForEmail: ' Copy all (for customer email)',
    copyTimeline: ' Copy Timeline',
    addMemo: 'Add Memo', add: 'Add',
    memoInternal: 'Internal memo — visible inside ITSM only (not shown to customer)',
    memoExternal: 'External memo — visible to the customer.',
    memoPlaceholder: 'Enter memo content…',
    timelineLoading: 'Loading timeline…',
    timelineEmpty: 'Run AI analysis to show the progress timeline.',
    selectFile: 'Select File', upload: 'Upload',
    watchNoOne: 'No one is watching.',
    watchAdding: '+ Add', watchViewing: '👁 Watching',
    watchSearch: 'Search by name or email…',
    noAccount: 'Account not found',
    noMappedAccount: 'No mapped accounts. Check korea-accounts.json.',
    selectStatus: 'Please select at least one Status.',
    aiError: 'AI analysis failed', copied: 'Copied to clipboard.',
    memoAdded: 'Memo added.',
    memoFailed: 'Failed to save memo',
    mccAlreadyEscalated: 'already has an active MCC escalation.',
    mccGenerating: 'AI is generating escalation content…',
    mccExpectedAction: 'Expected Action',
    mccCancel: 'Cancel', mccSubmit: '⚡ Submit', mccSubmitting: 'Submitting…',
    mccSuccess: 'MCC Escalation submitted', mccFailed: 'Submit failed',
    mccUnknownError: 'Unknown error',
    watchMe: 'Me', tlViewFull: 'View full log in ServiceNow →',
    sourceEntryLabel: 'Latest update',
    watchAdding2: 'Adding…', watchFailed: 'Search failed',
    favEmpty: 'No favourites yet.', favEmptyHint: 'Press ⭐ on an account or case to add.',
    favSectionAccount: 'Accounts', favSectionCase: 'Cases',
    favRemove: 'Remove favourite', favAdd: 'Add favourite',
    favUndo: 'Click again to undo',
    watchUpdateFailed: 'Failed to update watch list',
    loginError: 'Could not verify ITSM login.',
    caseFetchFailed: 'Failed to fetch case',
    searchNoResult: 'No results for',
    itsmFetchFailed: 'ITSM fetch failed',
    itsmPartialFail: '⚠️ Partial failure',
    itsmFetching: 'Fetching from ITSM…',
    itsmError: 'Error during fetch',
    timelineLoadFailed: 'Timeline load failed',
    kbaLabel: 'KBA',
    watchRemove: 'Remove',
    watchSearching: 'Searching…',
    watchNoResult: 'No results',
    watchAddBtn: '+ Add',
    ssoStart: 'Starting SSO…',
    ssoIdp: 'SAP SSO authentication…',
    ssoAccountSelect: 'Choose your account to continue…',
    itsmReturn: 'Establishing ITSM session…',
    sessionChecking: 'Checking session…',
    favImportInvalid: 'Not a valid Favourite backup file.',
    favImportDone: 'Restored',
    favImportAdded: 'added (total',
    favImportTotal: ')',
    favImportError: 'File read error',
    uploadProgress: 'Uploading…',
    uploadFailed: 'Upload failed',
    fileReadFailed: 'File read failed',
    notifChecking: 'Checking updates…',
    notifEmpty: 'No new notifications.',
    notifTitle: 'Case Updates',
    notifClearAll: 'Clear All',
    notifTypeState: 'State Changed',
    notifTypeJournal: 'Journal Updated',
    notifTypePriority: 'Priority Changed',
    filesCount: ' files',
    copied2: '✅ Copied',
    caseLabel: 'Case',
    titleLabel: 'Title',
    statusPriorityLabel: 'Status/Priority',
    incLabel: 'Related INC',
    timeAgoMins: 'm ago',
    timeAgoHours: 'h ago',
    timeAgoDays: 'd ago',
    timeAgoMonths: 'mo ago',
    actorCustomer: 'Customer',
    actorBoth: 'Both',
    copyCustomerInquiry: '[Customer Inquiry]',
    copyCurrentState: '[Current State]',
    copyRequiredAction: '[Required Action]',
    copyTimeline2: '[Progress Timeline]',
    caseSearchLabel: '🔍 Case search',
    caseSearchHint: 'Search by ITSM case number',
    searchDirectLabel: 'Search',
    searchDirectHint: 'Search by case number',
    searchUnifiedLabel: 'Unified Search',
    searchUnifiedHint: 'Search accounts + cases together',
    searchSectionAccount: '🏢 Account',
    searchSectionCase: '📋 Case',
    crmIdNotFound: 'No account name found for CRM ID',
    retry: 'Retry',
    aiServerError: 'AI server error',
    bcpDesc: 'SAP Backend Incident (BCP) — root cause ticket',
    copyLink: 'Copy link',
  },
  zh: {
    searchPlaceholder: '搜索客户 / 案例编号…',
    period1m: '1个月', period3m: '3个月', period6m: '6个月',
    search: '查询', tabAll: '全部', tabNotifications: '🔔 通知',
    settingsTitle: '设置', settingsResetOwnersTitle: '重置为默认（韩国团队）',
    settingsLanguage: '语言', settingsTheme: '主题',
    settingsStartTab: '起始标签', settingsFavBackup: '收藏备份',
    favExport: '⬆ 导出', favImport: '⬇ 导入',
    noCases: '没有案例。', noAccounts: '没有客户。',
    account: '客户', assignedTo: '负责人', createdOn: '创建日期',
    relatedLinks: '相关链接', noRelatedLinks: '无相关 Jira/INC',
    aiAnalyze: '✨ AI 分析', aiAnalyzing: '分析中…',
    aiAutoRun: '选择案例后自动运行 AI 分析。',
    aiCustomerInquiry: '客户询问', aiCurrentState: '当前状态', aiRequiredAction: '所需操作',
    copyForEmail: ' 全部复制（客户邮件用）',
    copyTimeline: ' 复制时间线',
    addMemo: '添加备注', add: '添加',
    memoInternal: '内部备注 — 仅在 ITSM 内部显示（客户不可见）',
    memoExternal: '外部备注 — 客户可见。',
    memoPlaceholder: '输入备注内容…',
    timelineLoading: '加载时间线中…',
    timelineEmpty: '运行 AI 分析以显示进度时间线。',
    selectFile: '选择文件', upload: '上传',
    watchNoOne: '没有人在关注。',
    watchAdding: '+ 添加', watchViewing: '👁 关注中',
    watchSearch: '按姓名或邮箱搜索…',
    noAccount: '找不到客户',
    noMappedAccount: '没有映射的客户。请检查 korea-accounts.json。',
    selectStatus: '请至少选择一个状态。',
    aiError: 'AI 分析失败', copied: '已复制到剪贴板。',
    memoAdded: '备注已添加。',
    memoFailed: '备注保存失败',
    mccAlreadyEscalated: '已存在 MCC 升级。',
    mccGenerating: 'AI 正在生成升级内容…',
    mccExpectedAction: 'Expected Action',
    mccCancel: '取消', mccSubmit: '⚡ 提交', mccSubmitting: '提交中…',
    mccSuccess: 'MCC Escalation 提交完成', mccFailed: '提交失败',
    mccUnknownError: '未知错误',
    watchMe: '我', tlViewFull: '在 ServiceNow 中查看完整记录 →',
    sourceEntryLabel: '最新更新',
    watchAdding2: '添加中…', watchFailed: '搜索失败',
    favEmpty: '暂无收藏。', favEmptyHint: '点击客户或案例上的 ⭐ 按钮添加。',
    favSectionAccount: '客户', favSectionCase: '案例',
    favRemove: '取消收藏', favAdd: '添加收藏',
    favUndo: '再次点击可撤销',
    watchUpdateFailed: 'Watch list 更新失败',
    loginError: '无法验证 ITSM 登录。',
    caseFetchFailed: '案例获取失败',
    searchNoResult: '无结果',
    itsmFetchFailed: 'ITSM 获取失败',
    itsmPartialFail: '⚠️ 部分失败',
    itsmFetching: '正在从 ITSM 获取…',
    itsmError: '获取出错',
    timelineLoadFailed: '时间线加载失败',
    kbaLabel: 'KBA',
    watchRemove: '移除',
    watchSearching: '搜索中…',
    watchNoResult: '无结果',
    watchAddBtn: '+ 添加',
    ssoStart: 'SSO 认证中…',
    ssoIdp: 'SAP SSO 认证中…',
    ssoAccountSelect: '请选择要使用的账户…',
    itsmReturn: '正在建立 ITSM 会话…',
    sessionChecking: '正在检查会话…',
    favImportInvalid: '不是有效的收藏备份文件。',
    favImportDone: '已恢复',
    favImportAdded: '条已添加（共',
    favImportTotal: '条）',
    favImportError: '文件读取错误',
    uploadProgress: '上传中…',
    uploadFailed: '上传失败',
    fileReadFailed: '文件读取失败',
    notifChecking: '检查更新中…',
    notifEmpty: '没有新通知。',
    notifTitle: '案例更新',
    notifClearAll: '全部清除',
    notifTypeState: '状态变更',
    notifTypeJournal: '日志更新',
    notifTypePriority: '优先级变更',
    filesCount: ' 个文件',
    copied2: '✅ 已复制',
    caseLabel: '案例',
    titleLabel: '标题',
    statusPriorityLabel: '状态/优先级',
    incLabel: '关联 INC',
    timeAgoMins: '分钟前',
    timeAgoHours: '小时前',
    timeAgoDays: '天前',
    timeAgoMonths: '个月前',
    actorCustomer: '客户',
    actorBoth: '双方',
    copyCustomerInquiry: '[客户询问]',
    copyCurrentState: '[当前状态]',
    copyRequiredAction: '[所需操作]',
    copyTimeline2: '[进展时间线]',
    caseSearchLabel: '🔍 案例搜索',
    caseSearchHint: '按 ITSM 案例编号查询',
    searchDirectLabel: '搜索',
    searchDirectHint: '按案例编号查询',
    searchUnifiedLabel: '综合搜索',
    searchUnifiedHint: '同时搜索客户和案例',
    searchSectionAccount: '🏢 客户',
    searchSectionCase: '📋 案例',
    crmIdNotFound: '找不到对应的客户名称，CRM ID：',
    retry: '重试',
    aiServerError: 'AI 服务器错误',
    bcpDesc: 'SAP 后端事件 (BCP) — 根本原因工单',
    copyLink: '复制链接',
  },
  ja: {
    searchPlaceholder: '顧客 / ケース番号で検索…',
    period1m: '1ヶ月', period3m: '3ヶ月', period6m: '6ヶ月',
    search: '検索', tabAll: 'すべて', tabNotifications: '🔔 通知',
    settingsTitle: '設定', settingsResetOwnersTitle: 'デフォルト（韓国チーム）に戻す',
    settingsLanguage: '言語', settingsTheme: 'テーマ',
    settingsStartTab: '開始タブ', settingsFavBackup: 'お気に入りバックアップ',
    favExport: '⬆ エクスポート', favImport: '⬇ インポート',
    noCases: 'ケースがありません。', noAccounts: '顧客がありません。',
    account: '顧客', assignedTo: '担当者', createdOn: '作成日',
    relatedLinks: '関連リンク', noRelatedLinks: '関連 Jira/INC なし',
    aiAnalyze: '✨ AI 分析', aiAnalyzing: '分析中…',
    aiAutoRun: 'ケースを選択すると AI 分析が自動実行されます。',
    aiCustomerInquiry: 'お客様のお問い合わせ', aiCurrentState: '現在の状況', aiRequiredAction: '必要なアクション',
    copyForEmail: ' 全てコピー（顧客メール用）',
    copyTimeline: ' タイムラインをコピー',
    addMemo: 'メモ追加', add: '追加',
    memoInternal: '内部メモ — ITSM 内部のみ表示（顧客には非公開）',
    memoExternal: '外部メモ — 顧客に公開されます。',
    memoPlaceholder: 'メモ内容を入力してください…',
    timelineLoading: 'タイムライン読み込み中…',
    timelineEmpty: 'AI 分析を実行すると進行タイムラインが表示されます。',
    selectFile: 'ファイル選択', upload: 'アップロード',
    watchNoOne: 'ウォッチしている人はいません。',
    watchAdding: '+ 追加', watchViewing: '👁 ウォッチ中',
    watchSearch: '名前またはメールで検索…',
    noAccount: '顧客が見つかりません',
    noMappedAccount: 'マッピングされた顧客がありません。korea-accounts.json を確認してください。',
    selectStatus: 'Status を1つ以上選択してください。',
    aiError: 'AI 分析失敗', copied: 'クリップボードにコピーしました。',
    memoAdded: 'メモが追加されました。',
    memoFailed: 'メモの保存に失敗しました',
    mccAlreadyEscalated: 'にはすでに MCC エスカレーションが登録されています。',
    mccGenerating: 'AI がエスカレーション内容を生成中…',
    mccExpectedAction: 'Expected Action',
    mccCancel: 'キャンセル', mccSubmit: '⚡ 送信', mccSubmitting: '送信中…',
    mccSuccess: 'MCC Escalation 送信完了', mccFailed: '送信失敗',
    mccUnknownError: '不明なエラー',
    watchMe: '自分', tlViewFull: 'ServiceNow で全文を見る →',
    sourceEntryLabel: '最新の更新',
    watchAdding2: '追加中…', watchFailed: '検索失敗',
    favEmpty: 'お気に入りがありません。', favEmptyHint: '顧客またはケースの ⭐ を押して追加してください。',
    favSectionAccount: '顧客', favSectionCase: 'ケース',
    favRemove: 'お気に入り解除', favAdd: 'お気に入り追加',
    favUndo: 'もう一度クリックでキャンセル',
    watchUpdateFailed: 'Watch list の更新に失敗しました',
    loginError: 'ITSM ログイン情報を確認できません。',
    caseFetchFailed: 'ケースの取得に失敗しました',
    searchNoResult: '結果なし',
    itsmFetchFailed: 'ITSM 取得失敗',
    itsmPartialFail: '⚠️ 一部失敗',
    itsmFetching: 'ITSM から取得中…',
    itsmError: '取得中にエラー',
    timelineLoadFailed: 'タイムライン読み込み失敗',
    kbaLabel: 'KBA',
    watchRemove: '削除',
    watchSearching: '検索中…',
    watchNoResult: '結果なし',
    watchAddBtn: '+ 追加',
    ssoStart: 'SSO 認証中…',
    ssoIdp: 'SAP SSO 認証中…',
    ssoAccountSelect: 'アカウントを選択してください…',
    itsmReturn: 'ITSM セッション確立中…',
    sessionChecking: 'セッション確認中…',
    favImportInvalid: '有効なお気に入りバックアップファイルではありません。',
    favImportDone: '復元完了',
    favImportAdded: '件追加されました（合計',
    favImportTotal: '件）',
    favImportError: 'ファイル読み込みエラー',
    uploadProgress: 'アップロード中…',
    uploadFailed: 'アップロード失敗',
    fileReadFailed: 'ファイル読み込み失敗',
    notifChecking: '更新確認中…',
    notifEmpty: '新しい通知はありません。',
    notifTitle: 'ケース更新',
    notifClearAll: 'すべてクリア',
    notifTypeState: 'ステータス変更',
    notifTypeJournal: 'ジャーナル更新',
    notifTypePriority: '優先度変更',
    filesCount: ' 件のファイル',
    copied2: '✅ コピー済み',
    caseLabel: 'ケース',
    titleLabel: 'タイトル',
    statusPriorityLabel: 'ステータス/優先度',
    incLabel: '関連 INC',
    timeAgoMins: '分前',
    timeAgoHours: '時間前',
    timeAgoDays: '日前',
    timeAgoMonths: 'ヶ月前',
    actorCustomer: 'お客様',
    actorBoth: '双方',
    copyCustomerInquiry: '[お客様のお問い合わせ]',
    copyCurrentState: '[現在の状況]',
    copyRequiredAction: '[必要なアクション]',
    copyTimeline2: '[進行タイムライン]',
    caseSearchLabel: '🔍 ケース検索',
    caseSearchHint: 'ITSM ケース番号で検索',
    searchDirectLabel: '検索',
    searchDirectHint: 'ケース番号で検索',
    searchUnifiedLabel: '統合検索',
    searchUnifiedHint: '顧客とケースをまとめて検索',
    searchSectionAccount: '🏢 顧客',
    searchSectionCase: '📋 ケース',
    crmIdNotFound: 'CRM ID に該当する顧客名が見つかりません',
    retry: '再試行',
    aiServerError: 'AI サーバーエラー',
    bcpDesc: 'SAP バックエンドインシデント (BCP) — 根本原因チケット',
    copyLink: 'リンクをコピー',
  }
};

let _uiLang = 'ko';
let _uiLangUserSet = false; // 사용자가 설정에서 언어를 직접 바꿨으면 늦게 도착한 저장소 콜백이 덮어쓰지 않게(Codex MEDIUM)

// ── 2026-12-08 추가 문구(cACV/Consumption 시각화·AI Insight·조회 상한) — 언어 설정 따라감 ──────────
//   {var} 자리표시는 tf(key, {var}) 로 채운다. 기존 STRINGS 에 병합.
const STRINGS_X = {
  ko: {
    countN: '{n}건', filterLabel: '필터', filterClear: '필터 해제',
    searchError: '검색 오류', cacheAuthFailToast: '⚠️ 캐시 인증 실패 — 라이브 조회 중 (probe 점검 필요)',
    copyForMail: '복사 (메일 본문에 서식 그대로 붙여넣기)', copiedForMail: '복사했습니다 — 메일 본문에 붙여넣으세요', copyFailed: '복사 실패',
    usageTitle: '사용량',
    cacvSaTotal: 'SA 합계', cacvNextForecast: '다음달 예측', cacvObsRef: '관측 {n}개월 — 예측은 참고용',
    cacvUnclear: '추세 불명확(R² {r2}) — 예측은 참고용', trend3m: '3개월', unused: '미사용', lastObserved: '최근 관측 {m}',
    latestZero: '⚠ 최근월 0', allPeriodZero: '전 기간({from}~{to}) €0 — 미사용', forecastLinear: '예측(선형)',
    band95: '95% 예측구간', limit100: '계약 100%', metricsN: '메트릭 {n}개', basis: '{m} 기준',
    inProgressExcl: '({m} 진행 중 제외)', overLimit: '한도 초과', reachExpected: '도달 예상', underused: '저활용',
    overFlag: '⚠ 한도 초과', reachFlag: '한도 도달 예상 {m}({k}개월 후{ref})', refShort: ', 참고용',
    underFlag: '저활용(<30%)', unlimitedUse: '사용 {u} (무제한)', noEntitlement: '— (계약값 없음)',
    inProgressShort: '{m} 진행 중(확정 전)', staleShort: '{m} 기준(이후 관측 없음)',
    snapshotBasis: '스냅샷 기준(월별 추이 없음)', noTrend: '월별 추이 없음',
    aiGenerating: '생성 중…', aiSource: '근거: {src}{m} · 수치는 코드 계산, 서술만 AI',
    aiGuarded: '숫자 검증을 통과하지 못해 표시하지 않습니다(날조 방지).',
    aiFailed: 'AI Insight 생성 실패 — 탭을 다시 누르면 재시도합니다.',
    noResponse: '응답 없음({s}초) — 탭을 다시 눌러 재시도하세요.', seconds: '{s}초', serverSlow: '(서버 응답 지연)',
    loadContract: '계약 정보 로딩 중', loadCacv: 'cACV 정보 로딩 중', loadAi360: 'AI360 정보 로딩 중',
    loadDowntime: 'Downtime 정보 로딩 중', loadConsumption: '사용량 정보 로딩 중', loadReport: 'Report 데이터 수집 중',
    dtTotal: '총 이벤트', dtSla: 'SLA 관련', dtAll: '전체', dtNone: 'Downtime 이벤트 없음 ({p})', dtSort: '이벤트 {n}건 (행 {r}) · 시작 시각 내림차순 (GMT)', dtPeriod: '기간: 최근 {p} ({from}~)', dtChipHint: '클릭: {label}만 필터 (재클릭 해제)', dtCopyTitle: '현재 표시된 테이블을 클립보드에 복사 (TSV)', dtSpcTitle: 'SPC 공지 상세 (SPC 인증 필요)', dtTruncated: '⚠ 이벤트가 많아 최근 {r}행까지만 표시합니다', dtYear: '1년',
    downtimeFailed: 'Downtime 조회 실패', retryTabHint: '탭을 다시 누르면 재조회합니다.',
    errOne360Timeout: 'ONE360 응답 없음({s}초) — 서버 지연. 잠시 후 다시 시도하세요.', errItsmTimeout: 'ITSM 응답 없음({s}초)',
    errItsmAuth: 'ITSM 인증 실패', errNet: '{sys} 네트워크 오류', errUpload: '업로드 실패({s})', errItsmSession: 'ITSM 세션 확보 실패 — Safari 에서 SAP SSO 로그인 상태를 확인하세요.', errItsm403: 'ITSM 403 — 권한 없음(ACL 확인 필요).', errItsmExpired: 'ITSM 세션 만료', errOne360Session: 'ONE360 세션 없음 — Safari 에서 one360.for.sap 에 SSO 로그인 후 다시 시도하세요.', errOne360Sso: 'ONE360 SSO 실패', errOne360SsoTimeout: 'ONE360 SSO 타임아웃(30초)', errOne360SsoClosed: 'ONE360 SSO 탭이 닫혔습니다', errOne360Cooldown: 'ONE360 SSO 재시도 대기({s}초) — 잠시 후 다시 시도하세요.', errOne360Net: 'ONE360 네트워크 오류', errOne360Parse: 'ONE360 응답 해석 실패',
    errOne360Login: 'ONE360 로그인 필요 — one360.for.sap 에 SSO 로그인 후 다시 시도하세요.', errorPrefix: '오류', sectionLoadFailed: '{s} 조회 실패',
  },
  en: {
    countN: '{n}', filterLabel: 'Filter', filterClear: 'Clear filter',
    searchError: 'Search error', cacheAuthFailToast: '⚠️ Cache auth failed — querying live (check probe)',
    copyForMail: 'Copy (paste into email with formatting)', copiedForMail: 'Copied — paste into your email', copyFailed: 'Copy failed',
    usageTitle: 'Consumption',
    cacvSaTotal: 'SA total', cacvNextForecast: 'Next-month forecast', cacvObsRef: '{n} months observed — forecast for reference only',
    cacvUnclear: 'Unclear trend (R² {r2}) — forecast for reference only', trend3m: '3-mo', unused: 'unused', lastObserved: 'last observed {m}',
    latestZero: '⚠ latest month 0', allPeriodZero: 'Entire period ({from}~{to}) €0 — unused', forecastLinear: 'Forecast (linear)',
    band95: '95% prediction band', limit100: 'Contract 100%', metricsN: '{n} metrics', basis: 'as of {m}',
    inProgressExcl: '({m} in progress, excluded)', overLimit: 'Over limit', reachExpected: 'Reaching limit', underused: 'Underused',
    overFlag: '⚠ over limit', reachFlag: 'limit expected {m} (in {k} mo{ref})', refShort: ', reference only',
    underFlag: 'underused (<30%)', unlimitedUse: 'used {u} (unlimited)', noEntitlement: '— (no entitlement)',
    inProgressShort: '{m} in progress (provisional)', staleShort: 'as of {m} (no later data)',
    snapshotBasis: 'snapshot (no monthly trend)', noTrend: 'no monthly trend',
    aiGenerating: 'Generating…', aiSource: 'Source: {src}{m} · numbers computed by code, wording by AI',
    aiGuarded: 'Not shown: failed number verification (anti-fabrication).',
    aiFailed: 'AI Insight failed — click the tab again to retry.',
    noResponse: 'No response ({s}s) — click the tab again to retry.', seconds: '{s}s', serverSlow: '(server slow)',
    loadContract: 'Loading contracts', loadCacv: 'Loading cACV', loadAi360: 'Loading AI360',
    loadDowntime: 'Loading downtime', loadConsumption: 'Loading consumption', loadReport: 'Collecting report data',
    dtTotal: 'Total events', dtSla: 'SLA relevant', dtAll: 'All', dtNone: 'No downtime events ({p})', dtSort: '{n} events ({r} rows) · start time descending (GMT)', dtPeriod: 'Period: last {p} (from {from})', dtChipHint: 'Click: filter by {label} (click again to clear)', dtCopyTitle: 'Copy the displayed table to clipboard (TSV)', dtSpcTitle: 'SPC notification details (SPC login required)', dtTruncated: '⚠ Too many events — showing the latest {r} rows only', dtYear: '1 year',
    downtimeFailed: 'Downtime query failed', retryTabHint: 'Click the tab again to retry.',
    errOne360Timeout: 'ONE360 no response ({s}s) — server delay. Please retry shortly.', errItsmTimeout: 'ITSM no response ({s}s)',
    errItsmAuth: 'ITSM authentication failed', errNet: '{sys} network error', errUpload: 'Upload failed ({s})', errItsmSession: 'Could not establish an ITSM session — check your SAP SSO login in Safari.', errItsm403: 'ITSM 403 — no permission (check ACL).', errItsmExpired: 'ITSM session expired', errOne360Session: 'No ONE360 session — sign in to one360.for.sap via SSO in Safari and retry.', errOne360Sso: 'ONE360 SSO failed', errOne360SsoTimeout: 'ONE360 SSO timed out (30s)', errOne360SsoClosed: 'The ONE360 SSO tab was closed', errOne360Cooldown: 'ONE360 SSO retry cooldown ({s}s) — please try again shortly.', errOne360Net: 'ONE360 network error', errOne360Parse: 'Could not parse the ONE360 response',
    errOne360Login: 'ONE360 login required — sign in to one360.for.sap via SSO and retry.', errorPrefix: 'Error', sectionLoadFailed: '{s} failed to load',
  },
  ja: {
    countN: '{n}件', filterLabel: 'フィルター', filterClear: 'フィルター解除',
    searchError: '検索エラー', cacheAuthFailToast: '⚠️ キャッシュ認証失敗 — ライブ照会中(probe確認が必要)',
    copyForMail: 'コピー(メール本文に書式ごと貼り付け)', copiedForMail: 'コピーしました — メール本文に貼り付けてください', copyFailed: 'コピー失敗',
    usageTitle: '使用量',
    cacvSaTotal: 'SA合計', cacvNextForecast: '翌月予測', cacvObsRef: '観測{n}か月 — 予測は参考値',
    cacvUnclear: 'トレンド不明確(R² {r2}) — 予測は参考値', trend3m: '3か月', unused: '未使用', lastObserved: '最終観測 {m}',
    latestZero: '⚠ 直近月0', allPeriodZero: '全期間({from}~{to}) €0 — 未使用', forecastLinear: '予測(線形)',
    band95: '95%予測区間', limit100: '契約100%', metricsN: 'メトリック{n}件', basis: '{m}時点',
    inProgressExcl: '({m}は進行中のため除外)', overLimit: '上限超過', reachExpected: '到達見込み', underused: '低活用',
    overFlag: '⚠ 上限超過', reachFlag: '上限到達見込み {m}({k}か月後{ref})', refShort: '、参考値',
    underFlag: '低活用(<30%)', unlimitedUse: '使用 {u}(無制限)', noEntitlement: '—(契約値なし)',
    inProgressShort: '{m}進行中(未確定)', staleShort: '{m}時点(以降の観測なし)',
    snapshotBasis: 'スナップショット(月次推移なし)', noTrend: '月次推移なし',
    aiGenerating: '生成中…', aiSource: '根拠: {src}{m} · 数値はコード計算、文章のみAI',
    aiGuarded: '数値検証に失敗したため表示しません(捏造防止)。',
    aiFailed: 'AI Insightの生成に失敗 — タブを再度押すと再試行します。',
    noResponse: '応答なし({s}秒) — タブを再度押して再試行してください。', seconds: '{s}秒', serverSlow: '(サーバー応答遅延)',
    loadContract: '契約情報を読み込み中', loadCacv: 'cACV情報を読み込み中', loadAi360: 'AI360情報を読み込み中',
    loadDowntime: 'Downtime情報を読み込み中', loadConsumption: '使用量情報を読み込み中', loadReport: 'Reportデータ収集中',
    dtTotal: 'イベント合計', dtSla: 'SLA対象', dtAll: 'すべて', dtNone: 'Downtimeイベントなし（{p}）', dtSort: 'イベント {n}件（{r}行）· 開始時刻の降順 (GMT)', dtPeriod: '期間: 直近{p}（{from}〜）', dtChipHint: 'クリック: {label}のみ絞り込み（再クリックで解除）', dtCopyTitle: '表示中の表をクリップボードにコピー (TSV)', dtSpcTitle: 'SPC通知の詳細（SPC認証が必要）', dtTruncated: '⚠ イベントが多いため直近{r}行のみ表示しています', dtYear: '1年',
    downtimeFailed: 'Downtimeの取得に失敗', retryTabHint: 'タブを再度押すと再取得します。',
    errOne360Timeout: 'ONE360 応答なし({s}秒) — サーバー遅延。しばらくして再試行してください。', errItsmTimeout: 'ITSM 応答なし({s}秒)',
    errItsmAuth: 'ITSM 認証に失敗', errNet: '{sys} ネットワークエラー', errUpload: 'アップロード失敗（{s}）', errItsmSession: 'ITSM セッションを確保できません — Safari で SAP SSO のログイン状態を確認してください。', errItsm403: 'ITSM 403 — 権限がありません（ACL を確認してください）。', errItsmExpired: 'ITSM セッションの有効期限切れ', errOne360Session: 'ONE360 セッションなし — Safari で one360.for.sap に SSO ログイン後に再試行してください。', errOne360Sso: 'ONE360 SSO に失敗', errOne360SsoTimeout: 'ONE360 SSO タイムアウト（30秒）', errOne360SsoClosed: 'ONE360 SSO タブが閉じられました', errOne360Cooldown: 'ONE360 SSO 再試行待ち（{s}秒）— しばらくしてから再試行してください。', errOne360Net: 'ONE360 ネットワークエラー', errOne360Parse: 'ONE360 応答の解析に失敗',
    errOne360Login: 'ONE360 ログインが必要 — one360.for.sap に SSO ログイン後に再試行してください。', errorPrefix: 'エラー', sectionLoadFailed: '{s} の読み込みに失敗',
  },
  zh: {
    countN: '{n}条', filterLabel: '筛选', filterClear: '清除筛选',
    searchError: '搜索错误', cacheAuthFailToast: '⚠️ 缓存认证失败 — 正在实时查询(需检查probe)',
    copyForMail: '复制(带格式粘贴到邮件正文)', copiedForMail: '已复制 — 请粘贴到邮件正文', copyFailed: '复制失败',
    usageTitle: '使用量',
    cacvSaTotal: 'SA 合计', cacvNextForecast: '下月预测', cacvObsRef: '观测{n}个月 — 预测仅供参考',
    cacvUnclear: '趋势不明确(R² {r2}) — 预测仅供参考', trend3m: '3个月', unused: '未使用', lastObserved: '最近观测 {m}',
    latestZero: '⚠ 最近月为0', allPeriodZero: '全部期间({from}~{to}) €0 — 未使用', forecastLinear: '预测(线性)',
    band95: '95%预测区间', limit100: '合同100%', metricsN: '{n}个指标', basis: '截至{m}',
    inProgressExcl: '(不含进行中的{m})', overLimit: '超出上限', reachExpected: '预计达到', underused: '利用率低',
    overFlag: '⚠ 超出上限', reachFlag: '预计{m}达到上限({k}个月后{ref})', refShort: '，仅供参考',
    underFlag: '利用率低(<30%)', unlimitedUse: '使用 {u}(无限制)', noEntitlement: '—(无合同值)',
    inProgressShort: '{m}进行中(未确定)', staleShort: '截至{m}(之后无观测)',
    snapshotBasis: '快照(无月度趋势)', noTrend: '无月度趋势',
    aiGenerating: '生成中…', aiSource: '依据: {src}{m} · 数值由代码计算，仅文字由AI生成',
    aiGuarded: '未通过数值校验，不予显示(防止捏造)。',
    aiFailed: 'AI Insight 生成失败 — 再次点击标签重试。',
    noResponse: '无响应({s}秒) — 请再次点击标签重试。', seconds: '{s}秒', serverSlow: '(服务器响应缓慢)',
    loadContract: '正在加载合同', loadCacv: '正在加载cACV', loadAi360: '正在加载AI360',
    loadDowntime: '正在加载Downtime', loadConsumption: '正在加载使用量', loadReport: '正在收集Report数据',
    dtTotal: '事件总数', dtSla: 'SLA 相关', dtAll: '全部', dtNone: '无 Downtime 事件（{p}）', dtSort: '事件 {n} 件（{r} 行）· 按开始时间降序 (GMT)', dtPeriod: '期间：最近{p}（{from} 起）', dtChipHint: '点击：仅筛选 {label}（再次点击取消）', dtCopyTitle: '将当前表格复制到剪贴板 (TSV)', dtSpcTitle: 'SPC 通知详情（需 SPC 认证）', dtTruncated: '⚠ 事件过多，仅显示最近 {r} 行', dtYear: '1年',
    downtimeFailed: 'Downtime 查询失败', retryTabHint: '再次点击标签重新查询。',
    errOne360Timeout: 'ONE360 无响应({s}秒) — 服务器延迟，请稍后重试。', errItsmTimeout: 'ITSM 无响应({s}秒)',
    errItsmAuth: 'ITSM 认证失败', errNet: '{sys} 网络错误', errUpload: '上传失败（{s}）', errItsmSession: '无法建立 ITSM 会话 — 请在 Safari 中确认 SAP SSO 登录状态。', errItsm403: 'ITSM 403 — 无权限（请检查 ACL）。', errItsmExpired: 'ITSM 会话已过期', errOne360Session: '无 ONE360 会话 — 请在 Safari 中通过 SSO 登录 one360.for.sap 后重试。', errOne360Sso: 'ONE360 SSO 失败', errOne360SsoTimeout: 'ONE360 SSO 超时（30秒）', errOne360SsoClosed: 'ONE360 SSO 标签页已关闭', errOne360Cooldown: 'ONE360 SSO 重试冷却（{s}秒）— 请稍后重试。', errOne360Net: 'ONE360 网络错误', errOne360Parse: '无法解析 ONE360 响应',
    errOne360Login: '需要登录 ONE360 — 请通过 SSO 登录 one360.for.sap 后重试。', errorPrefix: '错误', sectionLoadFailed: '{s} 加载失败',
  },
};
Object.keys(STRINGS_X).forEach(l => { STRINGS[l] = Object.assign(STRINGS[l] || {}, STRINGS_X[l]); });
function t(key) {
  return (STRINGS[_uiLang] || STRINGS.ko)[key] || STRINGS.ko[key] || key;
}
function tf(key, vars) { return t(key).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : '')); }
// background(언어 무관 한국어) 오류 문구 → 현재 언어. 알려진 패턴만 변환, 나머지는 원문.
// 섹션 오류 표시 통일(ext v1.53.15 이식, 2026-12-11): ONE360 섹션 6곳 공통 — 하단 오류(showError)와 같은 형식
//   ⚠️ 제목 + 번역된 원인 박스 + [재시도](그 섹션 로더 재실행). 예전엔 섹션마다 접두어·번역·버튼이 달랐다.
function renderSectionError(el, label, err, retryFn) {
  if (!el) return;
  el.innerHTML = `<div class="error-state section-error"><div class="error-title">⚠️ ${escHtml(tf('sectionLoadFailed', { s: label }))}</div>`
    + `<pre class="error-detail">${escHtml(localizeError(err && err.message))}</pre>`
    + `<button type="button" class="btn-ghost btn-sm section-retry-btn" style="margin-top:8px">${escHtml(t('retry'))}</button></div>`;
  const b = el.querySelector('.section-retry-btn');
  if (b && typeof retryFn === 'function') b.addEventListener('click', () => { b.disabled = true; retryFn(); });
}
function localizeError(msg) {
  const m = String(msg || '');
  let r;
  // 접두어("ONE360 네트워크 오류: " 등)가 붙어도 인식 — 위치 무관 매칭
  if ((r = m.match(/ITSM 응답 없음\((\d+)초\)/))) return tf('errItsmTimeout', { s: r[1] });
  if ((r = m.match(/ONE360[^\n]*응답 없음\((\d+)초\)|응답 없음\((\d+)초\) — 서버 지연/))) return tf('errOne360Timeout', { s: r[1] || r[2] });
  if ((r = m.match(/응답 없음\((\d+)초\)/))) return tf('noResponse', { s: r[1] });
  if (/ONE360 로그인 필요/.test(m)) return t('errOne360Login');
  // 🔧 2026-12-09: background/fetch 한국어 오류 전부 언어 설정 따라가게. 규칙을 "모두 순서대로" 적용(중첩 메시지
  //   "ONE360 세션 확인 실패: ONE360 SSO 재시도 쿨다운(12초)…" 도 바깥·원인 각각 번역), 콜론 뒤 원인(": Failed to fetch")은 보존.
  const RULES = [
    [/ITSM 세션 확보 실패(?: — [^\n:]*)?/g, () => t('errItsmSession')],
    [/ITSM 세션 없음/g, () => t('errItsmSession')],
    [/ITSM 인증 실패/g, () => t('errItsmAuth')],
    [/ITSM 403 — 권한 없음[^\n:]*/g, () => t('errItsm403')],
    [/ITSM 세션 만료/g, () => t('errItsmExpired')],
    [/ONE360 SSO 재시도 쿨다운\((\d+)초\)(?: — [^\n:]*)?/g, (_, s) => tf('errOne360Cooldown', { s })],
    [/ONE360 SSO 타임아웃(?: \(\d+초\))?/g, () => t('errOne360SsoTimeout')],
    [/ONE360 SSO 탭이 닫힘/g, () => t('errOne360SsoClosed')],
    [/ONE360 SSO 실패/g, () => t('errOne360Sso')],
    [/ONE360 세션 (?:없음|확보 실패|재발급 실패|확인 실패)(?: — [^\n:]*)?/g, () => t('errOne360Session')],
    [/(ITSM|ONE360)(?: fetch)? 네트워크 오류/g, (_, sys) => tf('errNet', { sys })],
    [/ONE360 응답 파싱 실패/g, () => t('errOne360Parse')],
    [/^업로드 (\d+)/, (_, s) => tf('errUpload', { s })],
  ];
  let out = m;
  for (const [re, fn] of RULES) out = out.replace(re, fn);
  return out;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    // 🔧 Codex LOW: 자식 요소(예: 알림 배지 notifBadge)가 있으면 textContent 통째 교체 금지 — 첫 텍스트 노드만 바꾼다.
    if (el.children && el.children.length) {
      const tn = [...el.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
      if (tn) tn.textContent = t(el.dataset.i18n) + ' ';
      else el.insertBefore(document.createTextNode(t(el.dataset.i18n) + ' '), el.firstChild);
    } else {
      el.textContent = t(el.dataset.i18n);
    }
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  // 2026-12-09: 툴팁(title)도 언어 설정 따라감(설정 버튼·Reset 등)
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
  });
}

function detectBrowserLang() {
  const lang = (navigator.language || 'ko').toLowerCase();
  if (lang.startsWith('ko')) return 'ko';
  if (lang.startsWith('zh')) return 'zh';
  if (lang.startsWith('ja')) return 'ja';
  return 'en';
}


let koreaAccounts = null;
let selectedOwnerKey = 'all';
let currentCases = [];
let selectedCase = null;
let myUserId = null;       // ITSM 로그인 사용자 sys_id
let myUserName = null;     // 표시용
let myEmail = null;        // watch_list 등록용
let _myUserPromise = null; // loadMyUser in-flight guard(중복 조회 방지)
let _searchGen = 0;        // doSearch 세대 번호 — await 후 "내가 최신 검색인가" 판정
let _lastTargets = null;    // 마지막 조회 타겟([{crmId,name}]) — status 필터 변경 시 재조회용
// ── ONE360 고객사 상세 상태 (Chrome 원본에서 포팅) ──
let _selectedAccount = null;   // 선택된 단일 고객사 {crmId, name}. 복수 조회 시 null → 상세 탭 숨김
let _accountDetailTab = 'cases'; // 'contract' | 'cacv' | 'consumption' | 'cases'
let _lastDetailTab = 'cases';    // 🔧 2026-12-08(크롬 이식): 사용자가 직접 고른 상세 탭 — 고객사 전환 시 복원. 목록/뒤로가기는 건드리지 않음
let _detailTabClickSeq = 0;      // 상세 탭 클릭 횟수 — doSearch 완료 시 "조회 중 사용자가 탭을 눌러 이미 로드 시작" 판정
// ONE360 raw 캐시 — 고객 선택 시 BDC+BTP 전체를 1회만 받아두고,
// SA 필터(BDC/BTP/Other) 변경은 서버 재조회 없이 클라이언트 필터링으로 처리.
// 구조: { rows, accountId, (guId,) crmId } / 로드 안 됐으면 null
let _contractAll = null;
let _contractReqSeq = 0;   // Contract 로드 요청 시퀀스(비동기 레이스 가드)
let _oppReqSeq = 0;        // Opp 로드 요청 시퀀스(P2-3: 다른 로더와 동형 레이스 가드 — 종전 누락)
let _oppAll = null;
let _cacvAll = null;
let _cacvReqSeq = 0;        // cACV 로드 요청 시퀀스(비동기 레이스 가드)
let _consumptionAll = null;
let _consumptionReqSeq = 0; // Consumption 로드 요청 시퀀스(비동기 레이스 가드)
// Downtime 탭 캐시 — { crmId, rows } (rows=null=조회 실패). 전체 SA 1회 조회 후 Component 토글은 클라 필터.
let _downtimeAll = null;
let _downtimeReqSeq = 0;    // Downtime 로드 요청 시퀀스(비동기 레이스 가드)
let _downtimeFilter = null; // 요약 칩 클릭 필터 key (unplanned/planned/... | null)
// AI360 탭 캐시 — { crmId, activeAcv, consumedAcv, usage, unitsCharged, adoption, contracts } (각 rows 배열 | null=조회 실패). 6 datablock 1회 조회 후 보관.
let _ai360All = null;
let _ai360ReqSeq = 0;       // AI360 로드 요청 시퀀스(비동기 레이스 가드)
// CRM→accountId 매핑 캐시 {crmId, account}. Contract/cACV/Consumption 세 탭이 공유해
let _rawCases = [];         // 컴포넌트 필터 적용 전 원본 케이스 — comp 필터 변경 시 클라 재필터용
let _lastQuery = null;      // 마지막 검색 쿼리 — 재시도용
let _lastAiInsight = null;  // 마지막 AI 구조화 결과(전체 복사용)
let _lastAiLang = null;     // _lastAiInsight를 생성한 언어 — 언어 변경 시 재실행 판단용
let _memoType = 'internal'; // 'internal' | 'external'
let _favourites = [];       // [{crmId, name}] — browserAPI.storage.local 로드 후 채워짐
let _seenCaseStates = {};   // { [sys_id]: state_code } — 마지막으로 클릭해서 읽은 상태

// ── 케이스 상태 변경 추적 ──────────────────────────────────────────
function loadSeenStates() {
  browserAPI.storage.local.get('seenCaseStates', d => {
    _seenCaseStates = d.seenCaseStates || {};
  });
}

function markCaseSeen(sysId, stateCode) {
  _seenCaseStates[sysId] = stateCode;
  try { browserAPI.storage.local.set({ seenCaseStates: _seenCaseStates }); } catch(e) { console.warn("[CSM] Storage quota exceeded:", e); }
}

function isCaseStateChanged(sysId, currentCode) {
  if (!(sysId in _seenCaseStates)) return false; // 한 번도 안 읽은 케이스는 표시 안 함
  return _seenCaseStates[sysId] !== String(currentCode);
}

// ── Favourite 관리 ────────────────────────────────────────────────
async function loadFavourites() {
  return new Promise(resolve => {
    browserAPI.storage.local.get('favourites', data => {
      _favourites = Array.isArray(data.favourites) ? data.favourites : [];
      resolve(_favourites);
    });
  });
}

function saveFavourites() {
  try { browserAPI.storage.local.set({ favourites: _favourites }); } catch(e) { console.warn("[CSM] Storage quota exceeded:", e); }
}

function isFavourite(crmId) {
  return _favourites.some(f => f.type !== 'case' && String(f.crmId) === String(crmId));
}

function addFavourite(crmId, name) {
  if (isFavourite(crmId)) return;
  _favourites.push({ type: 'account', crmId: String(crmId), name });
  saveFavourites();
}

function removeFavourite(crmId) {
  _favourites = _favourites.filter(f => !(f.type !== 'case' && String(f.crmId) === String(crmId)));
  saveFavourites();
}

function isFavouriteCase(sysId) {
  return _favourites.some(f => f.type === 'case' && f.sysId === sysId);
}

async function addFavouriteCase(c) {
  if (isFavouriteCase(c.sys_id)) return;
  _favourites.push({ type: 'case', sysId: c.sys_id, number: c.number, title: c.short_description, account: c.account, correlation_display: c.correlation_display || '', state: c.state || '', state_code: c.state_code || '', priority: c.priority || '', priority_code: c.priority_code || '', u_app_component: c.u_app_component || '' });
  saveFavourites();

  // 3. Favourite 추가 시 즉시 lastState 저장
  const journal = c._journal || '';
  const { lastState } = await browserAPI.storage.local.get('lastState') || {};
  const state = lastState || {};
  state[c.number] = {
    state: c.state,
    priority: c.priority,
    journal: journal,
    updatedAt: new Date().toISOString()
  };
  try { await browserAPI.storage.local.set({ lastState: state }); } catch(e) { console.warn("[CSM] Storage quota exceeded:", e); }
}

async function removeFavouriteCase(sysId) {
  const removed = _favourites.find(f => f.type === 'case' && f.sysId === sysId);
  _favourites = _favourites.filter(f => !(f.type === 'case' && f.sysId === sysId));
  saveFavourites();

  // Favourite 제거 시 lastState에서도 삭제
  if (removed) {
    const { lastState } = await browserAPI.storage.local.get('lastState') || {};
    const state = lastState || {};
    delete state[removed.number];
    try { await browserAPI.storage.local.set({ lastState: state }); } catch(e) { console.warn("[CSM] Storage quota exceeded:", e); }
  }
}

function updateFavCaseBtn() {
  const btn = document.getElementById('btnFavCase');
  if (!btn || !selectedCase) return;
  const fav = isFavouriteCase(selectedCase.sys_id);
  btn.textContent = fav ? '⭐' : '☆';
  btn.classList.toggle('active', fav);
}

function updateFavouriteBtn() {
  const btn = document.getElementById('btnAddFavourite');
  if (!btn) return;
  if (!_lastTargets || _lastTargets.length !== 1) { btn.classList.add('hidden'); return; }
  const { crmId } = _lastTargets[0];
  btn.textContent = isFavourite(crmId) ? '⭐' : '☆';
  btn.classList.remove('hidden');
}

// ── 유틸 ─────────────────────────────────────────────────────────────
function timeAgo(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T'));
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}${t('timeAgoMins')}`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}${t('timeAgoHours')}`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}${t('timeAgoDays')}`;
  return `${Math.floor(days / 30)}${t('timeAgoMonths')}`;
}

function getStr(v) {
  return (v && typeof v === 'object') ? (v.display_value || v.value || '') : (v || '');
}

function getReferenceId(reference) {
  const value = typeof reference === 'object' && reference !== null
    ? reference.value || (reference.link || '').split('/').pop() : reference;
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value) ? value : '';
}

function normalizeCase(c) {
  const component = getStr(c.u_app_component);
  const createdOn = getStr(c.sys_created_on);
  // Account references may return a raw value or a link; never guess from a name.
  const accountSysId = getReferenceId(c.account);
  return {
    sys_id: getStr(c.sys_id),
    number: getStr(c.number),
    short_description: getStr(c.short_description),
    state: getStr(c.state),
    state_code: typeof c.state === 'object' ? (c.state.value || '') : String(c.state || ''),
    action_status: getStr(c.action_status),
    priority: getStr(c.priority),
    priority_code: typeof c.priority === 'object' ? (c.priority.value || '') : String(c.priority || ''),
    sys_created_on: createdOn,
    created_ago: timeAgo(createdOn),
    assigned_to: getStr(c.assigned_to),
    account: getStr(c.account),
    account_sys_id: accountSysId,
    u_app_component: component,
    correlation_display: getStr(c.correlation_display),
    watch_list: getStr(c.watch_list), // 콤마 구분 email 목록
    active_escalation: getStr(c.active_escalation), // 에스컬레이션 레코드(예: ESC1561340), 없으면 ''
    mcc_escalated: !!getStr(c.active_escalation) // active_escalation 값 있으면 에스컬레이션 진행중
  };
}

function priorityBadge(code, label) {
  const cls = { '1': 'badge-p1', '2': 'badge-p2', '3': 'badge-p3', '4': 'badge-p4' }[code] || 'badge-p4';
  return `<span class="badge ${cls}">${label || 'P' + code}</span>`;
}

function stateBadge(code, label) {
  const resolved = ['7', '8'].includes(String(code));
  return `<span class="badge ${resolved ? 'badge-resolved' : 'badge-state'}">${label}</span>`;
}

// ── 개별 복사 헬퍼 ────────────────────────────────────────────────────
// 버튼 클릭 시 getText()가 반환하는 문자열을 클립보드에 복사, 잠깐 ✅ 표시
function attachCopy(btnEl, getText) {
  if (!btnEl) return;
  btnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const text = (typeof getText === 'function' ? getText() : getText) || '';
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      const orig = btnEl.innerHTML;
      btnEl.textContent = '✅';
      setTimeout(() => { btnEl.innerHTML = orig; }, 1200);
    });
  });
}

// HTML → 평문 (링크 텍스트 보존)
function htmlToText(html) {
  const div = document.createElement('div');
  div.innerHTML = String(html || '')
    .replace(/\[code\]/g, '').replace(/\[\/code\]/g, '')
    .replace(/<br\s*\/?>/gi, '\n');
  return (div.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

// ── Journal(comments_and_work_notes) 파서 ────────────────────────────
// 헤더: "YYYY-MM-DD HH:MM:SS - 작성자 (UserID) (Type)" 또는 "YYYY-MM-DD HH:MM:SS - 작성자 (Type)"
function parseJournal(raw) {
  if (!raw) return [];
  // 마지막 괄호 쌍이 Type, 그 앞의 선택적 괄호 쌍이 UserID
  const headerRe = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) - (.+?) \(([^()]+)\)\s*(?:\(([^()]+)\))?\s*$/;
  const lines = String(raw).split('\n');
  const entries = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(headerRe);
    if (m) {
      if (cur) entries.push(cur);
      // m[4] 있으면: author=m[2], userId=m[3], type=m[4]
      // m[4] 없으면: author=m[2], type=m[3]
      const author = m[2].trim();
      const type = m[4] ? m[4].trim() : m[3].trim();
      cur = { time: m[1], author, type, bodyLines: [] };
    } else if (cur) {
      cur.bodyLines.push(line);
    }
  }
  if (cur) entries.push(cur);
  return entries.map(e => ({
    time: e.time,
    author: e.author,
    type: e.type,
    html: e.bodyLines.join('\n'),
    text: htmlToText(e.bodyLines.join('\n'))
  }));
}

// ── "의미있는 업데이트" 판별 (범용 — 사람 이름/고객사/ESC번호 하드코딩 금지) ──
// ServiceNow 저널엔 사람 코멘트와 시스템 자동 생성 노이즈("Escalation ESC... has updated:",
//   자동 우선순위 변경, KBA/첨부/Code Correction 알림, 케이스 생성 통합라인 등)가 섞인다.
//   저널 최신 1건을 그대로 "원문"에 쓰면 그 최신이 노이즈일 때 의미없는 라인이 노출된다.
// 설계: "의미있음"을 사람 이름 화이트리스트로 정의하지 않는다. "노이즈(자동 생성 패턴)"만 블랙리스트로
//   잡고 노이즈가 아니면 전부 의미있음. 판별 = 텍스트 패턴 + 시스템 저자 계정.
//   (CF itsm-watchlist-gmail/itsm-mail-lib.js, Chrome csm-dashboard-ext 와 동일 규칙 — 전부 일관.)
const NOISE_TEXT_PATTERNS = [
  /\bEscalation\s+ESC\d+\s+has\s+(updated|been\s+closed|been\s+created)/i,
  /\bEscalation\s+ESC\d+\s+has\b/i,
  /^(De-)?Escalation\s+justification\s*:/i,
  /\bhas\s+approved\s+escalation\b/i,
  /\bhas\s+requested\s+to\s+escalate\s+this\s+Case\b/i,
  /\bPriority\s+updated\s+to\s*:/i,
  /\bBusiness\s+Impact\s+updated\s+to\s*:/i,
  /\bThe\s+priority\s+of\s+your\s+case\s+was\s+raised\b/i,
  /\bYou\s+will\s+receive\s+an\s+update\s+about\s+this\s+incident\b/i,
  /\bautomatically\s+generated\s+update\b/i,
  /\bautomatically\s+rerouted\b/i,
  /\bsystem-generated\b/i,
  /\bBot\s+on\s+behalf\s+of\b/i,
  /\bKnowledge\s+Article\b.*\bhas\s+been\s+attached\b/i,
  /^Attached\s+Result\b/i,
  /^Attachment\s+uploaded\b/i,
  /\bCode\s+Correction\b.*\bhas\s+been\s+(updated|created)\b/i,
  /\bCode\s+Correction\s+record\b.*\bhas\s+been\s+created\b/i,
  /\bCase\s+has\s+been\s+created\s+and\s+System\s+Access\s+Required\b/i,
];
const NOISE_AUTHOR_PATTERNS = [
  /^System$/i,
  /ServiceNow\s+Integration\s+User/i,
  /\bINT_LP_SN\b/i,
];
function isNoiseEntry(entry) {
  if (!entry) return true;
  const text = String(entry.text == null ? '' : entry.text).trim();
  if (!text) return true;
  const author = String(entry.author == null ? '' : entry.author).trim();
  for (const re of NOISE_AUTHOR_PATTERNS) { if (re.test(author)) return true; }
  for (const re of NOISE_TEXT_PATTERNS) { if (re.test(text)) return true; }
  return false;
}

// "원문" 박스에 쓸 엔트리를 결정적으로 고른다.
// parseJournal 은 newest-first. 저널 최신이 시스템 자동 노이즈(Escalation 업데이트 등)면 건너뛰고
//   "노이즈 제외 후 최신 의미있는 항목"을 고른다(범용, 이름 무관). 서버 AI(source_entry)는 "내용 풍부한"
//   과거 항목을 집는 경향이 있어 신뢰하지 않고, 의미있는 항목이 하나도 없거나 파싱 실패 시에만 fallback 사용.
function pickSourceEntry(journal, fallback) {
  try {
    const entries = journal ? parseJournal(journal) : [];
    for (const e of entries) {
      if (!isNoiseEntry(e) && (e.text || e.time)) return e;
    }
    if (entries.length && (entries[0].text || entries[0].time)) return entries[0];
  } catch (_) { /* noop */ }
  return (fallback && (fallback.text || fallback.time)) ? fallback : null;
}

// journal HTML 전체에서 KBA/Note 번호 쌍 {noteNum, kbNum} 추출 (중복 제거)
// ─────────────────────────────────────────────────────────────────────────
// 왜 문자 파싱을 폐기했나: 저널 평문에서 "번호 - 제목"을 정규식으로 긁던 방식은 제목에
// 특수문자·괄호·날짜꼬리가 붙으면 경계가 깨져 어떤 KBA는 제목이 뜨고 어떤 건 번호만 떴다.
// → 제목은 이제 kb_knowledge API(enrichKbaTitles)가 KB번호로 정확 조회한다. 여기서는
//   표시/링크용 "번호 쌍"만 뽑는다.
//   - noteNum: SAP Note 번호(0패딩 제거) → me.sap.com/notes/<noteNum> 링크 (고객이 실제 여는 링크)
//   - kbNum:   같은 [code] 블록에 인접한 KB0######. kb_knowledge 조회 키. 없으면 null.
// kb_knowledge 테이블엔 Note번호 필드가 없어 KB번호로만 정확 조회 가능. 둘은 저널에서 인접하므로 쌍으로 묶는다.
function extractNoteLinks(rawJournal) {
  const raw = rawJournal || '';
  const byNum = new Map(); // noteNum(정규화) → { noteNum, kbNum }

  function add(num, kbNum) {
    const n = String(num).replace(/^0+/, '') || String(num);
    const existing = byNum.get(n);
    if (existing) {
      if (kbNum && !existing.kbNum) existing.kbNum = kbNum; // kbNum 보충(먼저 찾은 것 유지)
      return;
    }
    byNum.set(n, { noteNum: n, kbNum: kbNum || null });
  }

  // (쌍) redirector [code] 블록: number":"000NNNNNNN" ... >KBxxxxxxx</a> ... attached - N
  //      redirector의 0패딩 번호와 "attached - N"은 같은 Note. KB번호는 그 사이 anchor inner.
  //      번호 6~8자리 제약으로 garbage(임의 10자리 주문/구독ID) 차단 유지.
  const reRedir =
    /number["']?\s*:\s*["']0*(\d{6,8})["'][\s\S]{0,200}?>(KB\d{6,})<\/a>[\s\S]{0,80}?attached\s*-\s*0*(\d{6,8})/gi;
  let m;
  while ((m = reRedir.exec(raw)) !== null) add(m[3] || m[1], m[2]);

  // (A1) me.sap.com/notes anchor 번호 (번호만, 제목 아님). noteNum의 권위 소스.
  const reLink = /<a[^>]+href=["'][^"']*me\.sap\.com\/notes\/0*(\d+)[^"']*["'][^>]*>[\s\S]*?<\/a>/gi;
  while ((m = reLink.exec(raw)) !== null) add(m[1], null);

  // (A2) "Knowledge Article ... attached - <번호>" 문맥의 번호 (쌍에서 놓친 것 보강, 6~8자리)
  const plain = htmlToText(raw);
  const reKA = /Knowledge Article[\s\S]{0,200}?attached\s*-\s*0*(\d{6,8})\b/gi;
  while ((m = reKA.exec(plain)) !== null) add(m[1], null);

  return [...byNum.values()];
}

// KB번호 → 제목(short_description) 세션 캐시. 실패(null)도 캐시해 재조회 난사 방지.
// title === undefined 가 "아직 조회 안 함" 센티넬.
const _kbTitleCache = new Map();

// KBA 제목을 kb_knowledge 테이블로 비동기 보충 (best-effort, KBA 섹션은 이미 번호로 렌더됨).
// kbNum 있는 것만 number=<KB>로 정확 조회 → .ref-row[data-note=<noteNum>] 링크 텍스트만 "번호 - 제목"으로 갱신.
// 링크 href(me.sap.com/notes/<noteNum>)는 절대 안 건드린다(고객이 여는 링크는 Note번호여야 함).
// itsmFetch가 세션(g_ck/재인증)을 자체 관리하므로 여기선 그냥 호출만 한다.
async function enrichKbaTitles(kbaRefs, caseSysId) {
  await Promise.all(kbaRefs.map(async (r) => {
    try {
      let title = _kbTitleCache.get(r.kbNum);
      if (title === undefined) {
        const data = await itsmFetch(
          `/api/now/table/kb_knowledge?sysparm_query=number=${encodeURIComponent(r.kbNum)}&sysparm_fields=number,short_description&sysparm_limit=1`
        );
        title = ((data && data.result && data.result[0] && data.result[0].short_description) || '').trim() || null;
        _kbTitleCache.set(r.kbNum, title);
      }
      if (!title) return;                                 // 조회 실패/빈 제목 → 번호만 유지
      if (!selectedCase || selectedCase.sys_id !== caseSysId) return; // 케이스 전환됨 → 반영 안 함(stale 가드)
      const box = document.getElementById('detailRefs');
      const link = box && box.querySelector(`.ref-row[data-note="${CSS.escape(r.noteNum)}"] .ref-link`);
      if (link) link.textContent = `${r.noteNum} - ${title}`; // href 불변, 표시 텍스트만
    } catch (_) { /* best-effort: 조용히 번호만 유지 */ }
  }));
}

// ── ITSM 통신 (통합 SessionManager window.CSMSession 경유) ──────────────
// 세션 확보/유효성/대기는 전부 window.CSMSession(init-session.js)이 담당한다.
// itsmFetch는 "토큰 받아서 요청하고, 세션 끊김 신호(401/403/400/405/opaqueredirect)면
// ensureSession으로 재확보 후 1회 재시도"만 한다.
function isSessionBreakStatus(response) {
  // credentials:'include'로 보낸 요청이 세션 없음일 때 나타나는 모든 형태.
  // 401/403(인증), 400/405(SSO ACS에 GET 착지 "GET not supported" 등), opaqueredirect(로그인 리다이렉트).
  return response.type === 'opaqueredirect' || response.status === 0
    || response.status === 400 || response.status === 401
    || response.status === 403 || response.status === 405;
}

// Popup requests share the existing Safari SessionManager, including POST/upload.
// Only an explicit authentication rejection can retry a write. An ambiguous response
// or network failure may have created a record already and must not replay the POST.
async function itsmRequest(path, options = {}, retried = false) {
  options.signal?.throwIfAborted();
  const manager = window.CSMSession;
  let token = manager.getToken('itsm');
  if (!token) {
    if (!await manager.ensureSession('itsm')) throw new Error('ITSM session unavailable');
    token = manager.getToken('itsm');
    if (!token) throw new Error('ITSM session token unavailable');
  }
  const write = !['GET', 'HEAD'].includes((options.method || 'GET').toUpperCase());
  options.signal?.throwIfAborted();
  const { beforeSend, ...fetchOptions } = options;
  if (beforeSend) beforeSend();
  let response;
  // 🔧 2026-12-08(v2.6.32, 크롬 v1.46.1 이식): 읽기(GET) 요청 30초 상한 — 응답 없는 요청이 popup 을 영구 대기시키지 않게.
  //   타이머는 본문 소비(호출부)까지 살려 둔다(이미 끝난 요청의 abort 는 무해). 쓰기는 결과 불명 방지 위해 제외.
  const ITSM_GET_DEADLINE_MS = 30 * 1000;
  let deadlineSignal = null;
  if (!write && typeof AbortController !== 'undefined' && typeof setTimeout === 'function') {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), ITSM_GET_DEADLINE_MS);
    deadlineSignal = ctrl.signal;
    // 호출부 취소 signal(모달 닫기 등)이 있으면 상한과 합친다(Codex MEDIUM: 과거엔 호출 signal 이 상한을 우회).
    if (!fetchOptions.signal) fetchOptions.signal = deadlineSignal;
    else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') fetchOptions.signal = AbortSignal.any([fetchOptions.signal, deadlineSignal]);
    else {
      // AbortSignal.any 미지원(구형 Safari) → 두 취소원을 수동으로 하나의 controller 로 합친다(Codex MEDIUM).
      const merged = new AbortController();
      const callerSig = fetchOptions.signal;
      const fwd = () => merged.abort();
      if (callerSig.aborted || deadlineSignal.aborted) merged.abort();
      callerSig.addEventListener('abort', fwd, { once: true });
      deadlineSignal.addEventListener('abort', fwd, { once: true });
      fetchOptions.signal = merged.signal;
    }
  }
  try {
    response = await fetch(ITSM_BASE + path, {
      ...fetchOptions,
      credentials: 'include', redirect: 'manual',
      headers: { Accept: 'application/json', ...options.headers, 'X-UserToken': token }
    });
  } catch (error) {
    error.ambiguousWrite = write;
    if (!write && error && error.name === 'AbortError' && deadlineSignal && deadlineSignal.aborted && !(options.signal && options.signal.aborted)) throw new Error(`ITSM 응답 없음(${ITSM_GET_DEADLINE_MS / 1000}초)`);
    throw error;
  }
  const rejected = write ? [401, 403].includes(response.status) : isSessionBreakStatus(response);
  if (rejected && !retried) {
    manager.invalidate('itsm');
    if (await manager.ensureSession('itsm')) return itsmRequest(path, options, true);
  }
  if (!response.ok || response.type === 'opaqueredirect' || response.status === 0) {
    const error = new Error(`ITSM ${response.status}: ${(await response.text().catch(() => '')).slice(0, 200)}`);
    error.ambiguousWrite = write && (response.status === 0 || response.status >= 500 || response.type === 'opaqueredirect');
    throw error;
  }
  return response;
}

// #5: 두 가지 "재시도"를 분리한다.
//   _retried        = 실제 API 요청을 보낸 뒤 세션 끊김(401 등)으로 1회 재확보+재요청했는가.
//   _tokenAcquired  = 토큰이 없어 ensureSession 으로 확보한 뒤 재진입했는가(아직 요청은 0회).
//   종전엔 토큰 확보 재진입에도 _retried=true 를 써서, 정작 "요청 후 첫 401" 때 재확보·invalidate 를
//   건너뛰고 즉시 실패했다. 토큰 확보는 요청 재시도 예산을 소비하면 안 된다.
async function itsmFetch(path, _retried = false, _tokenAcquired = false) {
  console.log('[CSM] itsmFetch →', path.slice(0, 100), '_retried=', _retried, '_tokenAcquired=', _tokenAcquired);

  const ITSM_BASE = 'https://itsm.services.sap';

  // g_ck 획득 — 매니저에 위임.
  let gck = window.CSMSession.getToken('itsm');
  if (!gck) {
    if (!_tokenAcquired) {
      const ok = await window.CSMSession.ensureSession('itsm');
      // 토큰 확보 재진입: _retried 는 그대로 보존(요청 재시도 예산 미소비), _tokenAcquired 만 올려 무한루프 방지.
      if (ok) return itsmFetch(path, _retried, true);
    }
    throw new Error('ITSM 세션 없음');
  }

  // PATCH 요청 처리
  const patchIdx = path.indexOf('__PATCH__');
  if (patchIdx >= 0) {
    const apiPath = path.slice(0, patchIdx);
    const bodyStr = path.slice(patchIdx + 9);
    const response = await fetch(ITSM_BASE + apiPath, {
      method: 'PATCH',
      credentials: 'include',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-UserToken': gck
      },
      body: bodyStr
    });

    if (isSessionBreakStatus(response)) {
      if (!_retried) {
        // g_ck 캐시가 TTL 내지만 세션이 실제로 끊겼다 → 폐기해야 재확보가 캐시로 거짓 통과하지 않음.
        window.CSMSession.invalidate('itsm');
        const ok = await window.CSMSession.ensureSession('itsm');
        if (ok) return itsmFetch(path, true, true);  // #5: 요청 재시도 1회 소비 + 토큰 보유 표시
      }
      throw new Error('ITSM 인증 실패');
    }

    if (!response.ok) {
      throw new Error(`ITSM PATCH ${response.status}`);
    }

    const data = await response.json();
    return data;
  }

  // GET 요청 — 🔧 v2.6.32(Codex MEDIUM): 일반 조회 경로(itsmFetch)에도 30초 상한(본문 소비까지 같은 signal).
  const ITSM_GET_DEADLINE_MS = 30 * 1000;
  const gctrl = typeof AbortController !== 'undefined' && typeof setTimeout === 'function' ? new AbortController() : null;
  const gtimer = gctrl ? setTimeout(() => gctrl.abort(), ITSM_GET_DEADLINE_MS) : null;
  const timeoutErr = (e) => (e && e.name === 'AbortError' ? new Error(`ITSM 응답 없음(${ITSM_GET_DEADLINE_MS / 1000}초)`) : e);
  let response;
  try {
    response = await fetch(ITSM_BASE + path, {
      credentials: 'include',
      redirect: 'manual',
      signal: gctrl ? gctrl.signal : undefined,
      headers: {
        'Accept': 'application/json',
        'X-UserToken': gck
      }
    });
  } catch (e) {
    if (gtimer) clearTimeout(gtimer);
    throw timeoutErr(e);
  }

  console.log('[CSM] ITSM 응답:', response.status, response.type, (response.url || '').slice(0, 80));

  if (isSessionBreakStatus(response)) {
    if (!_retried) {
      // g_ck 캐시가 TTL 내지만 세션이 실제로 끊겼다 → 폐기해야 재확보가 캐시로 거짓 통과하지 않음.
      window.CSMSession.invalidate('itsm');
      const ok = await window.CSMSession.ensureSession('itsm');
      if (ok) return itsmFetch(path, true, true);  // #5: 요청 재시도 1회 소비 + 토큰 보유 표시
    }
    throw new Error('ITSM 인증 실패');
  }

  if (!response.ok) {
    if (gtimer) clearTimeout(gtimer);
    throw new Error(`ITSM ${response.status}`);
  }

  try {
    return await response.json();
  } catch (e) {
    throw timeoutErr(e);
  } finally {
    if (gtimer) clearTimeout(gtimer);
  }
}

// ── 내 계정 정보 ─────────────────────────────────────────────────────
async function loadMyUser() {
  if (myUserId) return;
  if (_myUserPromise) return _myUserPromise;  // in-flight 공유
  _myUserPromise = (async () => {
    try {
      // 현재 세션 사용자를 표준 API로 조회 (동적 gs.getUserName() 쿼리는 REST에서 차단됨)
      const me = await itsmFetch('/api/now/ui/user/current_user');
      const uid = me?.result?.user_sys_id || me?.result?.sys_id;
      if (uid) {
        const data = await itsmFetch(`/api/now/table/sys_user/${uid}?sysparm_fields=sys_id,name,email&sysparm_display_value=true`);
        const u = data?.result;
        if (u) {
          myUserId = getStr(u.sys_id);
          myUserName = getStr(u.name);
          myEmail = getStr(u.email);
        }
      }
    } catch (e) {
      console.warn('내 사용자 정보 로드 실패:', e.message);
    }
  })().finally(() => { _myUserPromise = null; });  // 실패 시 재시도 가능하도록 해제
  return _myUserPromise;
}

// ── 고객사 데이터 ────────────────────────────────────────────────────
async function loadKoreaAccounts() {
  if (koreaAccounts) return koreaAccounts;
  const url = browserAPI.runtime.getURL('korea-accounts.json');
  const r = await fetch(url);
  const data = await r.json();
  koreaAccounts = data.accounts || [];
  return koreaAccounts;
}

function buildCrmMap(accounts) {
  const map = {};
  accounts.forEach(a => {
    const raw = String(a.crmId);
    const stripped = raw.replace(/^0+/, '') || '0';
    map[raw] = a.name;
    map[stripped] = a.name;
  });
  return map;
}

// ── ITSM 쿼리 빌드 ───────────────────────────────────────────────────
function buildQuery(crmId, days, stateCodes) {
  const ALL_STATES = ['1','2','9','6','3'];
  const since = new Date();
  since.setDate(since.getDate() - Number(days));
  const sinceStr = since.toISOString().slice(0, 10);
  console.log('[CSM] buildQuery days=', days, 'sinceStr=', sinceStr);
  let q = `account.u_sap_crm_bp_number=${crmId}^sys_updated_on>=${sinceStr}`;
  const excluded = ALL_STATES.filter(s => !stateCodes.includes(s));
  excluded.forEach(s => { q += `^state!=${s}`; });
  q += '^ORDERBYDESCsys_updated_on';
  const params = new URLSearchParams({
    sysparm_fields: 'number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,sys_id,u_app_component,correlation_display,watch_list,active_escalation',
    sysparm_limit: '500',
    sysparm_display_value: 'true'
  });
  return `/api/now/table/sn_customerservice_case?sysparm_query=${encodeURIComponent(q)}&${params}`;
}

// ── MCC 에스컬레이션 상태 = 케이스의 active_escalation 필드 (별도 조회 없음) ──
// 기존 sc_req_item 조회(checkMccEscalation)는 403(권한없음)으로 항상 false 였고,
// 30회 병렬 조회로 목록 렌더를 블록하기만 했음 → 제거. normalizeCase 의 mcc_escalated 사용.

// ── Watch list 항목 판정 (2026-12-17) ────────────────────────────────
// watch_list 는 glide_list: raw value 는 sys_user sys_id 또는 이메일 텍스트, display 는 "이름 (I번호)" 또는 이메일.
//   과거엔 display(=true) 만 받아 이메일 local-part 포함 여부로 "나"를 판정 → sys_id 참조로 등록된 케이스는
//   👁 꺼짐, 토글하면 로컬값이 이메일로 바뀌어 잠깐 맞다가 재조회 시 다시 틀어짐. 게다가 PATCH 에 display(이름)를
//   그대로 보내 다른 사람 참조를 텍스트로 망가뜨릴 수 있었다. → 나 판정은 이메일·sys_id·표시이름 정확일치,
//   변경은 항상 직전에 raw 를 재조회해 raw 로만 PATCH.
function splitWatch(s) {
  return String(s || '').split(',').map(x => x.trim()).filter(Boolean);
}

function isMeWatchEntry(entry, me) {
  const e = String(entry || '').trim().toLowerCase();
  if (!e || !me) return false;
  const eq = (v) => !!v && e === String(v).trim().toLowerCase();
  return eq(me.email) || eq(me.sysId) || eq(me.name);
}

function watchListHasMe(list, me) {
  return splitWatch(list).some(e => isMeWatchEntry(e, me));
}

// raw(sys_id/이메일) 와 display(이름/이메일) 를 순서대로 짝짓는다. 개수가 다르면 label=raw 로 안전 폴백.
function pairWatchEntries(rawStr, displayStr) {
  const raw = splitWatch(rawStr);
  const disp = splitWatch(displayStr);
  return raw.map((r, i) => ({ raw: r, label: raw.length === disp.length ? disp[i] : r }));
}

function myWatchIdentity() {
  return { email: myEmail || '', sysId: myUserId || '', name: myUserName || '' };
}

async function fetchWatchList(sysId) {
  const d = await itsmFetch(`/api/now/table/sn_customerservice_case/${sysId}?sysparm_fields=watch_list&sysparm_display_value=all`);
  const w = d?.result?.watch_list;
  const raw = (w && typeof w === 'object') ? String(w.value || '') : String(w || '');
  return { raw, display: getStr(w) };
}

// 케이스 객체(selectedCase·currentCases)와 목록 👁 버튼을 최신 watch_list 로 맞춘다.
function syncWatchUi(sysId, w, extraBtn) {
  const me = myWatchIdentity();
  const on = watchListHasMe(w.raw, me) || watchListHasMe(w.display, me);
  [selectedCase, ...(currentCases || [])].forEach(c => {
    if (c && c.sys_id === sysId) { c.watch_list = w.display; c.watch_list_raw = w.raw; }
  });
  const btns = [...document.querySelectorAll(`.watch-btn[data-sysid="${sysId}"]`)];
  if (extraBtn && !btns.includes(extraBtn)) btns.push(extraBtn);
  btns.forEach(btn => {
    btn.classList.toggle('watching', on);
    btn.setAttribute('data-watchlist', w.display);
    btn.title = on ? `${t('watchViewing')} (${w.display})` : t('watchAdding');
  });
  return on;
}

// 서버 raw 재조회 → mutate(entries) 가 새 raw 배열 반환(null 이면 변경 없음) → raw 로 PATCH → 재조회·UI 동기화.
async function updateWatchList(sysId, mutate, extraBtn) {
  const cur = await fetchWatchList(sysId);
  const entries = pairWatchEntries(cur.raw, cur.display);
  const next = mutate(entries);
  if (!next || next.join(',') === entries.map(e => e.raw).join(',')) { syncWatchUi(sysId, cur, extraBtn); return cur; }
  const joined = next.join(',');
  await itsmFetch(`/api/now/table/sn_customerservice_case/${sysId}__PATCH__${JSON.stringify({ watch_list: joined })}`);
  let fresh;
  try { fresh = await fetchWatchList(sysId); } catch (_) { fresh = { raw: joined, display: next.join(', ') }; }
  syncWatchUi(sysId, fresh, extraBtn);
  return fresh;
}

// ── 렌더: 고객사 리스트 ──────────────────────────────────────────────
async function renderFavouriteList() {
  const startKey = selectedOwnerKey;

  await loadFavourites();
  // 🔧 2026-12-17: 여기서 `await loadMyUser()` 를 하면 itsmFetch→ensureSession('itsm')(세션 없으면 90초+)
  //   동안 로컬 저장소 목록조차 안 그려져 "Favourite 탭 클릭이 안 됨"이 된다. watch 표시(myEmail)는
  //   저장 스냅샷엔 watch_list 가 없어 첫 렌더와 무관하고, 아래 백그라운드 상태 갱신(watch_list 조회)
  //   시점에만 필요 → 그쪽에서 병렬 확보 후 재렌더한다(#2(P2) 회귀 방지 유지).

  // ⚠️ 탭 변경 감지 → 렌더링 중단
  if (selectedOwnerKey !== startKey) {
    console.log(`[renderFavouriteList] 탭 변경 감지, 렌더링 중단`);
    return;
  }

  const list = document.getElementById('accountList');
  const accounts = _favourites.filter(f => f.type !== 'case');
  const cases = _favourites.filter(f => f.type === 'case');

  // Notifications 제거(모바일) — 숨길 탭 없음

  if (!accounts.length && !cases.length) {
    list.innerHTML = `<div class="empty-state">${t('favEmpty')}<br><span style="font-size:11px;color:#888">${t('favEmptyHint')}</span></div>`;
  } else {
    let html = '';
    if (accounts.length) {
      html += `<div class="fav-section-label">${t('favSectionAccount')}</div>`;
      html += accounts.map(a => {
        const displayName = a.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
        return `
        <div class="account-item" data-crmid="${escHtml(a.crmId)}" data-name="${escHtml(a.name)}">
          <button class="fav-star-btn" data-crmid="${escHtml(a.crmId)}" title="${t('favRemove')}">⭐</button>
          <div class="account-info">
            <div class="account-name">${escHtml(displayName)}</div>
          </div>
        </div>`;
      }).join('');
    }
    if (cases.length) {
      html += `<div class="fav-section-label">${t('favSectionCase')}</div>`;
      // 저장된 정보로 즉시 렌더
      html += cases.map(c => {
        const caseObj = {
          sys_id: c.sysId, number: c.number, short_description: c.title || '',
          account: c.account || '', state: c.state || '', state_code: c.state_code || '',
          priority: c.priority || '', priority_code: c.priority_code || '',
          mcc_escalated: false, correlation_display: c.correlation_display || '', watch_list: '', assigned_to: '',
          u_app_component: c.u_app_component || '', created_ago: ''
        };
        return buildCaseItemHtml(caseObj, 'fav-case-item');
      }).join('');
    }
    list.innerHTML = html;

    // account 이벤트 바인딩 (즉시)
    list.querySelectorAll('.account-item:not(.fav-case-item)').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('fav-star-btn')) return;
        if (el.classList.contains('fav-pending-remove')) return;
        doSearch([el.dataset.crmid], el.dataset.name);
      });
    });
    list.querySelectorAll('.fav-star-btn:not(.fav-case-star)').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const crmId = btn.dataset.crmid;
        const item = btn.closest('.account-item');
        if (item.classList.contains('fav-pending-remove')) {
          item.classList.remove('fav-pending-remove');
          btn.textContent = '⭐';
          btn.title = t('favRemove');
          addFavourite(crmId, item.querySelector('.account-name').textContent);
        } else {
          item.classList.add('fav-pending-remove');
          btn.textContent = '☆';
          btn.title = t('favUndo');
          removeFavourite(crmId);
        }
      });
    });

    // case 이벤트 바인딩 (즉시, 저장된 데이터로 이미 렌더된 상태)
    if (cases.length) {
      bindFavCaseEvents(list);

      // 백그라운드로 상태값 갱신 (20건씩 청크 병렬 처리)
      (async () => {
        // watch 상태 계산용 myEmail — 상태 조회와 병렬로 확보(렌더는 막지 않음).
        const userReady = myEmail ? Promise.resolve() : loadMyUser().catch(() => {});
        const CHUNK = 20;
        const chunks = [];
        for (let i = 0; i < cases.length; i += CHUNK) chunks.push(cases.slice(i, i + CHUNK));
        const allFetched = (await Promise.all(
          chunks.map(chunk => {
            const ids = chunk.map(c => c.sysId).join(',');
            return itsmFetch(
              `/api/now/table/sn_customerservice_case?sysparm_query=sys_idIN${encodeURIComponent(ids)}&sysparm_fields=sys_id,state,action_status,priority,u_app_component,correlation_display,watch_list,active_escalation&sysparm_display_value=true&sysparm_limit=${chunk.length}`
            ).then(d => Array.isArray(d?.result) ? d.result : []).catch(() => []);
          })
        )).flat();
        await userReady;

        allFetched.forEach(raw => {
          const el = list.querySelector(`.fav-case-item[data-sysid="${raw.sys_id}"]`);
          if (!el) return;
          // 저장된 케이스 스냅샷 + 최신 상태값으로 병합해서 재렌더
          const saved = cases.find(c => c.sysId === raw.sys_id) || {};
          const caseObj = normalizeCase({
            sys_id: raw.sys_id,
            number: saved.number || '',
            short_description: saved.title || '',
            account: saved.account || '',
            state: raw.state,
            action_status: raw.action_status,
            priority: raw.priority,
            u_app_component: raw.u_app_component,
            watch_list: raw.watch_list,
            active_escalation: raw.active_escalation,
            assigned_to: '', sys_created_on: '', correlation_display: getStr(raw.correlation_display) || saved.correlation_display || ''
          });
          // outerHTML 교체 후 이벤트 재바인딩
          el.outerHTML = buildCaseItemHtml(caseObj, 'fav-case-item');
          // 저장소에도 최신 상태 반영
          const favIdx = _favourites.findIndex(f => f.type === 'case' && f.sysId === raw.sys_id);
          if (favIdx >= 0) {
            _favourites[favIdx].state = getStr(raw.state);
            _favourites[favIdx].state_code = getStr(raw.state?.value ?? '');
            _favourites[favIdx].priority = getStr(raw.priority);
            _favourites[favIdx].priority_code = getStr(raw.priority?.value ?? '');
            _favourites[favIdx].u_app_component = getStr(raw.u_app_component);
            if (raw.correlation_display) _favourites[favIdx].correlation_display = getStr(raw.correlation_display);
          }
        });
        saveFavourites();
        // 상태 업데이트 후 이벤트 재바인딩 — list가 여전히 현재 DOM인지 확인
        if (document.getElementById('accountList') === list) {
          bindFavCaseEvents(list);
        }
      })();
    }
  }
  showView('account');
}

function bindFavCaseEvents(list) {
  list.querySelectorAll('.fav-case-item').forEach(el => {
    if (el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('click', async (e) => {
      if (e.target.classList.contains('case-fav-btn')) return;
      if (el.classList.contains('fav-pending-remove')) return;
      const sysId = el.dataset.sysid;
      el.style.cursor = 'wait';
      try {
        const data = await itsmFetch(
          `/api/now/table/sn_customerservice_case/${sysId}?sysparm_fields=sys_id,number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,u_app_component,correlation_display,watch_list,active_escalation,comments_and_work_notes&sysparm_display_value=all`
        );
        const c = normalizeCase(data.result);
        c._journal = getStr(data.result?.comments_and_work_notes);
        openDetail(c);
      } catch (err) {
        showToast(t('caseFetchFailed') + ': ' + err.message, 'error');
      } finally {
        el.style.cursor = '';
      }
    });
    el.querySelectorAll('.case-fav-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sysId = btn.dataset.sysid;
        const item = btn.closest('.case-item');
        if (item.classList.contains('fav-pending-remove')) {
          item.classList.remove('fav-pending-remove');
          btn.textContent = '⭐'; btn.classList.add('active');
          const favCase = _favourites.find(f => f.type === 'case' && f.sysId === sysId);
          if (favCase && !isFavouriteCase(sysId)) { _favourites.push(favCase); saveFavourites(); }
        } else {
          item.classList.add('fav-pending-remove');
          btn.textContent = '☆'; btn.classList.remove('active');
          removeFavouriteCase(sysId);
        }
      });
    });
  });
}

async function renderAccountList(crmIds) {
  // 시작 시점의 selectedOwnerKey 캡처 — 완료 시 비교용
  const startKey = selectedOwnerKey;

  // Notifications 제거(모바일) — 숨길 탭 없음

  const accounts = await loadKoreaAccounts();
  const map = buildCrmMap(accounts);
  // crmId → json 원본 crmId(앞에 0 포함) 역매핑
  const canonicalMap = {};
  accounts.forEach(a => {
    const stripped = String(a.crmId).replace(/^0+/, '') || '0';
    canonicalMap[stripped] = a.crmId;
    canonicalMap[a.crmId] = a.crmId;
  });
  const seen = new Set();
  const items = crmIds.map(id => {
    const canonical = canonicalMap[id] || canonicalMap[String(id).replace(/^0+/, '')] || id;
    const name = map[String(id).replace(/^0+/, '')] || map[id] || null;
    return { crmId: canonical, name };
  }).filter(a => {
    if (seen.has(a.crmId)) return false;
    seen.add(a.crmId);
    return true;
  });

  // 담당자 탭의 고객사명은 거의 전부 korea-accounts.json(로컬)에 있다. 그러니
  // 로컬에서 이름이 나온 항목은 ITSM(세션 필요) 조회를 기다리지 말고 "먼저 그린다".
  // 사용자가 "담당자/고객사는 JSON에서 바로 가져오는데도 기다린다"고 지적한 그 구간을 없앤다.
  const missing = items.filter(a => !a.name);
  // 로컬 이름이 하나라도 있으면 먼저 그려 account 뷰로 전환(즉시 보임). 남은 이름은 아래서 보강.
  if (items.some(a => a.name)) paintAccountList(items, startKey);

  // korea-accounts에 없는 항목만 ITSM customer_account에서 name 조회(세션 필요)
  if (missing.length) {
    await Promise.all(missing.map(async a => {
      try {
        const path = `/api/now/table/customer_account?sysparm_query=u_sap_crm_bp_number=${encodeURIComponent(a.crmId)}&sysparm_fields=name&sysparm_limit=1&sysparm_exclude_reference_link=true`;
        const resp = await new Promise((resolve, reject) => {
          itsmFetch(path).then(resolve).catch(reject);
        });
        a.name = resp?.result?.[0]?.name || null;
      } catch { /* 무시 */ }
    }));
  }

  // ⚠️ 렌더링 직전 체크: 탭이 바뀌었으면 중단 (다른 탭의 내용이 덮어쓰는 것 방지)
  if (selectedOwnerKey !== startKey) {
    console.log(`[renderAccountList] 탭 변경 감지 (${startKey} → ${selectedOwnerKey}), 렌더링 중단`);
    return;
  }

  setProgress('');
  // 로컬만으로 이미 전부 그린 경우(missing 0)엔 위에서 끝났다. ITSM 보강이 있었거나
  // 로컬 이름이 하나도 없어 아직 안 그린 경우에만 최종 렌더.
  if (missing.length || !items.some(a => a.name)) paintAccountList(items, startKey);
}

// 계정 리스트 DOM 페인트 — 로컬 즉시 렌더/ITSM 보강 재렌더에서 공유.
// startKey가 넘어오면 그려지기 직전 탭이 바뀌었는지 재확인(stale 덮어쓰기 방지).
function paintAccountList(items, startKey) {
  if (startKey != null && selectedOwnerKey !== startKey) return;
  const sorted = items.filter(a => a.name).sort((a, b) => a.name.localeCompare(b.name));
  const list = document.getElementById('accountList');
  if (!list) return;
  if (!sorted.length) {
    list.innerHTML = `<div class="empty-state">${t('noAccounts')}</div>`;
  } else {
    list.innerHTML = sorted.map(a => {
      const displayName = a.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const fav = isFavourite(a.crmId);
      const crmStr = String(a.crmId).replace(/^0+/, '');
      return `
      <div class="account-item" data-crmid="${a.crmId}" data-name="${escHtml(a.name)}">
        <button class="fav-star-btn${fav ? ' active' : ''}" data-crmid="${a.crmId}" title="${fav ? t('favRemove') : t('favAdd')}">${fav ? '⭐' : '☆'}</button>
        <div class="account-info">
          <div class="account-name">${escHtml(displayName)}</div>
          <div class="account-id" style="font-size:11px;color:var(--text-muted)">CRM ${crmStr}</div>
        </div>
        <span class="account-arrow">›</span>
      </div>`;
    }).join('');
    list.querySelectorAll('.account-item').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('fav-star-btn')) return;
        const crmId = el.dataset.crmid;
        const name = el.dataset.name;
        doSearch([crmId], name);
      });
    });
    list.querySelectorAll('.fav-star-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const crmId = btn.dataset.crmid;
        const item = btn.closest('.account-item');
        const name = item.dataset.name;
        if (isFavourite(crmId)) {
          removeFavourite(crmId);
          btn.textContent = '☆';
          btn.classList.remove('active');
          btn.title = t('favAdd');
        } else {
          addFavourite(crmId, name);
          btn.textContent = '⭐';
          btn.classList.add('active');
          btn.title = t('favRemove');
        }
      });
    });
  }
  showView('account');
}

function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── 렌더: 케이스 리스트 ─────────────────────────────────────────────
function buildCaseItemHtml(c, extraClass = '') {
  const watching = !!myEmail && watchListHasMe(c.watch_list, myWatchIdentity());
  const watchTitle = watching ? `${t('watchViewing')} (${c.watch_list})` : t('watchAdding');
  const isFavCase = isFavouriteCase(c.sys_id);
  const stateChanged = isCaseStateChanged(c.sys_id, c.state_code);
  const stateBadgeHtml = stateChanged
    ? `<span class="badge badge-state-changed">${escHtml(c.state)}</span>`
    : stateBadge(c.state_code, c.state);
  return `
  <div class="case-item${extraClass ? ' ' + extraClass : ''}${stateChanged ? ' state-changed' : ''}" data-sysid="${c.sys_id}">
    <button class="case-fav-btn${isFavCase ? ' active' : ''}" title="Favourite" data-sysid="${c.sys_id}">${isFavCase ? '⭐' : '☆'}</button>
    <div class="case-main">
      <div class="case-header">
        <span class="case-number">${escHtml(c.number)}${c.correlation_display ? ` <span class="corr-num">${escHtml(c.correlation_display)}</span>` : ''}</span>
        <div class="case-badges">
          ${priorityBadge(c.priority_code, c.priority)}
          ${stateBadgeHtml}
          ${c.mcc_escalated ? '<span class="mcc-badge">⚡ MCC</span>' : ''}
          <span class="watch-btn ${watching ? 'watching' : ''}" title="${escHtml(watchTitle)}" data-sysid="${c.sys_id}">👁</span>
        </div>
      </div>
      <div class="case-account">${escHtml(c.account)}</div>
      <div class="case-desc">${escHtml(c.short_description)}</div>
      <div class="case-meta">
        <span class="case-component">${escHtml(c.u_app_component)}</span>
        <span>${escHtml(c.created_ago || '')}</span>
        ${c.assigned_to ? `<span>👤 ${escHtml(c.assigned_to)}</span>` : ''}
      </div>
    </div>
  </div>`;
}

async function renderCaseList(cases, gen) {
  // 세대 가드(P1): 호출 시점 _searchGen 을 gen 으로 받아, await 재개 지점마다 최신인지 검증한다.
  //   gen 미지정(기존 명시 호출)은 현재 세대로 간주(가드 off). 레이스 경로는 반드시 gen 을 넘긴다.
  const _gen = (gen === undefined) ? _searchGen : gen;
  // 🔧 2026-12-08(Codex): 세대만으론 부족 — 탭 클릭은 _searchGen 을 올리지 않는다. 고객사 ONE360 탭을 보는 중이면
  //   Cases 렌더(showView('cases'))가 그 탭을 빼앗으므로 커밋 전마다 현재 탭도 확인한다.
  const staleGen = () => _gen !== _searchGen || (!!_selectedAccount && _accountDetailTab !== 'cases');
  const list = document.getElementById('caseList');
  if (!cases.length) {
    if (staleGen()) return;
    showView('empty');
    return;
  }

  // #2(P2): watch 상태 계산에 myEmail 필요 → 렌더 직전 lazy 확보(init 선제 loadMyUser 제거 보완).
  if (!myEmail) await loadMyUser().catch(() => {});
  // 🚨 P1-1: loadMyUser await 동안 사용자가 다른 탭/검색으로 이동했으면 여기서 중단.
  //   (종전엔 가드 없이 list.innerHTML + showView('cases')가 실행돼 "떠난 탭이 Cases로 되돌아오는" 버그.)
  if (staleGen()) return;

  list.innerHTML = cases.map(c => buildCaseItemHtml(c)).join('');

  // 이벤트 위임: list 컨테이너에 한 번만 등록 (outerHTML 교체 후에도 살아있음)
  if (!list._delegated) {
    list._delegated = true;
    list.addEventListener('click', async (e) => {
      const favBtn = e.target.closest('.case-fav-btn');
      const item = e.target.closest('.case-item');
      if (!item) return;
      const sysId = item.dataset.sysid;
      const c = currentCases.find(x => x.sys_id === sysId);

      if (favBtn) {
        e.stopPropagation();
        if (!c) return;
        if (isFavouriteCase(sysId)) {
          await removeFavouriteCase(sysId);
          favBtn.textContent = '☆';
          favBtn.classList.remove('active');
        } else {
          await addFavouriteCase(c);
          favBtn.textContent = '⭐';
          favBtn.classList.add('active');
        }
        return;
      }
      if (c) openDetail(c);
    });
  }

  // 🚨 P1-1: 최종 화면 전환 직전에도 세대 검증. 늦은 Cases 렌더가 현재 탭을 Cases로 덮지 않게.
  if (staleGen()) return;
  showView('cases');
}

// ── 뷰 전환 ──────────────────────────────────────────────────────────
let _currentView = 'account'; // 'account' | 'cases' | 'loading' | 'empty' | 'error'
// 활성 탭(_accountDetailTab) 기준으로 ONE360 탭 패널과 caseList를 상호배타 토글.
// 고객 미선택 시엔 전부 숨긴다. showView와 탭 클릭 핸들러가 공유한다.
function applyDetailTabVisibility() {
  const hasAccount = !!_selectedAccount;
  const tab = _accountDetailTab;
  const set = (id, show) => { const el = document.getElementById(id); if (el) el.classList.toggle('hidden', !show); };
  set('contractTab', hasAccount && tab === 'contract');
  set('oppTab', hasAccount && tab === 'opp');
  set('cacvTab', hasAccount && tab === 'cacv');
  set('consumptionTab', hasAccount && tab === 'consumption');
  set('downtimeTab', hasAccount && tab === 'downtime');
  set('ai360Tab', hasAccount && tab === 'ai360');
  // caseList는 Cases 탭일 때만 표시한다. 고객 선택(hasAccount) 또는 번호 직접검색(_currentView==='cases')
  // 어느 경우든 tab==='cases'를 반드시 요구 — 그래야 ONE360 탭(opp/ai360/downtime/contract 등)으로
  // 넘어갈 때 하단에 caseList가 남아 붙어 보이지 않는다.
  // account/loading/empty/error 뷰에선 showView가 caseList를 직접 숨기므로 여기선 cases 탭 조건만 본다.
  const inListMode = _currentView === 'account' || _currentView === 'loading' || _currentView === 'empty' || _currentView === 'error';
  set('caseList', tab === 'cases' && (hasAccount || _currentView === 'cases') && !inListMode);
  // 🔧 2026-12-08(크롬 v1.45.0 이식): 목록 스켈레톤(72px×8)은 ONE360 탭이 보이는 동안 항상 숨긴다.
  //   로딩 중 탭 클릭 등 showView 를 안 거치는 경로에서 스켈레톤이 탭 데이터 아래 남아 하단 빈 스크롤.
  set('skeletonList', isSkeletonListVisible(_currentView, hasAccount, tab));

  // ONE360 탭에선 "케이스가 없습니다" emptyState를 강제로 숨긴다.
  if (hasAccount && tab !== 'cases') set('emptyState', false);

  // 탭 버튼 active 상태 동기화
  document.querySelectorAll('.account-detail-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === tab);
  });
}

function showView(mode) {
  _currentView = mode;
  document.getElementById('accountList').classList.toggle('hidden', mode !== 'account');
  document.getElementById('skeletonList').classList.toggle('hidden', mode !== 'loading');
  document.getElementById('emptyState').classList.toggle('hidden', mode !== 'empty');
  document.getElementById('errorState').classList.toggle('hidden', mode !== 'error');

  // 고객사 상세 (Contract/cACV/Consumption/Cases 탭)
  const detailContainer = document.getElementById('accountDetailContainer');
  if (detailContainer) {
    detailContainer.classList.toggle('hidden', !_selectedAccount);
  }

  // caseList는 accountDetailContainer 바깥 형제이므로, 활성 탭 기준으로
  // ONE360 탭과 상호배타 토글(모든 탭 하단에 case 섞임 방지).
  if (mode === 'cases') _accountDetailTab = 'cases';
  applyDetailTabVisibility();

  // 헤더 ← 버튼: 고객사 목록이 아닐 때 표시, 로고는 반대로
  const isAccount = mode === 'account';
  document.getElementById('btnBackMain').classList.toggle('hidden', isAccount);
  document.getElementById('hdrLogo').classList.toggle('hidden', !isAccount);
  if (isAccount) {
    document.getElementById('hdrTitle').textContent = 'CSM Cases';
    document.getElementById('btnAddFavourite').classList.add('hidden');
  }
}

// 상세 탭 제목용 고객사 표시명. 이름 조회 전(새 고객사 선택 직후)엔 'null — Contract' 대신 CRM 번호로.
//   🔧 2026-12-08(Codex 재검증 LOW): doSearch 가 새 고객사를 첫 await 전에 세우면서 이름이 아직 없을 수 있다.
function selectedAccountLabel() {
  if (!_selectedAccount) return '';
  return _selectedAccount.name || `CRM ${String(_selectedAccount.crmId).replace(/^0+/, '')}`;
}

// ── 통합검색·고객사 전환 헬퍼 (크롬 v1.45.0 이식 — unified-search-flow.test.js 가 소스에서 추출해 검증) ──
// 🔧 2026-12-08 사용자 보고: 숫자 검색 수십 초 무반응 + 1172796 결과 없음 / 고객사 전환 시 이전 화면 잔존 /
//   탭 하단 빈 스크롤. 실측: 숫자면 로컬 JSON 만 봐서 ITSM 고객(1.6초)을 놓침, numberLIKE 61.6초 타임아웃.
//   iOS 차이: 진행 타이머는 넣지 않음(CSMSession 단계 문구를 매초 덮어씀). 검색어 교체는 기존 _searchGen 이 처리.

// 숫자 입력 → ITSM 고객사 CRM/ERP 정확 매칭 경로(0-패딩 10자리). 정렬 포함 — ITSM ACL 무정렬+작은 limit 0건 함정 회피.
function crmAccountLookupPath(q) {
  if (!/^\d{1,10}$/.test(q)) return null;
  const stripped = q.replace(/^0+/, '');
  if (!stripped) return null;
  const padded = stripped.padStart(10, '0');
  return `/api/now/table/customer_account?sysparm_query=u_sap_crm_bp_number=${padded}^ORnumber=${padded}^ORDERBYDESCu_sap_crm_bp_number&sysparm_fields=name,number,u_sap_crm_bp_number&sysparm_limit=20&sysparm_exclude_reference_link=true`;
}

// 숫자 입력 → 케이스 쿼리(전부 정확 매칭). 실측 형식: number = CS+연도4+10자리(0패딩, CS20260014067602),
//   correlation_display = 번호/연도(7자리 1671561/2026, 8자리 14067602/2026 공존).
//   앞자리 0·연도 생략 입력 허용(올해·작년 자동). 과거 numberLIKE(61.7초)·account.nameLIKE 제거.
//   번호 "중간 일부"만 넣는 검색은 지원 안 함(의도). 고객사가 매칭되면 그 고객 케이스도 CRM IN 절로.
const CASE_FIRST_YEAR = 2020; // CS번호 연도 하한. 과거 numberLIKE 는 연도 무관 매칭 → 정확매칭 후보를 2020~올해로(7개 IN 1.3초 실측)
function numericCaseQueries(q, accountHits, year = new Date().getFullYear()) {
  const qs = [];
  const years = [];
  for (let y = year; y >= CASE_FIRST_YEAR; y--) years.push(y);
  if (/^20\d{12}$/.test(q)) {
    qs.push(`numberINCS${q}`);                       // CS 만 뺀 전체 번호(20260014067602)
  } else {
    const n = q.replace(/^0+/, '');
    // correlation_display 번호는 6자리 이상(0 없이 저장). 입력의 앞자리 0 은 떼고 비교.
    if (/^\d{6,10}$/.test(n)) {
      qs.push(`correlation_displayIN${years.map(y => encodeURIComponent(`${n}/${y}`)).join(',')}`);
    }
    // CS번호 뒤 10자리: 0 을 붙여 넣은 짧은 번호(0000012345 → CS…0000012345)도 정확매칭(Codex MEDIUM).
    //   입력이 6자리 이상일 때만(너무 짧은 숫자는 의미 없는 후보 남발).
    if (q.length >= 6 && n && n.length <= 10) {
      qs.push(`numberIN${years.map(y => `CS${y}${n.padStart(10, '0')}`).join(',')}`);
    }
  }
  const crmIds = (accountHits || []).slice(0, 20).map(a => String(a.crmId)).filter(Boolean);
  if (crmIds.length) qs.push(`account.u_sap_crm_bp_numberIN${crmIds.map(id => encodeURIComponent(id)).join(',')}^ORDERBYDESCsys_updated_on`);
  return qs;
}

// ITSM customer_account 행 → 검색 결과 고객사 카드 모델.
function itsmAccountHits(data) {
  return (data?.result || [])
    .map(a => ({ crmId: a.u_sap_crm_bp_number || a.number || '', name: (a.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() }))
    .filter(a => a.crmId && a.name);
}

// 기존 목록 스켈레톤(.skeleton-item)을 그대로 재사용한 행 n개.
function skeletonRowsHtml(n) {
  return Array.from({ length: n }, (_, i) => `<div class="skeleton-item" style="--i:${i}"></div>`).join('');
}
// 라이브 조회 로딩 표시: 섹션 body 를 '구조 스켈레톤(shimmer 3행) + 정적 로딩 캡션'으로 채운다.
//   과거엔 body.textContent='…로딩 중'(빈 텍스트 한 줄)이라 3~5초(통합검색은 수십초) 동안 허전했다.
//   쿼리 시간은 못 줄이니 그 사이 '뭔가 로딩 중'이란 구조라도 보여 체감을 개선한다.
//   ⚠️ iOS 는 경과초 ticker 가 없다(ext 와 차이) → 캡션은 정적 'label...'. 최종 렌더가 body 를 교체하며 자연 종료.
function showSectionLoading(body, label) {
  if (!body) return;
  body.innerHTML =
    `<div class="section-skeleton">${skeletonRowsHtml(3)}</div>` +
    `<div class="section-loading-caption">${label}...</div>`;
}

// 고객사 전환 시 탭 패널 placeholder. 로더들이 panel.querySelector('.overview-section-body') 에 진행 문구를
//   쓰므로 그 구조는 유지하고 안에만 스켈레톤을 넣는다(구조를 지우면 body=null 로 로더 오류).
function detailPanelPlaceholderHtml() {
  return `<div class="overview-section"><div class="overview-section-body">${skeletonRowsHtml(3)}</div></div>`;
}

// 목록 스켈레톤 표시 규칙: 로딩 중이고, ONE360 탭(자체 placeholder 보유)이 보이지 않을 때만.
function isSkeletonListVisible(view, hasAccount, tab) {
  return view === 'loading' && !(hasAccount && tab !== 'cases');
}

const DETAIL_PANEL_IDS = ['contractTab', 'oppTab', 'cacvTab', 'consumptionTab', 'ai360Tab', 'downtimeTab'];
// 고객사 전환 즉시 이전 고객사 탭 내용을 지운다(새 데이터 도착 전 이전 화면이 보이는 혼선 제거).
function clearDetailPanels() {
  for (const id of DETAIL_PANEL_IDS) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = detailPanelPlaceholderHtml();
  }
}
// 메인 패널 스크롤 맨 위로(고객사·탭 전환 시 이전 스크롤 위치가 남아 빈 영역부터 보이는 것 방지).
function resetMainScroll() {
  const mp = document.getElementById('mainPanel');
  if (mp) mp.scrollTop = 0;
}

// ── 조회 ─────────────────────────────────────────────────────────────
// 통합 검색: 고객사 카드 + 케이스 카드 혼합 표시
// - 숫자: korea-accounts CRM ID 매칭 → 고객사 카드, 동시에 케이스 번호 조회 → 케이스 카드
// - 텍스트: ITSM customer_account name 검색 → 고객사 카드, short_description 검색 → 케이스 카드
async function searchUnified(q) {
  console.log('[CSM] searchUnified 호출 q=', q);
  // 🚨 P1-2: 통합 검색도 doSearch 와 같은 _searchGen 체계를 공유한다. 입구에서 세대 증가 →
  //   이후 어떤 검색(unified/doSearch)이 시작돼도 이 검색의 늦은 renderUnified 가 화면을 못 덮는다.
  const _myGen = ++_searchGen;
  const isCurrent = () => _myGen === _searchGen;
  // 🔧 2026-12-08: 고객사 상세를 먼저 닫는다. 안 닫으면 showView('loading')·showView('account') 가 상세
  //   컨테이너를 못 숨겨(=!_selectedAccount 기준) 로딩·결과가 이전 고객 상세 뒤에 묻힌다.
  _selectedAccount = null;
  _accountDetailTab = 'cases';
  _lastTargets = null; // 🔧 Codex MEDIUM: 이전 고객사 대상이 남으면 이 검색 실패 후 '다시 시도'가 이전 고객사를 연다
  resetDetailContext();
  showView('loading');
  resetMainScroll();
  setProgress(t('sessionChecking')); // 세션 확보 await 동안 빈 스켈레톤 대신 안내(이후 CSMSession 콜백이 단계별로 덮어씀)
  const stripped = q.replace(/^0+/, '');
  const isNumeric = /^\d+$/.test(q);

  const localAccounts = await loadKoreaAccounts();
  let accountHits;
  let accountLookupErr = null; // 🔧 2026-12-16(Codex P2): ITSM 고객사 조회 실패 — 0건이면 '결과 없음' 대신 오류뷰
  if (isNumeric) {
    accountHits = localAccounts.filter(a => String(a.crmId).replace(/^0+/, '') === stripped);
    // 🔧 2026-12-08: 로컬 사전에 없으면 ITSM 고객사 CRM/ERP 정확 매칭(1.6초 실측). 과거엔 로컬만 봐서
    //   ITSM 에 있는 고객(1172796 Jubilant Pharmova 등)도 "결과 없음".
    if (!accountHits.length) {
      const lookupPath = crmAccountLookupPath(q);
      if (lookupPath) {
        try { accountHits = itsmAccountHits(await itsmFetch(lookupPath)); }
        catch (e) { console.warn('[CSM] searchUnified 숫자 고객사 ITSM 조회 실패', e.message); }
      }
    }
  } else {
    // 🚨 2026-11-13(크롬 v1.38.52 이식): 고객사 매칭을 자동완성(handleAccountInput)과 동일한 ITSM
    //   customer_account nameCONTAINS 전역 조회로 통일. 과거엔 로컬 korea-accounts.json 서브셋만
    //   includes 필터해, 자동완성 드롭다운엔 여러 후보가 뜨는데 "조회" 리스트엔 로컬에 있는 1건만
    //   나오는 불일치가 있었다. ITSM 결과 + 로컬 결과를 crmId 기준 dedup 병합(로컬 우선, 메타 보강).
    const localHits = localAccounts.filter(a => a.name.toLowerCase().includes(q.toLowerCase()));
    let itsmHits = [];
    try {
      const path = `/api/now/table/customer_account?sysparm_query=nameCONTAINS${encodeURIComponent(q)}^ORDERBYDESCu_sap_crm_bp_number&sysparm_fields=name,number,u_sap_crm_bp_number&sysparm_exclude_reference_link=true`;
      const data = await itsmFetch(path);
      itsmHits = (data?.result || [])
        .map(a => ({
          crmId: a.u_sap_crm_bp_number || a.number || '',
          name: (a.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim(),
        }))
        .filter(a => a.crmId && a.name);
    } catch (e) {
      console.warn('[CSM] searchUnified 고객사 ITSM 조회 실패, 로컬만 사용', e.message);
      accountLookupErr = e;
    }
    const byCrm = new Map();
    for (const a of [...localHits, ...itsmHits]) {
      const key = String(a.crmId).replace(/^0+/, '');
      if (!key) continue;
      if (!byCrm.has(key)) byCrm.set(key, a);
    }
    accountHits = [...byCrm.values()];
  }

  console.log('[CSM] accountHits=', accountHits.length, accountHits.map(a => a.name));
  if (!isCurrent()) return;
  // 🔧 2026-12-08: 고객사 카드를 케이스 조회를 기다리지 않고 먼저 보여준다(케이스 자리는 스켈레톤).
  if (accountHits.length) renderUnified(accountHits, [], q, { casesPending: true });
  // 🔧 2026-12-16: 고객사 0건(비숫자 입력) = 정상 "검색 결과 없음" — 즉시 표시.
  //   과거엔 최후수단 short_descriptionLIKE 로 넘어갔는데 인덱스를 못 타 30초 상한에 걸려 abort →
  //   iOS 는 "세션 확인 중…"에 영구 정지, ext 는 '검색 오류'(고객사명 오타 "Maeil cor" 실측).
  if (!isNumeric && !accountHits.length) {
    if (accountLookupErr) {
      showError(t('searchError'), accountLookupErr.message);
      return;
    }
    renderUnified([], [], q);
    return;
  }

  // 케이스 조회 후 통합 표시 (고객사 + 케이스)
  try {
    const fields = 'sys_id,number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,u_app_component,correlation_display,watch_list,active_escalation';
    let caseHits = [];

    if (isNumeric) {
      // 숫자 입력 → 정확 매칭 쿼리 병렬(🔧 2026-12-08: numberLIKE 61.7초·account.nameLIKE 제거, numericCaseQueries)
      const queries = numericCaseQueries(q, accountHits);

      // 병렬 실행
      console.log('[CSM] searchUnified 쿼리들:', queries);
      const results = await Promise.all(
        queries.map(snQuery =>
          itsmFetch(`/api/now/table/sn_customerservice_case?sysparm_query=${snQuery}&sysparm_fields=${fields}&sysparm_display_value=true&sysparm_limit=20`)
            .then(d => {
              console.log(`[CSM] 쿼리 성공: ${snQuery.slice(0, 50)} → ${d?.result?.length || 0}건`);
              return (d?.result || []).map(normalizeCase);
            })
            .catch(e => {
              console.warn(`[CSM] 쿼리 실패: ${snQuery.slice(0, 50)}`, e.message);
              return [];
            })
        )
      );
      console.log('[CSM] 병렬 조회 완료, 총', results.flat().length, '건');

      // 중복 제거
      const seen = new Set();
      caseHits = results.flat().filter(c => {
        if (seen.has(c.sys_id)) return false;
        seen.add(c.sys_id);
        return true;
      });
    } else if (accountHits.length) {
      // 🚨 2026-11-13(크롬 v1.38.52 이식): 고객사 매칭 시 account 기반으로 케이스 조회.
      //   과거 iOS 는 매칭 여부와 무관하게 short_descriptionLIKE<q> 만 썼는데, 이는 인덱스를 못 타
      //   수십 초 걸린다. 매칭된 고객사 전체의 케이스를 account.u_sap_crm_bp_numberIN<...> 로 한 번에
      //   조회(상위 20개 고객사, crmId 선행 0 포함 원본).
      const crmIds = accountHits.slice(0, 20).map(a => String(a.crmId)).filter(Boolean);
      const inClause = crmIds.map(id => encodeURIComponent(id)).join(',');
      const data = await itsmFetch(
        `/api/now/table/sn_customerservice_case?sysparm_query=account.u_sap_crm_bp_numberIN${inClause}^ORDERBYDESCsys_updated_on&sysparm_fields=${fields}&sysparm_display_value=true&sysparm_limit=20`
      );
      caseHits = (data?.result || []).map(normalizeCase);
    }

    if (_myGen !== _searchGen) return; // P1-2: 케이스 조회 await 동안 더 새 검색 시작 → 렌더 금지
    renderUnified(accountHits, caseHits, q);
  } catch (e) {
    console.warn('[CSM] 케이스 조회 실패', e.message);
    if (_myGen !== _searchGen) return; // P1-2: 늦은 실패 복구도 최신 검색을 덮지 않게
    // 복구: 고객사는 매칭됐는데 케이스 조회만 실패했다면 고객사 결과만이라도 렌더.
    if (accountHits.length) renderUnified(accountHits, [], q);
    // 🔧 2026-12-16: 그 외(숫자 검색 등) 실패는 오류뷰(재시도)로 — 아무것도 안 그리면 "세션 확인 중…"에 영구 정지.
    else showError(t('searchError'), e.message);
  }
}

function renderUnified(accountHits, caseHits, q, opts = {}) {
  const list = document.getElementById('accountList');
  const casesPending = !!opts.casesPending; // 🔧 2026-12-08: 고객사 먼저 렌더, 케이스는 스켈레톤으로 대기

  if (!accountHits.length && !caseHits.length && !casesPending) {
    document.getElementById('emptyState').textContent = `${t('searchNoResult')}: ${q}`;
    showView('empty');
    return;
  }

  let html = '';
  if (accountHits.length) {
    html += `<div class="search-section-label">${t('searchSectionAccount')}</div>`;
    html += accountHits.map(a => {
      const displayName = a.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
      const crmStr = String(a.crmId).replace(/^0+/, '');
      const fav = isFavourite(a.crmId);
      return `<div class="account-item search-account-item" data-crmid="${escHtml(String(a.crmId))}" data-name="${escHtml(a.name)}">
        <button class="fav-star-btn${fav ? ' active' : ''}" data-crmid="${escHtml(String(a.crmId))}" title="${fav ? t('favRemove') : t('favAdd')}">${fav ? '⭐' : '☆'}</button>
        <div class="account-info">
          <div class="account-name">${escHtml(displayName)}</div>
          <div class="account-id" style="font-size:11px;color:var(--text-muted)">CRM ${crmStr}</div>
        </div>
        <span class="account-arrow">›</span>
      </div>`;
    }).join('');
  }
  if (casesPending) {
    html += `<div class="search-section-label">${t('searchSectionCase')}</div>`;
    html += skeletonRowsHtml(3);
  } else if (caseHits.length) {
    html += `<div class="search-section-label">${t('searchSectionCase')}</div>`;
    html += caseHits.map(c => buildCaseItemHtml(c)).join('');
  }

  list.innerHTML = html;
  showView('account');

  list.querySelectorAll('.search-account-item').forEach(el => {
    el.addEventListener('click', e => {
      if (e.target.classList.contains('fav-star-btn')) return;
      doSearch([el.dataset.crmid], el.dataset.name);
    });
    el.querySelector('.fav-star-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      const crmId = e.target.dataset.crmid;
      const name = el.dataset.name;
      if (isFavourite(crmId)) { removeFavourite(crmId); e.target.textContent = '☆'; e.target.classList.remove('active'); }
      else { addFavourite(crmId, name); e.target.textContent = '⭐'; e.target.classList.add('active'); }
    });
  });

  list.querySelectorAll('.case-item').forEach(el => {
    el.addEventListener('click', async e => {
      if (e.target.closest('.case-fav-btn')) return;
      const sysId = el.dataset.sysid;
      el.style.cursor = 'wait';
      try {
        const data = await itsmFetch(
          `/api/now/table/sn_customerservice_case/${sysId}?sysparm_fields=sys_id,number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,u_app_component,correlation_display,watch_list,active_escalation,comments_and_work_notes&sysparm_display_value=all`
        );
        const c = normalizeCase(data.result);
        c._journal = getStr(data.result?.comments_and_work_notes);
        openDetail(c);
      } catch (err) { showToast(t('caseFetchFailed') + ': ' + err.message, 'error'); }
      finally { el.style.cursor = ''; }
    });
  });
}

async function doSearchOrCase(q) {
  _lastQuery = q; // 재시도를 위해 저장
  return searchUnified(q);
}


// CS번호 / 케이스번호 직접 조회 → 케이스 목록 + 클릭 가능
async function searchCaseDirectly(q) {
  console.log('[CSM] searchCaseDirectly 호출 q=', q);
  const input = q.trim();
  // 🚨 P1-2: 케이스 직접검색도 같은 _searchGen 체계 공유(늦은 렌더가 최신 화면 못 덮게).
  const _myGen = ++_searchGen;

  // 🚨 6~7자리 숫자는 무조건 correlation_display (케이스 번호) — 최우선 처리
  if (/^\d{6,7}$/.test(input)) {
    console.log('[CSM] searchCaseDirectly: 6~7자리 → correlation_display 조회');
    showView('loading');
    setProgress(t('sessionChecking'));
    const fields = 'sys_id,number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,u_app_component,correlation_display,watch_list,active_escalation';
    let rows = [];
    try {
      // 2026 먼저 시도 (정렬 추가 + limit 증가 — ITSM ACL 대응)
      const data2026 = await itsmFetch(
        `/api/now/table/sn_customerservice_case?sysparm_query=correlation_display=${encodeURIComponent(input + '/2026')}^ORDERBYDESCsys_created_on&sysparm_fields=${fields}&sysparm_display_value=true&sysparm_limit=100`
      );
      console.log('[CSM] 6~7자리 2026 응답:', data2026);
      rows = Array.isArray(data2026?.result) ? data2026.result : [];
      console.log('[CSM] 2026 rows 길이:', rows.length);

      // 없으면 2025 시도 (정렬 추가 + limit 증가)
      if (!rows.length) {
        const data2025 = await itsmFetch(
          `/api/now/table/sn_customerservice_case?sysparm_query=correlation_display=${encodeURIComponent(input + '/2025')}^ORDERBYDESCsys_created_on&sysparm_fields=${fields}&sysparm_display_value=true&sysparm_limit=100`
        );
        console.log('[CSM] 6~7자리 2025 응답:', data2025);
        rows = Array.isArray(data2025?.result) ? data2025.result : [];
        console.log('[CSM] 2025 rows 길이:', rows.length);
      }

      if (_myGen !== _searchGen) return; // P1-2: await 동안 새 검색 시작 → 중단
      if (!rows.length) {
        document.getElementById('emptyState').textContent = `${t('searchNoResult')}: ${input}`;
        showView('empty');
        return;
      }

      const cases = rows.map(normalizeCase);
      _rawCases = cases;
      currentCases = cases;
      _lastTargets = null;
      const titleEl = document.getElementById('hdrTitle');
      if (titleEl) titleEl.textContent = input;
      await renderCaseList(cases, _myGen);
      document.getElementById('resultCount').textContent = tf('countN', { n: cases.length });
    } catch (e) {
      showError(t('caseFetchFailed'), e.message);
    }
    return;
  }

  let snQuery;
  let queryLimit = 20; // 기본값
  if (/^CS/i.test(input)) {
    snQuery = `number=${encodeURIComponent(input.toUpperCase())}^ORDERBYDESCsys_created_on`;
    queryLimit = 100; // CS 번호 exact 조회는 limit 증가 (ITSM ACL 대응)
  } else if (/^\d{14,}$/.test(input)) {
    // CS 없는 14자리 이상 순수숫자 → CS 붙여서 exact 조회
    snQuery = `number=CS${encodeURIComponent(input)}^ORDERBYDESCsys_created_on`;
    queryLimit = 100; // CS 번호 exact 조회는 limit 증가 (ITSM ACL 대응)
  } else if (/^\d+\/\d{4}$/.test(input)) {
    // 연도형(1209589/2026, 01209589/2026) → correlation_display 조회
    snQuery = `correlation_display=${encodeURIComponent(input)}^ORDERBYDESCsys_created_on`;
    queryLimit = 100; // correlation_display exact 조회도 limit 증가
  } else if (/^\d/.test(input)) {
    // 그 외 숫자 → numberLIKE (부분 번호)
    snQuery = `numberLIKE${encodeURIComponent(input)}^ORDERBYDESCsys_created_on`;
  } else {
    // 텍스트 키워드 → short_description LIKE
    snQuery = `short_descriptionLIKE${encodeURIComponent(input)}^ORDERBYDESCsys_created_on`;
  }
  showView('loading');
  setProgress(t('sessionChecking'));
  try {
    const fields = 'sys_id,number,short_description,state,action_status,priority,sys_created_on,assigned_to,account,u_app_component,correlation_display,watch_list,active_escalation';
    const data = await itsmFetch(
      `/api/now/table/sn_customerservice_case?sysparm_query=${snQuery}&sysparm_fields=${fields}&sysparm_display_value=true&sysparm_limit=${queryLimit}`
    );
    console.log('[CSM] searchCaseDirectly 응답:', data);
    console.log('[CSM] result 타입:', typeof data?.result, 'Array.isArray:', Array.isArray(data?.result));
    console.log('[CSM] result 길이:', data?.result?.length);
    const rows = Array.isArray(data?.result) ? data.result : [];
    console.log('[CSM] rows 길이:', rows.length);
    if (_myGen !== _searchGen) return; // P1-2: await 동안 새 검색 시작 → 중단
    if (!rows.length) {
      document.getElementById('emptyState').textContent = `${t('searchNoResult')}: ${input}`;
      showView('empty');
      return;
    }
    const cases = rows.map(normalizeCase);
    _rawCases = cases;
    currentCases = cases;
    _lastTargets = null; // 고객사 기반 아님
    // 헤더에 검색어 표시
    const titleEl = document.getElementById('hdrTitle');
    if (titleEl) titleEl.textContent = input;
    await renderCaseList(cases, _myGen);
    document.getElementById('resultCount').textContent = tf('countN', { n: cases.length });
  } catch (e) {
    showError(t('caseFetchFailed'), e.message);
  }
}

let _casesPeriodStale = false; // Downtime 탭에서 기간만 바꾼 경우 → Cases 진입 시 재조회
async function doSearch(crmIds, overrideAccountName) {
  _casesPeriodStale = false;
  console.log('[CSM] doSearch 시작 crmIds=', crmIds);
  const _myGen = ++_searchGen;  // 이 검색의 세대. await 뒤 _myGen !== _searchGen 이면 더 새 검색이 시작된 것.
  // 🔧 2026-12-08: 이전 고객사 탭 내용을 즉시 지우고(스켈레톤) Cases 로딩으로 전환 + 스크롤 맨 위.
  //   과거엔 ITSM 고객 조회가 끝나 _selectedAccount 가 바뀔 때까지 이전 고객사 탭(consumption 등)이 보였다.
  //   iOS 는 고객사 선택 시 원래 Cases 탭으로 가므로(아래 _accountDetailTab='cases') 그 전환을 앞당긴 것.
  // 🔧 (Codex MEDIUM) 새 고객사 컨텍스트도 첫 await 전에 세운다. 과거엔 ITSM 조회가 끝날 때까지
  //   _selectedAccount·탭 캐시가 이전 고객(A) 것이라, 그 사이 Contract 를 누르면 A 의 캐시가 그려졌다.
  //   prevCrm 은 아래 컨텍스트 확정부(워밍업·캐시 무효화 판정)에서 쓰므로 여기서 먼저 캡처.
  const _prevCrmAtStart = _selectedAccount && _selectedAccount.crmId;
  if (crmIds.length === 1) {
    _selectedAccount = { crmId: crmIds[0], name: overrideAccountName || null };
    if (_prevCrmAtStart !== crmIds[0]) { resetDetailContext(); prefetchOne360Cache(crmIds[0]); } // 새 고객 → 4섹션 캐시 프리페치
  } else {
    _selectedAccount = null;
    resetDetailContext();
  }
  clearDetailPanels();
  // 🔧 2026-12-08(Codex 재검증 MEDIUM): 이전 고객사 케이스 목록·조회 대상도 함께 비운다. 안 비우면 새 고객사
  //   조회가 끝나기 전 Cases 탭을 눌렀을 때 이전 고객사 케이스가 새 고객사 이름 아래 그려졌다.
  //   (_lastTargets 는 아래에서 finalTargets 로 다시 채워진다. 호출부는 doSearch 호출 전에 이미 값을 읽음.)
  _rawCases = [];
  currentCases = [];
  _lastTargets = null;
  // 🔧 2026-12-08(크롬 동형): 단일 고객사면 사용자가 마지막으로 직접 고른 탭(_lastDetailTab)을 복원.
  //   과거 iOS 는 고객사를 바꾸면 항상 Cases 로 돌아갔다. 다중 고객사 조회는 탭 개념 없이 cases.
  _accountDetailTab = crmIds.length === 1 ? _lastDetailTab : 'cases';
  const _targetTab = _accountDetailTab; // 조회 시작 탭 — 완료 시 사용자가 그 사이 탭을 바꿨는지 판정
  const _tabClickSeqAtStart = _detailTabClickSeq; // 조회 중 탭 클릭(같은 탭 재클릭 포함) 여부
  resetMainScroll();
  showView('loading');
  setProgress(t('sessionChecking')); // 세션 확보+customer_account 선조회 구간을 메움(1654의 itsmFetching 전까지 공백이던 자리)
  document.getElementById('resultCount').textContent = '';

  const accounts = await loadKoreaAccounts();
  const map = buildCrmMap(accounts);
  const days = document.getElementById('periodSelect').value;
  const ALL_STATES = ['1','2','9','6','3'];

  const seen = new Set();
  const targets = crmIds.map(id => ({
    crmId: id,
    name: overrideAccountName || map[String(id).replace(/^0+/, '')] || map[id] || null,
    erpId: null  // ITSM customer_account 조회로 채움
  }));

  // 1차 헤더 — ITSM await 이전에 로컬 맵 이름으로 선제 표시 (세대 가드 적용)
  if (_myGen === _searchGen) {
    const titleEl = document.getElementById('hdrTitle');
    if (titleEl) {
      if (targets.length === 1) {
        const tg = targets[0];
        const cleanName = tg.name ? tg.name.replace(/\s*\([^)]*\)\s*$/, '').trim() : null;
        const crmStr = String(tg.crmId).replace(/^0+/, '');
        titleEl.textContent = cleanName ? `${cleanName} (CRM:${crmStr})` : `CRM:${crmStr}`;
      } else {
        titleEl.textContent = targets.map(tg => tg.name || tg.crmId).join(', ');
      }
    }
    // 🔧 2026-12-08: 시작 시 세운 새 고객사 컨텍스트에 로컬 매핑 이름 보강(탭 제목이 CRM 번호 대신 이름).
    if (crmIds.length === 1 && _selectedAccount && _selectedAccount.crmId === crmIds[0]
        && !_selectedAccount.name && targets[0] && targets[0].name) {
      _selectedAccount.name = targets[0].name;
    }
  }

  // korea-accounts.json에 없는 CRM ID → ITSM customer_account에서 name+erpId 조회
  await Promise.all(targets.map(async t => {
    try {
      const path = `/api/now/table/customer_account?sysparm_query=u_sap_crm_bp_number=${encodeURIComponent(t.crmId)}&sysparm_fields=name,number&sysparm_limit=1&sysparm_exclude_reference_link=true`;
      const resp = await itsmFetch(path);
      const row = resp?.result?.[0];
      if (row) {
        if (!t.name) t.name = row.name || null;
        t.erpId = row.number || null;
      }
    } catch { /* 조회 실패는 무시 */ }
  }));
  // 🚨 P1-2: 위 ITSM await 동안 더 새 검색이 시작됐으면 이 검색의 컨텍스트/화면 변경을 전부 중단.
  //   (종전엔 _selectedAccount/_lastTargets/_rawCases/_accountDetailTab 를 덮어써 "이전 검색이 최신 고객을 덮어씀".)
  if (_myGen !== _searchGen) return;

  const uniqueTargets = [];
  const seenNames = new Set();
  for (const t of targets) {
    if (!t.name || seenNames.has(t.name)) continue;
    seenNames.add(t.name);
    uniqueTargets.push(t);
  }
  const finalTargets = uniqueTargets;

  if (!finalTargets.length) {
    showError(
      t('noMappedAccount'),
      `CRM ID ${crmIds.join(', ')} ${t('crmIdNotFound')}`
    );
    return;
  }

  _lastTargets = finalTargets;

  // ONE360 고객사 컨텍스트: 단일 고객사면 상세 탭(Contract/cACV/Consumption) 활성화,
  // 복수 고객사면 null로 두어 상세 탭을 숨긴다(Chrome 원본과 동일).
  // 선택된 고객사가 바뀌면 ONE360 캐시 무효화.
  if (finalTargets.length === 1) {
    const prevCrm = _prevCrmAtStart; // 시작 시 캡처값(위에서 _selectedAccount 를 이미 새 고객으로 바꿨으므로)
    _selectedAccount = { crmId: finalTargets[0].crmId, name: finalTargets[0].name };
    if (prevCrm !== _selectedAccount.crmId) {
      // (컨텍스트 무효화는 시작부에서 이미 1회 수행 — 여기서 또 지우면 조회 중 시작된 탭 로더의 중복방지 기록이 날아간다. Codex)
      // 축1 워밍업: 고객사 선택 시 ONE360 세션을 백그라운드로 미리 데운다(await 없이, 실패 무시).
      // 다음 Contract 탭 클릭 시 프로브 없이 즉시 조회. ITSM은 아래 itsmFetch가 lazy 확립.
      // _acquireChain 직렬화로 ITSM 뒤에 줄 서므로 활성탭 핑퐁 없음. 축2 캐시가 valid면 네트워크 0.
      window.CSMSession.ensureSession('one360').catch(() => {});
    }
  } else {
    _selectedAccount = null;
    resetDetailContext();
    _accountDetailTab = 'cases';
  }
  // (단일 고객사는 시작 시 복원한 탭 또는 조회 중 사용자가 고른 탭을 유지 — 여기서 cases 로 덮지 않는다.)

  setProgress(`${t('itsmFetching')} (${finalTargets.map(t => t.name).join(', ')})`);
  try {
    const results = await Promise.all(
      finalTargets.map(t =>
        itsmFetch(buildQuery(t.crmId, days, ALL_STATES))
          .then(d => {
            const rows = d.result || [];
            return rows.map(normalizeCase);
          })
          .catch(e => {
            console.error(`[CSM] ${t.name} 조회 실패:`, e.message);
            return { _error: true, name: t.name, msg: e.message };
          })
      )
    );

    // 🚨 P1-2: 케이스 조회 await 동안 더 새 검색이 시작됐으면 결과를 반영하지 않는다(덮어쓰기 금지).
    if (_myGen !== _searchGen) return;

    // 에러 분리
    const errors = results.filter(r => r._error);
    const rows = results.filter(r => !r._error).flat();

    if (errors.length && !rows.length) {
      // 전부 실패
      showError(
        t('itsmFetchFailed'),
        errors.map(e => `${e.name}: ${e.msg}`).join('\n')
      );
      return;
    }
    if (errors.length) {
      // 일부 실패 — 결과 상단에 경고 표시
      document.getElementById('resultCount').textContent =
        `${t('itsmPartialFail')} (${errors.map(e => e.name).join(', ')})`;
    }

    let flat = rows;
    const deduped = flat.filter((c, i, a) => a.findIndex(x => x.sys_id === c.sys_id) === i)
      .sort((a, b) => b.sys_created_on.localeCompare(a.sys_created_on));

    _rawCases = deduped; // state/컴포넌트 필터 클라이언트에서 처리
    if (errors.length) {
      document.getElementById('resultCount').textContent =
        `${t('itsmPartialFail')} (${errors.map(e => e.name).join(', ')})`;
    }

    setProgress('');
    // 헤더에 고객사명 표시 (세대 가드: 더 새 검색이 시작됐으면 덮어쓰기 금지)
    const titleEl = document.getElementById('hdrTitle');
    if (titleEl && _myGen === _searchGen) {
      if (finalTargets.length === 1) {
        const t = finalTargets[0];
        const cleanName = t.name ? t.name.replace(/\s*\([^)]*\)\s*$/, '').trim() : null;
        const crmStr = String(t.crmId).replace(/^0+/, '');
        const erpStr = t.erpId ? String(t.erpId).replace(/^0+/, '') : null;
        const idPart = erpStr ? `CRM:${crmStr} / ERP:${erpStr}` : `CRM:${crmStr}`;
        titleEl.textContent = cleanName ? `${cleanName} (${idPart})` : idPart;
      } else {
        titleEl.textContent = finalTargets.map(t => t.name || t.crmId).join(', ');
      }
    }
    // 🔧 2026-12-08(크롬 동형): 목표 탭이 ONE360 탭이면 케이스 목록을 그리지 않는다(renderCaseList→
    //   showView('cases') 가 Cases 탭으로 강제 전환). _rawCases 는 위에서 채웠으므로 Cases 로 오면 그대로 렌더.
    if (finalTargets.length === 1 && _accountDetailTab !== 'cases') {
      _currentView = 'cases';        // loading 탈출 → 탭 패널 표시 가능(스켈레톤 규칙도 해제)
      applyDetailTabVisibility();
      // 복원 탭 그대로면 새 고객 데이터 로드. 조회 중 사용자가 탭을 바꿨으면 클릭 핸들러가 이미 로드를 시작함.
      // 같은 탭을 다시 눌러도 클릭 핸들러가 이미 로드했으므로 클릭이 없었을 때만 로드(Codex: consumption 이중 로드).
      if (_accountDetailTab === _targetTab && _detailTabClickSeq === _tabClickSeqAtStart) loadDetailTab(_accountDetailTab);
    } else {
      applyComponentFilter(_myGen); // comp 필터 적용 후 렌더(이 검색 세대 전달 → 늦은 렌더 차단)
    }
    updateFavouriteBtn();   // Favourite 버튼 상태 갱신
  } catch (e) {
    setProgress('');
    showError(t('itsmError'), e.stack || e.message);
  }
}

// ── 컴포넌트 필터 (클라이언트 재필터 — 서버 재조회 없음) ──────────────
async function applyComponentFilter(gen) {
  // 세대 가드(P1-2): doSearch 가 넘긴 검색 세대. 미지정(체크박스 change 등 직접 호출)은 현재 세대.
  const _gen = (gen === undefined) ? _searchGen : gen;
  const STATE_TEXT = { '1':'New', '2':'In progress', '9':'Awaiting Info', '6':'Resolved', '3':'Closed' };
  const stateCodes = [...document.querySelectorAll('.status-chk:checked')].map(c => c.value);
  const stateLabels = stateCodes.map(c => STATE_TEXT[c]).filter(Boolean);
  const compKeys = [...document.querySelectorAll('.comp-chk:checked')].map(c => c.value);
  // BDC/BTP/Other 3버킷. BDC/BTP는 prefix 매칭, Other는 BDC/BTP prefix의 여집합.
  const want = { bdc: compKeys.includes('BDC'), btp: compKeys.includes('BTP'), other: compKeys.includes('OTHER') };
  const allComps = compKeys.length === 0 || (want.bdc && want.btp && want.other);
  let filtered = _rawCases;
  // 🔧 Codex MEDIUM: 상태는 코드(state_code)로 비교 — 서버 표시 텍스트(언어·대소문자 따라 다름)에 의존하지 않는다.
  //   state_code 가 없는 옛 행만 라벨(대소문자 무시) 폴백.
  const stateLower = stateLabels.map(x => x.toLowerCase());
  //   🚨 2026-12-08 회귀 수정: 케이스 조회는 sysparm_display_value=true 라 state_code 에 코드('2')가 아니라 라벨
  //   ('In Progress')이 들어온다 → 코드 비교로 전부 탈락(케이스 0건). state_code 가 "숫자 코드"일 때만 코드 비교.
  if (stateCodes.length) filtered = filtered.filter(c => {
    const code = String(c.state_code == null ? '' : c.state_code).trim();
    if (/^\d+$/.test(code)) return stateCodes.includes(code);
    return stateLower.includes(String(c.state || code).toLowerCase());
  });
  if (!allComps) {
    filtered = filtered.filter(c => {
      const b = componentBucket(c.u_app_component);
      return (want.bdc && b === 'BDC') || (want.btp && b === 'BTP') || (want.other && b === 'OTHER');
    });
  }
  currentCases = filtered;
  if (!document.getElementById('resultCount').textContent.startsWith('⚠️')) {
    document.getElementById('resultCount').textContent = tf('countN', { n: filtered.length });
  }
  if (!myEmail) await loadMyUser().catch(() => {});
  // 🚨 P1-2: await 뒤 세대 검증 + renderCaseList 에 세대 전달(늦은 렌더가 현재 화면 못 덮게).
  if (_gen !== _searchGen) return;
  // 🔧 2026-12-08(Codex): 고객사 ONE360 탭을 보는 중이면 필터 결과(currentCases)만 갱신하고 Cases 로 전환하지 않는다.
  //   과거 상태 필터 체크박스를 바꾸면 renderCaseList→showView('cases') 가 보던 Contract 등을 Cases 로 빼앗았다.
  if (_selectedAccount && _accountDetailTab !== 'cases') return;
  renderCaseList(filtered, _gen);
}

// ── 인페이지 토스트 ─────────────────────────────────────────────────────
// iOS Safari 확장 popup WebView에서는 window.alert()가 조용히 무시된다(일반 탭은 뜸).
// MCC Escalation 안내처럼 "브라우저는 되는데 확장은 안 뜨던" 알림을 이걸로 대체한다.
// kind: 'success' | 'error' | 'info'(기본). 2.5초 뒤 자동 소멸. 메시지는 textContent로만 넣어 XSS 차단.
let _toastTimer = null;
function showToast(msg, kind, durationMs) {
  let el = document.getElementById('csmToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'csmToast';
    el.className = 'csm-toast';
    document.body.appendChild(el);
  }
  el.className = 'csm-toast toast-' + (kind || 'info');
  el.textContent = msg;
  // 리플로우 강제 후 show 클래스로 페이드인(연속 호출 시에도 애니메이션 재생).
  void el.offsetWidth;
  el.classList.add('show');
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { if (el && el.parentNode && !el.classList.contains('show')) el.remove(); }, 250);
  }, durationMs || 2500);
}

// 캐시 배지(ext v1.53.9 이식, 2026-12-10) — 캐시 HIT toast 대신 탭 라벨 ⚡ 배지 + "(캐시됨)" 툴팁.
//   고객 전환/↻ 는 resetDetailContext → clearCacheBadges 로 전부 해제 → ↻ 후 배지 없음 = 라이브 확인.
function markTabCached(section, cached) {
  const tab = document.querySelector(`.account-detail-tab[data-tab="${section}"]`);
  if (!tab) return;
  if (tab.dataset.baseTitle == null) tab.dataset.baseTitle = tab.title || '';
  tab.classList.toggle('cached', !!cached);
  tab.title = cached ? `${tab.dataset.baseTitle} (캐시됨)` : tab.dataset.baseTitle;
}
// 현재 선택 고객의 응답일 때만 배지(await 중 고객 전환 레이스 방지).
function markCachedIfSelected(section, crmId) {
  // Codex P2: ↻(forceLive) 중 늦게 도착한 HIT 는 배지를 켜지 않는다.
  if (!_fl(crmId) && _selectedAccount && String(_selectedAccount.crmId) === String(crmId)) markTabCached(section, true);
}
// 고객 오픈 시 4섹션 캐시 일괄 프리페치(ext v1.53.11 이식) — 캐시전용(MISS 면 아무것도 안 함, 라이브 없음).
//   HIT 섹션은 one360CacheQuery 가 ⚡ 배지 + 메모 → 탭 클릭 즉답. ↻(forceLive) 고객은 건너뜀.
function prefetchOne360Cache(crmId) {
  if (!crmId) return;
  if (_fl(crmId)) return;
  Promise.all([
    one360CacheQuery(crmId, 'contract', {}),
    one360CacheQuery(crmId, 'opp', {}),
    one360CacheQuery(crmId, 'cacv', {}),
    one360ConsumptionCacheGet(crmId),
  ]).catch(() => {});
}
function clearCacheBadges() { for (const s of ['contract', 'opp', 'cacv', 'consumption']) markTabCached(s, false); }
// ↻ forceLive(ext v1.53.8 이식): ↻ 누른 고객은 relay 캐시·consumption 단기캐시를 건너뛰고 라이브.
let _forceLiveCrmId = null;
const _fl = (crmId) => _forceLiveCrmId != null && String(crmId) === String(_forceLiveCrmId);
// ⚠️ 캐시 인증 실패 안내(Fix4) — relay 관문이 세션/토큰 인증을 거부(proxy_error)해 캐시를 못 쓰고
//   라이브로 조회 중임을 명시. 이게 뜨는데 데이터는 나오면 = relay probe 엔드포인트 점검 신호.
//   정상 MISS(캐시에 데이터 없음)에는 안 뜸 — 오직 인증 실패일 때만. 쿨다운 2초.
let _authFailToastAt = 0;
function toastIfCacheAuthFail() {
  const now = Date.now();
  if (now - _authFailToastAt < 2000) return;
  _authFailToastAt = now;
  showToast(t('cacheAuthFailToast'), 'error', 2600);
}

// 🔧 2026-12-08: 세션 재연결 성공·"다시 시도" 시 "지금 보던 화면"을 다시 조회한다.
//   과거엔 `_lastQuery ? doSearchOrCase(_lastQuery) : location.reload()` 라, 고객사 Cases 탭에서 SSO 를 마치면
//   검색어가 없어 팝업 전체 새로고침 → init 이 초기 화면(담당자 목록)부터 그린 뒤에야 Cases 로 돌아왔다
//   (검색어가 남아 있으면 엉뚱한 이전 검색 결과로 가기도 함). 우선순위: 보던 고객사(doSearch 가 마지막
//   탭 복원) → 마지막 조회 대상 → 마지막 검색어 → 모두 없을 때만 새로고침.
function retryCurrentView() {
  if (_selectedAccount && _selectedAccount.crmId) {
    doSearch([_selectedAccount.crmId], _selectedAccount.name || undefined);
  } else if (_lastTargets && _lastTargets.length) {
    doSearch(_lastTargets.map(t => t.crmId), _lastTargets.length === 1 ? _lastTargets[0].name : undefined);
  } else if (_lastQuery) {
    doSearchOrCase(_lastQuery);
  } else {
    location.reload();
  }
}

// 세션 에러 분류(순수 함수 — 테스트 대상). detail 에 세션/인증 신호가 있으면 true → 자동 재연결 대상.
//   🚨 '인증 실패': 세션 만료 후 g_ck 가 TTL 로 남은 '죽은 세션'은 itsmFetch 가 'ITSM 인증 실패'를 throw 한다.
//     과거엔 이 문자열이 빠져 있어(토큰 '없음'='세션 없음'은 매칭, 토큰 '죽음'='인증 실패'는 누락) 자동 재연결이
//     안 걸리고 사용자가 수동으로 두 번 눌러야 복구됐다. 비대칭 제거.
function isSessionErrorDetail(detail) {
  return !!(detail && (
    detail.includes('ITSM 세션') || detail.includes('g_ck') || detail.includes('401')
    || detail.includes('403') || detail.includes('400') || detail.includes('405')
    || detail.includes('세션 없음') || detail.includes('인증 실패') || detail.includes('로그인') || detail.includes('SSO')
    || detail.includes('Safari에서') || detail.includes('세션 만료') || detail.includes('세션 확보')
    || detail.includes('GET is not supported') || detail.includes('opaqueredirect')
    || detail.includes('HTML 응답') || detail.includes('ONE360')
  ));
}

function showError(msg, detail) {
  const el = document.getElementById('errorState');

  // 세션 에러 자동 감지 및 재연결. 400/405/opaqueredirect/HTML/ONE360/인증 실패도 세션 신호로 포함.
  const isSessionError = isSessionErrorDetail(detail);

  if (isSessionError && window.CSMSession) {
    // 에러 출처 시스템을 판별 — ONE360 에러면 one360 세션을, 아니면 itsm 세션을 기다린다.
    const sys = detail.includes('ONE360') ? 'one360' : 'itsm';
    const sysLabel = sys === 'one360' ? 'ONE360' : 'ITSM';
    console.log('[CSM] showError 세션 감지 - 재연결 대상:', sys);
    el.innerHTML = `<div class="error-title">🔄 ${sysLabel} 세션 재연결 중...</div>`;
    showView('error');

    // 통합 매니저 경유 — 조회 경로가 돌리는 폴링과 동일 Promise를 공유해 redirect 중복을 막는다.
    window.CSMSession.ensureSession(sys).then((success) => {
      if (success) {
        console.log('[CSM] ✅ 재연결 성공 - 자동 재시도');
        setTimeout(() => { retryCurrentView(); }, 1000);
      } else {
        console.error('[CSM] ❌ 재연결 실패');
        const host = sys === 'one360' ? 'one360.for.sap' : 'itsm.services.sap';
        el.innerHTML = `<div class="error-title">⚠️ 재연결 실패</div>`
          + `<pre class="error-detail">Safari에서 ${host}를 직접 열어 로그인하세요</pre>`
          + `<button class="btn-ghost btn-sm" onclick="location.reload()" style="margin-top:8px">다시 시도</button>`;
      }
    });
    return;
  }

  // 일반 에러 표시
  el.innerHTML = `<div class="error-title">⚠️ ${escHtml(msg)}</div>`
    + (detail ? `<pre class="error-detail">${escHtml(String(detail).split('\n').map(localizeError).join('\n'))}</pre>` : '')
    + `<button class="btn-ghost btn-sm" id="btnRetry" style="margin-top:8px">${t('retry')}</button>`;
  showView('error');
  console.error('[CSM]', msg, detail || '');

  // 재시도 버튼
  setTimeout(() => {
    const btn = document.getElementById('btnRetry');
    if (btn) {
      btn.onclick = () => {
        retryCurrentView();
      };
    }
  }, 0);
}

function setProgress(msg) {
  // 스켈레톤 위에 진행 메시지 오버레이
  const el = document.getElementById('progressMsg');
  if (el) { el.textContent = msg; el.classList.toggle('hidden', !msg); }
}

// ── 케이스 상세 ──────────────────────────────────────────────────────
async function openDetail(c) {
  selectedCase = c;
  markCaseSeen(c.sys_id, c.state_code); // 읽음 처리 — 이후 상태 변경 감지 기준

  // 선택 표시
  document.querySelectorAll('.case-item').forEach(el => {
    el.classList.toggle('selected', el.dataset.sysid === c.sys_id);
  });

  document.getElementById('detailNumber').textContent = c.number + (c.correlation_display ? ` / ${c.correlation_display}` : '');
  document.getElementById('detailDesc').textContent = c.short_description;
  document.getElementById('detailAccount').textContent = c.account;
  document.getElementById('detailState').textContent = c.state;
  document.getElementById('detailPriority').textContent = c.priority;
  document.getElementById('detailAssignee').textContent = c.assigned_to;
  document.getElementById('detailCreated').textContent = c.sys_created_on;
  document.getElementById('detailComponent').textContent = c.u_app_component;

  // Favourite 버튼 상태 동기화
  updateFavCaseBtn();
  _lastAiInsight = null;
  document.getElementById('aiBusy').classList.add('hidden');
  document.getElementById('aiStructured').classList.add('hidden');
  document.getElementById('aiPlaceholder').classList.remove('hidden');
  document.querySelectorAll('#aiStructured .ai-block-body').forEach(el => el.textContent = '');

  // 참조 링크 초기화 (ServiceNow 원문은 항상 표시)
  renderRefs(c, '');

  // 메모 초기화 (ITSM 메모는 입력란만 비움 — 기존 로컬 저장 제거)
  document.getElementById('memoInput').value = '';
  const memoHistEl = document.getElementById('memoHistory');
  if (memoHistEl) memoHistEl.classList.add('hidden');

  // 탭 초기화 (Overview). Timeline 은 AI 분석 실행 시 생성되므로 안내 문구 표시
  switchDetailTab('overview');
  document.getElementById('timelineList').innerHTML = '';
  document.getElementById('timelineEmpty').classList.remove('hidden');

  // 패널 열기
  const panel = document.getElementById('detailPanel');
  panel.classList.remove('hidden');
  requestAnimationFrame(() => panel.classList.add('open'));

  // 상세 단건 조회 (journal + 참조 필드) — 비동기, 완료 시 참조/타임라인 갱신
  c._detailPromise = loadCaseDetail(c);
}

// 상세 단건 조회: 상태값 + journal + INC/KBA/SimCat 필드
async function loadCaseDetail(c) {
  document.getElementById('timelineBusy').classList.remove('hidden');
  try {
    const fields = [
      'sys_id','number','comments_and_work_notes','u_info_from_correction',
      'state','action_status','priority','assigned_to','account','u_app_component',
      'correlation_id','correlation_display','u_bcp_link','u_simcat_link','knowledge','watch_list','active_escalation',
      'description','business_impact','u_business_impact','assignment_group','sys_created_on',
      'u_go_live_date','u_planned_close_date','u_planned_service_start_date'
    ].join(',');
    const data = await itsmFetch(
      `/api/now/table/sn_customerservice_case/${c.sys_id}?sysparm_fields=${fields}&sysparm_display_value=all`
    );
    const rec = data?.result || {};
    if (!getStr(rec.sys_id)) throw new Error('Case detail record is missing');
    const journal = getStr(rec.comments_and_work_notes);

    // 최신 상태값으로 selectedCase 갱신 + UI 반영
    const fresh = normalizeCase(rec);
    c.state = fresh.state; c.state_code = fresh.state_code;
    c.priority = fresh.priority; c.priority_code = fresh.priority_code;
    c.assigned_to = fresh.assigned_to;
    c.u_app_component = fresh.u_app_component;
    c.watch_list = fresh.watch_list;
    c.mcc_escalated = fresh.mcc_escalated;
    c.account_sys_id = fresh.account_sys_id || c.account_sys_id;
    c.account = fresh.account || c.account;
    c.sys_created_on = fresh.sys_created_on || c.sys_created_on;
    c._detail = rec;
    c._journal = journal;
    c._detailError = null;
    // A slow response for a previously selected case must not repaint the new case.
    if (!selectedCase || selectedCase.sys_id !== c.sys_id) return true;
    document.getElementById('detailState').textContent = c.state;
    document.getElementById('detailPriority').textContent = c.priority;
    document.getElementById('detailAssignee').textContent = c.assigned_to;
    document.getElementById('detailComponent').textContent = c.u_app_component;
    markCaseSeen(c.sys_id, c.state_code); // 최신 상태로 읽음 기록 갱신
    const listItem = document.querySelector(`.case-item[data-sysid="${c.sys_id}"]`);
    if (listItem) {
      const isFavItem = listItem.classList.contains('fav-case-item');
      listItem.outerHTML = buildCaseItemHtml(c, isFavItem ? 'fav-case-item' : '');
      // fav-case-item은 outerHTML 교체로 이벤트가 사라지므로 재바인딩
      if (isFavItem) {
        const list = document.getElementById('accountList');
        if (document.getElementById('accountList') === list) bindFavCaseEvents(list);
      }
    }

    // Favourite 케이스면 lastState에 저장 (다음 변경 감지용 스냅샷)
    if (isFavouriteCase(c.sys_id)) {
      const { lastState } = await browserAPI.storage.local.get('lastState') || {};
      const state = lastState || {};
      state[c.number] = {
        state: c.state,
        priority: c.priority,
        journal: journal,
        updatedAt: new Date().toISOString()
      };
      try { await browserAPI.storage.local.set({ lastState: state }); } catch(e) { console.warn("[CSM] Storage quota exceeded:", e); }
    }

    // 담당자 이메일 조회 (복사 버튼용)
    const assignedLink = typeof rec.assigned_to?.link === 'string' ? rec.assigned_to.link : null;
    if (assignedLink && !c._assigneeEmail) {
      // assigned_to.link는 절대 URL — ITSM_BASE 부분 제거 후 path만 사용
      const linkPath = assignedLink.startsWith(ITSM_BASE)
        ? assignedLink.slice(ITSM_BASE.length)
        : assignedLink.replace(/^https?:\/\/[^/]+/, '');
      itsmFetch(`${linkPath}?sysparm_fields=email&sysparm_display_value=true`).then(r => {
        c._assigneeEmail = getStr(r?.result?.email);
      }).catch(() => {});
    }
    renderRefs(c, journal, getStr(rec.u_info_from_correction));
    renderMemoHistory(journal);
    // 상세 로드 완료 후 AI 분석 자동 실행 (1회, 같은 언어 결과 있으면 스킵)
    const lang = _uiLang;
    if (!_lastAiInsight || _lastAiLang !== lang) runAiInsight();
    // Timeline 은 AI 분석(runAiInsight) 이 생성. journal 원문은 _journal 에만 보관.
    return true;
  } catch (e) {
    c._detailError = e.message;
    console.warn('[CSM] 상세 조회 실패:', e.message);
    if (selectedCase && selectedCase.sys_id === c.sys_id) {
      document.getElementById('timelineEmpty').textContent = t('timelineLoadFailed') + ': ' + e.message;
      document.getElementById('timelineEmpty').classList.remove('hidden');
    }
    return false;
  } finally {
    if (selectedCase && selectedCase.sys_id === c.sys_id) document.getElementById('timelineBusy').classList.add('hidden');
  }
}

// ── 참조 링크 렌더 (ServiceNow / INC / KBA / SimCat) ──────────────────
function renderRefs(c, rawJournal, correctionInfo) {
  const rec = c._detail || {};
  const refs = [];

  // ServiceNow 원문 (sys_id 기반 — 생성 아님)
  refs.push({
    label: 'ServiceNow',
    title: c.number,
    url: `${ITSM_BASE}/now/cwf/agent/record/sn_customerservice_case/${c.sys_id}`
  });

  // INC (BCP) — u_bcp_link 우선, 없으면 correlation_id로 조립
  const bcpLink = getStr(rec.u_bcp_link);
  const corrId = getStr(rec.correlation_id);
  const corrDisp = getStr(rec.correlation_display) || c.correlation_display;
  const incTitle = corrDisp || corrId || '';
  if (bcpLink && incTitle) {
    refs.push({ label: 'BCP Case', title: incTitle, url: bcpLink, desc: t('bcpDesc') });
  } else if (corrId && /^\d+$/.test(corrId)) {
    refs.push({
      label: 'BCP Case', title: incTitle || corrId,
      url: `https://support.bss.net.sap/sap/support/message/${corrId}`,
      desc: t('bcpDesc')
    });
  }

  // KBA / SAP Note — journal 본문에서 {noteNum, kbNum} 쌍 추출.
  // 즉시: 번호만으로 렌더(ITSM 느리거나 실패해도 KBA 섹션 안 막힘). 제목은 아래 enrichKbaTitles가 보충.
  extractNoteLinks(rawJournal).forEach(n => {
    refs.push({
      label: t('kbaLabel'),
      title: n.noteNum,                              // 즉시: 번호만
      url: `https://me.sap.com/notes/${n.noteNum}`,  // 링크는 Note번호 유지(고객이 여는 링크)
      noteNum: n.noteNum,
      kbNum: n.kbNum || null,
    });
  });

  // Jira — journal + u_info_from_correction 에서 PROJECT-1234 형태 추출
  const jiraKeys = new Set();
  const jiraRe = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g;
  const plainJournal = (rawJournal || '').replace(/<[^>]+>/g, ' ');
  const plainCorrection = (correctionInfo || '').replace(/<[^>]+>/g, ' ');
  let m;
  for (const text of [plainJournal, plainCorrection]) {
    jiraRe.lastIndex = 0;
    while ((m = jiraRe.exec(text)) !== null) {
      if (!/^\d+$/.test(m[1].split('-')[0])) jiraKeys.add(m[1]);
    }
  }
  jiraKeys.forEach(key => {
    refs.push({ label: 'Jira', title: key, url: `https://jira.tools.sap/browse/${key}` });
  });

  const box = document.getElementById('detailRefs');
  box.innerHTML = refs.map((r, i) => `
    <div class="ref-row" data-i="${i}"${r.noteNum ? ` data-note="${escHtml(r.noteNum)}"` : ''}>
      <span class="ref-label"${r.desc ? ` title="${escHtml(r.desc)}"` : ''}>${escHtml(r.label)}</span>
      <a class="ref-link" href="${escHtml(r.url)}" target="_blank" title="${escHtml(r.url)}">${escHtml(r.title)}</a>
      <button class="copy-btn ref-copy" title="${t('copyLink')}"><svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 2H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1zM5 1h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z"/><path d="M3 4H2a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1H8v1H2V5h1V4z"/></svg></button>
    </div>`).join('');

  box.querySelectorAll('.ref-row').forEach((row, i) => {
    attachCopy(row.querySelector('.ref-copy'), () => refs[i].url);
  });

  // 제목 비동기 보충: kbNum 있는 KBA만 kb_knowledge 조회(최대 8개). stale 가드로 현재 케이스에만 반영.
  const kbaRefs = refs.filter(r => r.kbNum).slice(0, 8);
  if (kbaRefs.length) enrichKbaTitles(kbaRefs, selectedCase && selectedCase.sys_id);
}

// ── AI 타임라인 렌더 ──────────────────────────────────────────────────
// AI 서버가 생성한 timeline 배열 [{date, summary, actor}] 을 카드로 렌더.
function actorInfo(actor) {
  const a = (actor || '').trim();
  const customerVals = new Set(['고객', 'Customer', '客户', 'お客様']);
  const bothVals = new Set(['양측', 'Both', '双方', '双方']);
  if (customerVals.has(a)) return { cls: 'tl-customer', icon: '👤', label: t('actorCustomer') };
  if (bothVals.has(a)) return { cls: 'tl-external', icon: '🔁', label: t('actorBoth') };
  return { cls: 'tl-external', icon: '📨', label: 'SAP' };
}

function renderAiTimeline(timeline) {
  const list = document.getElementById('timelineList');
  const empty = document.getElementById('timelineEmpty');
  const entries = Array.isArray(timeline) ? timeline : [];
  if (!entries.length) {
    list.innerHTML = '';
    document.getElementById('timelineHeader').classList.add('hidden');
    empty.textContent = t('timelineEmpty');
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  const snUrl = selectedCase ? `${ITSM_BASE}/now/cwf/agent/record/sn_customerservice_case/${selectedCase.sys_id}` : '';
  const cards = entries.map(e => {
    const ai = actorInfo(e.actor);
    return `
    <div class="tl-card ${ai.cls}">
      <div class="tl-head">
        <span class="tl-type">${ai.icon} ${escHtml(ai.label)}</span>
        <span class="tl-time">${escHtml(e.date || '')}</span>
      </div>
      <div class="tl-body">${escHtml(e.summary || '')}</div>
    </div>`;
  }).join('');
  const footer = snUrl
    ? `<div class="tl-footer"><a class="ref-link" href="${escHtml(snUrl)}" target="_blank">${t('tlViewFull')}</a></div>`
    : '';
  list.innerHTML = cards + footer;

  const header = document.getElementById('timelineHeader');
  header.classList.remove('hidden');
  attachCopy(document.getElementById('btnCopyTimeline'), () =>
    entries.map(e => `[${e.date || ''}] (${e.actor || ''}) ${e.summary || ''}`).join('\n')
  );
}

// ── 상세 탭 전환 ──────────────────────────────────────────────────────
let _activeDetailTab = 'overview';
function switchDetailTab(tab) {
  _activeDetailTab = tab;
  document.querySelectorAll('.detail-tab').forEach(b =>
    b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('tabOverview').classList.toggle('hidden', tab !== 'overview');
  document.getElementById('tabTimeline').classList.toggle('hidden', tab !== 'timeline');
  document.getElementById('tabAttachments').classList.toggle('hidden', tab !== 'attachments');
  if (tab === 'attachments' && selectedCase) loadAttachments(selectedCase.sys_id);
}

function closeDetail() {
  const panel = document.getElementById('detailPanel');
  panel.classList.remove('open');
  setTimeout(() => panel.classList.add('hidden'), 260);
  selectedCase = null;
  _attachSysId = null;
  _lastAiInsight = null;
  _lastAiLang = null;
  document.querySelectorAll('.case-item').forEach(el => el.classList.remove('selected'));
}

// ── 첨부파일 탭 ───────────────────────────────────────────────────────
const ATTACH_ICON = {
  pdf: '📄', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊',
  ppt: '📊', pptx: '📊', zip: '🗜', png: '🖼', jpg: '🖼', jpeg: '🖼',
  gif: '🖼', mp4: '🎥', txt: '📃', log: '📃', csv: '📊', xml: '📄', json: '📄'
};
function attachIcon(name) {
  const ext = (name || '').split('.').pop().toLowerCase();
  return ATTACH_ICON[ext] || '📎';
}
function fmtBytes(n) {
  if (!n) return '';
  const num = parseInt(n, 10);
  if (num < 1024) return num + ' B';
  if (num < 1024 * 1024) return (num / 1024).toFixed(1) + ' KB';
  return (num / 1024 / 1024).toFixed(1) + ' MB';
}

let _attachSysId = null;
async function loadAttachments(sysId) {
  if (_attachSysId === sysId) return; // 이미 로드됨
  _attachSysId = sysId;
  const busy = document.getElementById('attachBusy');
  const list = document.getElementById('attachList');
  const empty = document.getElementById('attachEmpty');
  busy.classList.remove('hidden');
  list.innerHTML = '';
  empty.classList.add('hidden');
  try {
    const data = await itsmFetch(
      `/api/now/attachment?sysparm_query=table_name=sn_customerservice_case^table_sys_id=${sysId}&sysparm_fields=sys_id,file_name,size_bytes,content_type,sys_created_on,sys_created_by&sysparm_limit=50&sysparm_orderby=sys_created_on`
    );
    const files = data?.result || [];
    if (!files.length) {
      empty.classList.remove('hidden');
      return;
    }
    list.innerHTML = files.map(f => `
      <div class="attach-item">
        <span class="attach-icon">${attachIcon(f.file_name)}</span>
        <div class="attach-info">
          <a class="attach-name ref-link" href="${ITSM_BASE}/sys_attachment.do?sys_id=${f.sys_id}" target="_blank" title="${escHtml(f.file_name)}">${escHtml(f.file_name)}</a>
          <span class="attach-meta">${fmtBytes(f.size_bytes)} · ${escHtml((f.sys_created_on || '').slice(0,10))} · ${escHtml(f.sys_created_by?.display_value || f.sys_created_by || '')}</span>
        </div>
      </div>`).join('');
  } catch (e) {
    empty.textContent = 'Failed to load attachments: ' + e.message;
    empty.classList.remove('hidden');
  } finally {
    busy.classList.add('hidden');
  }
}

async function uploadAttachment(sysId, file) {
  const form = new FormData();
  form.append('table_name', 'sn_customerservice_case');
  form.append('table_sys_id', sysId);
  form.append('uploadFile', file, file.name);

  const r = await itsmRequest('/api/now/attachment/upload', {
    method: 'POST',
    body: form
  });

  if (r.status === 401) throw new Error('ITSM 세션 만료');
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    throw new Error(`업로드 ${r.status}: ${txt.slice(0, 200)}`);
  }

  return r.json();
}

// ── AI Insight ────────────────────────────────────────────────────────
async function runAiInsight() {
  if (!selectedCase) return;
  const lang = _uiLang;
  document.getElementById('aiBusy').classList.remove('hidden');
  document.getElementById('aiPlaceholder').classList.add('hidden');
  document.getElementById('aiStructured').classList.add('hidden');
  document.getElementById('btnAi').disabled = true;

  try {
    const r = await fetch(getAiInsightUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        caseNumber: selectedCase.number,
        shortDesc: selectedCase.short_description,
        state: selectedCase.state,
        priority: selectedCase.priority,
        assignedTo: selectedCase.assigned_to,
        account: selectedCase.account,
        component: selectedCase.u_app_component,
        incNumber: selectedCase.correlation_display || '',
        journal: selectedCase._journal || '',   // ← comments_and_work_notes 전문
        language: lang,
        format: 'structured'                     // 서버에 3항목 JSON + timeline 배열 요청
      })
    });
    if (!r.ok) throw new Error(`${t('aiServerError')}: ${r.status}`);
    const data = await r.json();
    console.log('[AI] raw insight type:', typeof data.insight, 'timeline:', Array.isArray(data.insight?.timeline) ? data.insight.timeline.length : 'N/A', 'customer_inquiry:', data.insight?.customer_inquiry?.slice?.(0,30));
    const s = parseAiStructured(data.insight);
    console.log('[AI] parsed customer_inquiry:', s.customer_inquiry?.slice(0,30), 'required_action:', s.required_action?.slice(0,30), 'timeline entries:', s.timeline.length, 'source_entry:', s.source_entry);
    _lastAiInsight = s;
    _lastAiLang = lang;
    if (selectedCase) selectedCase._aiTimeline = s.timeline;
    renderAiStructured(s, selectedCase?._journal);
    renderAiTimeline(s.timeline);
  } catch (e) {
    document.getElementById('aiPlaceholder').textContent = `${t('aiError')}: ${e.message}`;
    document.getElementById('aiPlaceholder').classList.remove('hidden');
  } finally {
    document.getElementById('aiBusy').classList.add('hidden');
    document.getElementById('btnAi').disabled = false;
  }
}

// AI 응답 → {customer_inquiry, current_state, required_action, source_entry, timeline:[{date,summary,actor}]}
//
// 2차 방어선(서버 normalizeInsight 와 동일 로직): BTP /api/ai/insight 가 전체 insight 를
// 한 문자열 필드(주로 current_state, 때로 customer_inquiry)에 JSON.stringify 로 통째로
// 재래핑해 반환하는 깨짐(1228483/2026)이 있다. 과거엔 그 필드를 "객체로 파싱"만 하고
// 바깥 필드로 재분배하지 않아, 렌더러가 그 객체를 다시 stringify 해 JSON 덩어리가 노출됐다.
// → 재래핑된 insight 를 감지해 바깥으로 승격(평탄화). 서버가 또 깨뜨려도 화면이 깨지지 않게.
const _INSIGHT_STRING_KEYS = ['customer_inquiry', 'current_state', 'required_action'];
function _looksLikeInsight(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const keys = ['customer_inquiry', 'current_state', 'required_action', 'timeline', 'source_entry'];
  return keys.filter(k => k in o).length >= 2; // 평문 오탐 방지: 스키마 키 2개 이상
}
function parseAiStructured(insight) {
  // insight 전체가 JSON 문자열이면 객체화, 평문이면 current_state 로.
  if (typeof insight === 'string') {
    const s = insight.trim();
    if (s.startsWith('{')) { try { insight = JSON.parse(s); } catch { insight = {}; } }
    else return { customer_inquiry: '', current_state: String(insight || ''), required_action: '', source_entry: null, timeline: [] };
  }
  if (!insight || typeof insight !== 'object' || Array.isArray(insight)) insight = {};

  // 문자열 필드가 재래핑된 insight 면 바깥을 그 객체로 교체. 중첩 대비 최대 4회.
  for (let i = 0; i < 4; i++) {
    let promoted = false;
    for (const k of _INSIGHT_STRING_KEYS) {
      const v = insight[k];
      if (typeof v !== 'string') continue;
      const trimmed = v.trim();
      if (!trimmed.startsWith('{')) continue;
      let parsed;
      try { parsed = JSON.parse(trimmed); } catch { continue; }
      if (_looksLikeInsight(parsed)) { insight = parsed; promoted = true; break; }
    }
    if (!promoted) break;
  }

  const str = (x) => (typeof x === 'string' ? x : (x == null ? '' : String(x)));
  return {
    customer_inquiry: str(insight.customer_inquiry),
    current_state: str(insight.current_state),
    required_action: str(insight.required_action),
    source_entry: (insight.source_entry && insight.source_entry.text) ? insight.source_entry : null,
    timeline: Array.isArray(insight.timeline) ? insight.timeline : []
  };
}

function renderAiStructured(s, journal) {
  const map = {
    customer_inquiry: s.customer_inquiry,
    current_state: s.current_state,
    required_action: s.required_action
  };

  // "원문" 박스는 AI가 고른 source_entry 가 아니라 저널 최신 1건으로 결정적 고정. (pickSourceEntry 참고)
  const sourceEntry = pickSourceEntry(journal, s.source_entry);
  document.querySelectorAll('#aiStructured .ai-block').forEach(block => {
    const key = block.dataset.key;
    const value = map[key];
    // 혹시라도 객체가 남아 오면(재래핑 미복원 등) JSON 원문 노출 대신 보기용으로. parseAiStructured 가 평탄화하므로 평상시엔 문자열.
    const displayValue = (value && typeof value === 'object') ? JSON.stringify(value, null, 2) : (value || '—');
    block.querySelector('.ai-block-body').textContent = displayValue;

    // current_state 블록은 원문 포함해서 복사
    if (key === 'current_state' && sourceEntry) {
      attachCopy(block.querySelector('.copy-btn'), () => {
        const rawText = `${sourceEntry.time} — ${sourceEntry.author} (${sourceEntry.type})\n${sourceEntry.text}`;
        return `${map[key] || ''}\n\n[${t('sourceEntryLabel')}]\n${rawText}`;
      });
    } else {
      attachCopy(block.querySelector('.copy-btn'), () => map[key] || '');
    }
  });

  // 최근 journal 원문 (current_state 블록 하단) — 저널 최신 1건(결정적). 폴백: AI source_entry.
  const rawEl = document.getElementById('aiLatestRaw');
  const rawText = document.getElementById('aiLatestRawText');
  const latest = sourceEntry;
  if (latest) {
    rawText.textContent = `${latest.time} — ${latest.author} (${latest.type})\n${latest.text}`;
    rawEl.classList.remove('hidden');
  } else {
    rawEl.classList.add('hidden');
  }

  document.getElementById('aiPlaceholder').classList.add('hidden');
  document.getElementById('aiStructured').classList.remove('hidden');
}

// 전체 복사 — HTML/평문 둘 다 클립보드에 쓰기 (hyperlink + 단락 포함)
function copyAiFull(s) {
  if (!s) return;
  const c = selectedCase;
  const snUrl = c ? `${ITSM_BASE}/now/cwf/agent/record/sn_customerservice_case/${c.sys_id}` : '';
  const corrDisp = c?.correlation_display || '';

  // HTML 버전
  const h = (t) => t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const nl2br = (t) => h(t).replace(/\n/g,'<br>');
  let html = '';
  if (c) {
    html += `<p><strong>${t('caseLabel')}:</strong> <a href="${h(snUrl)}">${h(c.number)}</a>`;
    if (corrDisp) html += ` / <strong>INC:</strong> ${h(corrDisp)}`;
    html += `<br><strong>${t('titleLabel')}:</strong> ${h(c.short_description)}<br><strong>${t('account')}:</strong> ${h(c.account)}<br><strong>${t('statusPriorityLabel')}:</strong> ${h(c.state)} / ${h(c.priority)}<br><strong>${t('assignedTo')}:</strong> ${h(c.assigned_to || '')}</p>`;
  }
  if (s.customer_inquiry) html += `<p><strong>${t('copyCustomerInquiry')}</strong><br>${nl2br(s.customer_inquiry)}</p>`;
  if (s.current_state)    html += `<p><strong>${t('copyCurrentState')}</strong><br>${nl2br(s.current_state)}</p>`;
  if (s.required_action)  html += `<p><strong>${t('copyRequiredAction')}</strong><br>${nl2br(s.required_action)}</p>`;
  if (Array.isArray(s.timeline) && s.timeline.length) {
    const rows = s.timeline.map(e => `<li><strong>${h(e.date||'')}</strong> (${h(e.actor||'')}) — ${h(e.summary||'')}</li>`).join('');
    html += `<p><strong>${t('copyTimeline2')}</strong><br><ul>${rows}</ul></p>`;
  }
  const latestEntry = pickSourceEntry(c?._journal, s.source_entry);
  if (latestEntry) {
    html += `<p><strong>[${t('sourceEntryLabel')}]</strong><br><em>${nl2br(`${latestEntry.time} — ${latestEntry.author} (${latestEntry.type})\n${latestEntry.text}`)}</em></p>`;
  }

  // 평문 버전
  const plain = aiFullText(s);

  try {
    navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' })
      })
    ]);
  } catch {
    navigator.clipboard.writeText(plain);
  }
}

// 전체 복사 텍스트 조립 — 케이스 메타 헤더 + 3항목 + 진행 타임라인 (고객/내부 전달용)
function aiFullText(s) {
  if (!s) return '';
  const c = selectedCase;
  const parts = [];
  if (c) {
    const snUrl = `${ITSM_BASE}/now/cwf/agent/record/sn_customerservice_case/${c.sys_id}`;
    const header = [
      `${t('caseLabel')}: ${c.number || ''} — ${c.short_description || ''}`,
      `${t('account')}: ${c.account || ''}`,
      `${t('statusPriorityLabel')}: ${c.state || ''} / ${c.priority || ''}`,
      `${t('assignedTo')}: ${c.assigned_to || ''}`,
      c.correlation_display ? `${t('incLabel')}: ${c.correlation_display}` : '',
      `ServiceNow: ${snUrl}`
    ].filter(Boolean).join('\n');
    parts.push(header);
  }
  parts.push(
    s.customer_inquiry && `${t('copyCustomerInquiry')}\n${s.customer_inquiry}`,
    s.current_state && `${t('copyCurrentState')}\n${s.current_state}`,
    s.required_action && `${t('copyRequiredAction')}\n${s.required_action}`
  );
  if (Array.isArray(s.timeline) && s.timeline.length) {
    const tl = s.timeline
      .map(e => `- ${e.date || ''} (${e.actor || ''}): ${e.summary || ''}`)
      .join('\n');
    parts.push(`${t('copyTimeline2')}\n${tl}`);
  }
  const latestEntry = pickSourceEntry(c?._journal, s.source_entry);
  if (latestEntry) {
    parts.push(`[${t('sourceEntryLabel')}]\n${latestEntry.time} — ${latestEntry.author} (${latestEntry.type})\n${latestEntry.text}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

function renderMemoHistory(journal) {
  const el = document.getElementById('memoHistory');
  if (!el) return;
  if (!journal || !myUserName) { el.classList.add('hidden'); return; }

  const INTERNAL_TYPES = ['Work notes', 'Additional work notes', 'Internal Info'];
  const EXTERNAL_TYPES = ['Additional comments', 'Customer comments', 'Comments'];

  const entries = parseJournal(journal).filter(e => {
    const isMe = e.author && myUserName && e.author.toLowerCase().includes(myUserName.split(' ')[0].toLowerCase());
    const isMemo = INTERNAL_TYPES.includes(e.type) || EXTERNAL_TYPES.includes(e.type);
    return isMe && isMemo && e.text.trim();
  });

  if (!entries.length) { el.classList.add('hidden'); return; }

  el.innerHTML = entries.map(e => {
    const isInternal = INTERNAL_TYPES.includes(e.type);
    const typeLabel = isInternal ? 'Internal' : 'External';
    const typeCls = isInternal ? 'internal' : 'external';
    return `<div class="memo-history-item">
      <div class="memo-history-head">
        <span class="memo-history-type ${typeCls}">${typeLabel}</span>
        <span class="memo-history-time">${escHtml(e.time)}</span>
      </div>
      <div class="memo-history-body">${escHtml(e.text.slice(0, 500))}${e.text.length > 500 ? '…' : ''}</div>
    </div>`;
  }).join('');
  el.classList.remove('hidden');
}

// ── Watch List 패널 ───────────────────────────────────────────────────
async function toggleWatchPanel() {
  const panel = document.getElementById('watchPanel');
  const isHidden = panel.classList.contains('hidden');
  if (isHidden) {
    panel.classList.remove('hidden');
    // ITSM에서 최신 watch_list 재조회 후 렌더
    if (selectedCase) {
      try {
        const w = await fetchWatchList(selectedCase.sys_id);
        syncWatchUi(selectedCase.sys_id, w);
      } catch (e) { /* 실패 시 기존값 사용 */ }
    }
    renderWatchMembers();
    document.getElementById('watchSearchInput').value = '';
    document.getElementById('watchSearchResults').classList.add('hidden');
    const inp = document.getElementById('watchSearchInput');
    inp.onkeyup = null;
    inp.oninput = debounceWatchSearch;
  } else {
    panel.classList.add('hidden');
  }
}

let _watchSearchTimer = null;
function debounceWatchSearch(e) {
  clearTimeout(_watchSearchTimer);
  const q = e.target.value.trim();
  if (q.length < 2) {
    document.getElementById('watchSearchResults').classList.add('hidden');
    return;
  }
  _watchSearchTimer = setTimeout(() => searchWatchUsers(q), 250);
}

function renderWatchMembers() {
  if (!selectedCase) return;
  if (!myEmail) { loadMyUser().then(renderWatchMembers); return; }
  const me = myWatchIdentity();
  // raw 미확보(패널 재조회 실패 등)면 display 를 raw 자리에 둔다 — 변경은 updateWatchList 가 항상 raw 재조회.
  const entries = pairWatchEntries(selectedCase.watch_list_raw ?? selectedCase.watch_list, selectedCase.watch_list);
  const mine = (e) => isMeWatchEntry(e.raw, me) || isMeWatchEntry(e.label, me);
  const iWatching = entries.some(mine);
  const others = entries.filter(e => !mine(e));
  const el = document.getElementById('watchMembers');
  el.innerHTML = `
    <div class="watch-me-row">
      <span class="watch-me-label">${t('watchMe')} (${escHtml(myEmail)})</span>
      <button class="watch-me-btn ${iWatching ? 'watching' : ''}" id="btnWatchMe">
        ${iWatching ? t('watchViewing') : t('watchAdding')}
      </button>
    </div>
    ${others.map(e => `
      <div class="watch-member-row">
        <span class="watch-member-email">${escHtml(e.label)}</span>
        <button class="watch-remove-btn" data-raw="${escHtml(e.raw)}" data-label="${escHtml(e.label)}" title="${t('watchRemove')}">✕</button>
      </div>`).join('')}
    ${!iWatching && !others.length ? `<div class="watch-empty">${t('watchNoOne')}</div>` : ''}`;

  document.getElementById('btnWatchMe').onclick = async () => {
    await toggleWatchSelf();
    renderWatchMembers();
  };
  el.querySelectorAll('.watch-remove-btn').forEach(btn => {
    btn.onclick = async () => {
      await removeFromWatchList(btn.dataset.raw, btn.dataset.label);
      renderWatchMembers();
    };
  });
}

async function toggleWatchSelf() {
  if (!myEmail) { await loadMyUser(); if (!myEmail) return; }
  const me = myWatchIdentity();
  const mine = (e) => isMeWatchEntry(e.raw, me) || isMeWatchEntry(e.label, me);
  await updateWatchList(selectedCase.sys_id, (entries) => entries.some(mine)
    ? entries.filter(e => !mine(e)).map(e => e.raw)
    : [...entries.map(e => e.raw), myUserId || myEmail]);
}

// key = 렌더 시점의 raw(또는 raw 미확보 시 label). 재조회한 raw/label 어느 쪽과 같아도 제거.
async function removeFromWatchList(key, label) {
  await updateWatchList(selectedCase.sys_id, (entries) =>
    entries.filter(e => e.raw !== key && e.label !== key && !(label && e.label === label)).map(e => e.raw));
}

// user = { sysId, email, name } (검색 결과). 참조로 남도록 sys_id 우선, 없으면 이메일.
async function addToWatchList(user) {
  const u = typeof user === 'string' ? { email: user } : (user || {});
  const val = u.sysId || u.email;
  if (!val) return;
  await updateWatchList(selectedCase.sys_id, (entries) =>
    entries.some(e => isMeWatchEntry(e.raw, u) || isMeWatchEntry(e.label, u)) ? null : [...entries.map(e => e.raw), val]);
}

async function searchWatchUsers(q) {
  const resultsEl = document.getElementById('watchSearchResults');
  resultsEl.innerHTML = `<div class="watch-searching">${t('watchSearching')}</div>`;
  resultsEl.classList.remove('hidden');
  try {
    const data = await itsmFetch(
      `/api/now/table/sys_user?sysparm_query=active=true^nameLIKE${encodeURIComponent(q)}^ORemailLIKE${encodeURIComponent(q)}&sysparm_fields=sys_id,name,email&sysparm_limit=8&sysparm_display_value=true`
    );
    const users = data?.result || [];
    if (!users.length) {
      resultsEl.innerHTML = `<div class="watch-searching">${t('watchNoResult')}</div>`;
      return;
    }
    const entries = pairWatchEntries(selectedCase.watch_list_raw ?? selectedCase.watch_list, selectedCase.watch_list);
    resultsEl.innerHTML = users.map(u => {
      const email = getStr(u.email);
      const name = getStr(u.name);
      const ident = { sysId: getStr(u.sys_id), email, name };
      const already = entries.some(e => isMeWatchEntry(e.raw, ident) || isMeWatchEntry(e.label, ident));
      return `<div class="watch-result-row ${already ? 'already' : ''}" data-email="${escHtml(email)}">
        <div class="watch-result-info">
          <span class="watch-result-name">${escHtml(name)}</span>
          <span class="watch-result-email">${escHtml(email)}</span>
        </div>
        <button class="watch-add-btn" ${already ? 'disabled' : ''} data-email="${escHtml(email)}" data-sysid="${escHtml(ident.sysId)}" data-name="${escHtml(name)}">
          ${already ? '✓' : t('watchAddBtn')}
        </button>
      </div>`;
    }).join('');
    resultsEl.querySelectorAll('.watch-add-btn:not([disabled])').forEach(btn => {
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = t('watchAdding2');
        await addToWatchList({ sysId: btn.dataset.sysid, email: btn.dataset.email, name: btn.dataset.name });
        btn.textContent = '✓';
        renderWatchMembers();
      };
    });
  } catch (e) {
    resultsEl.innerHTML = `<div class="watch-searching">${t('watchFailed')}: ${escHtml(e.message)}</div>`;
  }
}

// ── MCC Escalation 모달 ───────────────────────────────────────────────
const mccSubmissionsInFlight = new Set();

async function ensureMccCaseDetail(c) {
  if (!c._detailPromise && !c._detail) c._detailPromise = loadCaseDetail(c);
  if (c._detailPromise) await c._detailPromise;
  if (!selectedCase || selectedCase.sys_id !== c.sys_id) throw new Error('Selected case changed');
  if (!c._detail || c._detailError) throw new Error(`MCC case detail unavailable: ${c._detailError || 'load failed'}`);
  if (c.mcc_escalated) throw new Error('MCC escalation already exists for this case');
}

function buildMccEvidence(c) {
  const detail = c._detail || {};
  return {
    caseNumber: c.number, shortDesc: c.short_description, state: c.state,
    priority: c.priority, assignedTo: c.assigned_to, account: c.account,
    component: c.u_app_component, journal: c._journal || '',
    description: getStr(detail.description),
    existingBusinessImpact: getStr(detail.business_impact) || getStr(detail.u_business_impact),
    assignmentGroup: getStr(detail.assignment_group), createdAt: c.sys_created_on || getStr(detail.sys_created_on),
    goLiveDate: getStr(detail.u_go_live_date), plannedCloseDate: getStr(detail.u_planned_close_date),
    plannedServiceStartDate: getStr(detail.u_planned_service_start_date),
    additionalContext: c._mccAdditionalContext || '',
    requestedActions: MccCore.normalizeActions()
  };
}

async function generateMccFields(c) {
  await ensureMccCaseDetail(c);
  const response = await fetch(getMccGenerateUrl(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildMccEvidence(c))
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(`MCC draft ${response.status}: ${data.error || 'generation failed'}`);
  if (!selectedCase || selectedCase.sys_id !== c.sys_id) throw new Error('Selected case changed');
  return parseMccFields(data.fields || data.insight, c);
}

function configureMccActions(c) {
  const checkbox = document.getElementById('mccVeryHigh');
  const alreadyVeryHigh = String(c.priority_code || c._detail?.priority?.value || '') === '1';
  checkbox.disabled = alreadyVeryHigh;
  checkbox.title = alreadyVeryHigh ? 'The case is already Very High' : '';
  if (alreadyVeryHigh) checkbox.checked = false;
}

async function openMccModal() {
  if (!selectedCase) return;
  const c = selectedCase;

  // 이미 에스컬레이션 존재 시 안내 후 종료 (확장 popup에선 alert이 안 떠서 토스트로)
  if (c.mcc_escalated) {
    showToast(`${c.number} ${t('mccAlreadyEscalated')}`, 'info');
    return;
  }

  // 모달 생성
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <span>⚡ MCC Escalation — ${escHtml(c.number)}</span>
        <button class="modal-close" id="mccClose">✕</button>
      </div>
      <div class="modal-body">
        <div id="mccGenerating" class="modal-generating">${t('mccGenerating')}</div>
        <div id="mccForm" class="hidden">
          <div class="modal-options" id="mccTypeOptions">
            <div class="modal-opt-label">Type of Request</div>
            <label class="modal-opt-radio"><input type="radio" name="mccType" value="CIM_TBE_Request" checked> ${escHtml(MccCore.ESCALATION_TYPES.CIM_TBE_Request)}</label>
            <label class="modal-opt-radio"><input type="radio" name="mccType" value="CCM_Request"> ${escHtml(MccCore.ESCALATION_TYPES.CCM_Request)}</label>
          </div>
          <div class="modal-field">
            <label>Request Title *</label>
            <input type="text" id="mccTitle" style="font-size:12px;">
          </div>
          <div class="modal-field">
            <label>Business Impact *</label>
            <textarea id="mccBi" rows="3"></textarea>
          </div>
          <div class="modal-field">
            <label>Affected Business Process *</label>
            <textarea id="mccProcess" rows="2"></textarea>
          </div>
          <div class="modal-field">
            <label>How They Are Affected *</label>
            <textarea id="mccAffected" rows="2"></textarea>
          </div>
          <div class="modal-field">
            <label>Upcoming Due Dates</label>
            <input type="text" id="mccDue">
          </div>
          <div class="modal-field">
            <label>Strategic Involvement</label>
            <textarea id="mccStrategic" rows="2"></textarea>
          </div>
          <div class="modal-field">
            <label>Already Involved Parties</label>
            <textarea id="mccParties" rows="2"></textarea>
          </div>
          <div class="modal-options" id="mccActionOptions">
            <div class="modal-opt-label">${t('mccExpectedAction')}</div>
            <label class="modal-opt-radio"><input type="checkbox" id="mccAssignProcessor" checked> Assign Processor</label>
            <label class="modal-opt-radio"><input type="checkbox" id="mccSpeedup"> Speed Up</label>
            <label class="modal-opt-radio"><input type="checkbox" id="mccVeryHigh"> Raise Priority to Very High</label>
          </div>
        </div>
      </div>
      <div id="mccFooter" class="modal-footer hidden">
        <button class="btn-ghost btn-sm" id="mccCancel">${t('mccCancel')}</button>
        <button class="btn-danger" id="mccSubmit">${t('mccSubmit')}</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  let cancelled = false;
  backdrop._mccAbortController = new AbortController();
  const closeModal = () => {
    cancelled = true;
    backdrop._mccAbortController.abort(new Error('MCC modal closed'));
    backdrop.remove();
  };

  document.getElementById('mccClose').onclick = closeModal;
  document.getElementById('mccCancel')?.addEventListener('click', closeModal);
  backdrop.addEventListener('click', e => { if (e.target === backdrop) closeModal(); });

  // AI로 내용 생성
  try {
    const fields = await generateMccFields(c);
    if (cancelled) return;
    fillMccForm(fields);
  } catch (e) {
    if (cancelled) return;
    // Keep the error visible. Manual entry remains possible without invented impact/dates.
    showToast(`MCC draft unavailable: ${e.message}`, 'error');
    fillMccForm({
      title: `[${c.priority}] ${c.number} — ${c.account}: ${c.short_description.slice(0, 80)}`,
      businessImpact: '',
      affectedProcess: '',
      howAffected: '',
      dueDates: '',
      strategicInvolvement: '',
      involvedParties: c.assigned_to || ''
    });
  }

  if (cancelled) return;
  configureMccActions(c);
  document.getElementById('mccGenerating').classList.add('hidden');
  document.getElementById('mccForm').classList.remove('hidden');
  document.getElementById('mccFooter').classList.remove('hidden');

  document.getElementById('mccSubmit').onclick = () => submitMcc(c, backdrop);
  // 🔧 2026-12-16: Type of Request — CCM(Critical Customer Management)은 포털처럼 Expected Action 을 숨긴다(제출 시 전부 false).
  backdrop.querySelectorAll('input[name="mccType"]').forEach(r => r.addEventListener('change', () => {
    const type = backdrop.querySelector('input[name="mccType"]:checked')?.value;
    document.getElementById('mccActionOptions').classList.toggle('hidden', type === 'CCM_Request');
  }));
}

function parseMccFields(data, c) {
  // data가 이미 객체면 그대로 매핑
  const json = typeof data === 'object' && data !== null ? data
    : (() => { try { return JSON.parse(data); } catch { return null; } })();
  if (json) {
    const validated = MccCore.validateFields({ ...json, request_title: json.request_title || json.title });
    const fields = {
      title: validated.request_title,
      businessImpact: validated.business_impact,
      affectedProcess: validated.affected_business_process,
      howAffected: validated.how_they_are_affected,
      dueDates: validated.upcoming,
      strategicInvolvement: validated.strategic_involvement,
      involvedParties: validated.already_involved_parties
    };
    return fields;
  }
  throw new Error('MCC draft is not valid JSON');
}

function stripHtml(html) {
  return (html || '').replace(/<[^>]*>/g, '').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').trim();
}

function fillMccForm(f) {
  document.getElementById('mccTitle').value = f.title || '';
  document.getElementById('mccBi').value = stripHtml(f.businessImpact || '');
  document.getElementById('mccProcess').value = f.affectedProcess || '';
  document.getElementById('mccAffected').value = f.howAffected || '';
  document.getElementById('mccDue').value = f.dueDates || '';
  document.getElementById('mccStrategic').value = f.strategicInvolvement || '';
  document.getElementById('mccParties').value = f.involvedParties || '';
}

function parseMccValidation(raw) {
  return MccCore.assertPreflightResult(MccCore.parsePreflightAnswer(raw));
}

function getMccRecord(data) {
  const result = data && data.result;
  if (!result || typeof result.number !== 'string' || !/^(?:ESC|RITM)\d+$/i.test(result.number) || !getReferenceId(result.sys_id)) {
    throw new Error('MCC submission response has no confirmed escalation identifiers');
  }
  return result;
}

async function submitMcc(c, backdrop) {
  const btn = document.getElementById('mccSubmit');
  btn.disabled = true;
  btn.textContent = t('mccSubmitting');
  let postStarted = false;
  let ownsInFlight = false;
  let persistedClaim = false;
  let confirmedRecord = null;
  const stateKey = `mccSubmit:${c.sys_id}`;
  const signal = backdrop._mccAbortController?.signal;
  const checkContext = () => {
    signal?.throwIfAborted();
    if (selectedCase && selectedCase.sys_id !== c.sys_id) throw new Error('Selected case changed');
  };
  try {
    checkContext();
    if (c._mccSubmissionUnknown) throw new Error('MCC submission result is unknown. Check this case in ITSM before submitting again.');
    if (mccSubmissionsInFlight.has(c.sys_id)) throw new Error('MCC submission is already in progress for this case');
    if (!getReferenceId(c.sys_id)) throw new Error('MCC case identifier is missing');
    if (c.mcc_escalated) throw new Error('MCC escalation already exists for this case');
    if (c._detailError) throw new Error(`MCC case detail unavailable: ${c._detailError}`);
    mccSubmissionsInFlight.add(c.sys_id); ownsInFlight = true;
    // Snapshot exactly the form the user reviewed, before any asynchronous request.
    const fields = MccCore.validateFields({
      request_title: document.getElementById('mccTitle').value,
      business_impact: document.getElementById('mccBi').value,
      affected_business_process: document.getElementById('mccProcess').value,
      how_they_are_affected: document.getElementById('mccAffected').value,
      upcoming: document.getElementById('mccDue').value,
      strategic_involvement: document.getElementById('mccStrategic').value,
      already_involved_parties: document.getElementById('mccParties').value
    });
    const mccType = MccCore.normalizeEscalationType(document.querySelector('input[name="mccType"]:checked')?.value);
    const actions = mccType === 'CCM_Request' ? { assignProcessor: false, speedup: false, veryHigh: false } : {
      assignProcessor: document.getElementById('mccAssignProcessor').checked,
      speedup: document.getElementById('mccSpeedup').checked,
      veryHigh: document.getElementById('mccVeryHigh').checked
    };
    const evidence = buildMccEvidence(c);
    const saved = (await browserAPI.storage.local.get(stateKey))[stateKey];
    checkContext();
    if (saved) {
      c._mccSubmissionUnknown = saved.status !== 'submitted';
      throw new Error(`MCC submission is already recorded${saved.number ? `: ${saved.number}` : ' or its result is unknown'}. Check this case in ITSM before submitting again.`);
    }
    if (actions.veryHigh) {
      const current = await itsmRequest(`/api/now/table/sn_customerservice_case/${c.sys_id}?sysparm_fields=priority&sysparm_display_value=all`, { signal });
      const priority = (await current.json()).result?.priority;
      const rawPriority = typeof priority === 'object' && priority !== null ? priority.value : priority;
      if (!/^[1-4]$/.test(String(rawPriority || ''))) throw new Error('Current case priority is unavailable. Reopen the draft and review before submitting.');
      c.priority_code = String(rawPriority); c.priority = getStr(priority);
      checkContext();
      if (c.priority_code === '1') throw new Error('The case is already Very High. Reopen the draft to review its actions before submission.');
    }
    let accountSysId = getReferenceId(c.account_sys_id);
    if (!accountSysId) {
      const response = await itsmRequest(`/api/now/table/sn_customerservice_case/${c.sys_id}?sysparm_fields=account&sysparm_display_value=false`, { signal });
      accountSysId = getReferenceId((await response.json()).result?.account);
    }
    checkContext();
    if (!accountSysId) throw new Error('MCC account identifier is missing');
    const draft = { escalationType: mccType, caseSysId: c.sys_id, accountSysId,
      priority: c.priority_code || c.priority, fields, actions, dates: evidence };
    const body = MccCore.buildSubmitPayload(draft);
    const qs = new URLSearchParams({
      sysparm_processor: 'SAP_MCC_SOS_RP_Utils', sysparm_scope: 'x_sapda_mccsos_app',
      sysparm_name: 'validateFormOnSubmission', ...MccCore.buildValidateParams(draft),
      sysparm_exclude_reference_link: 'true'
    });
    const existsQuery = new URLSearchParams({
      sysparm_processor: 'SAP_MCC_SOS_RP_Utils', sysparm_scope: 'x_sapda_mccsos_app',
      sysparm_name: 'escalation_exists_check', sysparm_case_id: c.sys_id,
      sysparm_exclude_reference_link: 'true'
    });
    const exists = await itsmRequest(`/xmlhttp.do?${existsQuery}`, { signal });
    parseMccValidation(await exists.text());
    checkContext();
    const validation = await itsmRequest(`/xmlhttp.do?${qs}`, { signal });
    parseMccValidation(await validation.text());
    checkContext();
    // Persist before dispatch so closing/reopening Safari cannot replay an unknown POST.
    await browserAPI.storage.local.set({ [stateKey]: { status: 'submitting', startedAt: Date.now() } });
    persistedClaim = true;
    checkContext();
    const response = await itsmRequest(`/api/sn_sc/v1/servicecatalog/items/${MCC_CATALOG_SYS_ID}/submit_producer`, {
      method: 'POST', signal,
      beforeSend: () => { checkContext(); postStarted = true; },
      headers: { 'Content-Type': 'application/json',
        'X-Transaction-Source': `Interface=Web,Interface-Name=MCCSOS,Interface-Type=Service Portal,Interface-SysID=${MCC_PORTAL_ID}` },
      body: JSON.stringify(body)
    });
    let record;
    try { record = getMccRecord(await response.json()); }
    catch (error) { error.ambiguousWrite = true; throw error; }
    confirmedRecord = record;
    c.mcc_escalated = true;
    try {
      await browserAPI.storage.local.set({ [stateKey]: { status: 'submitted', number: record.number, sysId: record.sys_id } });
    } catch (error) { console.warn('[CSM] MCC receipt persistence failed; dispatch claim retained:', error); }
    if (selectedCase && selectedCase.sys_id === c.sys_id) selectedCase.mcc_escalated = true;
    const item = document.querySelector(`.case-item[data-sysid="${c.sys_id}"]`);
    if (item && !item.querySelector('.mcc-badge')) {
      const badges = item.querySelector('.case-badges');
      const badge = document.createElement('span');
      badge.className = 'mcc-badge'; badge.textContent = '⚡ MCC';
      badges.insertBefore(badge, badges.querySelector('.watch-btn'));
    }
    backdrop.remove();
    showToast(`${t('mccSuccess')}: ${record.number}`, 'success');
  } catch (error) {
    if (confirmedRecord) {
      btn.disabled = true;
      showToast(`${t('mccSuccess')}: ${confirmedRecord.number}`, 'success');
      console.warn('[CSM] MCC submitted; result display failed:', error);
      return;
    }
    if (postStarted) {
      c._mccSubmissionUnknown = true;
      try { await browserAPI.storage.local.set({ [stateKey]: { status: 'unknown', startedAt: Date.now() } }); }
      catch (saveError) { console.warn('[CSM] MCC uncertain result persistence failed; dispatch claim retained:', saveError); }
    } else if (persistedClaim) {
      // An aborted modal/context check before dispatch is a known unsent request.
      try { await browserAPI.storage.local.remove(stateKey); }
      catch (saveError) { console.warn('[CSM] MCC unsent dispatch claim retained:', saveError); }
    }
    btn.disabled = !!c._mccSubmissionUnknown;
    btn.textContent = t('mccSubmit');
    showToast(`${t('mccFailed')}: ${error.message}${c._mccSubmissionUnknown ? ' Check the case in ITSM before retrying; the request may already exist.' : ''}`, 'error');
    console.error('[CSM] MCC submission failed:', error);
  } finally {
    if (ownsInFlight) mccSubmissionsInFlight.delete(c.sys_id);
  }
}

// ── 자동완성 ─────────────────────────────────────────────────────────
let acTimer = null;
// 자동완성 드롭다운 클릭 위임 핸들러(순수·주입형). init 에서 #autocomplete 에 1회 바인딩.
//   개별 항목 리스너 대신 위임 → handleAccountInput 의 innerHTML 재설정에도 리스너가 안 깨진다.
//   deps: { getAc, getInput, searchUnified, searchCaseDirectly, doSearch }
function handleAutocompleteClick(target, deps) {
  const item = target && target.closest && target.closest('.autocomplete-item');
  if (!item) return; // 항목 밖 클릭 → no-op(드롭다운 유지)
  const ac = deps.getAc();
  if (ac && ac.classList) ac.classList.add('hidden');
  if (item.classList.contains('autocomplete-unified')) {
    const q = item.dataset.q || '';
    if (item.dataset.direct === '1') deps.searchCaseDirectly(q); // 케이스 직접 조회
    else deps.searchUnified(q);                                   // 통합검색
  } else {
    const cleanName = (item.dataset.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    const input = deps.getInput();
    if (input) input.value = cleanName;
    deps.doSearch([item.dataset.crmid], cleanName);              // 고객사 후보 선택
  }
}

async function handleAccountInput(e) {
  const q = e.target.value.trim();
  const ac = document.getElementById('autocomplete');
  clearTimeout(acTimer);
  if (q.length < 2) { ac.classList.add('hidden'); return; }

  const isCasePattern = /^CS\d{6,}/i.test(q) || /^\d+\/\d{4}$/.test(q) || /^\d{14,}$/.test(q);

  // 명확한 케이스 번호 패턴 (CS접두사, 연도형, 14자리+)
  if (isCasePattern) {
    const rect = e.target.getBoundingClientRect();
    ac.style.top = (rect.bottom + 4) + 'px';
    ac.style.left = rect.left + 'px';
    ac.style.width = rect.width + 'px';
    // data-direct="1": 위임 핸들러(handleAutocompleteClick)가 searchCaseDirectly 로 분기하는 표식.
    ac.innerHTML = `<div class="autocomplete-item autocomplete-unified" data-q="${escHtml(q)}" data-direct="1">
      <div class="autocomplete-name">🔍 <strong>${escHtml(q)}</strong> ${t('searchDirectLabel')}</div>
      <div class="autocomplete-id">${t('searchDirectHint')}</div>
    </div>`;
    ac.classList.remove('hidden');
    // 개별 리스너 없음 — init 의 ac 위임 리스너가 처리(innerHTML 재설정에도 안 깨짐).
    return;
  }

  // 숫자 또는 텍스트 → 통합검색 힌트 즉시 표시 + 고객사명 실시간 검색
  const rect = e.target.getBoundingClientRect();
  ac.style.top = (rect.bottom + 4) + 'px';
  ac.style.left = rect.left + 'px';
  ac.style.width = rect.width + 'px';

  // 즉시: 통합검색 힌트 (data-direct 없음 → 위임 핸들러가 searchUnified 로 분기)
  ac.innerHTML = `<div class="autocomplete-item autocomplete-unified" data-q="${escHtml(q)}">
    <div class="autocomplete-name">🔍 <strong>${escHtml(q)}</strong> ${t('searchUnifiedLabel')}</div>
    <div class="autocomplete-id">${t('searchUnifiedHint')}</div>
  </div>`;
  ac.classList.remove('hidden');
  // 개별 리스너 없음 — init 의 ac 위임 리스너가 처리. 아래에서 고객사 후보를 innerHTML 로 덧그려도 안 깨짐.

  // 텍스트 입력 시: 고객사명 실시간 후보도 추가
  if (!/^\d+$/.test(q)) {
    acTimer = setTimeout(async () => {
      try {
        const path = `/api/now/table/customer_account?sysparm_query=nameCONTAINS${encodeURIComponent(q)}^ORDERBYDESCu_sap_crm_bp_number&sysparm_fields=name,number,u_sap_crm_bp_number&sysparm_exclude_reference_link=true`;
        const resp = await new Promise((resolve, reject) => {
          itsmFetch(path).then(resolve).catch(reject);
        });
        if (document.getElementById('accountInput').value.trim() !== q) return;
        const results = (resp?.result || [])
          .sort((a, b) => (b.u_sap_crm_bp_number ? 1 : 0) - (a.u_sap_crm_bp_number ? 1 : 0));
        if (!results.length) return;

        const itemsHtml = results.map(a => {
          const crmId = a.u_sap_crm_bp_number || a.number || '';
          const erpId = a.number || '';
          const name = a.name || '';
          const crmStr = crmId.replace(/^0+/, '');
          const erpStr = erpId.replace(/^0+/, '');
          const idDisplay = crmId !== erpId && crmStr && erpStr
            ? `<span class="id-label">CRM</span> ${crmStr} <span class="id-sep">·</span> <span class="id-label">ERP</span> ${erpStr}`
            : `<span class="id-label">ERP</span> ${erpStr}`;
          const displayName = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
          return `<div class="autocomplete-item" data-crmid="${escHtml(crmId)}" data-erpid="${escHtml(erpId)}" data-name="${escHtml(name)}">
            <div class="autocomplete-name">${escHtml(displayName)}</div>
            <div class="autocomplete-id">${idDisplay}</div>
          </div>`;
        }).join('');

        // 통합검색 힌트 아래에 고객사 후보 추가. innerHTML 재설정으로 통합검색 항목 노드가 새로 생겨도
        //   리스너는 ac 위임이라 안 깨진다(과거엔 여기서 개별 리스너가 소실돼 통합검색 클릭 무반응이었음).
        const existing = ac.innerHTML;
        ac.innerHTML = existing + itemsHtml;
        // 개별 리스너 없음 — 각 항목의 data-crmid/data-name 을 init 의 ac 위임 핸들러가 읽어 doSearch.
      } catch { /* 무시 */ }
    }, 300);
  }
}

// ── 초기화 ────────────────────────────────────────────────────────────
async function init() {
  // 🔧 2026-12-08: 언어를 init 맨 앞에서 적용 — 뒤쪽 await/예외와 무관하게 상단 검색창·필터·탭 라벨이 현재 언어로
  //   (iOS 에서 언어 적용이 init 후반이라 중국어 설정인데 상단이 한국어로 남던 문제).
  await new Promise(res => {
    setTimeout(res, 1500); // 저장소 콜백이 안 와도 init 은 계속(최대 1.5초)
    try {
      browserAPI.storage.local.get('uiLang', (st) => {
        try {
          if (!_uiLangUserSet) {
            _uiLang = (st && st.uiLang) || detectBrowserLang();
            const sel = document.getElementById('uiLangSelect');
            if (sel) sel.value = _uiLang;
            applyI18n();
          }
        } catch (_) {}
        res();
      });
    } catch (_) { res(); }
  });
  // ── 팀 설정 로드 (owners, aiBase, one360CacheToken) ────────────────
  await new Promise(resolve => {
    browserAPI.storage.local.get(['owners', 'aiBase', 'one360CacheToken', 'ownersVersion', 'ownersSystemIds'], (st) => {
      const { owners, aiBase, one360CacheToken, ownersVersion, ownersSystemIds } = st || {};
      const hasStored = Array.isArray(owners); // [](의도적 비움)와 undefined(최초) 구분 — length 로 "없음" 판정 금지.
      console.log('[CSM] storage.get owners:', hasStored ? `${owners.length}명` : 'none', 'ver:', ownersVersion ?? 'none');
      if (aiBase) _aiBase = aiBase;
      if (typeof one360CacheToken === 'string') _one360CacheToken = one360CacheToken; // 🚨 값 로그 금지
      // storage 재저장 헬퍼: 콜백 에러체크(saveOwners 와 대칭).
      const persist = (obj) => new Promise(res => browserAPI.storage.local.set(obj, () => {
        if (browserAPI.runtime.lastError) console.error('[CSM] owners persist 실패:', browserAPI.runtime.lastError.message);
        res();
      }));
      const snapOf = () => { const s = {}; DEFAULT_OWNERS.forEach(o => { s[o.key] = [...o.ids]; }); return s; };

      let writeP = Promise.resolve();
      if (!hasStored) {
        // 진짜 최초(키 없음) → 코드 기본값 + 버전/스냅샷 기록.
        _owners = DEFAULT_OWNERS.map(o => ({ ...o, ids: [...o.ids] }));
        writeP = persist({ owners: _owners, ownersVersion: OWNERS_VERSION, ownersSystemIds: snapOf() });
      } else if ((ownersVersion || 0) >= OWNERS_VERSION) {
        _owners = owners; // 최신 버전 → storage 그대로(빈 배열도 존중).
      } else {
        // 구버전 → 병합 마이그레이션(시스템 추가/제거 반영 + 사용자 추가분 유지). 재저장 + 버전 갱신.
        const { owners: merged, systemIds } = mergeOwners(DEFAULT_OWNERS, owners, ownersSystemIds || null);
        _owners = merged;
        writeP = persist({ owners: merged, ownersVersion: OWNERS_VERSION, ownersSystemIds: systemIds });
        console.log('[CSM] owners 병합 마이그레이션 v' + (ownersVersion || 0) + '→v' + OWNERS_VERSION + ', count:', merged.length);
      }
      writeP.then(resolve);
    });
  });
  renderOwnerTabs();

  // background에서 push하는 SSO 부트스트랩 단계를 진행상태 바에 표시
  const BOOTSTRAP_STEPS = {
    sso_start:   () => t('ssoStart'),
    sso_idp:     () => t('ssoIdp'),
    itsm_return: () => t('itsmReturn'),
  };
  browserAPI.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'BOOTSTRAP_STATUS' && BOOTSTRAP_STEPS[msg.step]) {
      setProgress(BOOTSTRAP_STEPS[msg.step]());
    }
  });

  // 세션 확보(init-session.js CSMSession) 단계를 진행 바에 직접 표시.
  // 왜: popup과 같은 window라 runtime.sendMessage 왕복 없이 콜백으로 바로 받는다. 세션 확보는
  // Safari 상태에 의존해 길게는 90초라, 이 콜백이 없으면 그동안 스켈레톤만 떠서 "멈춘 듯" 보인다.
  // msgKey가 빈 문자열('done'/'failed')이면 메시지를 지운다. 로딩 뷰가 아닐 땐 조용히 무시(헛 표시 방지).
  if (window.CSMSession && window.CSMSession.setProgressReporter) {
    window.CSMSession.setProgressReporter((key, msgKey) => {
      if (_currentView !== 'loading') return;
      setProgress(msgKey ? t(msgKey) : '');
    });
  }

  // #2: 시작 시 loadMyUser()를 호출하지 않는다. loadMyUser는 itsmFetch→ensureSession('itsm')을
  //   선제로 돌려, ONE360만 보려고 연 재오픈에서도 ITSM 세션 확보를 시작하고(활성 탭이 ONE360면
  //   redirect 못 걸고) 다른 패널의 로그인 흐름과 경쟁하게 만든다. 내 사용자 정보가 실제로 필요한
  //   ITSM 기능 진입 시점(watchlist 등, 이미 해당 지점들에 loadMyUser 호출 존재)에만 lazy 로 부른다.
  loadFavourites();
  loadSeenStates();

  // ── UI 언어 초기화 ────────────────────────────────────────────────
  browserAPI.storage.local.get('uiLang', ({ uiLang }) => {
    if (_uiLangUserSet) return; // 사용자가 이미 바꿨으면 유지
    _uiLang = uiLang || detectBrowserLang();
    document.getElementById('uiLangSelect').value = _uiLang;
    applyI18n();
  });
  // UI 언어 변경 → AI 캐시 무효화 후 재실행
  document.getElementById('uiLangSelect').addEventListener('change', () => {
    _uiLang = document.getElementById('uiLangSelect').value;
    _uiLangUserSet = true;
    // 🔧 Codex MEDIUM: 보고 있는 cACV/Consumption 을 새 언어로 다시 그린다(차트 문구 + AI Insight 새 언어로 재요청).
    //   과거엔 진행 중 Insight 가 언어 가드로 버려져 "생성 중…" 에 멈췄다.
    try {
      if (_selectedAccount && _accountDetailTab === 'cacv' && _cacvAll) renderCACV();
      else if (_selectedAccount && _accountDetailTab === 'consumption' && _consumptionAll) renderConsumption();
      else if (_selectedAccount && _accountDetailTab === 'ai360' && _ai360All) renderAI360();
    } catch (_) {}
    browserAPI.storage.local.set({ uiLang: _uiLang });
    applyI18n();
    // 🔧 Codex LOW: Downtime 문구는 기간 옵션 라벨(applyI18n 이 갱신)을 쓰므로 그 뒤에 재렌더
    try { if (_selectedAccount && _accountDetailTab === 'downtime' && _downtimeAll) renderDowntime(); } catch (_) {}
    if (selectedCase && _lastAiLang !== _uiLang) {
      _lastAiInsight = null;
      _lastAiLang = null;
      runAiInsight();
    }
  });


  // ── 설정 패널 ────────────────────────────────────────────────────
  const settingsPanel = document.getElementById('settingsPanel');
  document.getElementById('btnSettings').onclick = (e) => {
    e.stopPropagation();
    settingsPanel.classList.toggle('hidden');
  };
  document.getElementById('btnSettingsClose').onclick = () => {
    settingsPanel.classList.add('hidden');
  };
  document.addEventListener('click', (e) => {
    if (!settingsPanel.classList.contains('hidden') &&
        !e.target.closest('#settingsPanel') &&
        !e.target.closest('#btnSettings') &&
        !e.target.closest('#ownerEditorModal')) {
      settingsPanel.classList.add('hidden');
    }
  });

  // AI URL 입력 초기값 표시
  document.getElementById('settingsAiUrl').value = _aiBase === DEFAULT_AI_BASE ? '' : _aiBase;
  document.getElementById('settingsAiUrl').placeholder = DEFAULT_AI_BASE;
  // ONE360 캐시 토큰(secure 입력). 저장된 토큰이 있으면 입력란에 복원(원문 로그 금지).
  const cacheTokenInput = document.getElementById('settingsOne360CacheToken');
  if (cacheTokenInput) cacheTokenInput.value = _one360CacheToken || '';

  initTeamSettings();

  // ── 테마 ─────────────────────────────────────────────────────────
  function applyTheme(theme) {
    if (theme === 'light') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === theme);
    });
  }

  browserAPI.storage.local.get('theme', ({ theme }) => {
    applyTheme(theme || 'light');
  });

  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.onclick = () => {
      const theme = btn.dataset.theme;
      applyTheme(theme);
      browserAPI.storage.local.set({ theme });
    };
  });

  // ── 시작 탭 설정 ──────────────────────────────────────────────────
  // startTab 저장값: 'all' | 'favourite' | 'owner:N' (N = _owners 인덱스)

  function applyStartTab(key) {
    document.querySelectorAll('.start-tab-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.key === key));
  }

  browserAPI.storage.local.get('startTab', async ({ startTab }) => {
    const key = startTabToOwnerKey(startTab);
    applyStartTab(key);
    document.querySelectorAll('.owner-tab').forEach(t => t.classList.remove('active'));
    const tab = document.querySelector(`.owner-tab[data-key="${key}"]`);
    if (tab) tab.classList.add('active');
    selectedOwnerKey = key;

    // 시작 탭 렌더링 완료까지 대기 (Notifications 제거: 알림 분기 없음)
    try {
      if (key === 'favourite') {
        await renderFavouriteList();
      } else {
        const owner = _owners.find(o => o.key === key);
        const ids = owner ? owner.ids : [...new Set(_owners.flatMap(o => o.ids))];
        await renderAccountList(ids);
      }
    } catch (error) {
      console.error('[CSM] Start tab render failed:', error);
    }

    // 패널이 재로드된 경우(장시간 방치/SSO 재인증 후 Chrome/Safari 재로드) 보던 고객사·탭으로 복귀.
    //   시작탭은 뒤에 깔려 있어 ← 로 돌아갈 수 있다. (Chrome 원본 이식, iOS 포팅)
    restoreLastView();

    // Notifications 제거(모바일): 로드 시 ITSM 케이스 폴링(checkUpdatesBackground)을 하지 않는다.
    // 세션 없을 때 저장 케이스 N개가 동시에 itsmFetch→probe(401)를 찍어 콘솔을 도배하고
    // storage quota를 넘기던 원인. 알림 기능 자체를 모바일에서 뺀다.
  });

  document.querySelectorAll('.start-tab-btn').forEach(btn => {
    btn.onclick = () => {
      const key = btn.dataset.key;
      applyStartTab(key);
      browserAPI.storage.local.set({ startTab: ownerKeyToStartTab(key) });
    };
  });

  // ── Favourite 백업/복원 ───────────────────────────────────────────
  document.getElementById('btnExportFav').onclick = () => {
    const data = JSON.stringify({ version: 1, favourites: _favourites }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `csm-favourites-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  document.getElementById('importFavInput').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const obj = JSON.parse(ev.target.result);
        const imported = Array.isArray(obj.favourites) ? obj.favourites : (Array.isArray(obj) ? obj : null);
        if (!imported) { showToast(t('favImportInvalid'), 'error'); return; }
        const merged = [..._favourites];
        let added = 0;
        for (const f of imported) {
          const isDup = f.type === 'case'
            ? merged.some(m => m.type === 'case' && m.sysId === f.sysId)
            : merged.some(m => m.type !== 'case' && String(m.crmId) === String(f.crmId));
          if (!isDup) { merged.push(f); added++; }
        }
        _favourites = merged;
        saveFavourites();
        showToast(`${t('favImportDone')}: ${added}${t('favImportAdded')} ${_favourites.length}${t('favImportTotal')}`, 'success');
        if (selectedOwnerKey === 'favourite') renderFavouriteList();
        updateFavouriteBtn();
      } catch { showToast(t('favImportError'), 'error'); }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // 이벤트
  document.getElementById('btnRefresh').onclick = () => {
    const btn = document.getElementById('btnRefresh');
    btn.style.transition = 'transform 0.4s';
    btn.style.transform = 'rotate(360deg)';
    setTimeout(() => { btn.style.transition = ''; btn.style.transform = ''; }, 420);

    if (_currentView === 'account') {
      // 고객사 목록 화면 → 목록 재렌더
      if (selectedOwnerKey === 'favourite') {
        renderFavouriteList();
      } else {
        const owner = _owners.find(o => o.key === selectedOwnerKey);
        const ids = owner ? owner.ids : [...new Set(_owners.flatMap(o => o.ids))];
        renderAccountList(ids);
      }
    } else if (_lastTargets && _lastTargets.length) {
      // 케이스 목록 화면 → 현재 고객사 케이스 재조회
      // ↻ = 라이브 강제(단일 고객): ONE360 상세는 relay 캐시를 건너뛴다.
      // 🔧 Codex P1: iOS doSearch 는 같은 crmId 면 resetDetailContext 를 건너뛴다 → 직접 리셋(메모리 데이터·배지 폐기) 후 플래그.
      if (_lastTargets.length === 1) { resetDetailContext(); _forceLiveCrmId = _lastTargets[0].crmId; }
      doSearch(_lastTargets.map(t => t.crmId), _lastTargets.length === 1 ? _lastTargets[0].name : undefined);
    }
  };

  document.getElementById('btnSearch').onclick = async () => {
    const q = document.getElementById('accountInput').value.trim();
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('[CSM] 🔍 btnSearch 클릭');
    console.log('[CSM] 입력값:', JSON.stringify(q));
    console.log('[CSM] 길이:', q.length);
    console.log('[CSM] 패턴 테스트:');
    console.log('  /^\\d{6,7}$/.test(q):', /^\d{6,7}$/.test(q));
    console.log('  /^CS\\d{6,}/i.test(q):', /^CS\d{6,}/i.test(q));
    console.log('  /^\\d+\\/\\d{4}$/.test(q):', /^\d+\/\d{4}$/.test(q));
    console.log('[CSM] koreaAccounts:', koreaAccounts ? '로드됨' : 'null');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    document.getElementById('autocomplete').classList.add('hidden');
    if (!q) {
      if (_lastTargets) doSearch(_lastTargets.map(t => t.crmId), _lastTargets.length === 1 ? _lastTargets[0].name : undefined);
      return;
    }

    // 세션 확인 — 없으면 획득 후 재실행
    if (!myUserId) {
      console.log('[CSM] 세션 없음, loadMyUser 시작');
      setProgress(t('ssoStart') || '세션 획득 중…');
      try {
        await loadMyUser();
        setProgress('');
      } catch (e) {
        setProgress('');
        showToast(t('loginError') || '로그인 실패. 페이지를 새로고침하세요.', 'error');
        return;
      }
      if (!myUserId) {
        showToast(t('loginError') || '세션을 가져올 수 없습니다.', 'error');
        return;
      }
    }

    // 명확한 케이스 번호 패턴(CS접두사, 연도형, 14자리+) → 케이스 직접 검색
    if (/^CS\d{6,}/i.test(q) || /^\d+\/\d{4}$/.test(q) || /^\d{14,}$/.test(q)) {
      console.log('[CSM] → searchCaseDirectly (CS/연도형/14자리)');
      searchCaseDirectly(q);
      return;
    }

    // 🔧 2026-12-08: 과거 "6~7자리 숫자 → 케이스 번호로만" 분기 제거. 7자리 CRM(1172796 등)이 케이스로만
    //   조회돼 "결과 없음"이었다. 순수 숫자는 통합검색이 고객사(CRM/ERP)+케이스(correlation/CS번호 정확매칭)를
    //   함께 찾는다. 형식만으로 케이스가 확실한 입력(CS…·번호/연도·14자리+)만 위에서 직접 검색.

    // 그 외 모두 → 통합 검색 (고객사 + 케이스 혼합)
    console.log('[CSM] → searchUnified');
    searchUnified(q);
  };

  // status 필터 변경 → 클라이언트 재필터 (서버 재조회 없음)
  document.querySelectorAll('.status-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      applyComponentFilter();
    });
  });

  // 기간 필터 변경 → 서버 재조회
  document.getElementById('periodSelect').addEventListener('change', () => {
    // 🔧 2026-12-09(Codex MEDIUM): Downtime 탭에서는 기간이 클라이언트 필터 → 재렌더만(패널·캐시 유지).
    if (_accountDetailTab === 'downtime' && _downtimeAll && _selectedAccount && _downtimeAll.crmId === _selectedAccount.crmId) {
      _casesPeriodStale = true;
      renderDowntime();
      return;
    }
    if (_lastTargets?.length) {
      doSearch(_lastTargets.map(t => t.crmId), _lastTargets.length === 1 ? _lastTargets[0].name : undefined);
    }
  });

  // component 필터 변경 → 클라이언트 재필터 (서버 재조회 없음) + ONE360 탭 재로드
  // Current/Future 토글: Contract 전용(크롬과 동일) — Contract 탭일 때만 캐시 기반 재필터.
  document.querySelectorAll('.pcf-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      if (_accountDetailTab === 'contract' && _selectedAccount && _contractAll) renderContract();
    });
  });
  document.querySelectorAll('.comp-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      // BDC/BTP/Other 3개 독립 토글. 상호배제 없음(전부 체크=전체).
      // Cases 탭에서만 case 재필터. ONE360 탭에선 캐시 기반 클라 재렌더만
      // (renderCaseList→showView('cases')가 탭을 바꾸므로 cases 탭 점프 방지).
      if (_accountDetailTab === 'cases') {
        if (_rawCases.length) applyComponentFilter();
      } else if (_selectedAccount) {
        if (_accountDetailTab === 'contract' && _contractAll) renderContract();
        else if (_accountDetailTab === 'cacv' && _cacvAll) renderCACV();
        else if (_accountDetailTab === 'consumption' && _consumptionAll) renderConsumption();
        else if (_accountDetailTab === 'downtime' && _downtimeAll) renderDowntime();
      }
    });
  });

  // 고객사 상세 탭(Contract/cACV/Consumption/Cases) 전환
  document.querySelectorAll('.account-detail-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      if (!_selectedAccount) return;
      _accountDetailTab = tab.dataset.tab;
      _lastDetailTab = _accountDetailTab; // 🔧 2026-12-08(크롬 동형): 직접 고른 탭 → 고객사 전환 시 복원 대상
      persistLastView(); // 패널 재로드 시 이 탭으로 복원(Chrome 원본 이식)
      _detailTabClickSeq++;
      applyDetailTabVisibility();
      resetMainScroll(); // 🔧 2026-12-08: 탭 전환 시 이전 탭 스크롤 위치 잔존 방지
      if (_accountDetailTab === 'contract') loadDetailTab('contract');
      else if (_accountDetailTab === 'opp') loadDetailTab('opp');
      else if (_accountDetailTab === 'cacv') loadDetailTab('cacv');
      else if (_accountDetailTab === 'consumption') loadDetailTab('consumption');
      else if (_accountDetailTab === 'downtime') loadDetailTab('downtime');
      else if (_accountDetailTab === 'ai360') loadDetailTab('ai360');
      else if (_accountDetailTab === 'cases') {
        // 🚨 2026-11-12(크롬 이식): Cases 재진입 시 case 재확인. 첫 조회가 ITSM 세션 확보 완주 전에
        //   중단되면 currentCases 가 빈 채 남는다. 그 상태로 Cases 로 돌아오면 재조회 트리거가 없어
        //   빈 화면 고정. → case 있으면 렌더만(완료), 비었으면 doSearch 재실행(ITSM 재시도).
        //   🚨 조회 대상은 _selectedAccount 우선 — _lastTargets 는 doSearch 안쪽 ITSM await 뒤에야
        //   세팅돼 중단 시 null 일 수 있다. 이 핸들러는 진입부에서 _selectedAccount 를 보장(위 return).
        // 🔧 2026-12-08(Codex, 크롬 동형): 복원한 ONE360 탭으로 조회가 끝나면 _rawCases 만 채워지고 currentCases 는 비어 있다.
        //   받아 둔 원본이 있으면 재조회 없이 필터 적용 렌더(과거엔 버리고 ITSM 재조회 → 실패 시 목록 소실).
        if (_casesPeriodStale && _selectedAccount?.crmId) doSearch([_selectedAccount.crmId], _selectedAccount.name || undefined); // 기간 변경 후 첫 Cases 진입
        else if (_rawCases.length) applyComponentFilter();
        else if (currentCases.length) renderCaseList(currentCases);
        else if (_selectedAccount?.crmId) {
          doSearch([_selectedAccount.crmId], _selectedAccount.name || undefined);
        } else if (_lastTargets?.length) {
          doSearch(_lastTargets.map(t => t.crmId), _lastTargets.length === 1 ? _lastTargets[0].name : undefined);
        }
      }
    });
  });

  document.getElementById('btnBackMain').onclick = () => {
    currentCases = [];
    document.getElementById('resultCount').textContent = '';
    _selectedAccount = null;              // 고객사 컨텍스트 초기화
    _accountDetailTab = 'cases';
    resetDetailContext(); // ONE360 캐시 + in-flight dedup 무효화
    if (selectedOwnerKey === 'favourite') {
      renderFavouriteList();
      return;
    }
    const owner = _owners.find(o => o.key === selectedOwnerKey);
    const ids = owner ? owner.ids : [...new Set(_owners.flatMap(o => o.ids))];
    renderAccountList(ids);
  };

  document.getElementById('accountInput').addEventListener('input', handleAccountInput);
  // 자동완성 드롭다운 클릭은 이벤트 위임(ac 에 1개). handleAccountInput 의 innerHTML 재설정에도 안 깨짐.
  document.getElementById('autocomplete').addEventListener('click', (e) => handleAutocompleteClick(e.target, {
    getAc: () => document.getElementById('autocomplete'),
    getInput: () => document.getElementById('accountInput'),
    searchUnified, searchCaseDirectly, doSearch,
  }));
  document.getElementById('accountInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('btnSearch').click();
    if (e.key === 'Escape') document.getElementById('autocomplete').classList.add('hidden');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#accountInput') && !e.target.closest('#autocomplete')) {
      document.getElementById('autocomplete').classList.add('hidden');
    }
  });

  // 담당자 탭 동적 렌더 + 이벤트 바인딩 (renderOwnerTabs 에서 처리)

  // Favourite 추가/해제 버튼
  document.getElementById('btnAddFavourite').addEventListener('click', () => {
    if (!_lastTargets || _lastTargets.length !== 1) return;
    const { crmId, name } = _lastTargets[0];
    if (isFavourite(crmId)) {
      removeFavourite(crmId);
    } else {
      addFavourite(crmId, name);
    }
    updateFavouriteBtn();
  });

  // 상세 패널
  document.getElementById('btnCloseDetail').onclick = closeDetail;
  document.getElementById('btnRefreshDetail').onclick = () => {
    if (!selectedCase) return;
    const btn = document.getElementById('btnRefreshDetail');
    btn.style.transition = 'transform 0.4s';
    btn.style.transform = 'rotate(360deg)';
    setTimeout(() => { btn.style.transition = ''; btn.style.transform = ''; }, 420);
    const tab = _activeDetailTab;
    if (tab === 'attachments') {
      loadAttachments(selectedCase.sys_id);
    } else {
      openDetail(selectedCase).then(() => switchDetailTab(tab));
    }
  };
  document.getElementById('btnAi').onclick = runAiInsight;
  document.getElementById('btnCopyAi').addEventListener('click', async (e) => {
    e.stopPropagation();
    copyAiFull(_lastAiInsight);
    const btn = document.getElementById('btnCopyAi');
    const orig = btn.innerHTML;
    btn.textContent = t('copied2');
    setTimeout(() => { btn.innerHTML = orig; }, 1400);
  });

  // 케이스 제목 복사 (correlation_display + short_description)
  document.getElementById('btnCopyTitle').addEventListener('click', (e) => {
    e.stopPropagation();
    if (!selectedCase) return;
    const caseNum = selectedCase.correlation_display || selectedCase.number || '';
    const title = selectedCase.short_description || '';
    const copyVal = `${caseNum} ${title}`.trim();
    if (!copyVal) return;
    navigator.clipboard.writeText(copyVal).then(() => {
      const btn = document.getElementById('btnCopyTitle');
      btn.textContent = '✅';
      setTimeout(() => { btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 2H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1zM5 1h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z"/><path d="M3 4H2a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1H8v1H2V5h1V4z"/></svg>`; }, 1200);
    });
  });

  // 담당자 이메일 복사
  document.getElementById('btnCopyAssignee').addEventListener('click', (e) => {
    e.stopPropagation();
    // 이메일 있으면 이메일, 없으면 사번(괄호 안 I-number) 추출
    let copyVal = selectedCase?._assigneeEmail || '';
    if (!copyVal) {
      const raw = selectedCase?.assigned_to || '';
      const m = raw.match(/\(([A-Za-z0-9]+)\)\s*$/);
      copyVal = m ? m[1] : raw;
    }
    if (!copyVal) return;
    navigator.clipboard.writeText(copyVal).then(() => {
      const btn = document.getElementById('btnCopyAssignee');
      btn.textContent = '✅';
      setTimeout(() => { btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M11 2H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1zM5 1h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2z"/><path d="M3 4H2a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1H8v1H2V5h1V4z"/></svg>`; }, 1200);
    });
  });

  // 메모 타입 토글
  document.querySelectorAll('.memo-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.memo-type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _memoType = btn.dataset.type;
      document.getElementById('memoTypeNotice').textContent = _memoType === 'internal'
        ? t('memoInternal')
        : t('memoExternal');
    });
  });

  // 메모 저장 → ITSM PATCH
  document.getElementById('btnSaveMemo').onclick = async () => {
    if (!selectedCase) return;
    const text = document.getElementById('memoInput').value.trim();
    if (!text) return;
    const btn = document.getElementById('btnSaveMemo');
    btn.disabled = true;
    btn.textContent = '…';
    const field = _memoType === 'internal' ? 'work_notes' : 'comments';
    try {
      await itsmFetch(`/api/now/table/sn_customerservice_case/${selectedCase.sys_id}__PATCH__${JSON.stringify({ [field]: text })}`);
      // journal에 임시 append → 히스토리 즉시 반영
      const typeLabel = _memoType === 'internal' ? 'Work notes' : 'Additional comments';
      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const newEntry = `\n${now} - ${myUserName || 'Me'} (${typeLabel})\n${text}`;
      if (selectedCase) {
        selectedCase._journal = newEntry + '\n' + (selectedCase._journal || '');
        renderMemoHistory(selectedCase._journal);
      }
      document.getElementById('memoInput').value = '';
      btn.textContent = '✅';
      setTimeout(() => { btn.textContent = t('add'); btn.disabled = false; }, 1500);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = t('add');
      showToast(`${t('memoFailed')}: ${e.message}`, 'error');
    }
  };

  // 첨부 파일 선택
  document.getElementById('attachFileInput').addEventListener('change', (e) => {
    const files = e.target.files;
    const nameEl = document.getElementById('attachFileName');
    const uploadBtn = document.getElementById('btnUploadAttach');
    if (files.length) {
      nameEl.textContent = files.length === 1 ? files[0].name : `${files.length}${t('filesCount')}`;
      uploadBtn.disabled = false;
    } else {
      nameEl.textContent = '';
      uploadBtn.disabled = true;
    }
  });

  // 첨부 업로드 버튼
  document.getElementById('btnUploadAttach').addEventListener('click', async () => {
    if (!selectedCase) return;
    const input = document.getElementById('attachFileInput');
    const files = Array.from(input.files);
    if (!files.length) return;
    const progress = document.getElementById('attachUploadProgress');
    const uploadBtn = document.getElementById('btnUploadAttach');
    uploadBtn.disabled = true;
    progress.classList.remove('hidden');
    for (let i = 0; i < files.length; i++) {
      progress.textContent = `${t('uploadProgress')} (${i + 1}/${files.length}) ${files[i].name}`;
      try {
        await uploadAttachment(selectedCase.sys_id, files[i]);
      } catch (e) {
        showToast(`${files[i].name} ${t('uploadFailed')}: ${e.message}`, 'error');
      }
    }
    progress.classList.add('hidden');
    input.value = '';
    document.getElementById('attachFileName').textContent = '';
    uploadBtn.disabled = true;
    // 목록 새로고침
    _attachSysId = null;
    loadAttachments(selectedCase.sys_id);
  });

  // 상세 탭 전환
  document.querySelectorAll('.detail-tab').forEach(btn => {
    btn.addEventListener('click', () => switchDetailTab(btn.dataset.tab));
  });

  // MCC / Watch 버튼 — HTML에 정적으로 있음
  document.getElementById('btnMcc').onclick = openMccModal;
  document.getElementById('btnWatch').onclick = toggleWatchPanel;
  document.getElementById('btnWatchClose').onclick = () => {
    document.getElementById('watchPanel').classList.add('hidden');
  };

  // 상세화면 Favourite 버튼
  document.getElementById('btnFavCase').onclick = async () => {
    if (!selectedCase) return;
    const btn = document.getElementById('btnFavCase');
    if (isFavouriteCase(selectedCase.sys_id)) {
      await removeFavouriteCase(selectedCase.sys_id);
      btn.textContent = '☆'; btn.classList.remove('active');
    } else {
      await addFavouriteCase(selectedCase);
      btn.textContent = '⭐'; btn.classList.add('active');
    }
    // 목록 아이템 별표도 동기화
    document.querySelectorAll(`.case-fav-btn[data-sysid="${selectedCase.sys_id}"]`).forEach(b => {
      b.textContent = isFavouriteCase(selectedCase.sys_id) ? '⭐' : '☆';
      b.classList.toggle('active', isFavouriteCase(selectedCase.sys_id));
    });
  };
}

document.addEventListener('DOMContentLoaded', init);

// ── 담당자 탭 동적 렌더 ─────────────────────────────────────────────
function renderOwnerTabs() {
  const scrollEl = document.getElementById('ownerTabsScroll');
  scrollEl.innerHTML = '';
  _owners.forEach((o, idx) => {
    const btn = document.createElement('button');
    btn.className = 'owner-tab';
    btn.dataset.key = o.key;
    btn.dataset.idx = idx;
    btn.textContent = o.name.split(' ')[0];
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.owner-tab').forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      selectedOwnerKey = o.key;
      currentCases = [];
      document.getElementById('resultCount').textContent = '';
      // 고객사 상세 컨텍스트 초기화 — 진행 중이던 ONE360 로드 결과가 리스트에
      // 섞여 렌더되는 것 방지(btnBackMain과 동일). 로드 함수의 stale 가드와 병행.
      _selectedAccount = null;
      _accountDetailTab = 'cases';
      resetDetailContext(); // ONE360 캐시 + in-flight dedup 무효화
      await renderAccountList(o.ids);
    });
    scrollEl.appendChild(btn);
  });

  // 고정 탭(all, favourite) 이벤트 바인딩
  document.querySelectorAll('.owner-tab-fixed').forEach(tab => {
    tab.onclick = async () => {
      document.querySelectorAll('.owner-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      selectedOwnerKey = tab.dataset.key;
      currentCases = [];
      document.getElementById('resultCount').textContent = '';
      // 고객사 상세 컨텍스트 초기화(위 담당자 탭과 동일 이유).
      _selectedAccount = null;
      _accountDetailTab = 'cases';
      resetDetailContext(); // ONE360 캐시 + in-flight dedup 무효화
      if (selectedOwnerKey === 'favourite') {
        await renderFavouriteList();
      } else {
        const ids = [...new Set(_owners.flatMap(o => o.ids))];
        await renderAccountList(ids);
      }
    };
  });

  // 시작탭 버튼도 동적으로 재구성
  renderStartTabButtons();
}

// ── 시작탭 버튼 동적 렌더 ──────────────────────────────────────────
function renderStartTabButtons() {
  const row = document.getElementById('startTabRow');
  row.innerHTML = '';

  const fixed = [
    { key: 'all', label: () => t('tabAll') },
    { key: 'favourite', label: () => '⭐ Favourite' }
  ];

  const addBtn = (key, label) => {
    const btn = document.createElement('button');
    btn.className = 'start-tab-btn';
    btn.dataset.key = key;
    btn.textContent = label;
    btn.onclick = () => {
      document.querySelectorAll('.start-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      browserAPI.storage.local.set({ startTab: ownerKeyToStartTab(key) });
    };
    row.appendChild(btn);
    return btn;
  };

  addBtn('all', t('tabAll'));
  _owners.forEach(o => addBtn(o.key, o.name.split(' ')[0]));
  addBtn('favourite', '⭐ Favourite');

  // 현재 저장된 시작탭 active 표시
  browserAPI.storage.local.get('startTab', ({ startTab }) => {
    const key = startTabToOwnerKey(startTab);
    document.querySelectorAll('.start-tab-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.key === key));
  });
}

// ── 설정 — 팀원 관리 UI ────────────────────────────────────────────
function initTeamSettings() {
  renderTeamList();

  document.getElementById('btnAddOwner').onclick = () => openOwnerEditor(null);
  document.getElementById('btnResetOwners').onclick = () => {
    const btn = document.getElementById('btnResetOwners');
    if (btn.dataset.confirmPending === '1') {
      browserAPI.storage.local.remove('owners', () => {
        _owners = [...DEFAULT_OWNERS.map(o => ({ ...o, ids: [...o.ids] }))];
        renderTeamList();
        renderOwnerTabs();
        btn.textContent = '↺ Reset';
        btn.style.color = '';
        delete btn.dataset.confirmPending;
      });
    } else {
      btn.dataset.confirmPending = '1';
      btn.textContent = '✓ Sure?';
      btn.style.color = 'var(--error)';
    }
  };
  document.getElementById('settingsAiUrl').addEventListener('change', e => {
    _aiBase = e.target.value.trim().replace(/\/$/, '') || DEFAULT_AI_BASE;
    browserAPI.storage.local.set({ aiBase: _aiBase });
  });
  // ONE360 캐시 토큰 저장(secure). 🚨 원문 로그 금지 — 값은 storage 에만.
  const cacheTokenEl = document.getElementById('settingsOne360CacheToken');
  if (cacheTokenEl) {
    cacheTokenEl.addEventListener('change', e => {
      _one360CacheToken = e.target.value.trim();
      browserAPI.storage.local.set({ one360CacheToken: _one360CacheToken });
    });
  }
}

function renderTeamList() {
  const list = document.getElementById('ownerList');
  list.innerHTML = '';
  _owners.forEach((o, idx) => {
    const row = document.createElement('div');
    row.className = 'owner-list-row';
    row.innerHTML = `
      <div class="owner-list-info">
        <span class="owner-list-name">${escHtml(o.name)}</span>
        <span class="owner-list-count">${o.ids.length} accounts</span>
      </div>
      <div class="owner-list-actions">
        <button class="btn-ghost btn-xs" data-idx="${idx}" data-action="edit">✏️</button>
        <button class="btn-ghost btn-xs owner-del-btn" data-idx="${idx}" data-action="delete">🗑</button>
      </div>`;
    list.appendChild(row);
  });

  list.querySelectorAll('[data-action="edit"]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      openOwnerEditor(parseInt(btn.dataset.idx));
    };
  });
  list.querySelectorAll('[data-action="delete"]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.idx);
      const row = btn.closest('.owner-list-row');
      // 인라인 확인 — confirm() 쓰면 포커스 이동으로 설정패널이 닫힘
      if (row.dataset.confirmPending === '1') {
        _owners.splice(idx, 1);
        saveOwners();
        renderTeamList();
        renderOwnerTabs();
      } else {
        row.dataset.confirmPending = '1';
        btn.textContent = '✓ Sure?';
        btn.style.color = 'var(--error)';
      }
    };
  });
}

async function doAccSearch(q, owner, searchInput, resultsEl, onSelect) {
  try {
    // ITSM customer_account 글로벌 검색 (메인 autocomplete와 동일 패턴)
    const isNumeric = /^\d+$/.test(q);
    const query = isNumeric
      ? `u_sap_crm_bp_numberSTARTSWITH${encodeURIComponent(q)}^ORnumberSTARTSWITH${encodeURIComponent(q)}`
      : `nameCONTAINS${encodeURIComponent(q)}`;
    const path = `/api/now/table/customer_account?sysparm_query=${query}^ORDERBYDESCu_sap_crm_bp_number&sysparm_fields=name,number,u_sap_crm_bp_number&sysparm_exclude_reference_link=true&sysparm_limit=10`;
    const resp = await new Promise((resolve, reject) => {
      itsmFetch(path).then(resolve).catch(reject);
    });
    if (searchInput.value.trim() !== q) return; // stale
    const results = (resp?.result || [])
      .sort((a, b) => (b.u_sap_crm_bp_number ? 1 : 0) - (a.u_sap_crm_bp_number ? 1 : 0));
    if (!results.length) {
      resultsEl.innerHTML = '<div class="acc-result-searching">No results</div>';
      return;
    }
    resultsEl.innerHTML = results.map(a => {
      const crmId = a.u_sap_crm_bp_number || a.number || '';
      const name = (a.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
      const crmStr = crmId.replace(/^0+/, '');
      return `<div class="acc-result-item" data-crmid="${escHtml(crmId)}" data-name="${escHtml(a.name || '')}">
        <span class="acc-result-name">${escHtml(name)}</span>
        <span class="acc-result-id">CRM ${escHtml(crmStr)}</span>
      </div>`;
    }).join('');
    resultsEl.querySelectorAll('.acc-result-item').forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); onSelect(el.dataset.crmid); };
    });
  } catch (err) {
    if (searchInput.value.trim() === q) {
      resultsEl.innerHTML = `<div class="acc-result-searching">Error: ${escHtml(err.message)}</div>`;
    }
  }
}

function openOwnerEditor(idx) {
  const isNew = idx === null;
  const owner = isNew ? { key: '', name: '', ids: [] } : { ..._owners[idx], ids: [..._owners[idx].ids] };

  const modal = document.getElementById('ownerEditorModal');
  // 모달 내부 클릭이 document까지 bubbling되면 settingsPanel 닫힘 — 차단
  document.querySelector('#ownerEditorModal .modal-box').onclick = (e) => e.stopPropagation();
  document.getElementById('ownerEditorTitle').textContent = isNew ? 'Add Member' : 'Edit Member';
  document.getElementById('ownerNameInput').value = owner.name;
  renderOwnerAccountList(owner.ids);

  // 계정 검색
  const searchInput = document.getElementById('ownerAccSearch');
  searchInput.value = '';
  document.getElementById('ownerAccResults').innerHTML = '';

  let _accSearchTimer = null;
  searchInput.oninput = () => {
    clearTimeout(_accSearchTimer);
    const q = searchInput.value.trim();
    const resultsEl = document.getElementById('ownerAccResults');
    if (q.length < 2) { resultsEl.innerHTML = ''; return; }
    resultsEl.innerHTML = '<div class="acc-result-searching">Searching…</div>';
    _accSearchTimer = setTimeout(() => doAccSearch(q, owner, searchInput, resultsEl, (crmId) => {
      if (!owner.ids.includes(crmId)) {
        owner.ids.push(crmId);
        renderOwnerAccountList(owner.ids);
      }
      searchInput.value = '';
      resultsEl.innerHTML = '';
    }), 350);
  };

  document.getElementById('btnOwnerEditorSave').onclick = (e) => {
    e.stopPropagation();
    const name = document.getElementById('ownerNameInput').value.trim();
    if (!name) { showToast('Name is required', 'info'); return; }
    const key = name.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
    if (isNew) {
      _owners.push({ key, name, ids: owner.ids });
    } else {
      _owners[idx] = { key: _owners[idx].key, name, ids: owner.ids };
    }
    saveOwners();
    renderTeamList();
    // renderOwnerTabs 후 현재 선택 탭 active 복원
    const prevKey = selectedOwnerKey;
    renderOwnerTabs();
    document.querySelectorAll('.owner-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.key === prevKey || (prevKey === 'all' && t.dataset.key === 'all'));
    });
    // account 뷰일 때만 재렌더 (케이스/상세 보는 중이면 건드리지 않음)
    if (_currentView === 'account') {
      const updatedOwner = _owners.find(o => o.key === prevKey);
      if (updatedOwner) renderAccountList(updatedOwner.ids);
    }
    modal.classList.add('hidden');
  };

  document.getElementById('btnOwnerEditorCancel').onclick = (e) => { e.stopPropagation(); modal.classList.add('hidden'); };
  document.getElementById('btnOwnerEditorCancel2').onclick = (e) => { e.stopPropagation(); modal.classList.add('hidden'); };
  modal.classList.remove('hidden');

  function renderOwnerAccountList(ids) {
    document.getElementById('ownerAccList').innerHTML = ids.length === 0
      ? '<span class="owner-acc-empty">No accounts yet</span>'
      : ids.map((id, i) => {
          const accs = koreaAccounts || [];
          const acc = accs.find(a => String(a.crmId) === String(id));
          const label = acc ? acc.name.replace(/\s*\([^)]*\)\s*$/, '').trim() : id;
          return `<span class="owner-acc-chip">${escHtml(label)} <button class="chip-del" data-i="${i}">×</button></span>`;
        }).join('');

    document.getElementById('ownerAccList').querySelectorAll('.chip-del').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        owner.ids.splice(parseInt(btn.dataset.i), 1);
        renderOwnerAccountList(owner.ids);
      };
    });
  }
}

function saveOwners() {
  // owners 와 함께 ownersVersion + ownersSystemIds(현재 DEFAULT 스냅샷)도 저장(재마이그레이션 방지 + 다음 역산 정확).
  const sys = {}; DEFAULT_OWNERS.forEach(o => { sys[o.key] = [...o.ids]; });
  browserAPI.storage.local.set({ owners: _owners, ownersVersion: OWNERS_VERSION, ownersSystemIds: sys }, () => {
    if (browserAPI.runtime.lastError) {
      console.error('[CSM] saveOwners 실패:', browserAPI.runtime.lastError.message);
    } else {
      console.log('[CSM] saveOwners OK, count:', _owners.length, _owners.map(o => `${o.name}(${o.ids.length})`));
    }
  });
}

// Notifications 제거(모바일): 폴백/기본 시작탭을 'all'로. 'notifications'가 저장돼 있던
// 기존 사용자도 'all'로 수렴시켜 알림 렌더 경로로 못 들어가게 한다.
function ownerKeyToStartTab(key) {
  if (key === 'all' || key === 'favourite') return key;
  const idx = _owners.findIndex(o => o.key === key);
  return idx >= 0 ? `owner:${idx}` : 'all';
}

function startTabToOwnerKey(val) {
  if (val === 'notifications') return 'all';
  if (!val || val === 'all' || val === 'favourite') return val || 'all';
  if (val.startsWith('owner:')) {
    const idx = parseInt(val.slice(6), 10);
    return _owners[idx] ? _owners[idx].key : 'all';
  }
  const owner = _owners.find(o => o.key === val);
  return owner ? owner.key : 'all';
}

// ═══════════ Notifications 탭 로직 ═══════════
let _notifications = [];  // {id, caseNum, priority, summary, type, timestamp}

// 백그라운드 체크 (UI 업데이트 없이 조용히 실행)
async function checkUpdatesBackground() {
  try {
    await loadFavourites();
    const cases = _favourites.filter(f => f.type === 'case');

    // Favourite 케이스만 변경 체크
    if (cases.length > 0) {
      await checkCaseUpdates(cases);
    }

  } catch (error) {
    console.warn('[CSM] Background check error:', error);
  }
}

// 케이스 변경 체크 — Extension에서 직접 ITSM 조회
async function checkCaseUpdates(cases) {
  console.log(`[checkCaseUpdates] 요청: ${cases.length}개 케이스`);
  cases.forEach(c => console.log(`  - ${c.number}`));

  const { lastState } = await browserAPI.storage.local.get('lastState') || {};
  console.log(`[checkCaseUpdates] lastState 키: ${Object.keys(lastState || {}).length}개`);

  // Step 1: ITSM 직접 조회 (병렬)
  const currentStates = {};
  const chunks = chunkArray(cases, 5);

  // 케이스 번호 → 케이스 객체 맵 (고객명 등 정보 필요)
  const caseMap = {};
  cases.forEach(c => { caseMap[c.number] = c; });

  for (const chunk of chunks) {
    await Promise.all(chunk.map(async (c) => {
      try {
        const fields = 'state,priority,sys_updated_on,comments_and_work_notes,account,assigned_to,short_description';
        const data = await itsmFetch(
          `/api/now/table/sn_customerservice_case/${c.sysId}?sysparm_fields=${fields}&sysparm_display_value=true`
        );
        const raw = data?.result || {};

        currentStates[c.number] = {
          state: getStr(raw.state),
          priority: getStr(raw.priority),
          sys_updated_on: getStr(raw.sys_updated_on),
          last_journal: getStr(raw.comments_and_work_notes),
          account: getStr(raw.account),
          assignedTo: getStr(raw.assigned_to),
          title: getStr(raw.short_description)
        };
      } catch (error) {
        console.error(`[checkCaseUpdates] ${c.number} 조회 실패:`, error.message);
        currentStates[c.number] = null;
      }
    }));
  }

  console.log(`[checkCaseUpdates] 조회 완료: ${Object.keys(currentStates).length}개`);

  // Step 2: Diff 계산
  const changes = [];
  for (const [caseNum, current] of Object.entries(currentStates)) {
    if (!current) continue;
    const prev = (lastState || {})[caseNum];
    if (!prev) continue; // 첫 조회는 변경 아님

    const baseChange = {
      caseNum,
      title: current.title,
      priority: current.priority,
      account: current.account,
      assignedTo: current.assignedTo,
      timestamp: new Date().toISOString()
    };

    if (prev.state !== current.state) {
      changes.push({
        ...baseChange,
        type: 'state_change',
        oldState: prev.state,
        newState: current.state
      });
    } else if (prev.last_journal !== current.last_journal) {
      changes.push({
        ...baseChange,
        type: 'journal_update',
        newJournal: current.last_journal
      });
    } else if (prev.priority !== current.priority) {
      changes.push({
        ...baseChange,
        type: 'priority_change',
        oldPriority: prev.priority,
        newPriority: current.priority
      });
    }
  }

  console.log(`[checkCaseUpdates] 변경 감지: ${changes.length}건`);
  if (changes.length > 0) {
    changes.forEach(c => console.log(`  - ${c.caseNum}: ${c.type}`));
  }

  // Step 3: lastState 업데이트 (항상 업데이트 - 다음 조회 기준점)
  await browserAPI.storage.local.set({ lastState: currentStates });

  if (changes.length === 0) {
    console.log(`[checkCaseUpdates] 변경 없음`);
    return;
  }

  // Step 4: AI 분석 (의미있는 변경만 필터링)
  try {
    const response = await fetch(`${_aiBase}/api/ai/analyze-changes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes })
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'unknown');
      console.warn('[checkCaseUpdates] AI 분석 실패:', response.status, errorText);
      return;
    }

    const { updates } = await response.json();
    console.log(`[checkCaseUpdates] AI 분석 완료: ${updates.length}건 의미있는 변경`);

    if (updates && updates.length > 0) {
      updates.forEach(u => console.log(`  [알림] ${u.caseNum}: ${u.type} - ${u.summary}`));
      await addNotifications(updates);
    }
  } catch (error) {
    console.error('[checkCaseUpdates] AI 분석 오류:', error);
  }
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

// 알림 추가 헬퍼
async function addNotifications(updates) {
  const { notifications } = await browserAPI.storage.local.get('notifications') || {};
  const existing = notifications || [];

  const newNotifs = updates.map(u => ({
    id: `${u.caseNum}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    ...u
  }));

  // 같은 케이스의 기존 알림 제거 (최신 것만 유지)
  const newCaseNums = new Set(newNotifs.map(n => n.caseNum));
  const filtered = existing.filter(n => !newCaseNums.has(n.caseNum));

  _notifications = [...newNotifs, ...filtered].slice(0, 50);
  await browserAPI.storage.local.set({ notifications: _notifications });
  updateNotifBadge();
}

async function checkUpdates() {
  const notifBusy = document.getElementById('notifBusy');
  const notifEmpty = document.getElementById('notifEmpty');
  const notifList = document.getElementById('notifList');

  // 로딩 표시
  notifBusy.classList.remove('hidden');
  notifEmpty.classList.add('hidden');
  notifList.classList.add('hidden');

  try {
    // 즐겨찾기 케이스 목록
    const cases = _favourites.filter(f => f.type === 'case');
    if (cases.length === 0) {
      notifBusy.classList.add('hidden');
      notifEmpty.classList.remove('hidden');
      return;
    }

    // checkCaseUpdates 호출 (ITSM 조회 + AI 분석)
    await checkCaseUpdates(cases);

    notifBusy.classList.add('hidden');

  } catch (error) {
    console.error('Check updates failed:', error);
    notifBusy.classList.add('hidden');
    notifEmpty.textContent = t('itsmError');
    notifEmpty.classList.remove('hidden');
  }
}

async function renderNotifications() {
  const startKey = selectedOwnerKey;

  const tabContent = document.getElementById('tabNotifications');
  const accountList = document.getElementById('accountList');
  const caseList = document.getElementById('caseList');
  const emptyState = document.getElementById('emptyState');
  const errorState = document.getElementById('errorState');
  const notifBusy = document.getElementById('notifBusy');
  const notifEmpty = document.getElementById('notifEmpty');
  const notifList = document.getElementById('notifList');
  const notifItems = document.getElementById('notifItems');

  // 다른 탭 숨기기
  accountList.classList.add('hidden');
  caseList.classList.add('hidden');
  emptyState.classList.add('hidden');
  errorState.classList.add('hidden');
  tabContent.classList.remove('hidden');

  // Favourite 케이스가 있으면 업데이트 체크 실행
  await loadFavourites();

  // ⚠️ 탭 변경 감지 → 렌더링 중단
  if (selectedOwnerKey !== startKey) {
    console.log(`[renderNotifications] 탭 변경 감지, 렌더링 중단`);
    return;
  }

  const favCases = _favourites.filter(f => f.type === 'case');
  if (favCases.length > 0) {
    notifBusy.classList.remove('hidden');
    notifEmpty.classList.add('hidden');
    notifList.classList.add('hidden');
    await checkUpdates();

    // ⚠️ checkUpdates 완료 후에도 탭 확인
    if (selectedOwnerKey !== startKey) {
      console.log(`[renderNotifications] checkUpdates 완료 후 탭 변경 감지, 렌더링 중단`);
      return;
    }

    notifBusy.classList.add('hidden');
  }

  // 저장된 알림 로드
  const { notifications } = await browserAPI.storage.local.get('notifications') || {};
  _notifications = notifications || [];

  if (_notifications.length === 0) {
    notifEmpty.classList.remove('hidden');
    notifList.classList.add('hidden');
    return;
  }

  // 알림 렌더링
  notifEmpty.classList.add('hidden');
  notifList.classList.remove('hidden');

  notifItems.innerHTML = '';
  _notifications.forEach(n => {
    notifItems.appendChild(createNotificationItem(n));
  });

  // Clear All 버튼
  document.getElementById('btnClearAllNotif').onclick = clearAllNotifications;
}

function createNotificationItem(notif) {
  const div = document.createElement('div');
  div.className = 'notif-item';
  div.dataset.priority = notif.priority;
  div.dataset.id = notif.id;

  // 우선순위 아이콘
  const icons = { high: '🔴', medium: '🟡', low: '🟢' };
  const icon = document.createElement('span');
  icon.className = 'notif-icon';
  icon.textContent = icons[notif.priority] || '⚪';

  // 본문
  const body = document.createElement('div');
  body.className = 'notif-body';

  const caseNum = document.createElement('div');
  caseNum.className = 'notif-case';
  caseNum.textContent = notif.caseNum;

  // 케이스 제목
  const title = document.createElement('div');
  title.className = 'notif-title';
  title.textContent = notif.title || '(제목 없음)';

  const summary = document.createElement('div');
  summary.className = 'notif-summary';
  summary.textContent = notif.summary;

  // 추가 정보 (고객명, 담당자)
  const info = document.createElement('div');
  info.className = 'notif-info';
  const infoParts = [];
  if (notif.account) infoParts.push(`🏢 ${notif.account}`);
  if (notif.assignedTo) infoParts.push(`👤 ${notif.assignedTo}`);
  info.textContent = infoParts.join(' | ');

  const meta = document.createElement('div');
  meta.className = 'notif-meta';

  const time = document.createElement('span');
  time.className = 'notif-time';
  time.textContent = `🕐 ${formatTimeAgo(notif.timestamp)}`;

  const type = document.createElement('span');
  type.className = 'notif-type';
  type.textContent = t(`notifType${capitalize(notif.type)}`);

  meta.appendChild(time);
  meta.appendChild(type);

  body.appendChild(caseNum);
  body.appendChild(title);
  body.appendChild(summary);
  if (info.textContent) body.appendChild(info);
  body.appendChild(meta);

  // 삭제 버튼
  const actions = document.createElement('div');
  actions.className = 'notif-actions';

  const delBtn = document.createElement('button');
  delBtn.className = 'notif-del';
  delBtn.textContent = '✕';
  delBtn.onclick = (e) => {
    e.stopPropagation();
    deleteNotification(notif.id);
  };

  actions.appendChild(delBtn);

  // 클릭 시 케이스 상세 열기 (알림은 유지 - 사용자가 X로 명시적 삭제만 가능)
  div.onclick = () => {
    navigateToCase(notif.caseNum, notif);
  };

  div.appendChild(icon);
  div.appendChild(body);
  div.appendChild(actions);

  return div;
}

async function deleteNotification(id) {
  _notifications = _notifications.filter(n => n.id !== id);
  await browserAPI.storage.local.set({ notifications: _notifications });
  updateNotifBadge();

  // DOM에서 해당 알림만 제거 (전체 새로고침 안 함)
  const notifItem = document.querySelector(`.notif-item[data-id="${id}"]`);
  if (notifItem) {
    notifItem.remove();
  }

  // 알림이 모두 삭제되면 빈 상태 표시
  if (_notifications.length === 0) {
    document.getElementById('notifEmpty').classList.remove('hidden');
    document.getElementById('notifList').classList.add('hidden');
  }
}

async function clearAllNotifications() {
  _notifications = [];
  await browserAPI.storage.local.set({ notifications: [] });
  updateNotifBadge();
  await renderNotifications();
}

function updateNotifBadge() {
  const badge = document.getElementById('notifBadge');
  if (!badge) return; // DOM이 아직 준비 안 됐거나 사이드패널이 닫힌 상태
  const count = _notifications.length;
  badge.textContent = count;
  badge.dataset.count = count;
}

async function navigateToCase(caseNum, notifObj = null) {
  // 케이스 상세 열기
  // 1. 현재 목록(currentCases)에서 찾기
  let caseObj = currentCases.find(c => c.number === caseNum);

  // 2. 없으면 _favourites에서 찾기
  if (!caseObj) {
    const fav = _favourites.find(f => f.type === 'case' && f.number === caseNum);
    if (fav) {
      // favourite 객체는 title 필드를 사용하지만, openDetail은 short_description을 기대
      caseObj = {
        ...fav,
        short_description: fav.title,
        sys_id: fav.sysId
      };
    }
  }

  // 3. 여전히 없으면 ITSM 직접 조회
  if (!caseObj) {
    try {
      console.log(`[navigateToCase] ${caseNum} ITSM 조회 중...`);
      const data = await itsmFetch(
        `/api/now/table/sn_customerservice_case?sysparm_query=number=${caseNum}&sysparm_display_value=true&sysparm_fields=number,short_description,state,priority,account.name,sys_id,sys_updated_on`
      );

      if (data?.result && data.result.length > 0) {
        const raw = data.result[0];
        caseObj = normalizeCase(raw);
      } else {
        console.error(`[navigateToCase] ${caseNum} 조회 결과 없음`);
        showToast(`케이스를 찾을 수 없습니다: ${caseNum}`, 'error');
        return;
      }
    } catch (error) {
      console.error('[navigateToCase] ITSM 조회 실패:', error);
      showToast(`케이스 조회 실패: ${error.message}`, 'error');
      return;
    }
  }

  // 케이스 상세 화면 열기 (기존 openDetail 함수 사용)
  // loadCaseDetail은 c.sys_id를 사용하지만, 일부 케이스 객체는 sysId (카멜케이스) 사용
  if (!caseObj.sys_id && caseObj.sysId) {
    caseObj.sys_id = caseObj.sysId;
  }

  await openDetail(caseObj);
  await loadCaseDetail(caseObj);
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatTimeAgo(isoString) {
  const now = new Date();
  const time = new Date(isoString);
  const diffMs = now - time;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return '방금 전';
  if (diffMins < 60) return `${diffMins}분 전`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}시간 전`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}일 전`;
}

// Notifications 제거(모바일): 새로고침 시 백그라운드 케이스 체크를 하지 않는다.


// ══════════════════════════════════════════════════════════════════════════
// ── ONE360 탭 (Contract / cACV / Consumption) — Chrome 원본에서 포팅 ──────
//    데이터 조회는 background.js의 ONE360 핸들러(직접 fetch) 경유.
//    chrome.* → browserAPI.* 치환됨. 렌더 서브시스템(_viewStack)을 먼저 선언.
// ══════════════════════════════════════════════════════════════════════════

// ── ONE360 Drilldown (Obsidian Sidebar Pattern) ──────────────────────────
// ══════════════════════════════════════════════════════════════════════════

/**
 * Navigation stack for drilldown UI.
 * stack[0] = root panel (SA cards)
 * stack[1+] = drilled panels (metric details, charts)
 */
const _viewStack = [];

// ══════════════════════════════════════════════════════════════════════════
// ── ONE360 직접 fetch 인프라 (ITSM itsmFetch와 동일: popup 컨텍스트 직접 fetch) ──
//    iOS Safari는 background hidden 탭/service worker가 없으므로 ITSM처럼
//    popup에서 직접 fetch(credentials:'include')로 one360.for.sap 쿠키를 쓴다.
//    세션 없음(401/403) 시 ITSM retriggerSso와 동일하게 현재 탭을 one360으로
//    리다이렉트해 SAP SSO 쿠키를 세팅한 뒤 재시도한다.
// ══════════════════════════════════════════════════════════════════════════
const ONE360_HOST = 'one360.for.sap';
const ONE360_APP_ID = 'a65523c8-ea3d-4cfb-ada1-7aa8c137998b';

function one360ProfileRows(profileKey, context) {
  return self.One360DatablockCompat.fetchRows(profileKey, context, req =>
    one360Fetch(req.datablockId, req.payload, req.host, req.version));
}
function one360ProfileSaIds(saFilter, year) {
  if (!Array.isArray(saFilter) || !saFilter.length || (saFilter.includes('BDC') && saFilter.includes('BTP'))) return null;
  return saFilter.flatMap(sa => sa === 'BDC' ? self.One360DatablockCompat.resolveSaIds('bdc')
    : sa === 'BTP' ? self.One360DatablockCompat.resolveSaIds('btp') : [sa]);
}
const ONE360_AI_PROFILE_KEYS = {
  activeAcv: 'aiActiveAcv', consumedAcv: 'aiConsumedAcv', usage: 'aiUsage',
  unitsCharged: 'aiUnitsCharged', adoption: 'aiAdoption', contracts: 'aiContracts',
};

// ONE360 세션 확보/유효성/대기는 통합 SessionManager(window.CSMSession)가 담당한다.
// ONE360 config 등록은 one360FilterBlock/one360Params 정의 뒤에서 수행한다(아래 참조).

// ONE360 API 필터 블록 생성 (background 원본과 동일)
function one360FilterBlock(values) {
  return [{
    connectionOperator: 'AND', operator: 'AND',
    properties: { immutable: false, showInFrontend: true },
    values: values.map((v, i) => ({
      column: v.column, operator: v.operator || 'IN', values: v.values,
      isFilledFromContext: true, filterBlockId: 'runtimeFilterBlock',
      isDatablockFilter: false, connectionOperator: 'AND',
      isNucleusFilter: true, nucleusFilterId: `nucleus_id_${i}`,
    })),
    filterBlockId: 'runtimeFilterBlock', isFilledFromContext: false,
  }];
}

// ONE360 API 파라미터 생성 (background 원본과 동일)
function one360Params(extras = []) {
  return [
    { parameter: 'RESPONSIBILITY_SCENARIO', values: ['381'], isNucleusParameterValue: true, nucleusParameterId: 'p_rs' },
    { parameter: 'IN_CURRENCY', values: ['EUR'], isNucleusParameterValue: true, nucleusParameterId: 'p_cur' },
    ...extras,
  ];
}

// SA 키 → 컴포넌트 버킷('BDC'|'BTP'|'OTHER'). 응답 row에 _saBucket 태깅용.
function saBucketOf(saKey) {
  const s = String(saKey || '').toUpperCase();
  // ⚠️ 'BAIP -'는 BDC/BTP 공통 접두사. 고유 텍스트/코드로만 구분, BTP 먼저(relay saMatches 정합).
  if (s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY')) return 'BTP';
  if (s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI')) return 'BDC';
  return 'OTHER';
}

// ── ONE360 config 등록 (통합 SessionManager에 주입) ──────────────────────
// 세션 확보/유효성/대기는 window.CSMSession이 담당. ONE360는 토큰 없이 쿠키만 쓰므로
// 유효성 프로브 = 검증된 ACCOUNT datablock의 축소판(CRMAccountID 1컬럼, limit:1, redirect:'manual').
// ssoDomainsRe에 itsm 도메인을 포함시켜 ITSM 탭/IdP를 뺏지 않게 한다(상호 조정).
window.CSMSession.registerSystem({
  key: 'one360',
  loginUrl: 'https://one360.for.sap/',
  ssoDomainsRe: window.CSMSession.makeSsoDomainsRe(['one360\\.for\\.sap', 'itsm\\.services\\.sap']),
  needsToken: false,
  probe: async cfg => {
    const request = self.One360DatablockCompat.buildMetadataProbe('account');
    let r;
    // #3: 프로브 fetch에 타임아웃. 세션 없으면 응답이 영영 안 와 probing 에서 블록되고 _probePromise/
    //   _ssoPromise 가 영구 pending → 확보 체인 전체가 멈춘다. AbortController 로 10초 상한.
    const pc = new AbortController();
    const pt = setTimeout(() => { try { pc.abort(); } catch (_) {} }, 10000);
    try { r = await fetch(request.url, { method: 'GET', credentials: 'include', redirect: 'manual', signal: pc.signal, headers: { Accept: 'application/json' } }); }
    catch (_) { return { state: 'invalid' }; }
    finally { clearTimeout(pt); }
    const state = window.CSMSession._classifyProbe({ status: r.status, type: r.type, finalUrl: r.url,
      ssoDomainsRe: cfg.ssoDomainsRe, contentType: r.headers && r.headers.get ? r.headers.get('content-type') : null });
    if (state === 'valid') { cfg.token.value = 'probe-ok'; cfg.token.expiry = Date.now() + window.CSMSession.PROBE_OK_TTL_MS; }
    else { cfg.token.value = null; cfg.token.expiry = 0; }
    return { state };
  },
});

// ── reporting(Cloud Reporting, royalty) 세션 등록 ─────────────────────────
// 🚧 모바일 보류(2026-11): 아이폰에서 reporting.ondemand.com 접속 자체가 현재 불가(네트워크/서버 쪽,
//   코드 무관)라 royalty 조회를 호출부에서 주석 처리해 둠. 이 등록/probe 는 복구 시 재사용하도록 보존.
// reporting.ondemand.com 은 ONE360 와 별개 도메인·별개 세션(쿠키 SAP_SESSIONID_RZA_002 + sap-usercontext).
//   확장 popup fetch(credentials:'include')는 Safari 공유 쿠키에 의존 → 세션 없으면 ensureSession('reporting')
//   이 활성 탭을 reporting 로그인 경로로 redirect 해 세션을 만든다(one360/itsm 과 동일 방식).
window.CSMSession.registerSystem({
  key: 'reporting',
  // reporting 메인 조회 경로. 세션 있으면 Royalties Report, 없으면 Login 페이지를 준다(맥북 실측).
  loginUrl: 'https://reporting.ondemand.com/sap/crp/cdo',
  // 자기(reporting) + 상대(one360/itsm) + 공유 IdP 를 인식해 그 탭들을 안 뺏도록(상호 조정).
  ssoDomainsRe: window.CSMSession.makeSsoDomainsRe(['reporting\\.ondemand\\.com', 'one360\\.for\\.sap', 'itsm\\.services\\.sap']),
  needsToken: false, // ONE360처럼 쿠키만(토큰 없음) — probe-ok 낙관 캐시 TTL 공유.
  // 🚨 reporting 세션 판정은 content-type 으로 못 한다(인증/미인증 모두 200+text/html, 실측). 구분자는
  //   응답 HTML 의 <title> — 미인증=Login / 인증=Royalties Report. probe 는 5초 타임아웃(세션 없으면
  //   응답이 영영 안 와 probing 에서 블록되는 것 방지) → title 로 valid/invalid 판정.
  probe: async (cfg) => {
    let r;
    const pc = new AbortController();
    const pt = setTimeout(() => pc.abort(), 5000);
    try {
      r = await fetch('https://reporting.ondemand.com/sap/crp/cdo?type=CRP_HCP&list=162', {
        method: 'GET', credentials: 'include', redirect: 'manual', signal: pc.signal,
      });
    } catch (_) {
      cfg.token.value = null; cfg.token.expiry = 0;
      return { state: 'invalid' }; // abort/네트워크 → 세션없음 취급 → redirect 유도
    } finally {
      clearTimeout(pt);
    }
    // opaqueredirect / status 0 / 3xx = 로그인 리다이렉트(세션없음).
    if (r.type === 'opaqueredirect' || r.status === 0 || (r.status >= 300 && r.status < 400)) {
      cfg.token.value = null; cfg.token.expiry = 0; return { state: 'login-redirect' };
    }
    // 200 계열이면 body <title> 로 판정(reporting 전용). HTML 못 읽으면 보수적으로 invalid.
    let title = '';
    try { const html = await r.text(); title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || ''; }
    catch (_) { title = ''; }
    const authed = r.status >= 200 && r.status < 300 && title && !/login/i.test(title);
    if (authed) { cfg.token.value = 'probe-ok'; cfg.token.expiry = Date.now() + window.CSMSession.PROBE_OK_TTL_MS; return { state: 'valid' }; }
    cfg.token.value = null; cfg.token.expiry = 0;
    return { state: 'invalid' }; // title=Login 또는 미상 → 세션없음 → redirect 유도
  },
});

// 🔧 2026-12-08(v2.6.32, 크롬 v1.46.1 이식, Codex HIGH): 요청 상한 + 느린 5xx 재발사 금지.
//   상수는 함수 안에 둔다(테스트가 함수 단위로 추출해 실행).
// datablock fetch 1회. 상태코드/Response를 그대로 돌려줌(판정은 상위 one360Fetch).
async function one360FetchOnce(dbId, payload, host, version) {
  const url = `https://${host}/api/datablocks/v1/apps/${ONE360_APP_ID}/datablocks/${dbId}/fetch-data?version=${version}`;
  const ONE360_ATTEMPT_MS = 90 * 1000;   // 1회 시도 상한(본문 소비까지 — 타이머 유지)
  const ctrl = typeof AbortController !== 'undefined' && typeof setTimeout === 'function' ? new AbortController() : null;
  if (ctrl) setTimeout(() => ctrl.abort(), ONE360_ATTEMPT_MS);
  let r;
  try {
    r = await fetch(url, {
    signal: ctrl ? ctrl.signal : undefined,
    method: 'POST',
    credentials: 'include',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error(`응답 없음(${ONE360_ATTEMPT_MS / 1000}초) — 서버 지연. 잠시 후 다시 시도하세요`);
    throw e;
  }
  return r;
}

// ONE360 datablock fetch (popup 직접 호출). 세션 확보/대기는 CSMSession.ensureSession이 담당.
// 세션 확보 후 실제 조회 → 그 사이 끊겼으면(401/403/400/405/opaqueredirect) 1회 재확보+재시도.
// 반환: rows 배열. 세션 확보 실패/HTML 응답이면 throw.
async function one360Fetch(dbId, payload, host = ONE360_HOST, version = globalThis.One360RequestProfiles.appVersion) { // ONE360 앱 버전 단일 정본(profiles appVersion). fallback 전용
  if (!(await window.CSMSession.ensureSession('one360'))) {
    throw new Error('ONE360 세션 확보 실패 — Safari에서 one360.for.sap 로그인 상태를 확인하세요.');
  }
  // 🔧 2026-12-08(v2.6.31, 크롬 v1.45.1 이식 + Codex MEDIUM): 5xx = 서버 cold-start/게이트웨이 타임아웃.
  //   재발사(warm)는 보통 성공 → 세션 재시도와 "별도 예산" 1회. 5xx 재발사를 세션 판정 "앞"과 "뒤" 모두에서
  //   쓸 수 있게 해, 504→401(재발사 중 세션 만료)도 세션 재확보로, 401→504(재로그인 직후 콜드)도 재발사로 회복.
  let serverRetried = false;
  const ONE360_SLOW_5XX_MS = 30 * 1000; // 이보다 오래 걸린 5xx 는 재발사 안 함(59초 500 → 120초 504 = 3분 곱셈 방지)
  const fetchWith5xxRetry = async () => {
    let res;
    const t0 = Date.now();
    try { res = await one360FetchOnce(dbId, payload, host, version); }
    catch (e) { throw new Error(`ONE360 네트워크 오류: ${e.message}`); }
    const took = Date.now() - t0;
    if (!serverRetried && took <= ONE360_SLOW_5XX_MS && (res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504)) {
      serverRetried = true;
      console.log(`[CSM] ONE360 ${res.status}(cold-start 추정) → 1회 재발사`);
      try { res = await one360FetchOnce(dbId, payload, host, version); }
      catch (e) { throw new Error(`ONE360 네트워크 오류: ${e.message}`); }
    }
    return res;
  };
  let r = await fetchWith5xxRetry();
  // ensureSession 직후 세션이 끊긴 희박한 경우 1회 재확보 + 재시도.
  // #4: 끊긴 세션은 opaqueredirect/0/401/403 말고도 "200 + 로그인 HTML"(서버가 로그인 폼을 200으로
  //   반환), 400/405(SSO ACS에 GET 착지 등)로도 온다. 이들까지 인증실패로 보고 낙관 캐시를 폐기하지
  //   않으면, 5분 PROBE_OK_TTL 동안 끊긴 세션으로 계속 거짓 성공(빈 결과/로그인 HTML)한다.
  const _ct0 = r.headers && r.headers.get ? r.headers.get('content-type') : null;
  const _looksLoginHtml = r.ok && _ct0 && /text\/html/i.test(_ct0);
  const sessionBroken = r.type === 'opaqueredirect' || r.status === 0
      || r.status === 400 || r.status === 401 || r.status === 403 || r.status === 405
      || _looksLoginHtml;
  if (sessionBroken) {
    // 낙관 캐시('probe-ok')가 거짓 통과하지 않도록 재확보 전에 즉시 폐기(안 하면 1단계가 또 통과→무한 재시도).
    window.CSMSession.invalidate('one360');
    if (await window.CSMSession.ensureSession('one360')) {
      r = await fetchWith5xxRetry();
    }
  }
  if (!r.ok) {
    // #4(P2): 재시도 응답도 세션실패면 방금 생긴 낙관 캐시를 폐기하고 종료한다. 안 그러면 실패가
    //   확인된 상태인데 다음 호출의 첫 ensureSession 이 probe-ok 캐시로 거짓 통과한다.
    if (r.status === 401 || r.status === 403 || r.status === 400 || r.status === 405
        || r.type === 'opaqueredirect' || r.status === 0) {
      window.CSMSession.invalidate('one360');
    }
    const txt = await r.text().catch(() => '');
    throw new Error(`ONE360 ${r.status}: ${txt.slice(0, 200)}`);
  }
  const ct = r.headers && r.headers.get ? r.headers.get('content-type') : null;
  if (ct && /text\/html/i.test(ct)) {
    // 재시도 후에도 로그인 HTML → 세션 확립 실패. 캐시 폐기 후 throw(다음 호출이 캐시로 거짓 통과 방지).
    window.CSMSession.invalidate('one360');
    throw new Error('ONE360 로그인 필요(HTML 응답)');
  }
  let data;
  try { data = await r.json(); }
  catch (e) {
    if (e && e.name === 'AbortError') throw new Error('응답 없음(90초) — 서버 지연. 잠시 후 다시 시도하세요'); // Codex LOW: 본문 수신 중 상한
    throw e;
  }
  const rows = data?.rows || [];
  // 🚨 2026-11-12(크롬 v1.38.48 이식): SSO 미완주/죽은 세션으로도 서버가 200+빈rows 를 줄 수 있어,
  //   loader 가 빈 결과를 캐시하면 재클릭해도 재조회 skip → "데이터 없음" 박제. _fresh 로 "이 200 을
  //   신뢰할 수 있는가(세션이 실제 확립됨)"를 실어, loader 가 "빈 rows + !_fresh"면 캐시하지 않게 한다.
  //   🚨 2026-11-13 수정: 과거엔 reacquired(invalidate+재확보 분기)만 fresh 로 봤는데, 정상적으로
  //     ensureSession 이 첫 호출에 통과하면 reacquired=false → "진짜 0건"까지 !_fresh 로 오판해
  //     "세션 확인 중…"을 띄웠다(크롬과 동형 버그). iOS 는 ensureSession('one360')이 프로브 valid
  //     또는 redirect+폴링 완주로 세션을 검증한 뒤에만 true 를 반환하는 선행 게이트다 → 여기(데이터
  //     파싱)까지 도달했다면 세션은 이미 확립·검증된 상태이므로 _fresh=true 가 맞다.
  //   비열거라 호출부(rows.length/forEach/map/JSON)엔 영향 없음.
  Object.defineProperty(rows, '_fresh', { value: true, enumerable: false });
  return rows;
}

// ── ONE360 캐시 read-through (크롬 background.js 패턴을 Safari popup 으로 이식) ─────────────
//   조회 래퍼(one360GetContract/Opp/CACV/Consumption/Trend) 진입부에서 relay 캐시(POST
//   /api/one360/cache)를 "ensureSession('one360') 앞"에 먼저 질의한다. HIT이면 어댑터로 raw shape
//   변환해 즉답 → ensureSession(활성탭 redirect 유발) 자체를 skip(이득 큼). MISS/에러/쿠키없음이면
//   조용히 null → 기존 live 경로(ensureSession 소유)로 폴백.
//
// 🚨 Safari 비대칭 (핵심 한계):
//   Chrome 은 chrome.cookies.getAll({url:'one360.for.sap'}) 로 HttpOnly JSESSIONID 를 포함한 쿠키
//   헤더를 조립해 x-one360-cookie 로 보낸다. Safari(iOS) WebExtension 의 browser.cookies 는 HttpOnly
//   쿠키를 돌려주지 않는다(Apple 공식 compat 제약). relay 의 세션검증(isSessionValid)은 datablock
//   metadata probe 200 이 필요 = 서버등록 JSESSIONID 필수 → JSESSIONID 빠진 쿠키는 relay 401 →
//   queryCache null → live 폴백. 즉 Safari iOS 는 실질적으로 캐시를 못 타고 항상 live 로 내려간다.
//   그래도 배선/어댑터는 Chrome 과 동일하게 둔다(쿠키가 되는 환경이면 그대로 동작, 회귀 0).
//
// 🚨 정합성 원칙(크롬과 동일):
//   - 이 경로는 live(one360Fetch) 호출도, ensureSession/invalidate('one360') 호출도 절대 하지 않는다.
//     재인증(활성탭 redirect)·_ssoPromise/lease 소유권은 전적으로 live 경로에 남긴다.
//   - queryCache 는 어떤 실패에서도 throw 하지 않고 null 을 돌려 호출측이 live 로 폴백하게 한다.

// browser.cookies 로 one360.for.sap 쿠키를 'name=value; ...' 헤더로 조립. 없거나 실패면 null.
//   🚨 Safari iOS 는 HttpOnly(JSESSIONID)를 제외하고 반환 → 조립돼도 relay 세션검증 실패가 정상.
//      쿠키 API 가 아예 없거나(permission/미지원) 빈 배열이면 null → 캐시 skip.
async function getOne360CookieHeader() {
  try {
    const api = (typeof browser !== 'undefined' ? browser : (typeof chrome !== 'undefined' ? chrome : null));
    if (!api || !api.cookies || typeof api.cookies.getAll !== 'function') return null;
    const cookies = await api.cookies.getAll({ url: 'https://one360.for.sap/' });
    if (!Array.isArray(cookies) || !cookies.length) return null;
    return cookies.map(c => `${c.name}=${c.value}`).join('; ');
  } catch (_) {
    return null; // 쿠키 API 거부/예외 → 캐시 skip(정합성: 캐시는 재인증 소유 안 함)
  }
}

// normalizeSaId — 크롬 background.js 정본과 동일(어댑터 _saId pairing 키). Safari live 스냅샷은 raw SA
//   라벨을 쓰지만, 캐시 HIT 경로의 trend 조회는 metricId 로만 매칭하므로 _saId 는 안정 키로만 쓰인다.
function normalizeSaIdForCache(saRaw, year) {
  const s = String(saRaw || '').toUpperCase();
  const y = year || new Date().getFullYear();
  if (s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI')) return `SADA.${y}`;
  if (s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY')) return `SABTP.${y}`;
  return saRaw;
}

// relay 캐시 질의. 섹션 flag 로 질의 → HIT이면 parse된 summary output, 아니면 null(throw 안 함).
//   🚨 getOne360CookieHeader()(쿠키만)만 쓰고 ensureSession/invalidate 는 절대 호출 안 함.
//   토큰(_one360CacheToken)이 있으면 cacheToken 으로 넘겨 x-cache-token 인증(iOS). 없으면 쿠키만.
// 캐시 HIT 메모(ext v1.53.11 이식): 프리페치가 받아둔 4섹션을 탭 클릭 때 relay 재질의 없이 즉답. HIT 만, 5분.
const _one360CacheMemo = new Map(); // key → { out, at }
const _ONE360_CACHE_MEMO_TTL_MS = 5 * 60 * 1000;
function _evictOne360Memo(crmId) {
  const pre = String(crmId).replace(/^0+/, '') + '::';
  for (const k of [..._one360CacheMemo.keys()]) if (k.startsWith(pre)) _one360CacheMemo.delete(k);
}
async function one360CacheQuery(crmId, section, opts) {
  if (_fl(crmId)) { _evictOne360Memo(crmId); return null; } // ↻ forceLive → MISS 취급(라이브) + 그 고객 메모 폐기(Codex P2)
  try {
    const RT = window.One360CacheReadThrough;
    if (!RT) return null;
    const flags = RT.flagsForProfile(section, opts || {});
    if (!flags) return null;                       // 비적격 섹션 → 캐시 skip
    const memoKey = String(crmId).replace(/^0+/, '') + '::' + section + '::' + JSON.stringify(flags);
    const memo = _one360CacheMemo.get(memoKey);
    if (memo && (Date.now() - memo.at) < _ONE360_CACHE_MEMO_TTL_MS) { try { markCachedIfSelected(section, crmId); } catch (_) {} return memo.out; }
    const cookieHeader = await getOne360CookieHeader(); // 쿠키 없으면 null → 토큰으로 인증 시도
    let authFail = false;
    const out = await RT.queryCache(crmId, flags, cookieHeader, {
      cacheToken: _one360CacheToken || '',
      onAuthFail: () => { authFail = true; }, // relay 관문 인증 거부(proxy_error) → ⚠️ toast 신호(Fix4)
    });
    // 🚨 toast 귀속은 "이 조회의 crmId"로 고정(await 중 _selectedAccount 가 바뀌어 다른 계정에 잘못
    //   귀속되는 레이스 방지, Codex minor). 배지는 현재 선택 고객과 같을 때만.
    if (out) { _one360CacheMemo.set(memoKey, { out, at: Date.now() }); try { markCachedIfSelected(section, crmId); } catch (_) {} }  // HIT → 탭 ⚡ 배지(현재 고객만)
    else if (authFail) { try { toastIfCacheAuthFail(); } catch (_) {} } // 인증실패로 캐시 못 씀 → ⚠️ (probe 점검)
    return out;
  } catch (_) {
    return null;                                   // 캐시 요청이 절대 조회를 죽이지 않게
  }
}

// ── Consumption read-through 전용 단기 캐시(크롬과 동일) ──────────────────────
//   Consumption 은 2단계(snapshot 1회 + per-metric trend N회). HIT 시 trend 가 매번 프록시를 재질의하지
//   않도록 adapt 결과를 crmId 별로 짧게 보관하고, 같은 crmId 의 trend 가 trendByMetricId 를 재사용.
const _one360ConsCache = new Map();   // crmId → { adapted, at }
const _one360ConsPending = new Map(); // crmId → Promise (in-flight 공유: 동시 호출 중복 프록시 방지)
const _ONE360_CONS_TTL_MS = 60 * 1000; // 1분(한 로드 세션 동안만 유효)
async function one360ConsumptionCacheGet(crmId) {
  if (_fl(crmId)) { _one360ConsCache.delete(String(crmId)); return null; } // ↻ forceLive
  const key = String(crmId);
  const hit = _one360ConsCache.get(key);
  if (hit && (Date.now() - hit.at) < _ONE360_CONS_TTL_MS) { try { markCachedIfSelected('consumption', crmId); } catch (_) {} return hit.adapted; } // Codex P2: 단기캐시 HIT 도 배지
  const inflight = _one360ConsPending.get(key);
  if (inflight) return inflight;
  const RT = window.One360CacheReadThrough;
  if (!RT) return null;
  const p = (async () => {
    const summary = await one360CacheQuery(crmId, 'consumption', {});
    if (!summary || !Array.isArray(summary.consumption)) return null;
    const adapted = RT.adaptConsumption(summary.consumption, {
      saBucketOf, normalizeSaId: normalizeSaIdForCache, year: new Date().getFullYear()
    });
    _one360ConsCache.set(key, { adapted, at: Date.now() });
    return adapted;
  })().finally(() => { _one360ConsPending.delete(key); });
  _one360ConsPending.set(key, p);
  return p;
}

// ── ONE360 조회 래퍼 (background 핸들러 로직을 popup으로 이식. 반환 형태 {ok,...} 유지) ──
// (one360GetAccount 제거 2026-12-07: contract/cacv/consumption 로더가 account 선행조회를 버리고
//   CRM ID 를 accountId 로 직접 쓰면서 호출처가 0이 됨. account datablock 프로필 정의는 session
//   probe 가 계속 사용하므로 유지. _accountIdCache 도 함께 제거.)
async function one360GetContract(accountId) {
  // read-through: 캐시 HIT이면 어댑터로 raw shape 변환해 즉답(ensureSession/one360Fetch skip). MISS/에러면 폴백.
  const summary = await one360CacheQuery(accountId, 'contract', {});
  if (summary && Array.isArray(summary.contracts)) {
    const rows = window.One360CacheReadThrough.adaptContracts(summary.contracts, saBucketOf);
    return { ok: true, rows, fresh: rows._fresh === true };
  }
  const rows = await one360ProfileRows('contracts', { accountId, currency: 'EUR', saIds: null, periods: ['Current', 'Future'] });
  rows.forEach(r => { r._saBucket = saBucketOf((r.values || r).Solution_Area_ID || ''); });
  return { ok: true, rows, fresh: rows._fresh === true };
}

// ── ONE360 Opp 조회 (크롬 background.js ONE360_OPP 핸들러를 popup in-page로 이식) ──
// Cloud + OnPrem + Service 3개 datablock 병렬 조회. background 메시지 경로 대신 one360Fetch 직접 호출.
async function one360GetOpp(accountId) {
  const mapOpp = (rows, type) => ({ items: rows.map(r => ({ ...(r.values || r), _type: type })), fresh: rows._fresh === true });
  try {
    // read-through: 캐시 HIT이면 3-type 통합 opp 를 어댑터로 flat raw 변환해 즉답. MISS/에러면 폴백.
    const summary = await one360CacheQuery(accountId, 'opp', {});
    if (summary && Array.isArray(summary.opportunities)) {
      const rows = window.One360CacheReadThrough.adaptOpps(summary.opportunities);
      return { ok: true, rows, fresh: rows._fresh === true };
    }
    const results = await Promise.all([
      one360ProfileRows('oppCloud', { accountId, saIds: null, quarters: null }).then(rows => mapOpp(rows, 'Cloud')),
      one360ProfileRows('oppOnprem', { accountId, saIds: null, quarters: null }).then(rows => mapOpp(rows, 'OnPrem')),
      one360ProfileRows('oppService', { accountId, saIds: null, quarters: null }).then(rows => mapOpp(rows, 'Service')),
    ]);
    return { ok: true, rows: results.flatMap(r => r.items), fresh: results.some(r => r.fresh) };
  } catch (e) { return { ok: false, error: e.message }; }
}

async function one360GetConsumption(accountId, guId) {
  // read-through: 캐시 HIT이면 byMetric → snapshot 행배열 어댑터로 즉답. MISS/에러면 폴백.
  // 🔧 2026-12-07(수정2): byMetric(subscription) 0이어도 usageBased(BTP credit) 있으면 HIT(라이브 폴백 안 함).
  //   credit 만 있는 고객이 매번 라이브로 떨어지던 문제 수정. ext background.js 와 동형.
  const adapted = await one360ConsumptionCacheGet(accountId);
  const hasSnapshot = adapted && Array.isArray(adapted.snapshotRows) && adapted.snapshotRows.length;
  const hasCredit = adapted && adapted.usageBased && adapted.usageBased.ok;
  if (hasSnapshot || hasCredit) {
    const rows = (adapted && adapted.snapshotRows) || [];
    return { ok: true, rows, fresh: rows._fresh === true };
  }
  const rows = await one360ProfileRows('licenseSnapshot', { accountId, guAccountId: guId, saIds: null, metricId: null });
  rows.forEach(r => {
    const sa = (r.values || r).Solution_Area_ID || '';
    r._saBucket = saBucketOf(sa); r._saId = sa;
  });
  return { ok: true, rows, fresh: rows._fresh === true };
}

async function one360GetConsumptionTrend(accountId, saId, metricId) {
  // read-through: 같은 crmId snapshot 이 캐시 HIT 였으면 trendByMetricId 에서 해당 metric 행배열 재사용.
  const adapted = await one360ConsumptionCacheGet(accountId);
  if (adapted && adapted.trendByMetricId && metricId != null) {
    const rows = adapted.trendByMetricId[metricId];
    if (Array.isArray(rows)) return { ok: true, rows };
  }
  const rows = await one360ProfileRows('licenseTrend', { accountId, saIds: saId ? [saId] : null, metricId: metricId == null ? null : metricId });
  return { ok: true, rows };
}

// ONE360 BTP Credit(CPEA/BTPEA/PAYGO) — subscription datablock에 없는 사용량기반 소비.
//   royalty(reporting.ondemand.com XLSX) 대체(2026-12): 크롬 ext 와 동형으로 relay 캐시의 credit
//   usageBased 를 그대로 쓴다. credit shape = { ok, reason, balanceTrend[], serviceByMonth[], lineItems[] }.
//   캐시 HIT 이면 캐시, MISS 면 크롬 ext(background ONE360_BTP_CREDIT)와 동일하게 직접 조회한다.
//   🔧 2026-12-18: 과거 1c32f6d(크롬 동형 이식) 때 ext 의 live 경로(btp-credit-payload.js)를 빠뜨려
//   캐시 MISS 고객은 항상 NOT_FETCHED 였다. 공유 빌더로 ① balance → 최신 청구월 → ② 그 월/연도로 service.
async function one360GetCredit(crmId) {
  // read-through: consumption 캐시 HIT 이면 adapted.usageBased(credit shape)를 그대로 반환.
  try {
    const adapted = await one360ConsumptionCacheGet(crmId);
    if (adapted && adapted.usageBased && adapted.usageBased.ok) return adapted.usageBased;
  } catch (_) { /* 캐시 실패는 조용히 무시 → live */ }
  const out = { source: 'one360-btp-credit', ok: false, balanceTrend: [], serviceByMonth: [], lineItems: [] };
  const BP = self.BtpCreditPayload;
  if (!BP) { out.reason = 'PAYLOAD_NOT_LOADED'; return out; }
  try {
    const balReq = BP.buildBtpBalanceRequest(crmId);
    const balRows = await one360Fetch(balReq.datablockId, balReq.payload, 'one360.for.sap', balReq.version);
    out.balanceTrend = (balRows || []).map(r => r.values || r);
    const billMonth = BP.latestBilledMonth(balRows) || BP.prevMonthYm();
    const svcReq = BP.buildBtpServiceRequest(crmId, BP.saCodeForMonth(billMonth), billMonth);
    const svcRows = await one360Fetch(svcReq.datablockId, svcReq.payload, 'one360.for.sap', svcReq.version);
    out.serviceByMonth = (svcRows || []).map(r => r.values || r);
    out.latestMonth = billMonth;
    out.ok = true;
  } catch (e) {
    out.reason = 'EXCEPTION_' + (e && e.message ? e.message : 'unknown');
  }
  return out;
}

// cACV 행을 요청 연도로 자른다(캐시 기본 범위는 최근 ~14개월이라 전년 말이 섞임). _fresh 보존.
function filterCacvRowsToYear(rows, year) {
  if (!year || !Array.isArray(rows)) return rows;
  const y = String(year);
  const out = rows.filter(r => String(((r && (r.values || r)) || {}).Month || '').startsWith(y));
  if (rows._fresh === true) Object.defineProperty(out, '_fresh', { value: true, enumerable: false });
  return out;
}
async function one360GetCACV(accountId, saFilter, year) {
  // read-through: 캐시 HIT이면 cacv 어댑터로 raw shape 변환해 즉답. MISS/에러면 폴백.
  //   year 를 flag 로 전달(캐시 command 와 일치해야 HIT; 불일치면 endpoint 가 MISS → 폴백).
  // 🔧 2026-12-08: --year 를 붙이지 않는다. relay 는 --year 요청을 '그 해 1월~최신월이 전부 있을 때만' HIT 로
  //   판정해(isPeriodComplete), 연중 계약 시작 고객(Dongkuk 2026-07~)은 영원히 MISS → 느린 라이브(59s 500→120s 504).
  //   배치가 저장하는 기본 범위(['--cacv'] = 최근 ~14개월, 올해 포함)로 질의하면 즉시 HIT.
  const summary = await one360CacheQuery(accountId, 'cacv', {});
  if (summary && Array.isArray(summary.cacv)) {
    let rows = window.One360CacheReadThrough.adaptCacv(summary.cacv, saBucketOf);
    rows = filterCacvRowsToYear(rows, year); // Codex MEDIUM: 캐시(최근 ~14개월)와 라이브(그 해)의 화면 범위 일치
    // 등치: live 는 one360ProfileSaIds(saFilter) 로 SA 를 서버필터한다. 캐시 HIT 도 _saBucket 으로
    //   동일 로컬필터해야 BDC-only 요청에 BTP 행이 안 샌다. 미지정/BDC+BTP 둘 다 → 전체(live null=전체 동치).
    const sf = Array.isArray(saFilter) ? saFilter : null;
    if (sf && sf.length && !(sf.includes('BDC') && sf.includes('BTP'))) {
      const keep = new Set(sf); // 'BDC'|'BTP'
      const filtered = rows.filter(r => keep.has(r._saBucket));
      if (rows._fresh === true) Object.defineProperty(filtered, '_fresh', { value: true, enumerable: false });
      rows = filtered;
    }
    return { ok: true, rows, fresh: rows._fresh === true };
  }
  const rows = await one360ProfileRows('cacv', { accountId, currency: 'EUR', saIds: one360ProfileSaIds(saFilter, year), year });
  rows.forEach(r => { r._saBucket = saBucketOf((r.values || r).Solution_Area_ID || ''); });
  return { ok: true, rows, fresh: rows._fresh === true };
}

/**
 * Panel structure (Obsidian pattern)
 * @typedef {Object} Panel
 * @property {string} heading - Panel title
 * @property {string} [subtitle] - Optional subtitle
 * @property {Section[]} sections - Content sections
 */

/**
 * Section structure (clickable card or detail view)
 * @typedef {Object} Section
 * @property {string} title - Section title
 * @property {string} [subtitle] - Optional subtitle
 * @property {Block[]} blocks - Content blocks
 * @property {Panel} [detail] - Drilldown target (makes section clickable)
 * @property {string} [sa] - Solution Area (for filtering)
 * @property {string} [group] - Category group (contract/cacv/consumption)
 */

/**
 * Block types (content primitives)
 * @typedef {Object} Block
 * @property {'kv'|'table'|'chart'|'text'|'spinner'} kind
 * @property {Array} [rows] - For kv/table
 * @property {Array} [columns] - For table
 * @property {string} [text] - For text/spinner
 * @property {Array} [labels] - For chart (x-axis)
 * @property {Array} [series] - For chart (datasets)
 * @property {'bar'|'line'} [mode] - Chart type
 * @property {'eur'|'int'} [valueFmt] - Value formatter
 */

/**
 * Navigate to a panel (push onto stack)
 */
function navigateTo(panel) {
  // 드릴다운 패널은 부모와 같은 탭 컨테이너에 그려야 한다.
  // 부모(현재 top)의 containerGroup을 상속시켜 renderCurrentPanel이 컨테이너를 찾도록 한다.
  const parent = _viewStack[_viewStack.length - 1];
  if (parent && !panel.containerGroup) {
    panel.containerGroup = resolveContainerGroup(parent);
  }
  _viewStack.push(panel);
  renderCurrentPanel();

  // 지연 로드 훅: 드릴다운 진입 시 1회 실행(예: Consumption 월별 트렌드 조회).
  // onEnter는 panel.sections를 채운 뒤 renderCurrentPanel()을 다시 부른다.
  if (typeof panel.onEnter === 'function' && !panel._entered) {
    panel._entered = true;
    Promise.resolve(panel.onEnter(panel)).then(() => {
      // 사용자가 그새 Back을 눌렀으면 재렌더하지 않는다.
      if (_viewStack[_viewStack.length - 1] === panel) renderCurrentPanel();
    }).catch(err => console.error('[navigateTo onEnter] 실패:', err));
  }
}

/**
 * 패널이 그려질 탭 컨테이너의 group 키를 결정한다.
 * 우선순위: panel.containerGroup → 첫 섹션의 group.
 */
function resolveContainerGroup(panel) {
  if (panel.containerGroup) return panel.containerGroup;
  const firstSection = panel.sections && panel.sections[0];
  return firstSection && firstSection.group;
}

/**
 * Go back (pop from stack)
 */
function goBack() {
  if (_viewStack.length > 1) {
    _viewStack.pop();
    renderCurrentPanel();
  }
}

/**
 * Render the current top panel
 */
function renderCurrentPanel() {
  if (_viewStack.length === 0) {
    console.warn('[renderCurrentPanel] viewStack 비어있음');
    return;
  }

  const panel = _viewStack[_viewStack.length - 1];
  const isRoot = _viewStack.length === 1;

  // Determine container based on group (contract/cacv/consumption).
  // 드릴다운 패널은 섹션에 group이 없을 수 있으므로 containerGroup(부모 상속)을 우선 사용한다.
  let container;
  const group = resolveContainerGroup(panel);
  console.log('[renderCurrentPanel] group:', group, 'isRoot:', isRoot);

  if (group === 'contract') {
    container = document.querySelector('#contractTab .overview-section-body');
  } else if (group === 'cacv') {
    container = document.querySelector('#cacvTab .overview-section-body');
  } else if (group === 'consumption') {
    container = document.querySelector('#consumptionTab .overview-section-body');
  } else if (group === 'ai360') {
    container = document.querySelector('#ai360Tab .overview-section-body');
  }

  console.log('[renderCurrentPanel] container:', container ? 'found' : 'NOT FOUND');
  if (!container) return;

  // Clear and rebuild
  container.innerHTML = '';

  // Back button (only for drilled panels)
  if (!isRoot) {
    const backBtn = document.createElement('button');
    backBtn.className = 'one360-back-btn';
    backBtn.innerHTML = '← Back';
    backBtn.onclick = goBack;
    container.appendChild(backBtn);
  }

  // Panel heading
  if (panel.heading) {
    const headingDiv = document.createElement('div');
    headingDiv.className = 'one360-panel-heading';
    headingDiv.textContent = panel.heading;
    if (panel.subtitle) {
      const subtitleSpan = document.createElement('div');
      subtitleSpan.className = 'one360-panel-subtitle';
      subtitleSpan.textContent = panel.subtitle;
      headingDiv.appendChild(subtitleSpan);
    }
    container.appendChild(headingDiv);
  }

  // Render sections
  console.log('[renderCurrentPanel] sections:', panel.sections.length, 'isRoot:', isRoot);
  panel.sections.forEach((section, idx) => {
    console.log(`[renderSection#${idx}] title:`, section.title, 'hasDetail:', !!section.detail);
    const sectionEl = renderSection(section);
    container.appendChild(sectionEl);
  });
}

/**
 * Render a single section
 */
// ── 메일 붙여넣기용 복사 (2026-12-08) ─────────────────────────────────────────
//   EmailCopy(email-copy.js)가 화면 데이터로 인라인 스타일 HTML 생성, 차트는 canvas → PNG data URI.
//   클립보드엔 text/html + text/plain 동시 기록 → 메일 본문엔 서식 그대로, 텍스트 편집기엔 일반 텍스트.
function chartImgOf(block) {
  try { return block && block._canvas ? block._canvas.toDataURL('image/png') : null; } catch (_) { return null; }
}
async function copyRichToClipboard(html) {
  const plain = EmailCopy.htmlToPlain(html);
  // 🔧 Codex MEDIUM: 사용자 제스처 안에서 "동기" 복사를 먼저(execCommand — Safari 는 await 뒤 제스처가 만료돼
  //   비동기 실패 후 폴백도 실패할 수 있다). 실패할 때만 비동기 Clipboard API.
  try {
    const d = document.createElement('div');
    d.contentEditable = 'true';
    d.style.cssText = 'position:fixed;left:-9999px;top:0;';
    d.innerHTML = html;
    document.body.appendChild(d);
    const range = document.createRange(); range.selectNodeContents(d);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    const ok = document.execCommand('copy');
    sel.removeAllRanges(); d.remove();
    if (ok) return true;
  } catch (_) { /* 아래 비동기 API 로 */ }
  try {
    if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      return true;
    }
  } catch (_) {}
  return false;
}
const COPY_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6zM2 5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-1h1v1a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v1H2z"/></svg>';
// buildHtml: 클릭 시점에 HTML 생성(그 순간 차트 canvas 를 캡처).
function makeCopyButton(buildHtml) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'copy-section-btn';
  btn.title = t('copyForMail');
  btn.innerHTML = COPY_ICON_SVG;
  btn.addEventListener('click', async (e) => {
    e.stopPropagation(); e.preventDefault();
    let html = '';
    try { html = buildHtml(); } catch (err) { console.warn('[CSM] 복사 HTML 생성 실패:', err); }
    const ok = !!html && await copyRichToClipboard(html);
    showToast(ok ? t('copiedForMail') : t('copyFailed'), ok ? 'info' : 'error', 1800);
  });
  return btn;
}
const COPY_SKIP_TEXT = /클릭하여|click to|クリック|点击/i; // 화면 전용 안내 문구는 메일에서 제외

function renderSection(section) {
  const div = document.createElement('div');
  div.className = 'one360-section';

  // Make clickable if detail exists
  if (section.detail) {
    console.log('[renderSection] 드릴다운 클릭 이벤트 등록:', section.title);
    div.classList.add('one360-section-clickable');
    div.onclick = () => {
      console.log('[navigateTo] 드릴다운:', section.title);
      navigateTo(section.detail);
    };
  }

  // Title row
  const titleDiv = document.createElement('div');
  titleDiv.className = 'one360-section-title';
  titleDiv.textContent = section.title;
  div.appendChild(titleDiv);
  // 섹션 단위 메일 복사(Contract 등 section.copyable) — 드릴다운 상세는 포함하지 않는다.
  if (section.copyable) {
    div.classList.add('has-copy-btn');
    div.appendChild(makeCopyButton(() => EmailCopy.wrapEmail(
      EmailCopy.sectionToEmailHtml(section, chartImgOf, { skipText: COPY_SKIP_TEXT }),
      _viewStack[0] && _viewStack[0].heading)));
  }

  // Subtitle
  if (section.subtitle) {
    const subtitleDiv = document.createElement('div');
    subtitleDiv.className = 'one360-section-subtitle';
    subtitleDiv.textContent = section.subtitle;
    div.appendChild(subtitleDiv);
  }

  // Blocks
  if (section.blocks) {
    section.blocks.forEach(block => {
      const blockEl = renderBlock(block);
      if (blockEl) div.appendChild(blockEl);
    });
  }

  return div;
}

/**
 * Render a single block
 */
function renderBlock(block) {
  switch (block.kind) {
    case 'kv': return renderKvBlock(block);
    case 'contractCard': return renderContractCardBlock(block);
    case 'table': return renderTableBlock(block);
    case 'chart': return renderChartBlock(block);
    case 'text': return renderTextBlock(block);
    case 'spinner': return renderSpinnerBlock(block);
    default: return null;
  }
}

/**
 * Render a Contract card block — 계약 1건 2줄 카드(Chrome 포팅).
 *   ① 제품명(좌, ellipsis) + Qty·ACV·TCV 칩(우, 폭 고정 정렬) ② 기간·D-nn + Order·Initial(ICP 딥링크).
 */
function renderContractCardBlock(block) {
  const card = document.createElement('div');
  card.className = 'contract-card';
  if (block.badge && block.badge.tone) card.classList.add(`contract-card-${block.badge.tone}`);

  const head = document.createElement('div');
  head.className = 'contract-card-head';
  const nameEl = document.createElement('span');
  nameEl.className = 'contract-card-name';
  nameEl.textContent = block.name;
  nameEl.title = block.name;
  head.appendChild(nameEl);
  const chips = document.createElement('span');
  chips.className = 'contract-card-chips';
  const qtyChip = block.qty
    ? `<span class="contract-chip contract-chip-qty">Qty ${escHtml(block.qty)}</span>`
    : `<span class="contract-chip contract-chip-qty contract-chip-empty" aria-hidden="true"></span>`;
  chips.innerHTML = qtyChip +
    `<span class="contract-chip contract-chip-acv">ACV ${escHtml(block.acv)}</span>` +
    `<span class="contract-chip contract-chip-tcv">TCV ${escHtml(block.tcv)}</span>`;
  head.appendChild(chips);
  card.appendChild(head);

  const linkOf = (label, val, url) => {
    if (!val) return '';
    const inner = url
      ? `<a href="${escHtml(url)}" target="_blank" rel="noopener" class="contract-order-link">${escHtml(String(val))}</a>`
      : escHtml(String(val));
    return `<span class="contract-meta"><span class="contract-meta-label">${label}</span>${inner}</span>`;
  };
  const dday = block.badge
    ? ` <span class="contract-dday contract-dday-${block.badge.tone}">· ${escHtml(block.badge.text)}</span>` : '';
  const meta = document.createElement('div');
  meta.className = 'contract-card-meta';
  meta.innerHTML =
    `<span class="contract-meta"><span class="contract-meta-label">기간</span>${escHtml(block.period)}${dday}</span>` +
    linkOf('Order', block.order, block.orderUrl) +
    linkOf('Initial', block.initialOrder, block.initialOrderUrl);
  card.appendChild(meta);
  return card;
}

/**
 * Render key-value pairs
 */
function renderKvBlock(block) {
  const div = document.createElement('div');
  div.className = 'one360-kv-block';

  block.rows.forEach(row => {
    const rowDiv = document.createElement('div');
    rowDiv.className = 'one360-kv-row';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'one360-kv-label';
    labelSpan.textContent = row.label;

    const valueSpan = document.createElement('span');
    valueSpan.className = 'one360-kv-value';
    valueSpan.textContent = row.value;
    if (row.tone === 'warn') valueSpan.style.color = '#d32f2f';
    if (row.tone === 'caution') valueSpan.style.color = '#e67e00'; // 만료 주의(≤180일) — 주황
    if (row.tone === 'ok') valueSpan.style.color = '#388e3c';

    rowDiv.appendChild(labelSpan);
    rowDiv.appendChild(valueSpan);
    div.appendChild(rowDiv);
  });

  return div;
}

/**
 * Render table
 */
function renderTableBlock(block) {
  const table = document.createElement('table');
  table.className = 'one360-table';

  // Header
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  block.columns.forEach(col => {
    const th = document.createElement('th');
    th.textContent = col;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  // Body
  const tbody = document.createElement('tbody');
  block.rows.forEach(row => {
    const tr = document.createElement('tr');
    row.forEach(cell => {
      const td = document.createElement('td');
      td.textContent = typeof cell === 'object' ? cell.value : cell;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  return table;
}

/**
 * Render chart (Chart.js)
 */
function renderChartBlock(block) {
  const wrapper = document.createElement('div');
  wrapper.className = 'one360-chart-wrapper';

  const canvas = document.createElement('canvas');
  wrapper.appendChild(canvas);
  // 메일 복사 시 PNG 로 캡처하기 위해 블록에 canvas 참조(비열거 — JSON 직렬화/비교에 안 섞이게)
  try { Object.defineProperty(block, '_canvas', { value: canvas, enumerable: false, configurable: true, writable: true }); } catch (_) {}

  // 값 포맷터 — fmt('eur'|'pct'|'int') 지정 가능, 없으면 block.valueFmt.
  const fmtVal = (val, fmt) => {
    if (val == null) return null;
    const f = fmt || block.valueFmt;
    if (f === 'eur') return '€' + Number(val).toLocaleString('en-US', { maximumFractionDigits: 0 });
    if (f === 'pct') return Number(val).toFixed(2) + '%';
    if (f === 'int') return Number(val).toLocaleString('en-US', { maximumFractionDigits: 0 });
    return String(val);
  };

  // 보조축(axis:'right')을 쓰는 series가 있으면 dual-axis 구성.
  const hasRight = block.series.some(s => s.axis === 'right');

  // Chart.js config — series별 type(bar/line)·축·색 지정 지원.
  const colorOf = (tone, border) => {
    if (tone === 'forecast') return border ? '#7a8ca3' : '#9fb0c4';
    if (tone === 'ok') return border ? '#388e3c' : '#4caf50';
    if (tone === 'warn') return border ? '#f57c00' : '#ff9800';
    return border ? '#005a9e' : '#0078d4';
  };
  // 🔧 2026-12-08(작업 A): series 확장 — dashed(예측 점선), role:'band'(lo/hi 95% 구간 fill),
  //   diff(MoM% 배열 → 점 색 상승 green/하락 red + 툴팁), block.compact(미니 스파크라인).
  const diffColor = (d, fallback) => (d == null ? fallback : d > 0 ? '#388e3c' : d < 0 ? '#d32f2f' : fallback);
  const datasets = block.series.flatMap(s => {
    if (s.role === 'band') {
      const common = { type: 'line', borderWidth: 0, pointRadius: 0, pointHitRadius: 0, tension: 0.3,
        yAxisID: 'y', _hideLegend: true, _fmt: s.valueFmt };
      return [
        { ...common, label: `${s.label} 하한`, data: s.lo, fill: false, backgroundColor: 'transparent' },
        { ...common, label: s.label, data: s.hi, fill: '-1', backgroundColor: 'rgba(0, 120, 212, 0.12)', _hideLegend: false },
      ];
    }
    const isLine = s.type === 'line' || (!s.type && block.mode === 'line');
    const base = s.color || colorOf(s.tone, true); // series.color: 다중 메트릭 구분(Consumption 사용률)
    return [{
      type: isLine ? 'line' : 'bar',
      label: s.label,
      data: s.values,
      backgroundColor: s.color || colorOf(s.tone, false),
      borderColor: base,
      borderWidth: isLine ? (block.compact ? 1.5 : 2) : 1,
      borderDash: s.dashed ? [6, 4] : undefined,
      tension: isLine ? 0.3 : 0,
      yAxisID: s.axis === 'right' ? 'yRight' : 'y',
      _fmt: s.valueFmt,
      _diff: Array.isArray(s.diff) ? s.diff : null,
      pointRadius: isLine ? (block.compact ? 2 : (s.dashed ? 2 : 3)) : undefined,
      pointBackgroundColor: Array.isArray(s.diff) ? s.diff.map(d => diffColor(d, base)) : undefined,
      pointBorderColor: Array.isArray(s.diff) ? s.diff.map(d => diffColor(d, base)) : undefined,
    }];
  });

  if (block.compact) wrapper.classList.add('compact');
  const scales = block.compact
    ? { x: { display: false }, y: { display: false, beginAtZero: false } }
    : block.showAxis ? {
    y: {
      beginAtZero: block.beginAtZero !== false, // cACV 트렌드는 false — €18k 근처 변화가 평탄하게 묻히지 않게
      position: 'left',
      ticks: { callback: (val) => fmtVal(val) },
    },
  } : false;
  // 🔧 2026-12-09(AI360): block.stacked — 월별 누적 막대(AI 유형별 호출·기능별 AI Units 차감)
  if (scales && block.stacked) {
    scales.x = { ...(scales.x || {}), stacked: true };
    scales.y = { ...(scales.y || {}), stacked: true };
  }
  if (scales && hasRight) {
    scales.yRight = {
      beginAtZero: true,
      position: 'right',
      grid: { drawOnChartArea: false },
      ticks: { callback: (val) => val.toFixed(2) + '%' },
    };
  }

  const config = {
    type: block.mode === 'line' ? 'line' : 'bar',
    data: {
      labels: block.labels,
      datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false, // 🔧 Codex LOW: 메일 복사 시 애니메이션 중간 프레임(빈/보간 차트) 캡처 방지 + 렌더 가속
      plugins: {
        // block.title: 차트 제목(화면·메일 PNG 공통) — AI360 미니 추이는 기능명
        title: block.title ? { display: true, text: block.title, align: 'start', font: { size: block.compact ? 10 : 12, weight: block.compact ? 'normal' : 'bold' }, padding: { top: 0, bottom: block.compact ? 2 : 6 } } : { display: false },
        legend: {
          display: !block.compact && (block.showLegend === true || datasets.filter(d => !d._hideLegend).length > 1),
          labels: { filter: (item, data) => !data.datasets[item.datasetIndex]._hideLegend },
        },
        tooltip: {
          filter: (item) => !(item.dataset._hideLegend && /하한$/.test(item.dataset.label || '')),
          callbacks: {
            label: (ctx) => {
              let label = ctx.dataset.label || '';
              if (label) label += ': ';
              return label + fmtVal(ctx.parsed.y, ctx.dataset._fmt);
            },
            afterLabel: (ctx) => {
              const d = ctx.dataset._diff && ctx.dataset._diff[ctx.dataIndex];
              return d == null ? '' : `MoM ${d >= 0 ? '+' : ''}${d.toFixed(1)}%`;
            },
            afterBody: (items) => {
              if (!block.tooltipExtra || !items.length) return [];
              const extra = block.tooltipExtra[items[0].dataIndex];
              return Array.isArray(extra) ? extra : (extra ? [extra] : []);
            }
          }
        }
      },
      scales
    }
  };

  // Render after next tick (canvas needs to be in DOM)
  setTimeout(() => {
    new Chart(canvas, config);
  }, 0);

  return wrapper;
}

/**
 * Render text block
 */
function renderTextBlock(block) {
  const div = document.createElement('div');
  div.className = 'one360-text-block';
  div.textContent = block.text;
  return div;
}

/**
 * Render spinner (loading indicator)
 */
function renderSpinnerBlock(block) {
  const div = document.createElement('div');
  div.className = 'one360-spinner-block';
  div.innerHTML = `<div class="spinner"></div><span>${block.text || ''}</span>`;
  return div;
}


// ── ONE360 탭 공통 헬퍼 ──────────────────────────────────────────────
// 현재 체크된 컴포넌트 필터(BDC/BTP/OTHER)를 반환. 미선택이면 전체(안전 기본값).
function selectedComponents() {
  const checked = Array.from(document.querySelectorAll('.comp-chk:checked')).map(c => c.value);
  if (checked.length === 0) return ['BDC', 'BTP', 'OTHER'];
  return checked;
}

// 체크된 컴포넌트 → SA 매칭용 집합. BDC=Data&AI(SADA), BTP=BTP(SABTP), OTHER=그 외 전체.
function selectedSaNames() {
  const comps = selectedComponents();
  return { bdc: comps.includes('BDC'), btp: comps.includes('BTP'), other: comps.includes('OTHER') };
}

// row가 체크된 컴포넌트에 속하는지. background가 태깅한 _saBucket을 1순위로,
// 없으면(레거시 응답) SA 문자열 키워드 매칭(saMatches)으로 폴백.
function bucketMatches(row, active) {
  const bucket = row && row._saBucket;
  if (bucket === 'BDC') return active.bdc;
  if (bucket === 'BTP') return active.btp;
  if (bucket === 'OTHER') return active.other;
  // _saBucket 없음 → SA 문자열로 폴백.
  const v = (row && (row.values || row)) || {};
  const l = (row && row.labels) || {};
  const sa = l.Solution_Area_ID || v.Solution_Area_ID || v.Sub_Solution_Area || v.Solution_Area || '';
  return saMatches(sa, active);
}

// row의 SA 식별자(코드 SADA/SABTP 또는 이름)가 체크된 컴포넌트에 속하는지.
function saMatches(saValue, active) {
  const s = String(saValue || '').toUpperCase();
  // ⚠️ BTP 먼저 판정('BAIP - Technology Foundation'이 BDC로 새지 않게). BAIP 공통접두사는 신호 아님.
  //    relay SA_SIGNATURES 정합: BTP=SABTP/TECHNOLOGY FOUNDATION/BUSINESS TECHNOLOGY, BDC=SADA/DATA & AI.
  const isBtp = s.startsWith('SABTP') || s.includes('TECHNOLOGY FOUNDATION') || s.includes('BUSINESS TECHNOLOGY');
  const isBdc = s.startsWith('SADA') || s.includes('DATA & AI') || s.includes('DATA AND AI');
  if (isBtp) return active.btp;
  if (isBdc) return active.bdc;
  // SA를 BDC/BTP로 분류 못하면(기타 SA) Other 버킷으로 취급.
  return active.other;
}

// _viewStack을 루트 패널로 리셋하고 렌더. (최초 로드/필터 변경 시 루트로 복귀)
function resetRootPanel(group, heading, sections) {
  _viewStack.length = 0;
  _viewStack.push({ heading, containerGroup: group, sections });
  renderCurrentPanel();
}

// ── ONE360 Opp 탭 (크롬 확장에서 이식) ──────────────────────────────────────
const HARMONY_OPP_URL = 'https://sapit-home-prod-004.launchpad.cfapps.eu10.hana.ondemand.com/site#harmonyquote-Display?sap-ui-app-id-hint=1ff99794-b150-4e6d-ad32-d960c79f9a7a&/Opportunity/';

// Opp row 에서 _type(Cloud/OnPrem/Service)별로 논리 필드를 꺼낸다.
//   공통 raw 키(PHASE/ORIGIN/OWNER/DEAL_SCORE/UPSIDE·ADRM IMPACT)는 세 type 동일(라이브 응답 기준).
//   id/desc/drm/status/acv/closing/yq 만 type별 alias 키가 달라 분기한다(캐시 adaptOpps 호환).
//   캐시 경로(adaptOpps)는 확장 raw 키를 담지 않을 수 있으므로 "없으면 null" 로 방어적으로 읽는다.
function oppFields(row) {
  const t = (row && row._type) || '';
  const pick = (...keys) => {
    for (const k of keys) { const v = row[k]; if (v !== undefined && v !== null && v !== '') return v; }
    return null;
  };
  // 0 이 유효값인 수치 필드는 '' 만 결측으로 보고 0 은 보존한다.
  const num = (...keys) => {
    for (const k of keys) { const v = row[k]; if (v !== undefined && v !== null && v !== '') return v; }
    return null;
  };
  return {
    type: t,
    id: pick(t === 'Service' ? 'Opportunity_ID' : 'OpportunityID', 'OPPORTUNITY_ID'),
    desc: pick(t === 'Service' ? 'Opportunity_Description' : 'OpportunityDescription', 'OPPORTUNITY'),
    drm: pick(t === 'Service' ? 'DRM_Category' : 'DRMCategory', 'DRM_CATEGORY'),
    status: pick(t === 'Service' ? 'Opp_Status' : 'OppStatus', 'OPPORTUNITY_STATUS'),
    acv: num(
      t === 'Cloud' ? 'Cloud_New_ACV_Financial_Restricted'
        : t === 'OnPrem' ? 'RevenueUnweightedAfterSplit_MC_Financial_Restricted'
          : 'Restricted_ACV_Travel_curr_',
      // 라이브 raw 폴백
      t === 'Cloud' ? 'CLOUD_NEW_ACV_FLEX_FINANCIAL_RESTRICTED'
        : t === 'OnPrem' ? 'REVENUE_UNWEIGHTED_AFTER_SPLIT_MC_EUR_FINANCIAL_RESTRICTED'
          : 'ACV_TRAVEL_FLEX_FINANCIAL_RESTRICTED'),
    closing: pick(
      t === 'Service' ? 'Opportunity_Closing_Date' : t === 'Cloud' ? 'ClosingDateFactSource' : 'ClosingDate',
      'CLOSING_DATE'),
    yq: pick(t === 'Service' ? 'Year_Quarter_YYYY_Q_Q' : 'Year_Quarter', 'CLOSING_YEAR_QUARTER', 'YEAR_QUARTER'),
    // 확장 필드(공통 raw 키 + alias 폴백) — 캐시엔 없을 수 있음
    owner: pick('OppOwner', 'Opp_Owner', 'OPPORTUNITY_OWNER', 'Owner'),
    ownerUserId: pick('OPPORTUNITY_OWNER_USER_ID'),
    origin: pick('OPPORTUNITY_ORIGIN', 'Origin'),
    phase: pick('OPPORTUNITY_PHASE', 'Phase'),
    dealScore: num('DEAL_SCORE', 'Deal Score'),
    upsideAcv: num('UPSIDE_IMPACT_ACV_FLEX_FINANCIAL_RESTRICTED', 'Upside Impact ACV'),
    upsidePct: num('UPSIDE_IMPACT_PERCENT_FINANCIAL_RESTRICTED', 'Upside Impact %'),
    adrmAcv: num('ADRM_IMPACT_ACV_FLEX_FINANCIAL_RESTRICTED', 'aDRM Impact ACV'),
    adrmPct: num('ADRM_IMPACT_PERCENT_FINANCIAL_RESTRICTED', 'aDRM Impact %'),
    product: pick('logical-product-list-1'),
    distChannel: pick('DISTRIBUTION_CHANNEL'),
    svcAcctMgr: pick('SERVICES_ACCOUNT_MANAGER'),
    execSponsor: pick('EXECUTIVE_SPONSOR'),
    lastChange: pick('LAST_CHANGE_DATE'),
  };
}

// Opp 전용 수치 포맷 헬퍼(0 유효값 보존, 결측이면 null) — 전역 fmtEur(결측시 '—')와 이름 충돌 회피.
function fmtEurOpp(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  return '€' + n.toLocaleString();
}
function fmtPctOpp(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  // ONE360 UPSIDE/ADRM_IMPACT_PERCENT 는 0~1 소수 비율(HAR 실증: 0.7178, 0.0).
  //   값 크기로 단위를 추정하면 1.2→1.2%처럼 뒤바뀌므로 항상 *100 로 고정 환산(Codex P2).
  const pct = n * 100;
  return (Math.round(pct * 10) / 10) + '%';
}

function renderOpp(rows) {
  const panel = document.getElementById('oppTab');
  if (!panel) return;
  setProgress(''); // 조회 완료 렌더(데이터 0건 포함) → SSO 진행 메시지 제거
  if (!rows || rows.length === 0) {
    panel.innerHTML = '<div class="overview-section"><div class="overview-section-body">파이프라인 Opp 없음</div></div>';
    return;
  }

  const today = new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'

  // 오늘 이후 closing인 행만, closing 오름차순 정렬
  const future = rows
    .map(row => ({ row, f: oppFields(row) }))
    .filter(({ f }) => f.closing && f.closing >= today)
    .sort((a, b) => String(a.f.closing).localeCompare(String(b.f.closing)));

  if (future.length === 0) {
    panel.innerHTML = '<div class="overview-section"><div class="overview-section-body">예정된 Opp 없음</div></div>';
    return;
  }

  let html = '<div class="opp-list">';
  const copyData = []; // 메일 복사용(카드 순서와 같은 인덱스)
  for (const { f } of future) {
    const type = f.type || '';
    const oppId = f.id || '';
    const oppLink = oppId
      ? `<a href="${HARMONY_OPP_URL}${encodeURIComponent(oppId)}" target="_blank" class="opp-id-link">${escHtml(oppId)}</a>`
      : '<span class="opp-id-link" style="color:var(--text-muted)">-</span>';
    const acvFmt = fmtEurOpp(f.acv);
    const upsideAcvFmt = fmtEurOpp(f.upsideAcv);
    const upsidePctFmt = fmtPctOpp(f.upsidePct);
    const adrmAcvFmt = fmtEurOpp(f.adrmAcv);
    const adrmPctFmt = fmtPctOpp(f.adrmPct);

    // Phase(Sales Stage) 배지 — 있으면 헤더에 표시
    const phaseBadge = f.phase
      ? `<span class="opp-phase-badge">${escHtml(f.phase)}</span>` : '';

    // 메트릭 칩(값 있는 것만) — ACV / DRM·Score / Closing
    const chips = [];
    if (acvFmt) chips.push(`<span class="opp-chip opp-chip-acv">${escHtml(acvFmt)}</span>`);
    if (f.drm) {
      const score = f.dealScore !== null ? ` · ${escHtml(String(f.dealScore))}` : '';
      chips.push(`<span class="opp-chip">${escHtml(f.drm)}${score}</span>`);
    }
    if (f.closing) chips.push(`<span class="opp-chip opp-chip-date">📅 ${escHtml(f.closing)}${f.yq ? ` (${escHtml(f.yq)})` : ''}</span>`);

    // 담당/성격 라인(값 있는 것만)
    const meta = [];
    if (f.owner) meta.push(`<span class="opp-meta"><span class="opp-label">Owner</span>${escHtml(f.owner)}</span>`);
    if (f.origin) meta.push(`<span class="opp-meta"><span class="opp-label">Origin</span>${escHtml(f.origin)}</span>`);
    if (f.status) meta.push(`<span class="opp-meta"><span class="opp-label">Status</span>${escHtml(f.status)}</span>`);

    // 접힘 상세(Upside/aDRM Impact, 제품, 채널 등) — 표시할 게 있을 때만 토글 노출
    const detailRows = [];
    if (upsideAcvFmt || upsidePctFmt) {
      const parts = [upsideAcvFmt, upsidePctFmt ? `(${upsidePctFmt})` : null].filter(Boolean).join(' ');
      detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Upside Impact</span>${escHtml(parts)}</div>`);
    }
    if (adrmAcvFmt || adrmPctFmt) {
      const parts = [adrmAcvFmt, adrmPctFmt ? `(${adrmPctFmt})` : null].filter(Boolean).join(' ');
      detailRows.push(`<div class="opp-detail-row"><span class="opp-label">aDRM Impact</span>${escHtml(parts)}</div>`);
    }
    const prod = Array.isArray(f.product) ? f.product.join(', ') : f.product;
    if (prod) {
      detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Product</span>${escHtml(prod)}</div>`);
    }
    if (f.distChannel) detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Channel</span>${escHtml(f.distChannel)}</div>`);
    if (f.svcAcctMgr) detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Svc Mgr</span>${escHtml(f.svcAcctMgr)}</div>`);
    if (f.execSponsor) detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Exec Sponsor</span>${escHtml(f.execSponsor)}</div>`);
    if (f.lastChange) detailRows.push(`<div class="opp-detail-row"><span class="opp-label">Last Change</span>${escHtml(f.lastChange)}</div>`);

    const detailBlock = detailRows.length
      ? `<button class="opp-detail-toggle" type="button" aria-expanded="false">상세 ▾</button>
         <div class="opp-detail" hidden>${detailRows.join('')}</div>`
      : '';

    copyData.push({
      id: oppId, url: oppId ? HARMONY_OPP_URL + encodeURIComponent(oppId) : '', type,
      desc: f.desc || '', drm: f.drm || '', status: f.status || '',
      acv: acvFmt || '-', yq: f.yq || '', closing: f.closing || '',
      owner: f.owner || '', origin: f.origin || '', phase: f.phase || '',
      dealScore: f.dealScore !== null ? String(f.dealScore) : '',
      upside: (upsideAcvFmt || upsidePctFmt) ? [upsideAcvFmt, upsidePctFmt ? `(${upsidePctFmt})` : ''].filter(Boolean).join(' ') : '',
      adrm: (adrmAcvFmt || adrmPctFmt) ? [adrmAcvFmt, adrmPctFmt ? `(${adrmPctFmt})` : ''].filter(Boolean).join(' ') : '',
    });

    html += `<div class="opp-item has-copy-btn" data-copy-idx="${copyData.length - 1}">
      <div class="opp-head">${oppLink}<span class="opp-badge opp-type-${escHtml(type.toLowerCase())}">${escHtml(type)}</span>${phaseBadge}</div>
      <div class="opp-desc">${escHtml(f.desc || '-')}</div>
      ${chips.length ? `<div class="opp-chips">${chips.join('')}</div>` : ''}
      ${meta.length ? `<div class="opp-metas">${meta.join('')}</div>` : ''}
      ${detailBlock}
    </div>`;
  }
  html += '</div>';
  panel.innerHTML = html;
  // Opp 카드 단위 메일 복사 버튼
  panel.querySelectorAll('.opp-item[data-copy-idx]').forEach(el => {
    const o = copyData[Number(el.dataset.copyIdx)];
    if (o) el.appendChild(makeCopyButton(() => EmailCopy.wrapEmail(EmailCopy.oppToEmailHtml(o), `${selectedAccountLabel()} — Opp`)));
  });
  // 상세 토글(접힘/펼침)
  panel.querySelectorAll('.opp-detail-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const detail = btn.nextElementSibling;
      if (!detail) return;
      const open = detail.hasAttribute('hidden');
      if (open) { detail.removeAttribute('hidden'); btn.setAttribute('aria-expanded', 'true'); btn.textContent = '상세 ▴'; }
      else { detail.setAttribute('hidden', ''); btn.setAttribute('aria-expanded', 'false'); btn.textContent = '상세 ▾'; }
    });
  });
}

async function loadOpp() {
  if (!_selectedAccount) return;
  const panel = document.getElementById('oppTab');
  if (!panel) return;
  if (_oppAll !== null && _oppAll.crmId === _selectedAccount.crmId) {
    renderOpp(_oppAll.rows);
    return;
  }
  // 🚨 P2-3: 다른 로더(loadContract)와 동형 레이스 가드. crmId + 현재 탭 + 요청 시퀀스.
  //   종전엔 crmId 만 봐서, 같은 고객을 떠났다 재진입하거나 다른 탭으로 이동한 뒤 늦게 끝난 Opp 응답이
  //   최신 결과/화면을 덮어쓸 수 있었다(catch 엔 고객 검사조차 없었음).
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_oppReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId
    || _accountDetailTab !== 'opp' || _seq !== _oppReqSeq;
  panel.innerHTML = '<div class="overview-section"><div class="overview-section-body">Opp 정보 로딩 중...</div></div>';
  try {
    const res = await one360GetOpp(_crmId); // iOS: background 메시지 대신 in-page fetch
    if (isStale()) return;
    if (!res.ok) throw new Error(res.error);
    const rows = res.rows || [];
    // 빈 결과 + 미검증 세션(!fresh) → 죽은 세션의 가짜 빈일 수 있어 캐시하지 않음(재클릭 시 재조회).
    if (rows.length === 0 && !res.fresh) {
      if (isStale()) return;
      panel.innerHTML = '<div class="overview-section"><div class="overview-section-body" style="color:var(--text-muted);font-size:12px;">세션 확인 중… 잠시 후 다시 표시됩니다.</div></div>';
      return; // 캐시 미설정
    }
    _oppAll = { crmId: _crmId, rows };
    if (isStale()) return;
    renderOpp(rows);
  } catch (e) {
    if (isStale()) return; // P2-3: catch 도 가드 — 떠난 탭/고객에 오류 메시지 안 그림
    renderSectionError(panel, 'Opp', e, loadOpp);
  }
}

// ── ONE360 Downtime 탭 (크롬 확장에서 이식) ──────────────────────────────────
// 크롬은 background ONE360_DOWNTIME 메시지로 조회하지만, iOS는 in-page fetch(one360Fetch) 직접.
// datablock cb39593b, v539. 전체 SA(BDC+BTP+Other) 1회 조회 후 Component 토글은 클라이언트 필터.
async function one360GetDowntime(crmId) {
  try {
    // 🔧 2026-12-09: 500행 페이지를 offset 으로 반복(대형 고객 1년치가 500에서 잘리던 문제) — ext background 와 동일.
    const DP = self.DowntimePayload;
    const all = [];
    let fresh = false, truncated = false;
    for (let page = 0; page < DP.MAX_PAGES; page++) {
      const req = DP.buildDowntimeRequest(crmId, null, { offset: page * DP.PAGE_SIZE, fromDay: DP.fetchFromDay(new Date()) }); // ext 와 같은 시작일(가장 오래된 Report 분기 1일)
      const rows = (await one360Fetch(req.datablockId, req.payload, ONE360_HOST, req.version)) || [];
      if (page === 0) fresh = rows._fresh === true;
      all.push(...rows);
      if (rows.length < DP.PAGE_SIZE) break;
      if (page === DP.MAX_PAGES - 1) truncated = true;
    }
    return { ok: true, rows: all, fresh, truncated };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// row의 values 구조에서 값 꺼내기(AI360 aiVal과 동일 관례).
function _dtVal(r, col) { const v = (r && r.values) || r || {}; return v[col]; }
// GMT ISO → "YYYY-MM-DD HH:mm" 간결 표기.
function _dtTs(s) { return String(s || '').replace('T', ' ').replace('Z', '').slice(0, 16); }
function _dtDur(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

// downtime 이벤트의 SOLUTION_AREA → 버킷. 'Technology Foundation'=BTP / 'Data & AI'=BDC / 그 외=Other.
// ⚠️ 'Technology Foundation'도 'BAIP' 문자열을 포함하므로 BTP를 먼저 판정.
function downtimeEventBucket(row) {
  const sa = String(_dtVal(row, 'SOLUTION_AREA') || '').toUpperCase();
  if (sa.includes('TECHNOLOGY FOUNDATION')) return 'BTP';
  if (sa.includes('DATA & AI') || sa.includes('DATA AND AI')) return 'BDC';
  return 'OTHER';
}
// row가 현재 선택된 Component(BDC/BTP/Other)에 속하는지. 미선택 시 전체(selectedComponents 기본값).
function downtimeRowMatches(row) {
  const comps = selectedComponents();
  const b = downtimeEventBucket(row);
  return (b === 'BDC' && comps.includes('BDC'))
    || (b === 'BTP' && comps.includes('BTP'))
    || (b === 'OTHER' && comps.includes('OTHER'));
}

// 요약 KV 필터 정의: key → 테이블 행 술어. 클릭 시 _downtimeFilter 토글.
// ⚠️ EVENT_STATUS(In Process)는 종료된 이벤트도 In Process로 남아 무의미 → 요약/필터에서 제외.
const DOWNTIME_FILTERS = {
  unplanned:   { label: 'Unplanned',  pred: r => _dtVal(r, 'EVENT_TYPE_CONS') === 'Unplanned Event' },
  planned:     { label: 'Planned',    pred: r => _dtVal(r, 'EVENT_TYPE_CONS') === 'Planned Event' },
  maintenance: { label: 'Maintenance',pred: r => _dtVal(r, 'EVENT_TYPE_CONS') === 'Maintenance' },
  sla:         { labelKey: 'dtSla',     pred: r => _dtVal(r, 'SLA_RELEVANT') === 'Yes' },
  disruption:  { label: 'Disruption', pred: r => _dtVal(r, 'DOWNTIME_TYPE_CODE') === 'Disruption' },
};

// 현재 표시된 테이블을 TSV로 (복사 버튼용).
// Downtime 복사 = 다른 탭과 동일하게 HTML 표(서식 포함). copyRichToClipboard 가 text/html + text/plain 둘 다
//   클립보드에 넣어 메일/노트엔 진짜 표로, 순수텍스트 앱엔 htmlToPlain 정렬 텍스트로. 과거 TSV(탭구분 순수
//   텍스트)는 메일에 붙이면 탭 정렬이 깨져 "플랫 문자열"로 보였다(사용자 지적). 이벤트 히스토리 표 특성에 맞춤.
function downtimeCopyHtml(rows) {
  const label = (_selectedAccount && (_selectedAccount.name || _selectedAccount.crmId)) || '';
  const DowntimeP = (typeof self !== 'undefined' && self.DowntimePayload) || null;
  const spc = (DowntimeP && DowntimeP.spcUrl) ? DowntimeP.spcUrl
    : (eid) => eid ? `https://notif.spc.ondemand.com/open?evt=${encodeURIComponent(eid)}` : '';
  const columns = ['Event ID', 'Type', 'Downtime Type', 'Sub-Solution Area', 'Start (GMT)', 'End (GMT)', 'Duration', 'SLA', 'Data Center'];
  const tableRows = (rows || []).map(r => {
    const eid = String(_dtVal(r, 'EVENT_ID') || '');
    const url = spc(eid);
    return [
      url ? { text: eid, url } : eid, // Event ID = SPC 딥링크(화면과 동일, 복사에도 보존)
      _dtVal(r, 'EVENT_TYPE_CONS') || '',
      _dtVal(r, 'DOWNTIME_TYPE_CODE') || '',
      _dtVal(r, 'SUB_SOLUTION_AREA') || '',
      _dtTs(_dtVal(r, 'START_TST_GMT')),
      _dtTs(_dtVal(r, 'END_TST_GMT')),
      _dtDur(_dtVal(r, 'FORMATTED_EVENT_DURATION')),
      _dtVal(r, 'SLA_RELEVANT') || '',
      _dtVal(r, 'DATA_CENTER') || '',
      // 링크 셀(객체)은 보존, 나머지는 문자열 정규화.
    ].map(c => (c && typeof c === 'object') ? c : String(c == null ? '' : c));
  });
  const section = { title: `${label} — Downtime`, blocks: [{ kind: 'table', columns, rows: tableRows }] };
  return EmailCopy.wrapEmail(EmailCopy.sectionToEmailHtml(section, null), `${label} — Downtime`);
}

// ── AI360 탭 ──────────────────────────────────────────────────────────
// ONE360 AI360 Dashboard(6개 datablock, version 513)를 한 탭에 집약.
// 계정 스코프는 CRM ID 직접(map 문서) — GU 변환 없음. iOS는 background 메시지 대신
// self.AI360Payload 빌더 + one360Fetch(in-page)로 조회한다(contract/downtime과 동일 경로).
const AI360_WHICH = ['activeAcv', 'consumedAcv', 'usage', 'unitsCharged', 'adoption', 'contracts'];

// row의 values/labels 이중구조에서 값 꺼내기(label 우선, 코드값 폴백 — renderCACV와 동일 관례).
function aiVal(row, col, preferLabel) {
  const v = (row && row.values) || row || {};
  const l = (row && row.labels) || {};
  if (preferLabel && l[col] != null && l[col] !== '') return l[col];
  return v[col];
}
function aiEur(n) {
  return '€' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

// AI360 1개 datablock 조회(in-page). rows 배열 반환(실패 시 throw — loadAI360이 allSettled로 흡수).
async function one360GetAI360(which, crmId) {
  const key = ONE360_AI_PROFILE_KEYS[which];
  if (!key) throw new Error(`Unknown AI360 section: ${which}`);
  return await one360ProfileRows(key, { accountId: crmId, currency: 'EUR' });
}

async function loadAI360() {
  if (!_selectedAccount) return;
  const ai360Tab = document.getElementById('ai360Tab');
  if (!ai360Tab) return;
  const body = ai360Tab.querySelector('.overview-section-body');
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_ai360ReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId
    || _accountDetailTab !== 'ai360' || _seq !== _ai360ReqSeq;

  try {
    // 🔧 Codex MEDIUM: 6섹션 전부 실패한 캐시(예: Report 단계 상한 초과)는 재사용하지 않고 재조회
    if (!_ai360All || _ai360All.crmId !== _crmId || AI360_WHICH.every(w => _ai360All[w] === null)) {
      showSectionLoading(body, t('loadAi360'));
      if (isStale()) return;
      // 6개 datablock 병렬 조회. 개별 실패는 그 섹션만 비우고 전체는 계속(allSettled).
      const settled = await Promise.allSettled(
        AI360_WHICH.map(which => one360GetAI360(which, _crmId))
      );
      if (isStale()) return;
      const data = { crmId: _crmId };
      AI360_WHICH.forEach((which, i) => {
        const s = settled[i];
        data[which] = s.status === 'fulfilled' ? s.value : null; // null = 조회 실패
      });
      // 6섹션 전부 실패 → 원인 보관 → renderAI360 이 공통 오류 UI([재시도]). 언어 변경 재렌더에도 유지.
      if (settled.every(x => x.status === 'rejected')) data.err = settled[0].reason || new Error('no response');
      _ai360All = data;
    }
    if (isStale()) return;
    renderAI360();
  } catch (err) {
    if (isStale()) return;
    console.error('[CSM] AI360 로드 실패:', err);
    renderSectionError(body, 'AI360', err, loadAI360);
  }
}

// 캐시(_ai360All)를 섹션들로 변환해 루트 패널 build. SA Component 필터는 적용 안 함
// (AI는 AI_TYPE/SOLUTION_AREA로 자체 구분되므로 BDC/BTP 버킷 필터 대상이 아님).
function renderAI360() {
  const ai360Tab = document.getElementById('ai360Tab');
  if (!ai360Tab || !_ai360All) return;
  setProgress(''); // 조회 완료 렌더(데이터 0건 포함) → SSO 진행 메시지 제거
  if (_ai360All.err) { renderSectionError(ai360Tab.querySelector('.overview-section-body'), 'AI360', _ai360All.err, loadAI360); return; }
  // 🔧 2026-12-09: cACV/Consumption 과 같은 맥락으로 재구성(공유 모듈 ai360-sections.js, ext·iOS 동일 코드).
  //   ① AI 기능을 어디에 얼마나(유형별 누적·기능별 순위·신규/급증/급감/중단) ② AI Units 소진 추이(계약 대비·예측)
  //   ③ 계약 ④ Adoption. 개별 섹션 조회 실패(예: 서버 뷰 미구체화 400)는 그 섹션만 "조회 실패 — 제외" 표기.
  const r = Ai360Sections.buildAi360Sections(_ai360All, { lang: _uiLang || 'ko', now: new Date() });
  resetRootPanel('ai360', `${_selectedAccount.name || _selectedAccount.crmId} — AI360`, r.sections);
  requestUsageInsight('ai360', 'ai360Tab', r.insight);
}

async function loadDowntime() {
  if (!_selectedAccount) return;
  const downtimeTab = document.getElementById('downtimeTab');
  if (!downtimeTab) return;
  const body = downtimeTab.querySelector('.overview-section-body');
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_downtimeReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId
    || _accountDetailTab !== 'downtime' || _seq !== _downtimeReqSeq;

  try {
    // 전체 SA(BDC+BTP+Other) 1회 조회 후 캐시. Component 토글은 클라 필터(renderDowntime). 캐시 키는 crmId만.
    // 실패 캐시(rows:null)는 재사용하지 않는다(ext 2026-12-08 와 동일) — 탭을 다시 누르면 재조회.
    if (!_downtimeAll || _downtimeAll.crmId !== _crmId || _downtimeAll.rows === null) {
      _downtimeFilter = null; // 고객 전환 시 요약 필터 리셋
      showSectionLoading(body, t('loadDowntime'));
      if (isStale()) return;
      const resp = await one360GetDowntime(_crmId); // iOS: background 메시지 대신 in-page fetch
      if (isStale()) return;
      if (!resp || !resp.ok) {
        _downtimeAll = { crmId: _crmId, rows: null, errorMsg: (resp && resp.error) || '' }; // null = 조회 실패
      } else {
        // Cancelled(취소)는 어디서도 장애가 아니므로 제외. 0초·Test·미종료는 운영 판단용으로 원본 유지.
        const rows = (resp.rows || []).filter(r => String(_dtVal(r, 'EVENT_STATUS') || '').toLowerCase() !== 'cancelled');
        _downtimeAll = { crmId: _crmId, rows, truncated: resp.truncated === true };
      }
    }
    if (isStale()) return;
    renderDowntime();
  } catch (err) {
    if (isStale()) return;
    console.error('[CSM] Downtime 로드 실패:', err);
    renderSectionError(body, 'Downtime', err, loadDowntime);
  }
}

function renderDowntime() {
  const downtimeTab = document.getElementById('downtimeTab');
  if (!downtimeTab || !_downtimeAll) return;
  const body = downtimeTab.querySelector('.overview-section-body');
  if (!body) return;
  setProgress(''); // 조회 완료 렌더(데이터 0건 포함) → SSO 진행 메시지 제거

  const failed = _downtimeAll.rows === null;
  const cachedRows = Array.isArray(_downtimeAll.rows) ? _downtimeAll.rows : [];

  if (failed) { // 공통 오류 UI — 기간·컴포넌트·언어 변경 재렌더에도 원인·[재시도] 유지
    renderSectionError(body, 'Downtime', new Error(_downtimeAll.errorMsg || 'no response'), loadDowntime);
    return;
  }
  // 🔧 2026-12-09: 상단 기간(periodSelect 1/3/6개월)을 Case 와 같이 적용 — 서버는 1년 1회 조회(리포트 분기와 공유),
  //   기간은 클라이언트 필터라 기간 변경 시 재조회 없음.
  const DP = self.DowntimePayload;
  const periodSel = document.getElementById('periodSelect');
  const fromDay = DP.periodFromDay(periodSel && periodSel.value);
  const periodLabel = fromDay && periodSel && periodSel.selectedOptions && periodSel.selectedOptions[0]
    ? periodSel.selectedOptions[0].textContent.trim() : t('dtYear');
  const periodRows = DP.filterRowsByPeriod(cachedRows, fromDay);
  if (!periodRows.length) { body.innerHTML = `<div style="color:var(--text-muted);font-size:12px;">${escHtml(tf('dtNone', { p: periodLabel }))}</div>`; return; }

  // 🚀 Component(BDC/BTP/Other) 클라이언트 필터 — 이벤트 SOLUTION_AREA 기준. 선택된 SA만.
  const allRows = periodRows.filter(downtimeRowMatches);

  // 집계 (요약 칩 = Component·기간 적용 후 기준). 한 이벤트가 제품·DC 별 여러 행 → EVENT_ID 고유 수로 센다.
  const evCount = (pred) => DP.uniqueEventCount(pred ? allRows.filter(pred) : allRows);
  const byType = {
    'Unplanned Event': evCount(DOWNTIME_FILTERS.unplanned.pred),
    'Planned Event': evCount(DOWNTIME_FILTERS.planned.pred),
    'Maintenance': evCount(DOWNTIME_FILTERS.maintenance.pred),
  };
  const slaYes = evCount(DOWNTIME_FILTERS.sla.pred), disruption = evCount(DOWNTIME_FILTERS.disruption.pred);
  const fLabel = (def) => def.labelKey ? t(def.labelKey) : def.label;


  // 활성 요약 필터(칩 클릭) 적용.
  const f = _downtimeFilter && DOWNTIME_FILTERS[_downtimeFilter];
  const rows = f ? allRows.filter(f.pred) : allRows;

  // 현재 선택된 Component 라벨.
  const saLabel = (() => {
    const comps = selectedComponents();
    const parts = [];
    if (comps.includes('BDC')) parts.push('BDC');
    if (comps.includes('BTP')) parts.push('BTP');
    if (comps.includes('OTHER')) parts.push('Other');
    return parts.join(' · ') || t('dtAll');
  })();

  // ── DOM 조립 ──
  body.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'downtime-wrap';

  // 헤딩 — 다른 탭과 동일한 '고객사명 — Downtime' + Solution Area 서브타이틀.
  const headingDiv = document.createElement('div');
  headingDiv.className = 'one360-panel-heading';
  headingDiv.textContent = `${_selectedAccount.name || _selectedAccount.crmId} — Downtime`;
  if (saLabel) {
    const sub = document.createElement('div');
    sub.className = 'one360-panel-subtitle';
    sub.textContent = `Solution Area: ${saLabel} · ${fromDay ? tf('dtPeriod', { p: periodLabel, from: fromDay }) : periodLabel}`;
    headingDiv.appendChild(sub);
  }
  wrap.appendChild(headingDiv);

  // 요약 KV (클릭 가능 칩). 총 이벤트는 비-클릭.
  const summary = document.createElement('div');
  summary.className = 'downtime-summary';
  const addChip = (key, label, count, tone) => {
    const chip = document.createElement('button');
    chip.className = 'downtime-chip' + (tone ? ' tone-' + tone : '') + (_downtimeFilter === key ? ' active' : '');
    chip.type = 'button';
    chip.innerHTML = `<span class="dc-label">${label}</span><span class="dc-count">${count}</span>`;
    if (key) {
      chip.title = tf('dtChipHint', { label });
      chip.addEventListener('click', () => {
        _downtimeFilter = (_downtimeFilter === key) ? null : key;
        renderDowntime();
      });
    } else {
      chip.classList.add('static');
    }
    summary.appendChild(chip);
  };
  addChip(null, t('dtTotal'), evCount(null), 'default');
  addChip('unplanned', 'Unplanned', byType['Unplanned Event'] || 0, 'warn');
  if (byType['Planned Event']) addChip('planned', 'Planned', byType['Planned Event'], 'default');
  if (byType['Maintenance']) addChip('maintenance', 'Maintenance', byType['Maintenance'], 'default');
  addChip('sla', t('dtSla'), slaYes, 'warn');
  addChip('disruption', 'Disruption', disruption, 'warn');
  wrap.appendChild(summary);

  // 툴바: 필터 배지 + 복사 버튼.
  const toolbar = document.createElement('div');
  toolbar.className = 'downtime-toolbar';
  const info = document.createElement('div');
  info.className = 'downtime-info';
  if (f) {
    info.innerHTML = `${escHtml(t('filterLabel'))}: <span class="downtime-badge">${escHtml(fLabel(f))} <span class="dt-x" title="${escHtml(t('filterClear'))}">✕</span></span> <span class="dt-count">${DP.uniqueEventCount(rows)} / ${escHtml(tf('countN', { n: evCount(null) }))}</span>`;
    const x = info.querySelector('.downtime-badge');
    if (x) x.addEventListener('click', () => { _downtimeFilter = null; renderDowntime(); });
  } else {
    info.innerHTML = `<span class="dt-count">${escHtml(tf('dtSort', { n: evCount(null), r: allRows.length }))}</span>`;
  }
  if (_downtimeAll.truncated) info.insertAdjacentHTML('beforeend', ` <span class="dt-count" style="color:#c26b00">${escHtml(tf('dtTruncated', { r: cachedRows.length }))}</span>`); // 🔧 Codex LOW: innerHTML+= 는 배지 리스너 파괴
  toolbar.appendChild(info);
  // 복사: 다른 탭과 동일한 makeCopyButton(HTML 표). 과거 📋 attachCopy(TSV 평문)는 메일에서 표가 깨졌다.
  const copyBtn = makeCopyButton(() => downtimeCopyHtml(rows));
  toolbar.appendChild(copyBtn);
  wrap.appendChild(toolbar);

  // 상세 테이블 (1단계 조회 — 제품군=Sub-Solution Area 컬럼. 테넌트 드릴다운 폐지).
  const DowntimeP = (typeof self !== 'undefined' && self.DowntimePayload) || null;
  const spc = (DowntimeP && DowntimeP.spcUrl) ? DowntimeP.spcUrl
    : (eid) => eid ? `https://notif.spc.ondemand.com/open?evt=${encodeURIComponent(eid)}` : '';
  const columns = ['Event ID', 'Type', 'Downtime Type', 'Sub-Solution Area', 'Start (GMT)', 'End (GMT)', 'Duration', 'SLA', 'Data Center'];

  const table = document.createElement('table');
  table.className = 'one360-table downtime-table';
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  columns.forEach(c => { const th = document.createElement('th'); th.textContent = c; htr.appendChild(th); });
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');

  rows.forEach(r => {
    const eid = _dtVal(r, 'EVENT_ID') || '';
    const tr = document.createElement('tr');

    // Event ID (SPC 링크).
    const idTd = document.createElement('td');
    const url = spc(eid);
    if (url) {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.className = 'ref-link';
      a.textContent = eid; a.title = t('dtSpcTitle');
      idTd.appendChild(a);
    } else idTd.textContent = eid;
    tr.appendChild(idTd);

    [
      _dtVal(r, 'EVENT_TYPE_CONS') || '',
      _dtVal(r, 'DOWNTIME_TYPE_CODE') || '',
      _dtVal(r, 'SUB_SOLUTION_AREA') || '',  // 제품군
      _dtTs(_dtVal(r, 'START_TST_GMT')),
      _dtTs(_dtVal(r, 'END_TST_GMT')),
      _dtDur(_dtVal(r, 'FORMATTED_EVENT_DURATION')),
      _dtVal(r, 'SLA_RELEVANT') || '',
      _dtVal(r, 'DATA_CENTER') || '',
    ].forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });

    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);

  body.appendChild(wrap);
}

// ── ONE360 상세 탭 in-flight dedup (Chrome 이식) ──────────────────
// consumption은 isStale 3중 가드에 맡기고 dedup 제외(aborted pool 재사용 교착 방지).
const _detailInflight = new Map();
const _DEDUP_EXCLUDE = new Set(['consumption']);

function _detailLoaderFor(tab) {
  if (tab === 'contract') return loadContract;
  if (tab === 'opp') return loadOpp;
  if (tab === 'cacv') return loadCACV;
  if (tab === 'consumption') return loadConsumption;
  if (tab === 'downtime') return loadDowntime;
  if (tab === 'ai360') return loadAI360;
  return null;
}

// ── 보던 화면 저장/복원 (Chrome 원본 이식, iOS 포팅) ─────────────────────
// 장시간 방치/SSO 재인증 후 패널 문서가 재로드되면 메모리의 _selectedAccount/_accountDetailTab 이
//   사라져 시작탭(담당자 목록)으로 돌아갔다. 보던 고객사·탭을 storage 에 두고 30분 내 재로드면 복원한다.
// ⚠️ iOS 차이: Safari 확장은 storage.session 미지원 → browserAPI.storage.local(영속) 사용.
//   local 은 안 지워지므로 30분 'at' 가드가 유일한 방어선(ext 는 session 소멸이 1차 방어였음) → 반드시 유지.
function pickRestorableView(saved, now) {
  // iOS 탭: contract/opp/cacv/consumption/downtime/ai360/cases. ext 의 report 는 iOS 에 없어 제외 → cases 보정.
  const RESTORABLE_TABS = ['cases', 'contract', 'opp', 'cacv', 'consumption', 'ai360', 'downtime'];
  if (!saved || !saved.crmId || typeof saved.at !== 'number') return null;
  const age = now - saved.at;
  if (age < -60 * 1000 || age > 30 * 60 * 1000) return null; // 시계 이상(미래) 또는 30분 초과
  const tab = RESTORABLE_TABS.includes(saved.tab) ? saved.tab : 'cases';
  return { crmId: String(saved.crmId), name: saved.name || null, tab };
}
function persistLastView() {
  try {
    if (_selectedAccount && _selectedAccount.crmId) {
      browserAPI.storage.local.set({ lastView: {
        crmId: _selectedAccount.crmId, name: _selectedAccount.name || null,
        tab: _accountDetailTab, at: Date.now() } }).catch(() => {});
    } else {
      browserAPI.storage.local.remove('lastView').catch(() => {});
    }
  } catch (_) { /* storage 미지원 환경 — 복원만 생략 */ }
}
async function restoreLastView() {
  // storage 읽는 사이 사용자가 검색/고객사 선택을 시작하면 복원이 그걸 덮어쓰지 않도록 세대 비교.
  //   iOS 는 _unifiedGen 이 없어 통합검색도 _searchGen 하나를 공유 → _searchGen 만 캡처·비교.
  const g0 = _searchGen;
  let saved = null;
  try { saved = (await browserAPI.storage.local.get('lastView')).lastView; } catch (_) { return; }
  const v = pickRestorableView(saved, Date.now());
  if (!v) { if (saved) browserAPI.storage.local.remove('lastView').catch(() => {}); return; }
  if (_selectedAccount || _searchGen !== g0) return; // 그 사이 사용자 조작 → 덮어쓰지 않음
  console.log('[CSM] 보던 화면 복원:', v.crmId, v.tab);
  _lastDetailTab = v.tab;
  doSearch([v.crmId], v.name || undefined);
}

function resetDetailContext() {
  if (!_selectedAccount || String(_selectedAccount.crmId) !== String(_forceLiveCrmId)) _forceLiveCrmId = null;
  clearCacheBadges();
  _contractAll = _oppAll = _cacvAll = _consumptionAll = _ai360All = null;
  _downtimeAll = null; _downtimeFilter = null;
  _detailInflight.clear();
  persistLastView(); // 고객사 선택(doSearch)·해제(목록/검색) 모두 여기를 지난다 → 저장/삭제 일원화
}

function loadDetailTab(tab) {
  const loader = _detailLoaderFor(tab);
  if (!loader) return;
  if (_DEDUP_EXCLUDE.has(tab)) return loader();
  const crmId = _selectedAccount ? _selectedAccount.crmId : '';
  const key = `${tab}::${crmId}`;
  const existing = _detailInflight.get(key);
  if (existing) return existing;
  const tracked = Promise.resolve().then(() => loader())
    .finally(() => { if (_detailInflight.get(key) === tracked) _detailInflight.delete(key); });
  _detailInflight.set(key, tracked);
  return tracked;
}


// 진입점: 캐시 없으면 서버 조회(BDC+BTP 전체) 후 렌더, 있으면 바로 렌더.
async function loadContract() {
  if (!_selectedAccount) return;
  const contractTab = document.getElementById('contractTab');
  if (!contractTab) return;
  const body = contractTab.querySelector('.overview-section-body');
  // stale 가드: 로드 시작 시점의 고객/탭을 캡처. await 후 바뀌었으면 render 중단
  // (담당자/탭 전환 중 뒤늦게 끝난 응답이 바뀐 화면에 섞여 그려지는 것 방지).
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_contractReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId || _accountDetailTab !== 'contract' || _seq !== _contractReqSeq;

  try {
    if (!_contractAll || _contractAll.crmId !== _selectedAccount.crmId) {
      showSectionLoading(body, t('loadContract'));
      // 항상 BDC+BTP 전체를 받아 캐시. SA 필터는 렌더 단계에서 클라이언트 적용.
      // 🔧 2026-12-07: one360GetAccount 선행 live 조회 제거(ext와 동형). CRMAccountID=_crmId 이므로
      //   account 해석은 순수 오버헤드였고, 캐시 HIT 에도 그 앞 live 왕복(ensureSession+datablock) 때문에
      //   수 초 지연됐다. 선택 고객 CRM 을 accountId 로 직접 사용(GU 아님 — 계열사 안 섞임).
      const accountId = _crmId;
      if (isStale()) return; // getter 직전 가드(ext 동형) — 탭 전환 시 불필요한 live fetch 방지
      const resp = await one360GetContract(accountId);
      if (isStale()) return;
      if (!resp.ok) throw new Error(resp.error);
      const rows = resp.rows || [];
      // 빈 결과 + 미검증 세션(!fresh) → 죽은 세션의 가짜 빈일 수 있어 캐시하지 않음(재클릭 시 재조회).
      if (rows.length === 0 && !resp.fresh) {
        if (isStale()) return;
        body.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">세션 확인 중… 잠시 후 다시 표시됩니다.</div>';
        return; // 캐시 미설정 — 다음 조회에서 재시도
      }
      _contractAll = { rows, accountId, crmId: _crmId };
    }
    if (isStale()) return;
    renderContract();
  } catch (err) {
    if (isStale()) return;
    console.error('[CSM] Contract 로드 실패:', err);
    renderSectionError(body, 'Contract', err, loadContract);
  }
}

// SA 필터(현재 체크된 컴포넌트) → 클라이언트 필터 → 상태별 그룹핑 → 루트 패널 build.
function selectedPcf() {
  const checked = Array.from(document.querySelectorAll('.pcf-chk:checked')).map(c => c.value);
  return { current: checked.includes('Current'), future: checked.includes('Future') };
}

// ── Contract 순수 헬퍼(UX 개선, Chrome 포팅) ──────────────────────────
// 만료 긴박성 배지: ≤180일이면 노랑(caution) D-nn, 그 외·만료지남·빈값 → null. 텍스트는 'D-nn'만(기간 줄 인라인).
function contractExpiryBadge(endDate, today) {
  const end = String(endDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  const t0 = Date.parse(today + 'T00:00:00Z');
  const t1 = Date.parse(end + 'T00:00:00Z');
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;
  const days = Math.round((t1 - t0) / 86400000);
  if (days < 0) return null;
  if (days <= 180) return { text: `D-${days}`, tone: 'caution' };
  return null;
}
// Order/Initial Order ICP 딥링크 — ONE360 는 URL 을 안 주므로 one360-extract.js 와 동일 템플릿으로 구성.
const CONTRACT_ICP_BASE = 'https://icp.hec.net.sap/sap(bD1lbiZjPTAwMSZkPW1pbg==)/bc/bsp/sap/crm_ui_start/default.htm';
function contractOrderUrl(orderVal, kind) {
  const v = String(orderVal || '');
  if (!v) return '';
  if (kind === 'initial') {
    const padded = v.replace(/^0+/, '').padStart(10, '0');
    return `${CONTRACT_ICP_BASE}?crm-object-action=B&crm-object-keyname=CRM_PC&crm-object-type=BT156_PRVC&crm-object-value=${padded}`;
  }
  const keyname = /^0{2,}/.test(v) ? 'CRM_PC' : 'ERP_PC';
  return `${CONTRACT_ICP_BASE}?crm-object-action=B&crm-object-keyname=${keyname}&crm-object-type=BT156_PRVC&crm-object-value=${v}`;
}
// ACV/TCV 안전 추출: 0 은 유효값 → ?? 로 폴백(과거 || 는 0 을 결측으로 오판).
function contractAcv(c) { return Number(c.Active_ACV_Restricted ?? c.ACV ?? 0) || 0; }
function contractTcv(c) { return Number(c.TCV_Restricted ?? c.TCV ?? 0) || 0; }
// 만료일 오름차순(임박 먼저). 빈/비정상 날짜는 맨 뒤로.
function sortContractsByExpiry(list) {
  return list.sort((a, b) => {
    const ea = String((a.v || {}).Contract_End_Date_Item_ || '').slice(0, 10);
    const eb = String((b.v || {}).Contract_End_Date_Item_ || '').slice(0, 10);
    if (!ea && !eb) return 0;
    if (!ea) return 1;
    if (!eb) return -1;
    return ea.localeCompare(eb);
  });
}

function renderContract() {
  const contractTab = document.getElementById('contractTab');
  if (!contractTab || !_contractAll) return;
  const body = contractTab.querySelector('.overview-section-body');

  const activeSaNames = selectedSaNames();
  const pcf = selectedPcf(); // 🔧 2026-12-08: Contract Current/Future 필터(크롬과 동일, 값 기준)
  const rows = (_contractAll.rows || [])
    .filter(row => bucketMatches(row, activeSaNames))
    .filter(row => {
      const tv = (row.values || {}).Item_Past_Current_Future;
      if (tv === 'Current') return pcf.current;
      if (tv === 'Future') return pcf.future;
      return false; // Current/Future 만 조회 — 그 외 값은 노출 안 함(크롬과 동일)
    });

  if (!rows.length) {
    body.innerHTML = '<div style="color: var(--text-muted); font-size: 12px;">계약 정보가 없습니다.</div>';
    resetRootPanel('contract', `${selectedAccountLabel()} — Contract`, []);
    return;
  }

  // SA별 그룹핑. values(코드값)/labels(사람이 읽는 이름) 함께 보존.
  const bySa = {};
  rows.forEach(row => {
    const v = row.values || {};
    const l = row.labels || {};
    const sa = v.Sub_Solution_Area || 'Unknown';
    if (!bySa[sa]) bySa[sa] = [];
    bySa[sa].push({ v, l });
  });

  const today = new Date().toISOString().slice(0, 10);
  const eur0 = (n) => `€${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

  // SA 그룹은 '가장 임박한 만료' 순. 그룹 내 계약도 만료 오름차순.
  const saEntries = Object.entries(bySa).map(([sa, contracts]) => {
    sortContractsByExpiry(contracts);
    const soonest = String((contracts[0]?.v || {}).Contract_End_Date_Item_ || '').slice(0, 10) || '9999-99-99';
    return { sa, contracts, soonest };
  }).sort((a, b) => a.soonest.localeCompare(b.soonest));

  const sections = saEntries.map(({ sa, contracts }) => {
    // SA별 소계(ACV/TCV). 수량은 단위가 제각각이라 합산 무의미 → 제외.
    const subtotal = contracts.reduce((acc, { v: c }) => {
      acc.acv += contractAcv(c); acc.tcv += contractTcv(c); return acc;
    }, { acv: 0, tcv: 0 });

    // 카드 2줄: ① 제품명 + Qty·ACV·TCV 칩 ② 기간+D-nn + Order/Initial(ICP 딥링크). 드릴다운·Type·상태 제거.
    const blocks = [
      { kind: 'kv', rows: [{ label: '합계', value: `ACV ${eur0(subtotal.acv)} · TCV ${eur0(subtotal.tcv)}`, tone: 'ok' }] },
    ];

    contracts.forEach(({ v: c, l }) => {
      const name = l.MaterialID || c.MaterialID || '-';
      const start = (c.Contract_Start_Date_Item_ || '').slice(0, 10) || '?';
      const end = (c.Contract_End_Date_Item_ || '').slice(0, 10) || '?';
      const badge = contractExpiryBadge(c.Contract_End_Date_Item_, today);
      const qty = Number(c.Quantity || 0);
      blocks.push({
        kind: 'contractCard',
        name,
        qty: qty ? qty.toLocaleString('en-US') : '',
        badge,
        acv: eur0(contractAcv(c)),
        tcv: eur0(contractTcv(c)),
        period: `${start} ~ ${end}`,
        order: c.Order || '',
        orderUrl: contractOrderUrl(c.Order, 'order'),
        initialOrder: (c.InitialOrder && c.InitialOrder !== c.Order) ? c.InitialOrder : '',
        initialOrderUrl: (c.InitialOrder && c.InitialOrder !== c.Order) ? contractOrderUrl(c.InitialOrder, 'initial') : '',
      });
    });

    return {
      title: `계약 — ${sa}`,
      group: 'contract',
      sa,
      copyable: true, // 메일 복사(SA 그룹 단위 — 소계+계약 전부 포함)
      blocks,
    };
  });

  resetRootPanel('contract', `${selectedAccountLabel()} — Contract`, sections);
}

// ── cACV 탭 데이터 로드 ──────────────────────────────────────────────
// 진입점: 캐시 없으면 서버 조회(BDC+BTP 전체) 후 렌더, 있으면 바로 렌더.
async function loadCACV() {
  if (!_selectedAccount) return;
  const cacvTab = document.getElementById('cacvTab');
  if (!cacvTab) return;
  const body = cacvTab.querySelector('.overview-section-body');
  // stale 가드(loadContract와 동일): await 후 고객/탭 바뀌었으면 render 중단.
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_cacvReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId || _accountDetailTab !== 'cacv' || _seq !== _cacvReqSeq;

  try {
    if (!_cacvAll || _cacvAll.crmId !== _selectedAccount.crmId) {
      showSectionLoading(body, t('loadCacv'));
      const year = new Date().getFullYear();
      // 🔧 2026-12-07: account 선행 live 제거(ext 동형). CRM 을 accountId 로 직접(GU 아님).
      const accountId = _crmId;
      if (isStale()) return; // getter 직전 가드(ext 동형)
      // 항상 BDC+BTP 전체를 받아 캐시.
      const resp = await one360GetCACV(accountId, ['BDC', 'BTP'], year);
      if (isStale()) return;
      if (!resp.ok) throw new Error(resp.error);
      const rows = resp.rows || [];
      // 빈 결과 + 미검증 세션(!fresh) → 죽은 세션의 가짜 빈일 수 있어 캐시하지 않음(재클릭 시 재조회).
      if (rows.length === 0 && !resp.fresh) {
        if (isStale()) return;
        body.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">세션 확인 중… 잠시 후 다시 표시됩니다.</div>';
        return; // 캐시 미설정 — 다음 조회에서 재시도
      }
      _cacvAll = { rows, accountId, crmId: _crmId };
    }
    if (isStale()) return;
    renderCACV();
  } catch (err) {
    if (isStale()) return;
    console.error('[CSM] cACV 로드 실패:', err);
    renderSectionError(body, 'cACV', err, loadCACV);
  }
}

// SA 필터 → 클라이언트 필터 → 제품별 집계 → 루트 패널 build.
// ── cACV / Consumption AI Insight (DESIGN_cACV_AI_INSIGHT.md 작업 B, 2026-12-08) ─────────────
//   값 계산은 코드(CacvAnalytics)가 끝낸 압축 요약만 서버(/api/ai/usage-insight)로 보낸다. 서버가 프롬프트·
//   날조 가드(출력 숫자 ⊂ 입력 숫자)·캐시를 담당. 화면 표기와 같은 정밀도로 반올림해 보낸다(모델이 그대로 인용).
const _r0 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const _r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const _r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
function cacvInsightInput(bySa) { return UsageInsightInput.cacvInsightInput(bySa); } // 공유 모듈 — 서버 캐시 키 일치(작업 C)
const _usageInsightCache = new Map(); // `${kind}|${crmId}|${lang}|${json}` → { lines } | { lines:null, reason }
const _usageInsightPending = new Map(); // 같은 키 진행 중 promise 공유
// 탭 본문 맨 위에 AI Insight 카드를 붙인다. 같은 입력이면 메모리 캐시(서버도 입력 해시 캐시).
async function requestUsageInsight(kind, tabId, summaries) {
  const crmId = _selectedAccount && _selectedAccount.crmId;
  const tab = document.getElementById(tabId);
  const body = tab && tab.querySelector('.overview-section-body');
  if (!crmId || !body || !Array.isArray(summaries) || !summaries.length) return;
  const lang = _uiLang || 'ko'; // 🔧 Codex LOW: 언어를 캐시 키·stale 판정에 포함(한국어 결과를 영어 화면에 재사용 금지)
  const card = document.createElement('div');
  card.className = 'ai-usage-insight';
  card.innerHTML = '<div class="ai-usage-insight-title">✨ AI Insight</div>'
    + `<div class="ai-usage-insight-body muted">${escHtml(t('aiGenerating'))}</div>`;
  // 탭 전체(Insight + SA 섹션 + 차트) 메일 복사 — 카드 우상단
  card.classList.add('has-copy-btn');
  card.appendChild(makeCopyButton(() => {
    const rootView = _viewStack[0];
    const secs = rootView && rootView.containerGroup === kind ? (rootView.sections || []) : [];
    const insightHtml = EmailCopy.insightToEmailHtml(card._lines || [], card._source || '');
    return EmailCopy.wrapEmail(insightHtml + secs.map(sec => EmailCopy.sectionToEmailHtml(sec, chartImgOf, { skipText: COPY_SKIP_TEXT })).join(''),
      rootView && rootView.heading);
  }));
  body.prepend(card);
  const json = JSON.stringify(summaries);
  const key = `${kind}|${crmId}|${lang}|${json}`;
  const tabKey = kind === 'cacv' ? 'cacv' : kind === 'ai360' ? 'ai360' : 'consumption';
  const stillHere = () => card.isConnected && _selectedAccount && _selectedAccount.crmId === crmId
    && _accountDetailTab === tabKey && (_uiLang || 'ko') === lang;
  const show = (res) => {
    if (!stillHere()) return;
    const b = card.querySelector('.ai-usage-insight-body');
    if (res && Array.isArray(res.lines) && res.lines.length) {
      b.classList.remove('muted');
      const months = summaries.map(x => x.lastMonth || x.baseMonth).filter(Boolean).sort();
      const src = kind === 'cacv' ? 'ONE360 cACV' : kind === 'ai360' ? 'ONE360 AI360' : 'ONE360 Consumption';
      const srcText = tf('aiSource', { src, m: months.length ? ` ~${months[months.length - 1]}` : '' });
      card._lines = res.lines; card._source = srcText; // 메일 복사용
      b.innerHTML = res.lines.map(l => `<div>• ${escHtml(l)}</div>`).join('')
        + `<div class="ai-usage-insight-src">${escHtml(srcText)}</div>`;
    } else if (res && res.reason === 'unsupported-numbers') {
      b.textContent = t('aiGuarded');
    } else {
      b.textContent = t('aiFailed');
    }
  };
  if (_usageInsightCache.has(key)) { show(_usageInsightCache.get(key)); return; }
  // 🔧 Codex MEDIUM: SA 토글·재렌더로 같은 입력 요청이 진행 중이면 그 promise 를 공유(중복 LLM 호출 방지)
  let p = _usageInsightPending.get(key);
  if (!p) {
    p = (async () => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60 * 1000);
      try {
        const r = await fetch(getUsageInsightUrl(), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
          body: JSON.stringify({ kind, account: selectedAccountLabel(), language: lang, summaries }),
        });
        const res = r.ok ? await r.json() : null;
        if (res && (Array.isArray(res.lines) || res.reason)) _usageInsightCache.set(key, res); // 네트워크/5xx 실패는 캐시 안 함
        return res;
      } catch (_) {
        return null;
      } finally {
        clearTimeout(timer);
        _usageInsightPending.delete(key);
      }
    })();
    _usageInsightPending.set(key, p);
  }
  show(await p);
}

function renderCACV() {
  const cacvTab = document.getElementById('cacvTab');
  if (!cacvTab || !_cacvAll) return;
  setProgress(''); // 조회 완료 렌더(데이터 0건 포함) → SSO 진행 메시지 제거

  const activeSaNames = selectedSaNames();
  const cacv = (_cacvAll.rows || []).filter(row => bucketMatches(row, activeSaNames));

  if (!cacv.length) {
    const body = cacvTab.querySelector('.overview-section-body');
    body.innerHTML = '<div style="color: var(--text-muted); font-size: 12px;">cACV 데이터가 없습니다.</div>';
    resetRootPanel('cacv', `${selectedAccountLabel()} — cACV`, []);
    return;
  }
  // 🔧 2026-12-08(작업 A, DESIGN_cACV_AI_INSIGHT.md): 1레벨(제품별 최근월 kv)·드릴다운 제거 →
  //   SA 통합 트렌드(실측+MoM diff+선형 예측 점선+95% 밴드) + 서비스별 미니 추이를 루트에 바로 노출.
  const bySa = aggregateCacvBySa(cacv);
  resetRootPanel('cacv', `${selectedAccountLabel()} — cACV`, buildCacvSections(bySa));
  requestUsageInsight('cacv', 'cacvTab', cacvInsightInput(bySa)); // 서버 호출만(ONE360 세션·Safari 탭 리다이렉트 불필요)
}

function fmtEur(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return '€' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function aggregateCacvBySa(rows) { return UsageInsightInput.aggregateCacvBySa(rows); } // 공유 모듈(usage-insight-input.js) — relay 배치와 같은 코드

function buildCacvSections(bySa) {
  const A = CacvAnalytics;
  const ARROW = { up: '↗', flat: '→', down: '↘' };
  const pct = (p) => (p == null ? '—' : `${p >= 0 ? '▲ +' : '▼ '}${p.toFixed(1)}%`);
  const sections = Object.entries(bySa || {}).map(([sa, d]) => {
    // 첫~마지막 관측월 사이를 달력으로 채운다(결측월 = null 빈칸, 간격 왜곡 방지 — Codex MEDIUM).
    const obsMonths = Object.keys(d.totalsByMonth).sort();
    const months = [];
    for (let m = obsMonths[0]; m && m <= obsMonths[obsMonths.length - 1]; m = A.nextMonth(m)) months.push(m);
    const n = months.length;
    const sum = A.summarizeForInsight({ label: sa, totalsByMonth: d.totalsByMonth, products: d.products });
    const f = A.linregForecast(d.totalsByMonth, 3);
    const diffBy = Object.fromEntries(A.monthlyDiff(d.totalsByMonth).map(x => [x.month, x.deltaPct]));
    const pts = f ? f.points : [];
    const labels = [...months, ...pts.map(p => p.month)];
    const lastVal = d.totalsByMonth[months[n - 1]];
    const at = (i, hist, fut) => (i < n - 1 ? hist(i) : i === n - 1 ? lastVal : fut(pts[i - n]));

    const series = [{
      role: 'actual', label: `${sa} cACV`, tone: 'ok',
      values: labels.map((m, i) => (i < n && d.totalsByMonth[m] != null ? d.totalsByMonth[m] : null)),
      diff: labels.map((m, i) => (i < n && diffBy[m] != null ? diffBy[m] : null)),
    }];
    if (pts.length) {
      series.push({ role: 'forecast', label: t('forecastLinear'), tone: 'forecast', dashed: true,
        values: labels.map((m, i) => at(i, () => null, p => p.yhat)) });
      if (pts.some(p => p.lo !== null)) {
        series.push({ role: 'band', label: t('band95'),
          lo: labels.map((m, i) => at(i, () => null, p => p.lo)),
          hi: labels.map((m, i) => at(i, () => null, p => p.hi)) });
      }
    }

    const fc = sum.forecast;
    let forecastTxt = '';
    if (fc) {
      // 구간은 명시적 하한~상한(0 하한 클램프 시 대칭 ± 는 상한을 과소·음수 하한을 암시 — Codex MEDIUM).
      const parts = [];
      if (fc.lo !== null && fc.hi !== null) parts.push(`${fmtEur(fc.lo)}~${fmtEur(fc.hi)}`);
      if (fc.r2 !== null) parts.push(`R² ${fc.r2.toFixed(2)}`);
      forecastTxt = ` · ${t('cacvNextForecast')} ${fmtEur(fc.yhat)}${parts.length ? ` (${parts.join(', ')})` : ''}`;
    }
    const lowConf = !f || !f.lowConfidence ? ''
      : f.n <= 3 ? ` · ${tf('cacvObsRef', { n: f.n })}`
      : ` · ${tf('cacvUnclear', { r2: f.r2.toFixed(2) })}`;
    const subtitle = `${t('cacvSaTotal')} ${fmtEur(sum.lastValue)} (${sum.lastMonth}) · MoM ${pct(sum.mom.pct)} · ${t('trend3m')} ${ARROW[sum.trend3]}${forecastTxt}${lowConf}`;

    // 전 기간 €0 SA → 차트·예측 없이 텍스트만(실데이터 Dongkuk Technology Foundation: 0 직선 + €±1 축 + "R² 1.00" 무의미).
    if (months.every(m => !d.totalsByMonth[m])) {
      return { title: `cACV — ${sa}`, group: 'cacv', sa, _last: 0,
        subtitle: tf('allPeriodZero', { from: months[0], to: months[n - 1] }),
        blocks: Object.keys(d.products).sort().map(name => ({ kind: 'text', service: name, text: `${name} · €0 (${t('unused')})` })) };
    }
    const blocks = [{ kind: 'chart', mode: 'line', valueFmt: 'eur', showAxis: true, beginAtZero: false, labels, series }];
    // 서비스(제품)별 — 최근값 큰 순. 전 기간 0 이면 차트 없이 "미사용".
    sum.products.forEach(p => {
      const pm = d.products[p.name];
      const pMonths = Object.keys(pm).sort();
      const allZero = pMonths.every(m => !pm[m]);
      if (allZero) {
        blocks.push({ kind: 'text', service: p.name, text: `${p.name} · €0 (${t('unused')})` });
        return;
      }
      blocks.push({ kind: 'text', service: p.name,
        text: p.stale
          ? `${p.name} · ${fmtEur(p.lastValue)} (${tf('lastObserved', { m: p.lastMonth })})`
          : `${p.name} · ${fmtEur(p.lastValue)} · MoM ${pct(p.momPct)} ${ARROW[p.trend3]}${p.zeroNow ? ' ' + t('latestZero') : ''}` });
      const pDiff = Object.fromEntries(A.monthlyDiff(pm).map(x => [x.month, x.deltaPct]));
      blocks.push({ kind: 'chart', compact: true, mode: 'line', valueFmt: 'eur', labels: pMonths,
        series: [{ label: p.name, tone: 'ok', values: pMonths.map(m => pm[m]), diff: pMonths.map(m => pDiff[m] ?? null) }] });
    });
    return { title: `cACV — ${sa}`, group: 'cacv', sa, subtitle, blocks, _last: sum.lastValue || 0 };
  });
  sections.sort((a, b) => b._last - a._last);
  sections.forEach(s => { delete s._last; });
  return sections;
}

// ── Consumption 탭 데이터 로드 ────────────────────────────────────────
// 진입점: 캐시 없으면 서버 조회(BDC+BTP 전체) 후 렌더, 있으면 바로 렌더.
async function loadConsumption() {
  if (!_selectedAccount) return;
  const consumptionTab = document.getElementById('consumptionTab');
  if (!consumptionTab) return;
  const body = consumptionTab.querySelector('.overview-section-body');
  // stale 가드(loadContract와 동일): await 창이 가장 길어(트렌드 병렬 선조회) 레이스 위험 최대.
  const _crmId = _selectedAccount.crmId;
  const _seq = ++_consumptionReqSeq;
  const isStale = () => !_selectedAccount || _selectedAccount.crmId !== _crmId || _accountDetailTab !== 'consumption' || _seq !== _consumptionReqSeq;

  try {
    if (!_consumptionAll || _consumptionAll.crmId !== _selectedAccount.crmId
        || _consumptionAll.usageBased === undefined) {
      // usageBased===undefined: royalty 도입 전 구(舊) 캐시는 그 키가 없다. crmId만 같으면
      //   royalty 없이 재사용돼 영영 안 뜨므로 1회 재조회(ok:false여도 키는 세팅 → 무한 재조회 방지).
      showSectionLoading(body, t('loadConsumption'));
      // 🔧 2026-12-07: account 선행 live 제거(ext 동형). CRM 을 accountId 로 직접.
      //   guId(GU_Account)는 licenseSnapshot payload 에 필터가 없어 inert(ext 실측) → null 전달.
      const accountId = _crmId;
      const guId = null;
      if (isStale()) return; // getter 직전 가드(ext 동형)
      // 1단계: 메트릭 목록(항상 BDC+BTP 전체).
      const resp = await one360GetConsumption(accountId, guId);
      if (isStale()) return;
      if (!resp.ok) throw new Error(resp.error);
      const rows = resp.rows || [];
      // 빈 메트릭 + 미검증 세션(!fresh) → 죽은 세션의 가짜 빈일 수 있어 캐시하지 않음(재클릭 시 재조회).
      //   트렌드 병렬 조회로 들어가기 전에 차단(불필요한 조회 방지).
      if (rows.length === 0 && !resp.fresh) {
        if (isStale()) return;
        body.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">세션 확인 중… 잠시 후 다시 표시됩니다.</div>';
        return; // 캐시 미설정 — 다음 조회에서 재시도
      }

      // 2단계: 각 메트릭의 월별 트렌드를 병렬 선조회(sap-notepad 2단계 플로우).
      // 기본 카드 수치(used/sub)와 드릴다운 차트 모두 트렌드 최신월을 쓴다.
      body.textContent = '사용량 추이 조회 중...';
      const uniq = [];
      const seen = new Set();
      rows.forEach(r => {
        const v = r.values || r;
        const key = `${r._saId || v.Solution_Area_ID || ''}|${v.MetricID}`;
        if (v.MetricID && !seen.has(key)) { seen.add(key); uniq.push({ saId: r._saId || v.Solution_Area_ID, metricId: v.MetricID, bucket: r._saBucket }); }
      });
      const trendByMetric = {};
      await Promise.all(uniq.map(async ({ saId, metricId, bucket }) => {
        try {
          const tr = await one360GetConsumptionTrend(accountId, saId, metricId);
          if (tr.ok && tr.rows) trendByMetric[`${saId}|${metricId}`] = { rows: tr.rows, bucket, saId };
        } catch (_) { /* 개별 실패는 무시, 폴백 처리 */ }
      }));
      if (isStale()) return;

      // BTP Credit(CPEA/BTPEA/PAYGO) — subscription 과 별개 소스. royalty(reporting.ondemand.com)
      //   대체: relay 캐시의 credit usageBased 를 쓴다(크롬 ext 와 동형). 캐시 HIT 이면 실제 데이터,
      //   MISS 면 ok:false → creditFailHint(VPN 문구 없음)로 안내. subscription 섹션과 독립 표시.
      _consumptionAll = { rows, accountId, guId, crmId: _crmId, trendByMetric, usageBased: { ok: false, reason: 'NOT_FETCHED' } };
      if (isStale()) return;
      renderConsumption(); // subscription/trend 먼저 표시(credit 은 비동기로 뒤이어 갱신)

      fetchCreditAndRefresh(_crmId); // 🚨 P2-4: credit 비동기 조회 → 탭 가드(seq 무관)로 갱신, 드릴다운 보존
      return;
    }
    if (isStale()) return;
    renderConsumption();
    // 🚨 P2-4(A): 재진입 — 캐시된 _consumptionAll 을 그렸는데 credit 이 아직 미확보면 여기서 다시 건다.
    //   (종전엔 재진입 경로가 credit 요청을 새로 연결하지 않아 화면이 NOT_FETCHED 로 멈췄다.)
    if (_consumptionAll && _consumptionAll.crmId === _crmId
        && (!_consumptionAll.usageBased || _consumptionAll.usageBased.ok !== true)) {
      fetchCreditAndRefresh(_crmId);
    }
  } catch (err) {
    if (isStale()) return;
    console.error('[CSM] Consumption 로드 실패:', err);
    renderSectionError(body, 'Consumption', err, loadConsumption);
  }
}

// 🚨 P2-4: BTP Credit 비동기 조회 → 결과를 _consumptionAll 에 반영하고 화면 갱신.
//   (A) 렌더 판단은 요청 seq(isStale) 가 아니라 "지금 이 crmId 의 consumption 탭을 보고 있나" — 재진입해도 반영.
//   (B) 드릴다운 보존: 루트 패널(_viewStack.length===1)일 때만 renderConsumption(루트 재생성). 드릴다운 중이면
//       데이터만 갱신하고 화면은 안 건드린다(사용자가 루트로 돌아오면 최신 credit 이 보인다).
function fetchCreditAndRefresh(crmId) {
  const apply = (ub) => {
    if (!_consumptionAll || _consumptionAll.crmId !== crmId) return; // 다른 고객으로 교체됨
    _consumptionAll.usageBased = ub || { ok: false, reason: 'NOT_FETCHED' };
    // 현재 consumption 탭을 보고 있고 루트 화면일 때만 재렌더(드릴다운/다른탭이면 데이터만 갱신).
    if (_accountDetailTab === 'consumption' && _selectedAccount
        && _selectedAccount.crmId === crmId && _viewStack.length <= 1) {
      renderConsumption();
    }
  };
  one360GetCredit(crmId).then(apply).catch(() => apply({ ok: false, reason: 'ERROR' }));
}

// SA 필터 → 클라이언트 필터 → SA별 그룹핑 → 루트 패널 build.
// 서비스(메트릭) 클릭 시 월별 트렌드를 지연 로드(onEnter)해 Chart.js 라인 차트로 표시.
function layoutKey(saId, metricId) { return `${saId}|${metricId}`; }

// 트렌드 캐시 엔트리(+메트릭 목록 폴백) → 루트 kv 행 { label, value, tone, key }.
//   트렌드 최신월(No_Utilized_Max_/No_Entitled_Max_) 우선, 없으면 메트릭목록 실제값(_ActualMeasured/
//   _Licensed) 폴백. entry=null(아직 미완료/실패)이면 value='—'(스켈레톤 채움 실패 표식).
function computeMetricRowValue(m, saId, entry) {
  const label = m.MetricText || m.MetricID;
  const key = layoutKey(saId, m.MetricID);
  const unlimited = m.Unlimited_Entitlement_Flag === 'X';
  if (unlimited) return { label, value: '무제한', tone: undefined, key };
  const latest = latestTrendPoint(entry);
  const hasFallback = m._ActualMeasured != null || m._Licensed != null;
  if (!latest && !hasFallback) return { label, value: '—', tone: undefined, key };
  const used = latest ? latest.used : Number(m._ActualMeasured ?? 0);
  const sub = latest ? latest.sub : Number(m._Licensed ?? 0);
  const ratio = sub > 0 ? Math.round((used / sub) * 100) : undefined;
  const parts = [used.toLocaleString('en-US'), sub.toLocaleString('en-US')].join(' / ');
  const value = parts + (ratio != null ? ` (${ratio}%)` : '');
  return { label, value, tone: ratioTone(ratio), key };
}

function buildConsumptionSections(layout, trendByMetric, now = new Date()) { return UsageInsightInput.buildConsumptionSections(layout, trendByMetric, now, { t, tf }); } // 공유 모듈

function renderConsumption() {
  const consumptionTab = document.getElementById('consumptionTab');
  if (!consumptionTab || !_consumptionAll) return;
  const body = consumptionTab.querySelector('.overview-section-body');

  const activeSaNames = selectedSaNames();
  const metrics = (_consumptionAll.rows || []).filter(row => bucketMatches(row, activeSaNames));

  if (!metrics.length) {
    // subscription 메트릭이 없어도 BTP Credit(CPEA/BTPEA/PAYGO)은 따로 있을 수 있음 → credit만 표시.
    //   SA 필터를 BTP만으로 바꾼 경우가 이 경로. appendUsageBasedSection 이 실패(ok:false)도
    //   creditFailHint 안내 섹션으로 자체 처리하므로 별도 diag 호출 불필요.
    const onlyCredit = [];
    appendUsageBasedSection(onlyCredit, _consumptionAll.usageBased, activeSaNames);
    if (onlyCredit.length) {
      resetRootPanel('consumption', `${selectedAccountLabel()} — Consumption`, onlyCredit);
    } else {
      body.innerHTML = '<div style="color: var(--text-muted); font-size: 12px;">사용량 데이터가 없습니다.</div>';
      resetRootPanel('consumption', `${selectedAccountLabel()} — Consumption`, []);
    }
    return;
  }

  const trendByMetric = (_consumptionAll && _consumptionAll.trendByMetric) || {};
  // 🔧 2026-12-08(크롬 v1.47.0 이식): 1레벨 kv·드릴다운 제거 → SA 통합 사용률 차트 + 메트릭별 위험 플래그.
  //   layout 은 크롬 buildConsumptionLayout 과 같은 shape([{sa, saId, list:[{v, saId}]}]) — SA명순·메트릭명순·중복 제거.
  const bySa = {};
  const seen = new Set();
  metrics.forEach(row => {
    const v = row.values || {};
    const sa = v.Solution_Area || 'Unknown';
    const saId = row._saId || v.Solution_Area_ID || sa;
    if (!v.MetricID) return;
    const key = layoutKey(saId, v.MetricID);
    if (seen.has(key)) return;
    seen.add(key);
    if (!bySa[sa]) bySa[sa] = { sa, saId, list: [] };
    bySa[sa].list.push({ v, saId });
  });
  const layout = Object.values(bySa).sort((a, b) => a.sa.localeCompare(b.sa));
  const sections = buildConsumptionSections(layout, trendByMetric);
  const consInsight = sections.map(x => x.insight).filter(Boolean);

  // Usage-based (BTP Credit, CPEA/BTPEA/PAYGO) 섹션 — subscription 섹션 뒤에 append. BTP 선택 시만.
  //   실패(ok:false)도 appendUsageBasedSection 이 creditFailHint 안내로 자체 처리(별도 diag 불필요).
  appendUsageBasedSection(sections, _consumptionAll.usageBased, activeSaNames);

  resetRootPanel('consumption', `${selectedAccountLabel()} — Consumption`, sections);
  requestUsageInsight('consumption', 'consumptionTab', consInsight);
}

// € 포맷터 (천단위 콤마).
function fmtEur(n) {
  const v = Number(n) || 0;
  return '€' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

// usageBased(= ONE360 BTP credit shape) → "사용량 — BTP Credit" 섹션 1개를 sections에 push.
//   credit shape(정본): { source:'one360-btp-credit', ok, reason,
//     balanceTrend:[{bill-month-1, OPENING/USED/CLOSING_BALANCE_FINANCIAL_RESTRICTION, OVERAGE_...}],
//     serviceByMonth:[{SERVICE_SHORT_NAME, RATED_AMOUNT_EUR}] }.
//   ⚠️ serviceByMonth 엔 month 필드 없음(최신 billed month 스냅샷) → 서비스별 "월별 추이"는 불가,
//     최신월 스냅샷 top10 만 표시. 월별 추이는 balanceTrend(OPENING/USED/CLOSING/OVERAGE)로 렌더.
//   royalty(reporting.ondemand.com) 대체 — 크롬 ext sidepanel.js appendUsageBasedSection 과 동형.
//   (수정 시 크롬과 함께 바꾼다.) BTP 선택 시에만. 실패(ok:false)여도 creditFailHint 안내 섹션으로.
function appendUsageBasedSection(sections, ub, activeSaNames) {
  const anySelected = activeSaNames && (activeSaNames.bdc || activeSaNames.btp || activeSaNames.other);
  if (anySelected && !activeSaNames.btp) return;

  // 실패 경로 — reason을 사람이 읽을 안내로. credit 은 ONE360 SSO 공유라 VPN 안내는 쓰지 않는다.
  if (!ub || !ub.ok) {
    sections.push({
      title: '사용량 — BTP Credit (CPEA/BTPEA/PAYGO)',
      group: 'consumption',
      sa: 'BTP',
      blocks: [{ kind: 'text', text: creditFailHint(ub && ub.reason) }]
    });
    return;
  }

  const balanceTrend = Array.isArray(ub.balanceTrend) ? ub.balanceTrend : [];
  const serviceByMonth = Array.isArray(ub.serviceByMonth) ? ub.serviceByMonth : [];

  // ── 월별 잔액 추이(balanceTrend) — bill-month-1 오름차순 ──
  const bNorm = ym => String(ym == null ? '' : ym).replace(/\D/g, '').slice(0, 6);
  const balPts = balanceTrend
    .map(r => ({
      ym: bNorm(r['bill-month-1'] || r.BILL_END_DATE),
      opening: Number(r.OPENING_BALANCE_FINANCIAL_RESTRICTION || 0),
      used: Number(r.USED_CLOUD_CREDIT_FINANCIAL_RESTRICTION || 0),
      closing: Number(r.CLOSING_BALANCE_FINANCIAL_RESTRICTION || 0),
      overage: Number(r.OVERAGE_FINANCIAL_RESTRICTION || 0),
    }))
    .filter(p => p.ym.length === 6)
    .sort((a, b) => a.ym.localeCompare(b.ym));
  const balMonths = balPts.map(p => fmtMonth(p.ym));

  // ── 서비스별(최신월) 스냅샷 top10 — RATED_AMOUNT_EUR 내림차순, 양수만 ──
  const svc = serviceByMonth
    .map(r => ({ name: r.SERVICE_SHORT_NAME || '(미상)', eur: Number(r.RATED_AMOUNT_EUR || 0) }))
    .filter(s => s.eur > 0)
    .sort((a, b) => b.eur - a.eur);
  const svcTop = svc.slice(0, 10);
  const svcTotal = Math.round(svc.reduce((s, r) => s + r.eur, 0) * 100) / 100;
  const latestMonth = ub.latestMonth || (balPts.length ? balPts[balPts.length - 1].ym : '');

  // 표시할 것이 아무것도 없으면(balance·service 전부 빈) 조용히 넘어감.
  if (!balPts.length && !svcTop.length) return;

  const rootBlocks = [];
  // ① 월별 Used(소비) 추이 차트
  if (balMonths.length > 1) {
    rootBlocks.push({
      kind: 'chart', mode: 'bar', valueFmt: 'eur', showAxis: true,
      labels: balMonths,
      series: [{ label: '월별 Used(소비, EUR)', values: balPts.map(p => Math.round(p.used)), tone: 'ok' }]
    });
  }
  // ② 서비스별(최신월) top10
  if (svcTop.length) {
    rootBlocks.push({ kind: 'kv', rows: svcTop.map(s => ({ label: s.name, value: fmtEur(s.eur) })) });
    rootBlocks.push({ kind: 'text', text: `${latestMonth ? latestMonth + ' ' : ''}서비스별 소비 합계 ${fmtEur(svcTotal)}${svcTop.length < svc.length ? ` · 상위 ${svcTop.length}/${svc.length}개 서비스` : ''}` });
  } else if (balPts.length) {
    const last = balPts[balPts.length - 1];
    rootBlocks.push({ kind: 'text', text: `${latestMonth ? latestMonth + ' ' : ''}잔액 ${fmtEur(last.closing)} (Used ${fmtEur(last.used)}${last.overage > 0 ? ` · Overage ${fmtEur(last.overage)}` : ''})` });
  }

  // ── 드릴다운: 잔액추이(Opening/Used/Closing/Overage) 월별 ──
  const detailSections = [];
  if (balPts.length) {
    detailSections.push({
      title: '크레딧 잔액 추이',
      blocks: [
        { kind: 'chart', mode: 'line', valueFmt: 'eur', showAxis: true,
          labels: balMonths,
          series: [
            { label: 'Opening', values: balPts.map(p => Math.round(p.opening)), tone: 'muted' },
            { label: 'Used', values: balPts.map(p => Math.round(p.used)), tone: 'ok' },
            { label: 'Closing', values: balPts.map(p => Math.round(p.closing)), tone: 'warn' },
          ] },
        { kind: 'table', columns: ['월', 'Opening', 'Used', 'Closing', 'Overage'],
          rows: balPts.map(p => [
            fmtMonth(p.ym), fmtEur(p.opening), fmtEur(p.used), fmtEur(p.closing),
            p.overage > 0 ? fmtEur(p.overage) : '-',
          ]) }
      ]
    });
  }
  if (svcTop.length) {
    detailSections.push({
      title: `서비스별 소비${latestMonth ? ` (${latestMonth})` : ''}`,
      blocks: [
        { kind: 'chart', mode: 'bar', valueFmt: 'eur', showAxis: true,
          labels: svcTop.map(s => s.name),
          series: [{ label: 'EUR', values: svcTop.map(s => Math.round(s.eur)), tone: 'ok' }] },
        { kind: 'table', columns: ['서비스', 'EUR'],
          rows: svc.map(s => [s.name, fmtEur(s.eur)]) }
      ]
    });
  }

  sections.push({
    title: `사용량 — BTP Credit (CPEA/BTPEA/PAYGO)${latestMonth ? ` · ${latestMonth}` : ''}`,
    group: 'consumption',
    sa: 'BTP',
    blocks: rootBlocks,
    detail: { heading: 'BTP Credit — 잔액추이 / 서비스별(최신월)', sections: detailSections }
  });
}

// BTP credit 조회 실패 reason → 사용자 안내 문구. credit 은 ONE360 SSO 세션을 공유하므로
//   royalty 시절의 "사내 VPN(reporting.ondemand.com)" 안내는 부적절 → ONE360 SSO 기준으로 축소.
//   (csm-dashboard-ext/sidepanel.js creditFailHint 와 동일 — 수정 시 양쪽을 함께 바꾼다.)
function creditFailHint(reason) {
  const r = String(reason || '');
  if (r === 'PAYLOAD_NOT_LOADED') {
    return '⚠️ BTP credit 조회 모듈 로드에 실패했습니다. 사이드패널을 새로고침해 주세요.';
  }
  const base = 'ℹ️ BTP credit(CPEA/BTPEA/PAYGO) 소비 데이터를 불러오지 못했습니다. one360.for.sap SSO 세션을 확인한 뒤 다시 조회해 주세요.';
  return base + (r ? ` (${r})` : '');
}

// 트렌드 캐시 엔트리 → 최신월 { used, sub }. (No_Utilized_Max_ / No_Entitled_Max_)
function latestTrendPoint(entry) {
  if (!entry || !entry.rows || !entry.rows.length) return null;
  const pts = entry.rows
    .map(r => r.values || r)
    .sort((a, b) => String(a.CalendarMonthYYYYMM).localeCompare(String(b.CalendarMonthYYYYMM)));
  const last = pts[pts.length - 1];
  if (!last) return null;
  return { used: Number(last.No_Utilized_Max_ || 0), sub: Number(last.No_Entitled_Max_ || 0) };
}

// 사용률 톤 (sap-notepad ratioTone과 동일): >=100 danger, >=85 warn, else ok.
function ratioTone(ratio) {
  if (ratio == null) return undefined;
  if (ratio >= 100) return 'warn';
  if (ratio >= 85) return 'warn';
  return 'ok';
}

// YYYYMM 또는 YYYY-MM-DD → YYYY-MM
function fmtMonth(raw) {
  const s = String(raw || '');
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  return s.slice(0, 7);
}

// 페이지 로드 시 notifications 배지 초기화
(async () => {
  const { notifications } = await browserAPI.storage.local.get('notifications') || {};
  _notifications = notifications || [];
  updateNotifBadge();
})();
