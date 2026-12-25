import { appTypes, equal, providers } from "./model.js";

export const categories = [
  "成就翻译",
  "游戏",
  "译名",
  "翻译源",
  "在线服务",
  "汉化任务",
  "设置",
  "数据管理",
];
export const kinds = ["新增", "修改", "删除"];
export const origins = ["手动操作", "后台自动操作"];

const labels = {
  original: "原文",
  englishName: "英文原名",
  appType: "应用类型",
  parentAppId: "本体 AppID",
  groups: "分组",
  page: "发现页面",
  addedAt: "登记时间",
  englishRetryAt: "英文名重试时间",
  typeRetryAt: "类型重试时间",
  aliases: "别名",
  sortName: "排序名",
  ownedAppIds: "拥有状态",
  name: "名称",
  mode: "选择模式",
  source: "来源",
  locked: "锁定",
  library: "指定来源",
  smartKey: "推荐依据（本体 AppID 与规则）",
  updated_at: "更新时间",
  label: "来源名称",
  origin: "原来源",
  confidence: "置信度",
  id: "标识",
  enabled: "启用",
  platform: "类型",
  priority: "优先级",
  order: "顺序",
  repository: "仓库",
  branch: "分支",
  path: "文件路径",
  access: "访问方式",
  endpoint: "接口地址",
  model: "模型",
  prompt: "提示词",
  aiPrompt: "应用名称提示词",
  retranslatePrompt: "AI 重译提示词",
  aiBatchSize: "AI 批量请求数量",
  aiConcurrency: "AI 并发请求数",
  field: "返回字段",
  cacheDays: "缓存天数",
  lookupMode: "查询方式",
  threshold: "匹配阈值",
  revision: "配置版本",
  synced: "同步时间",
  fileUpdated: "文件更新时间",
  autoPushSince: "启用自动推送时间",
  autoPushSha: "自动推送版本",
  autoPushError: "自动推送错误",
  sourceErrors: "来源错误",
  activeSource: "当前来源",
  sourceId: "来源标识",
  mirrors: "镜像",
  versions: "来源版本",
  sha: "提交版本",
  etag: "文件标识",
  error: "错误",
  until: "到期时间",
  message: "消息",
  lastRun: "上次同步时间",
  libraryOrder: "翻译源优先级",
  glossary: "个人术语表",
  gameLinks: "游戏链接",
  includeTools: "显示工具",
  librarySearch: "游戏库搜索",
  librarySort: "游戏库排序",
  wishlist: "愿望单",
  store: "商店",
  community: "Steam 社区",
  translateApps: "启用应用名称汉化",
  autoTranslateApps: "自动汉化应用名称",
  autoTranslateAchievements: "允许后台自动汉化成就",
  textGroups: "成就开关",
  textPrompts: "成就翻译提示词",
  textSkip: "跳过疑似中文内容",
  textDisplay: "内容显示",
  skip: "跳过含汉字的原名",
  storeOnDemand: "商店按需汉化",
  offline: "离线模式",
  nameTemplate: "名称模板",
  replacements: "替换规则",
  regex: "正则表达式",
  find: "查找",
  replace: "替换为",
  display: "名称显示",
  schedule: "同步计划",
  links: "链接",
  url: "地址",
  formats: "格式",
  translation: "译名",
  preferred: "首选译名",
  old: "旧译名",
  offset: "已处理",
  ok: "成功",
  failed: "失败",
  empty: "未找到译名",
  skipped: "跳过",
  paused: "已暂停",
  compare: "完整汉化",
  status: "状态",
  detail: "详情",
  sources: "查询来源",
  time: "时间",
  count: "条目数",
  libs: "翻译源数",
  parts: "恢复内容",
};
const choices = {
  mode: {
    auto: "自动选择",
    source: "指定来源",
    original: "保留原文",
    locked: "锁定",
  },
  status: {
    translated: "已汉化",
    pending: "待查询",
    missing: "未收录",
    error: "查询失败",
    skipped: "跳过",
    locked: "锁定",
    failed: "失败",
    ok: "成功",
    cached: "缓存命中",
    empty: "未找到译名",
    local: "本地命中",
    unqueried: "未查询",
    deferred: "延后",
  },
  page: { store: "商店", wishlist: "愿望单", library: "游戏库", community: "Steam 社区" },
  display: {
    zh: "仅译名",
    zhFirst: "译名优先",
    originalFirst: "原名优先",
    custom: "自定义",
  },
  schedule: {
    startup: "启动时",
    daily: "每天",
    weekly: "每周",
    manual: "手动",
  },
  access: {
    public_read: "公开只读",
    auth_read: "授权只读",
    auth_write: "授权读写",
  },
  lookupMode: { auto: "自动", html: "网页", json: "接口" },
  platform: { local: "本地词典", github: "GitHub", gitee: "Gitee" },
  source: {
    manual: "手动指定",
    locked: "锁定快照",
    local: "本地词典",
    steam: "Steam",
  },
};
export const logDate = (date) => {
  const d = new Date(date);
  if (!Number.isFinite(+d)) return String(date);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    " " +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes()) +
    ":" +
    pad(d.getSeconds()) +
    "." +
    String(d.getMilliseconds()).padStart(3, "0")
  );
};
function display(key, value) {
  if (value === undefined) return "不存在";
  if (value === null) return "空值";
  if (value === "") return "空字符串";
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "object")
    return JSON.stringify(value, (k, v) => (privateKey.test(k) ? "***" : v));
  if (key === "appType") return appTypes.get(value) ?? String(value);
  if (
    [
      "updated_at",
      "time",
      "addedAt",
      "until",
      "englishRetryAt",
      "typeRetryAt",
      "synced",
      "fileUpdated",
      "autoPushSince",
      "lastRun",
    ].includes(key)
  )
    return logDate(value);
  if (Object.hasOwn(choices, key) && Object.hasOwn(choices[key], value))
    return choices[key][value];
  if (["source", "platform", "origin", "library"].includes(key)) {
    if (value === "manual") return "手动指定";
    if (value === "smart") return "智能推荐";
    if (Object.hasOwn(providers, value)) return providers[value].name;
  }
  return String(value);
}
const privateKey =
  /^(?:key|api[_-]?key|(?:access[_-]?)?token|password|secret|clientSecret|authorization)$/i;
export function difference(a, b, field = "", key = "", out = []) {
  if (a === b) return out;
  const kind = a === undefined ? "新增" : b === undefined ? "删除" : "修改";
  if (privateKey.test(key)) {
    if (!equal(a, b))
      out.push({
        field,
        kind,
        before: a === undefined ? "不存在" : "已设置",
        after:
          b === undefined ? "不存在" : a === undefined ? "已设置" : "已更换",
      });
    return out;
  }
  const object = (v) => v !== null && typeof v === "object";
  if (
    (object(a) || object(b)) &&
    (a === undefined || object(a)) &&
    (b === undefined || object(b)) &&
    (kind !== "修改" || Array.isArray(a) === Array.isArray(b))
  ) {
    const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
    if (keys.size || kind === "修改") {
      for (const k of keys) {
        const name = Array.isArray(a ?? b)
          ? "第 " + (Number(k) + 1) + " 项"
          : Object.hasOwn(labels, k)
            ? labels[k]
            : k;
        difference(a?.[k], b?.[k], field ? field + " › " + name : name, k, out);
      }
      return out;
    }
  }
  out.push({
    field: field || labels[key] || key,
    kind,
    before: display(key, a),
    after: display(key, b),
  });
  return out;
}
