import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {
  LocalizedError,
  fillParams,
  localizeError,
  normalizeLocale,
  requestLocale,
  translate,
} from "../dist/i18n.js";
import { parseAutoGroupResult, parseGroupSuggestion, resolveGenerationSelection } from "../dist/suggest.js";

function loadClient() {
  let definition;
  const context = {
    window: {
      __ModuleLoader__: {
        load(value) { definition = value; },
      },
    },
    console,
  };
  vm.runInNewContext(readFileSync(new URL("../dist/client.js", import.meta.url), "utf8"), context);
  return definition.factory(() => ({}));
}

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

const client = loadClient();
const cjk = /[\u4e00-\u9fff]/;

describe("client locale dictionaries", () => {
  it("has one complete key set in Chinese, English, and Russian", () => {
    const keys = Object.keys(client.EN).sort();
    assert.deepEqual(Object.keys(client.ZH).sort(), keys);
    assert.deepEqual(Object.keys(client.RU).sort(), keys);
    assert.ok(keys.length > 100);
  });

  it("keeps Chinese as the source key", () => {
    for (const key of Object.keys(client.ZH)) assert.equal(client.ZH[key], key);
  });

  it("preserves every placeholder in both translations", () => {
    for (const key of Object.keys(client.EN)) {
      assert.deepEqual(placeholders(client.EN[key]), placeholders(key), key);
      assert.deepEqual(placeholders(client.RU[key]), placeholders(key), key);
    }
  });

  it("translates every UI string away from Chinese", () => {
    for (const key of Object.keys(client.EN)) {
      assert.doesNotMatch(client.EN[key], cjk, key);
      assert.doesNotMatch(client.RU[key], cjk, key);
    }
  });

  it("falls back to the Chinese key until a locale service is bound", () => {
    assert.equal(client.tr("保存"), "保存");
    assert.equal(client.tr("已关闭 {count} 个工具", { count: 2 }), "已关闭 2 个工具");
    assert.equal(client.tr("不存在的键"), "不存在的键");
  });

  it("covers every key the page translates", () => {
    const source = readFileSync(new URL("../dist/client.js", import.meta.url), "utf8");
    // Every `tr("…")` literal with a Chinese character is a UI key; a key the
    // dictionaries lack would silently render Chinese in an English page.
    const keys = new Set();
    for (const match of source.matchAll(/tr\(\s*"([^"\\]*[\u4e00-\u9fff][^"\\]*)"/g)) keys.add(match[1]);
    assert.ok(keys.size > 100);
    const missing = [...keys].filter((key) => !Object.prototype.hasOwnProperty.call(client.EN, key));
    assert.deepEqual(missing, []);
    const missingRu = [...keys].filter((key) => !Object.prototype.hasOwnProperty.call(client.RU, key));
    assert.deepEqual(missingRu, []);
  });

  it("translates every Host notice key", () => {
    // The Host writes a notice without knowing the reader's language; the
    // banner renders `messageKey` through these dictionaries, so a key the
    // client lacks would show Chinese inside an English page.
    const keys = [];
    for (const file of ["../src/index.ts", "../src/runtime.ts"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      for (const match of source.matchAll(/const messageKey = "((?:[^"\\]|\\.)*)"/g)) {
        keys.push(JSON.parse(`"${match[1]}"`));
      }
    }
    assert.equal(keys.length, 2);
    for (const key of keys) {
      assert.ok(Object.prototype.hasOwnProperty.call(client.EN, key), key);
      assert.ok(Object.prototype.hasOwnProperty.call(client.RU, key), key);
    }
  });

  it("translates at render time instead of once at load", () => {
    // A factory-scope constant built from tr() freezes the language the page
    // happened to load in; a locale switch then leaves that text behind.
    const source = ts.createSourceFile(
      "client.js",
      readFileSync(new URL("../src/client.js", import.meta.url), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    const object = source.statements[0].expression.arguments[0];
    const factory = object.properties.find((property) => property.name.getText(source) === "factory").initializer;
    const frozen = [];
    const holdsTr = (node) => {
      let found = false;
      (function walk(current) {
        if (found || ts.isFunctionLike(current)) return;
        if (ts.isCallExpression(current) && ts.isIdentifier(current.expression)
          && current.expression.text === "tr") { found = true; return; }
        ts.forEachChild(current, walk);
      })(node);
      return found;
    };
    for (const statement of factory.body.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.initializer && holdsTr(declaration.initializer)) {
          frozen.push(declaration.name.getText(source));
        }
      }
    }
    assert.deepEqual(frozen, []);
  });
});

