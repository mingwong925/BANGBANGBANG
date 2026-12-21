import test from "node:test";
import assert from "node:assert/strict";
import { translations,translate,validLang } from "./i18n.js";

test("english and japanese dictionaries cover the same strings",()=>{
  assert.deepEqual(Object.keys(translations.ja).sort(),Object.keys(translations.en).sort());
  for (const table of Object.values(translations))
    for (const value of Object.values(table)) assert.ok(value.trim());
});

test("translate fills placeholders and falls back to chinese",()=>{
  assert.equal(translate("回合 {turn}","en",{turn:3}),"Turn 3");
  assert.equal(translate("回合 {turn}","ja",{turn:3}),"ターン 3");
  assert.equal(translate("回合 {turn}","zh",{turn:3}),"回合 3");
  assert.equal(translate("未翻譯的字串","en"),"未翻譯的字串");
  assert.equal(validLang("fr"),"zh");
});
