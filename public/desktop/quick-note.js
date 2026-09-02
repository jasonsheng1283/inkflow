// Inkflow 快速记录浮窗逻辑（外部文件：CSP script-src 'self' 不允许内联脚本）
// 语言：从 URL query 读 ?lang=zh|en（Rust 侧按系统 LANG 注入）
(function () {
  "use strict";

  // ---------- i18n ----------
  var lang = "zh";
  try {
    var m = window.location.search.match(/[?&]lang=([a-z]+)/);
    if (m) lang = m[1];
  } catch (e) {}
  var I18N = {
    zh: {
      placeholder: "写一句话，⌘Enter 保存并隐藏…",
      hint: "⌘Enter 保存 · Esc 取消",
      save: "保存",
      saved: "已保存 → ",
      fail: "保存失败: ",
    },
    en: {
      placeholder: "Type a note, ⌘Enter to save & hide…",
      hint: "⌘Enter save · Esc cancel",
      save: "Save",
      saved: "Saved → ",
      fail: "Save failed: ",
    },
  };
  var T = I18N[lang] || I18N.en;

  // ---------- Tauri invoke（Tauri 2: __TAURI__.core.invoke；Tauri 1: __TAURI__.invoke） ----------
  var tauri = window.__TAURI__;
  var invoke =
    (tauri && (tauri.core && tauri.core.invoke)) ||
    (tauri && tauri.invoke) ||
    function () {
      return Promise.reject(new Error("非 Tauri 环境"));
    };

  // ---------- DOM ----------
  function $(id) { return document.getElementById(id); }
  var note = $("note");
  var status = $("status");
  var saveBtn = $("save");

  // 应用 i18n
  note.placeholder = T.placeholder;
  $("hint").textContent = T.hint;
  saveBtn.textContent = T.save;

  // ---------- 保存 ----------
  async function save() {
    var text = note.value.trim();
    if (!text) { window.close(); return; }
    status.textContent = "";
    try {
      var path = await invoke("quick_note", { text: text });
      status.textContent = T.saved + String(path).split("/").pop();
      saveBtn.disabled = true;
      setTimeout(function () { window.close(); }, 800);
    } catch (e) {
      status.textContent = T.fail + (e && e.message ? e.message : String(e));
    }
  }

  // ---------- 事件 ----------
  saveBtn.addEventListener("click", save);
  note.addEventListener("keydown", function (e) {
    if (e.metaKey && e.key === "Enter") { e.preventDefault(); save(); }
    if (e.key === "Escape") { window.close(); }
  });
  note.focus();
})();
