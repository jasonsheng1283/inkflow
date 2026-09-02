import { describe, expect, it } from "vitest";
import { friendlyError } from "../components/SettingsPanel";

// 中文翻译 stub（模拟 zh-CN 界面下的 tr）
const zhTr = (k: string, vars?: Record<string, string | number>) => {
  const dict: Record<string, string> = {
    "settings.errModelNotSupported":
      "当前模型「{m}」不被这个接口支持——请换一个模型（如 deepseek-chat），或换一个支持该模型的接口地址",
    "settings.errApiKeyInvalid": "API Key 无效或已过期——请检查 Key 是否正确",
  };
  let s = dict[k] ?? k;
  if (vars) {
    for (const [key, val] of Object.entries(vars)) {
      s = s.split(`{${key}}`).join(String(val));
    }
  }
  return s;
};

describe("friendlyError（服务端错误 → 用户可读提示）", () => {
  it("识别 Model not supported on this endpoint（JSON 格式）→ 翻译成中文", () => {
    const raw =
      '{"error":{"message":"Model \\"deepseek-v4-flash\\" is not supported on this endpoint.","type":"invalid_request_error","param":"model","code":"unsupported_model"}}';
    const out = friendlyError(raw, zhTr);
    expect(out).toContain("deepseek-v4-flash");
    expect(out).toContain("不被这个接口支持");
    expect(out).not.toContain("invalid_request_error");
    expect(out).not.toContain('"error"');
  });

  it("识别 API Key 无效（JSON 格式）→ 翻译成中文", () => {
    const raw = '{"error":{"message":"Incorrect API key provided: sk-***. You can find your API key at...","type":"invalid_request_error"}}';
    const out = friendlyError(raw, zhTr);
    expect(out).toContain("API Key 无效");
  });

  it("非 JSON 纯文本 not supported 也能识别", () => {
    const raw = 'Model "foo" is not supported on this endpoint.';
    const out = friendlyError(raw, zhTr);
    expect(out).toContain("不被这个接口支持");
  });

  it("未知错误保留原文但截断（不抛、不过长）", () => {
    const raw = "x".repeat(500);
    const out = friendlyError(raw, zhTr);
    expect(out.length).toBeLessThanOrEqual(161);
    expect(out.endsWith("…")).toBe(true);
  });

  it("空输入返回空字符串", () => {
    expect(friendlyError("", zhTr)).toBe("");
    expect(friendlyError("   ", zhTr)).toBe("");
  });

  it("无 tr 时返回 key（调用方负责展示）", () => {
    const raw = '{"error":{"message":"Model \\"a\\" is not supported on this endpoint."}}';
    expect(friendlyError(raw)).toBe("settings.errModelNotSupported");
  });
});