describe("client locale wiring", () => {
  it("registers both dictionaries, follows the active locale, and labels the slot", () => {
    const registered = {};
    const subscribers = [];
    let active = "en";
    const locale = {
      register(namespace, dictionaries) {
        registered[namespace] = dictionaries;
        return () => {};
      },
      bind(namespace) {
        return (key, params) => {
          const dictionary = registered[namespace]?.[active] ?? {};
          return fillParams(dictionary[key] ?? key, params);
        };
      },
      getSnapshot() { return { active }; },
      subscribe(listener) { subscribers.push(listener); return () => {}; },
    };
    const context = {
      effect(callback) { callback(); return () => {}; },
      locale,
      slots: {
        inject() {},
        register(options) { assert.equal(options.locale, "tool-manager"); return () => {}; },
      },
    };

    client.apply(context);
    assert.equal(client.tr("保存"), "Save");
    assert.equal(client.tr("已关闭 {count} 个工具", { count: 2 }), "Disabled 2 tools");

    active = "ru";
    for (const listener of subscribers) listener();
    assert.equal(client.tr("保存"), "Сохранить");
    assert.equal(client.tr("已关闭 {count} 个工具", { count: 2 }), "Отключено инструментов: 2");
    assert.deepEqual(registered["tool-manager"].en, client.EN);
    assert.deepEqual(registered["tool-manager"].ru, client.RU);
  });

  it("declares the locale service as a client dependency", () => {
    assert.ok(client.inject.includes("locale"));
  });

  it("survives a duplicate registration and unbinds on unload", () => {
    const disposers = [];
    const locale = {
      register() { throw new Error('locale namespace "tool-manager" already has locale "en"'); },
      bind() { return (key, params) => fillParams(key === "保存" ? "Save" : key, params); },
      getSnapshot() { return { active: "en" }; },
      subscribe() { return () => {}; },
    };
    const context = {
      effect(callback) { disposers.push(callback()); return () => {}; },
      locale,
      slots: { inject() {}, register() { return () => {}; } },
    };

    // A second live copy of the plugin cannot own the namespace twice; the
    // page still mounts and keeps translating through the installed one.
    client.apply(context);
    assert.equal(client.tr("保存"), "Save");

    for (const dispose of disposers) dispose?.();
    assert.equal(client.tr("保存"), "保存");
  });
});

describe("host locale helpers", () => {
  it("normalizes full and underscored tags", () => {
    assert.equal(normalizeLocale("ru-RU"), "ru");
    assert.equal(normalizeLocale("en_US"), "en");
    assert.equal(normalizeLocale("zh-CN"), "zh");
    assert.equal(normalizeLocale("fr-FR"), "zh");
    assert.equal(normalizeLocale(undefined), "zh");
  });

  it("reads the first Accept-Language range", () => {
    assert.equal(requestLocale({ headers: { "accept-language": "ru-RU,ru;q=0.9,en;q=0.8" } }), "ru");
    assert.equal(requestLocale({ headers: { "accept-language": ["en-US"] } }), "en");
    assert.equal(requestLocale({}), "zh");
  });

  it("translates host messages and keeps placeholders", () => {
    assert.equal(translate("en", "提示词不能为空"), "The prompt cannot be empty");
    assert.equal(translate("ru", "当前没有可自动分组的工具"), "Нет инструментов для автоматической группировки");
    assert.equal(
      translate("en", "模型返回了未知工具“{tool}”", { tool: "run_code" }),
      "The model returned an unknown tool \"run_code\"",
    );
    assert.equal(fillParams("a {missing} b", {}), "a {missing} b");
  });

  it("localizes a LocalizedError and leaves ordinary errors alone", () => {
    const error = new LocalizedError("提示词不能为空");
    assert.equal(error.message, "提示词不能为空");
    assert.equal(localizeError(error, "en"), "The prompt cannot be empty");
    assert.equal(localizeError(new Error("plain"), "en"), "plain");
  });
});

describe("generation errors carry a locale key", () => {
  it("localizes an empty suggestion", () => {
    assert.throws(() => parseGroupSuggestion(""), (error) => {
      assert.ok(error instanceof LocalizedError);
      assert.match(error.message, /没有返回名称和描述/);
      assert.match(localizeError(error, "en"), /returned no name or description/);
      assert.match(localizeError(error, "ru"), /не вернула название и описание/);
      return true;
    });
  });

  it("localizes an auto-group result without groups", () => {
    assert.throws(() => parseAutoGroupResult("{}", [], []), (error) => {
      assert.ok(error instanceof LocalizedError);
      assert.match(localizeError(error, "en"), /missing the groups array/);
      assert.match(localizeError(error, "ru"), /отсутствует массив groups/);
      return true;
    });
  });
});

describe("generation notices follow the request locale", () => {
  const defaultModel = { currentSelection: () => ({ provider: "default", model: "model" }) };

  it("localizes a provider fallback", async () => {
    const catalog = {
      listProviders: () => [{ id: "other" }],
      listModels: async () => [],
    };
    const result = await resolveGenerationSelection(
      catalog,
      defaultModel,
      { provider: "gone", model: "model" },
      "en",
    );
    assert.match(result.notice, /provider for the selected generation model/);
    assert.match(result.notice, /default\/model/);
  });

  it("localizes an effort replacement in Russian", async () => {
    const catalog = {
      listProviders: () => [{ id: "p" }],
      listModels: async () => [{ id: "m" }],
      resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: "low" }], defaultEffort: "low" } }),
    };
    const result = await resolveGenerationSelection(
      catalog,
      defaultModel,
      { provider: "p", model: "m", reasoningEffort: "high" },
      "ru",
    );
    assert.match(result.notice, /не поддерживает уровень рассуждений/);
    assert.match(result.notice, /«low»/);
  });
});
