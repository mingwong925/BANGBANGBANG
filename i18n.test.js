import test from "node:test";
import assert from "node:assert/strict";
import { getLanguage,setLanguage,t } from "./i18n.js";

test("translates interface text and interpolates values for each language",()=>{
  setLanguage("en");
  assert.equal(t("時裝店"),"Wardrobe Shop");
  assert.equal(t("主選單"),"Main Menu");
  assert.equal(t("對人開槍"),"Aim");
  assert.equal(t("載入場景與角色　{progress} / 3",{progress:2}),"Loading scene and characters　2 / 3");

  setLanguage("ja");
  assert.equal(t("時裝店"),"衣装ショップ");
  assert.equal(t("主選單"),"メインメニュー");
  assert.equal(t("對人開槍"),"相手を狙う");
  assert.equal(t("已出局"),"脱落");

  setLanguage("zh-Hant");
  assert.equal(t("時裝店"),"時裝店");
});

test("rejects unsupported language codes",()=>{
  const original = getLanguage();
  assert.throws(()=>setLanguage("fr"),RangeError);
  assert.equal(getLanguage(),original);
});
