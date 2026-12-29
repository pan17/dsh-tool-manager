window.__ModuleLoader__.load({
	id: "dsh-tool-manager",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const react = require("react");
		const reactDom = require("react-dom");
		const h = react.createElement;
		const inject = ["slots", "locale"];
		const LOCALE_NS = "tool-manager";
		let boundTranslate = null;
		let activeLocale = "zh";

		/**
		 * Translate one UI string.
		 *
		 * Keys are the Chinese source strings so the client keeps rendering
		 * Chinese when the Host has no locale service; the en/ru dictionaries
		 * translate them by exact key. Templates use `{name}` placeholders,
		 * filled either by the locale service or by the fallback below.
		 */
		function tr(key, params) {
			if (typeof key !== "string") return key;
			let text = key;
			if (boundTranslate) {
				const translated = boundTranslate(key, params);
				if (typeof translated === "string") text = translated;
			}
			if (params) {
				text = text.replace(/\{(\w+)\}/g, (match, name) => (
					Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
				));
			}
			return text;
		}

		/** The language generation prompts ask the model to write in. */
		function promptLanguage() {
			const id = String(activeLocale || "zh").toLowerCase();
			if (id.startsWith("ru")) return "ru";
			if (id.startsWith("en")) return "en";
			return "zh";
		}

		const css = [
			".tm_root{display:flex;flex-direction:column;gap:14px;max-width:1040px;padding:2px 0 30px;color:var(--dsw-alias-label-primary,#e7e9ed)}",
			".tm_head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}",
			".tm_head h2{font-size:18px;margin:0 0 5px}.tm_muted{color:var(--dsw-alias-label-secondary,#9097a4);font-size:12px;line-height:1.5}",
			".tm_preset_picker{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.tm_preset_picker label{font-size:12px;color:var(--dsw-alias-label-secondary,#9097a4)}.tm_select_wrap{position:relative;display:inline-flex;max-width:100%}.tm_select_wrap:after{content:'';position:absolute;right:12px;top:50%;width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:translateY(-70%) rotate(45deg);pointer-events:none;opacity:.9}.tm_preset_select,.tm_btn{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:inherit;padding:7px 10px;font:inherit;font-size:12px}.tm_preset_select{min-width:min(360px,100%);cursor:pointer;padding-right:34px}.tm_preset_select option{background:var(--dsw-alias-bg-base,#17191d);color:inherit}.tm_btn{cursor:pointer}.tm_btn.primary{background:#5367e8;border-color:#5367e8;color:#fff}.tm_btn:disabled{opacity:.5;cursor:not-allowed}",
			".tm_model_block{display:flex;flex-direction:column;gap:6px;min-width:0}.tm_model_row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.tm_model_row .tm_model_label{flex:0 0 auto;font-size:12px;color:var(--dsw-alias-label-secondary,#9097a4);cursor:help;white-space:nowrap}.tm_model_row .tm_select_wrap{min-width:0}.tm_model_row .tm_model_pick{flex:1 1 auto}.tm_model_row .tm_preset_select{min-width:0;width:100%}.tm_model_row .tm_effort_pick{flex:0 0 auto}.tm_model_row .tm_effort_pick .tm_preset_select{width:auto;min-width:96px}.tm_model_hints{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
			".tm_panel{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.24));border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06));overflow:hidden}",
			".tm_panel_head{padding:13px 14px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.2));display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;position:relative}.tm_panel_head b{font-size:14px}",
			".tm_tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:0}.tm_tool{display:flex;gap:10px;align-items:flex-start;padding:11px 14px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.13))}.tm_tool_name{font:600 12px ui-monospace,SFMono-Regular,Consolas,monospace}.tm_group_ref{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:6px;background:rgba(128,128,128,.12);color:var(--dsw-alias-label-secondary,#9097a4);font:400 10px/1.5 ui-sans-serif,system-ui,sans-serif;vertical-align:middle}.tm_group_name{display:inline-block;margin-left:4px;color:var(--dsw-alias-label-secondary,#9097a4);font:400 10px/1.5 ui-sans-serif,system-ui,sans-serif;vertical-align:middle}.tm_tool_desc{font-size:11px;color:var(--dsw-alias-label-secondary,#9097a4);line-height:1.4;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
			".tm_row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tm_input{box-sizing:border-box;min-width:130px;flex:1;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.3));border-radius:7px;background:var(--dsw-alias-bg-base,#17191d);color:inherit;padding:7px 9px;font:inherit;font-size:12px}.tm_code{font:11px ui-monospace,SFMono-Regular,Consolas,monospace;color:#9da8ff}.tm_notice{padding:12px;border-radius:9px;background:color-mix(in srgb,#f59e0b 12%,transparent);font-size:12px}.tm_error{padding:12px;border-radius:9px;background:color-mix(in srgb,#ef4444 12%,transparent);color:#fca5a5;font-size:12px}",
			".tm_filters{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.tm_chip{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:999px;background:transparent;color:inherit;padding:4px 9px;cursor:pointer;font:inherit;font-size:11px}.tm_chip.active{border-color:#7c8cff;background:color-mix(in srgb,#7c8cff 16%,transparent)}",
			".tm_stats{display:flex;flex-wrap:nowrap;gap:6px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.13))}.tm_stat{flex:1 1 0;min-width:0;padding:6px 7px;border-radius:7px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.07));border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.15))}.tm_stat_value{font-size:15px;font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tm_stat_label{margin-top:2px;font-size:10px;line-height:1.3;color:var(--dsw-alias-label-secondary,#9097a4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media(max-width:560px){.tm_stats{flex-wrap:wrap}.tm_stat{flex:1 1 30%}}",
			".tm_token{display:inline-flex;align-items:center;margin-left:6px;padding:1px 6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));border-radius:999px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.09));font:600 10px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-secondary,#9097a4);white-space:nowrap;vertical-align:middle}.tm_tool>.tm_token{margin-left:auto;flex:0 0 auto}.tm_stat_extra{margin-top:1px;font-size:9.5px;line-height:1.3;color:var(--dsw-alias-label-secondary,#9097a4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
			".tm_help{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;margin-left:6px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:50%;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:var(--dsw-alias-label-secondary,#9097a4);font:700 10px/1 ui-sans-serif,system-ui,sans-serif;cursor:help;vertical-align:middle;outline:none}.tm_help:hover,.tm_help:focus-visible{border-color:#7c8cff;color:#9da8ff}.tm_help::after{content:attr(data-tip);position:absolute;left:0;top:calc(100% + 6px);width:min(520px,calc(100vw - 48px));max-width:none;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:9px;background:var(--dsw-alias-bg-base,#17191d);box-shadow:0 14px 40px rgba(0,0,0,.35);color:var(--dsw-alias-label-primary,#e7e9ed);font:400 12px/1.65 ui-sans-serif,system-ui,sans-serif;white-space:pre-line;text-align:left;opacity:0;visibility:hidden;pointer-events:none;z-index:30;transition:opacity .12s ease}.tm_help:hover::after,.tm_help:focus-visible::after{opacity:1;visibility:visible}",
			".tm_badge{display:inline-block;margin-left:6px;padding:2px 7px;border:1px solid transparent;border-radius:999px;font-size:10px;font-weight:700;line-height:1.35;letter-spacing:.02em;vertical-align:middle;color:#fff}.tm_badge.off{background:#b42318;border-color:#d92d20;color:#fff}.tm_badge.cold{background:#4338ca;border-color:#6366f1;color:#fff}.tm_badge.live{background:#15803d;border-color:#22c55e;color:#fff}.tm_badge.ptc{background:#6d28d9;border-color:#a78bfa;color:#fff}.tm_badge.native{background:#334155;border-color:#64748b;color:#fff}",
			".tm_group{border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.13))}.tm_group:last-child{border-bottom:0}",
			".tm_group_bar{display:flex;align-items:center;gap:8px;padding:11px 14px}.tm_group_mode{border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:999px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:inherit;padding:3px 8px;font:inherit;font-size:11px;cursor:pointer}.tm_group_mode.always{color:#22c55e;border-color:#22c55e;background:rgba(34,197,94,.12)}.tm_group_mode.ondemand{color:#818cf8;border-color:#6366f1;background:rgba(99,102,241,.12)}.tm_group_mode.off{color:#f87171;border-color:#ef4444;background:rgba(239,68,68,.12)}.tm_group_mode option{background:var(--dsw-alias-bg-base,#17191d);color:var(--dsw-alias-label-primary,#e7e9ed)}.tm_group_mode option[value=always]{color:#22c55e}.tm_group_mode option[value=ondemand]{color:#818cf8}.tm_group_mode option[value=off]{color:#f87171}",
			".tm_chevron{appearance:none;border:0;background:transparent;color:inherit;width:28px;height:28px;border-radius:7px;cursor:pointer;font:16px/1 inherit;flex:0 0 auto}.tm_chevron:hover{background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.1))}",
			".tm_group_main{appearance:none;border:0;background:transparent;color:inherit;text-align:left;flex:1;min-width:0;cursor:pointer;padding:0}",
			".tm_group_title{font-size:13px;font-weight:600;line-height:1.3}.tm_group_sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9097a4);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".tm_group_count{flex:0 0 auto;font-size:12px;color:var(--dsw-alias-label-secondary,#9097a4)}",
			".tm_group_body{padding:0 14px 12px 50px}",
			".tm_member{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.08))}.tm_member:last-child{border-bottom:0}",
			".tm_modal{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:24px}",
			".tm_modal_mask{position:absolute;inset:0;background:rgba(0,0,0,.55)}",
			".tm_modal_card{position:relative;z-index:1;width:min(720px,100%);max-height:min(84vh,760px);display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:14px;background:var(--dsw-alias-bg-base,#17191d);box-shadow:0 24px 80px rgba(0,0,0,.45)}",
			".tm_modal_head{padding:16px 16px 12px;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex:0 0 auto}.tm_modal_head h3{margin:0;font-size:16px}",
			".tm_modal_body{padding:0 16px 12px;display:flex;flex-direction:column;gap:10px;min-height:0;flex:1 1 auto;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}",
			".tm_modal_foot{padding:12px 16px 16px;display:flex;justify-content:flex-end;gap:8px;border-top:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.18));flex:0 0 auto}.tm_confirm_card{width:min(460px,100%)}.tm_timeout_field{display:flex;align-items:center;gap:8px}.tm_timeout_field .tm_input{max-width:120px;flex:0 0 120px}.tm_preview_body{padding-right:10px}.tm_preview_panel{flex:0 0 auto;overflow:visible}.tm_preview_meta{min-width:0;flex:1}.tm_preview_desc{margin-top:4px;white-space:normal;overflow-wrap:anywhere;word-break:break-word;color:var(--dsw-alias-label-secondary,#9097a4);font-size:12px;line-height:1.55}",
			".tm_picker{min-height:180px;max-height:min(46vh,420px);overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.18));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06))}",
			".tm_pick{display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.1))}.tm_pick:last-child{border-bottom:0}.tm_copy_meta{font-size:11px;color:var(--dsw-alias-label-secondary,#9097a4);line-height:1.45;margin-top:3px;overflow-wrap:anywhere}",
			".tm_banner{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:10001;display:flex;align-items:flex-start;gap:14px;width:min(720px,calc(100vw - 32px));padding:12px 14px;border:1px solid #b45309;border-radius:12px;background:color-mix(in srgb,#f59e0b 18%,var(--dsw-alias-bg-base,#17191d));box-shadow:0 16px 48px rgba(0,0,0,.42);font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary,#e7e9ed)}",
			".tm_banner_body{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}.tm_banner_line{overflow-wrap:anywhere}",
		].join("");

		function installCss() {
			if (typeof document === "undefined") return;
			const old = document.querySelector('style[data-plugin-css="dsh-tool-manager"]');
			if (old) { old.textContent = css; return; }
			const tag = document.createElement("style");
			tag.dataset.pluginCss = "dsh-tool-manager";
			tag.textContent = css;
			document.head.appendChild(tag);
		}

		function api(path, options) {
			const url = typeof document !== "undefined"
				? new URL("tool-manager/api" + path, document.baseURI).toString()
				: "/tool-manager/api" + path;
			return fetch(url, {
				headers: { "Content-Type": "application/json", "Accept-Language": activeLocale },
				...options,
			}).then(async (response) => {
				const body = await response.json().catch(() => ({}));
				if (!response.ok) {
					const error = new Error(body.message || "HTTP " + response.status);
					// 503 means the Host is between service instances (a plugin
					// node is reloading), which is worth retrying; every other
					// status is an answer.
					error.status = response.status;
					throw error;
				}
				return body;
			});
		}

		function clone(value) { return JSON.parse(JSON.stringify(value)); }
		function newKey() { return "g-" + Math.random().toString(36).slice(2, 10); }
		function withGroupKeys(value) {
			const next = clone(value);
			for (const item of next.presets || []) {
				for (const group of item.policy.groups || []) {
					if (!group._key) group._key = newKey();
				}
			}
			return next;
		}
		function policyPayload(policy) {
			const payload = {
				disabled: [...(policy.disabled || [])],
				groups: (policy.groups || []).map((group) => {
					const loading = group.loading === "always" || group.loading === "off" ? group.loading : undefined;
					const groupDisabled = Array.isArray(group.disabled) ? [...group.disabled] : [];
					return {
						name: group.name,
						...(group.description ? { description: group.description } : {}),
						patterns: [...(group.patterns || [])],
						...(loading === undefined ? {} : { loading }),
						...(groupDisabled.length === 0 ? {} : { disabled: groupDisabled }),
					};
				}),
			};
			if (policy.mode === "mcp") payload.mode = "mcp";
			if (typeof policy.keepAfterCompaction === "number") {
				payload.keepAfterCompaction = policy.keepAfterCompaction;
			}
			return payload;
		}
		/**
		 * Copy one Preset's groups (including each group's loading mode and
		 * group-level disables) and disabled names onto another.
		 *
		 * The target is meant to be overwritten, so its current groups and
		 * disabled names are ignored. Copy only what the target can actually
		 * expose: group membership is limited to tools present in both
		 * Presets, and a group whose members all disappear is skipped instead
		 * of becoming an invalid empty group. Old wildcard patterns are
		 * expanded to exact names, matching what the group editor shows.
		 *
		 * Loading mode is not part of the copy: it says how a Preset reads the
		 * groups it owns (tool_list in default mode, tool_find in mcp mode), so
		 * it belongs to the target. Rebuilding the policy used to omit `mode`,
		 * which silently turned an MCP 按需 target back into default mode after
		 * a copy. The compaction keep limit is policy rather than loading
		 * semantics, so it follows the groups: the target is overwritten whole.
		 */
		function copyPresetPolicy(sourcePreset, targetPreset) {
			const sourceTools = sourcePreset.tools || [];
			const sourcePolicy = sourcePreset.policy || { disabled: [], groups: [] };
			const targetNames = new Set((targetPreset.tools || []).map((tool) => tool.name));
			const sourceNames = new Set(sourceTools.map((tool) => tool.name));
			const disabled = (sourcePolicy.disabled || [])
				.filter((name) => sourceNames.has(name) && targetNames.has(name));
			const claimed = new Set(disabled);
			const groups = [];
			const skippedGroups = [];
			for (const group of sourcePolicy.groups || []) {
				const sourceMembers = new Set(matchingTools(sourceTools, group.patterns || []).map((tool) => tool.name));
				const groupDisabled = new Set(
					(group.disabled || []).filter((name) => sourceMembers.has(name) && targetNames.has(name)),
				);
				const members = [];
				for (const tool of matchingTools(sourceTools, group.patterns || [])) {
					if (!targetNames.has(tool.name) || claimed.has(tool.name)) continue;
					claimed.add(tool.name);
					members.push(tool.name);
				}
				if (!members.some((name) => !groupDisabled.has(name))) {
					skippedGroups.push(group.name || tr("未命名分组"));
					continue;
				}
				const loading = group.loading === "always" || group.loading === "off" ? group.loading : undefined;
				const disabledMembers = [...groupDisabled];
				groups.push({
					name: group.name,
					...(group.description ? { description: group.description } : {}),
					patterns: members,
					...(loading === undefined ? {} : { loading }),
					...(disabledMembers.length === 0 ? {} : { disabled: disabledMembers }),
				});
			}
			const mode = targetPreset.policy && targetPreset.policy.mode === "mcp" ? "mcp" : undefined;
			const keep = typeof sourcePolicy.keepAfterCompaction === "number"
				? sourcePolicy.keepAfterCompaction
				: undefined;
			return {
				disabled,
				groups,
				...(mode ? { mode } : {}),
				...(keep === undefined ? {} : { keepAfterCompaction: keep }),
				skippedGroups,
			};
		}
		/**
		 * The draft `policy` written when a copy is confirmed.
		 *
		 * Built from `policyPayload(copied)` so the draft holds exactly the fields
		 * the `changed` check compared and the save request will send, plus fresh
		 * `_key`s for the group rows. Hand-listing fields here used to omit
		 * `keepAfterCompaction`: the preview promised the source's limit and the
		 * toast said the copy changed something, yet the target draft lost it.
		 */
		function copiedDraftPolicy(copied, keyForGroup) {
			const makeKey = keyForGroup || newKey;
			const payload = policyPayload(copied);
			return {
				...payload,
				groups: payload.groups.map((group) => ({ ...group, _key: makeKey() })),
			};
		}
		/**
		 * The empty policy a Preset resets to.
		 *
		 * Loading mode survives a reset for the same reason it survives a copy:
		 * it is a Preset-level choice, not one of the groups being cleared.
		 * The compaction keep limit is the same kind of choice — it says how
		 * opened groups age, not which groups exist — so reset keeps it too.
		 * Dropping it flipped an MCP 按需 Preset back to default mode and
		 * re-registered the discovery tool the Preset had switched away from.
		 */
		function resetPresetPolicy(policy) {
			const mode = policy && policy.mode === "mcp" ? "mcp" : undefined;
			const keep = policy && typeof policy.keepAfterCompaction === "number"
				? policy.keepAfterCompaction
				: undefined;
			return {
				disabled: [],
				groups: [],
				...(mode ? { mode } : {}),
				...(keep === undefined ? {} : { keepAfterCompaction: keep }),
			};
		}
		function settingsPayload(value) {
			const settings = { presets: {} };
			for (const item of value && value.presets || []) settings.presets[item.id] = policyPayload(item.policy);
			// `null` is an explicit "follow the default model again". A MISSING key
			// is what a page loaded before this setting existed sends, and the Host
			// reads that as "leave the stored choice alone".
			settings.generation = generationPayload(value);
			return settings;
		}
		/**
		 * The shared AI generation model, normalized for persistence.
		 *
		 * Auto-naming and auto-grouping only classify tools and print JSON, so both
		 * may run a fast model instead of a slow default one. A pinned route is
		 * stored as `{provider, model}`; an effort chosen while still running the
		 * default model is stored on its own, so the plugin keeps picking whatever
		 * the deployment default is and only overrides its reasoning effort.
		 */
		function generationPayload(value) {
			const choice = value && value.generation;
			if (!choice || typeof choice !== "object") return null;
			const provider = typeof choice.provider === "string" ? choice.provider.trim() : "";
			const model = typeof choice.model === "string" ? choice.model.trim() : "";
			const reasoningEffort = typeof choice.reasoningEffort === "string" ? choice.reasoningEffort.trim() : "";
			if (provider && model) return { provider, model, ...(reasoningEffort ? { reasoningEffort } : {}) };
			if (reasoningEffort) return { reasoningEffort };
			return null;
		}
		/**
		 * The selection a generation request will run.
		 *
		 * A stored choice either pins a route or only overrides the effort of the
		 * default model; both end up here as one concrete provider/model/effort,
		 * which is what the picker shows and what the dialogs name.
		 */
		function effectiveGenerationModel(choice, fallback) {
			const pinned = choice && choice.provider && choice.model ? choice : null;
			const base = pinned || fallback;
			if (!base || !base.provider || !base.model) return null;
			const effort = pinned
				? (choice.reasoningEffort || "")
				: ((choice && choice.reasoningEffort) || (fallback && fallback.reasoningEffort) || "");
			return { provider: base.provider, model: base.model, ...(effort ? { reasoningEffort: effort } : {}) };
		}
		/** Whether a selection is exactly the deployment default route. */
		function isDefaultSelection(selection, fallback) {
			return !!(selection && fallback && selection.provider === fallback.provider && selection.model === fallback.model);
		}
		/**
		 * The level a switched-to model should run, given the one in use before.
		 *
		 * Dropping the level whenever the new model does not declare it is what made
		 * switching models silently fall back to the deployment default's own level
		 * (Max here), which is the slowest possible outcome for a run the reader had
		 * just set to Off. The declared levels are ordered least to greatest, so the
		 * same relative position is carried over: Off on a four-step model lands on
		 * the cheapest step of a three-step one, Max still lands on Max.
		 */
		function carryReasoningEffort(previous, previousEfforts, nextEfforts, nextDefault) {
			if (!previous) return "";
			const ids = (list) => (list || []).map((effort) => effort.id);
			const next = ids(nextEfforts);
			if (next.length === 0) return "";
			if (next.includes(previous)) return previous;
			if (nextDefault && next.includes(nextDefault)) return nextDefault;
			const from = ids(previousEfforts);
			const index = from.indexOf(previous);
			if (index < 0 || from.length < 2) return next[0];
			const position = Math.round((index / (from.length - 1)) * (next.length - 1));
			return next[Math.min(Math.max(position, 0), next.length - 1)];
		}
		/** One model picker value: JSON so provider/model ids may contain anything. */
		function generationModelValue(choice) {
			if (!choice || !choice.provider || !choice.model) return "";
			return JSON.stringify([choice.provider, choice.model]);
		}
		/** Read a model picker value back; `""` means "follow the default model". */
		function parseGenerationModelValue(value) {
			if (typeof value !== "string" || !value) return null;
			let parsed;
			try {
				parsed = JSON.parse(value);
			} catch {
				return null;
			}
			if (!Array.isArray(parsed) || parsed.length !== 2) return null;
			const [provider, model] = parsed;
			if (typeof provider !== "string" || typeof model !== "string" || !provider || !model) return null;
			return { provider, model };
		}
		/**
		 * Which model a generation request will run, named for the reader.
		 *
		 * The dialogs used to say "当前默认模型" unconditionally, which became wrong
		 * as soon as the generation model could be set separately. The name and the
		 * level come from the catalog when it lists them, so the sentence and the
		 * picker read the same: the sentence prints a level exactly when the picker
		 * has one selected.
		 */
		function generationTargetLabel(choice, fallback, catalog) {
			const effective = effectiveGenerationModel(choice, fallback);
			if (!effective) return tr("未配置的模型");
			const entry = findModelEntry(catalog, effective);
			const name = entry && entry.name ? entry.name : effective.provider + "/" + effective.model;
			const chosen = effective.reasoningEffort || "";
			const effort = chosen
				? ((entry && entry.reasoning ? (entry.reasoning.efforts || []).find((item) => item.id === chosen) : null) || { name: chosen })
				: null;
			return effort
				? tr("「{model} · 推理 {effort}」", { model: name, effort: effort.name })
				: tr("「{model}」", { model: name });
		}
		/** The catalog entry for a choice, or null when the catalog does not list it. */
		function findModelEntry(catalog, choice) {
			if (!catalog || !choice) return null;
			for (const group of catalog.groups || []) {
				if (group.id !== choice.provider) continue;
				return (group.models || []).find((model) => model.id === choice.model) || null;
			}
			return null;
		}
		function settingsSignature(value) {
			return JSON.stringify(settingsPayload(value));
		}
		/**
		 * Why the save button cannot run, or null when it can.
		 *
		 * The button is disabled in four different situations and used to look
		 * identical in all of them, so a click that did nothing was
		 * indistinguishable from a click that saved. Order matters: the
		 * read-only config comes first because waiting never fixes it, while
		 * the other two clear themselves.
		 */
		function saveBlockReason(state) {
			if (!state || state.writable !== true) return tr("当前配置文件不可写，不能保存。");
			if (state.busy) return tr("正在处理上一个请求，请稍后再保存。");
			if (state.autoGrouping) return tr("自动分组正在进行，请等它结束后再保存。");
			if (!state.dirty) return tr("没有需要保存的修改。");
			return null;
		}
		/**
		 * The Preset a save error blames, or null when it blames none.
		 *
		 * Both validation paths quote the id inside curly quotes: the page uses
		 * “id” and the server uses "id". Only a quoted run that is exactly one of
		 * the known ids counts, so a quoted group or tool name is not mistaken
		 * for a Preset.
		 */
		function errorPresetId(message, presetIds) {
			if (typeof message !== "string" || message === "") return null;
			const known = new Set(presetIds || []);
			for (const match of message.matchAll(/[\u201c"«]([^\u201d"»]+)[\u201d"»]/g)) {
				if (known.has(match[1])) return match[1];
			}
			return null;
		}
		function matchesPattern(value, pattern) {
			if (!pattern.includes("*")) return value === pattern;
			const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&").replace(/\*/g, ".*");
			return new RegExp("^" + escaped + "$").test(value);
		}
		function matchingTools(tools, patterns) {
			return (tools || []).filter((tool) => (patterns || []).some((pattern) => matchesPattern(tool.name, pattern)));
		}
		function groupedNames(preset, exceptKey) {
			const names = new Set();
			for (const group of preset.policy.groups || []) {
				if (exceptKey && group._key === exceptKey) continue;
				for (const tool of matchingTools(preset.tools, group.patterns)) names.add(tool.name);
			}
			return names;
		}
		function eligibleGroupTools(preset, exceptKey) {
			const disabled = new Set(preset.policy.disabled || []);
			const occupied = groupedNames(preset, exceptKey);
			return (preset.tools || []).filter((tool) => !disabled.has(tool.name) && !occupied.has(tool.name));
		}
		function groupDraftIssues(preset) {
			const disabled = new Set(preset.policy.disabled || []);
			const owners = new Map();
			const empty = [];
			const disabledMembers = [];
			for (const group of preset.policy.groups || []) {
				const groupDisabled = new Set(group.disabled || []);
				const members = matchingTools(preset.tools, group.patterns);
				if (!members.some((tool) => !disabled.has(tool.name) && !groupDisabled.has(tool.name))) {
					empty.push(group.name || tr("未命名分组"));
				}
				for (const tool of members) {
					if (disabled.has(tool.name)) disabledMembers.push({ tool: tool.name, group: group.name || tr("未命名分组") });
					const groups = owners.get(tool.name) || [];
					groups.push(group.name || tr("未命名分组"));
					owners.set(tool.name, groups);
				}
			}
			const duplicates = [...owners].filter(([, groups]) => groups.length > 1);
			return { empty, disabledMembers, duplicates };
		}
		function catalogStats(preset) {
			const disabled = new Set(preset.policy.disabled || []);
			const groups = preset.policy.groups || [];
			let ungroupedTools = 0;
			let onDemandTools = 0;
			let disabledTools = 0;
			let pluginOnDemandTools = 0;
			for (const tool of preset.tools || []) {
				if (disabled.has(tool.name)) {
					disabledTools += 1;
					continue;
				}
				const owner = groups.find((group) => matchingTools([tool], group.patterns).length > 0);
				if (!owner) {
					if (tool.pluginOnDemand === true) pluginOnDemandTools += 1;
					else ungroupedTools += 1;
					continue;
				}
				const groupDisabled = Array.isArray(owner.disabled) ? owner.disabled : [];
				const loading = owner.loading === "always" || owner.loading === "off" ? owner.loading : "ondemand";
				if (loading === "off" || groupDisabled.includes(tool.name)) disabledTools += 1;
				else if (loading === "ondemand") onDemandTools += 1;
				else ungroupedTools += 1;
			}
			return { totalTools: (preset.tools || []).length, groupCount: groups.length, ungroupedTools, onDemandTools, disabledTools, pluginOnDemandTools };
		}
		// Token estimates mirror the Host's `@deepseek-ai/dsh-token-meter/estimate`
		// (4 characters per token) so the editor updates live while groups are
		// dragged around in the draft, before a save reaches the Host snapshot.
		function estimateToolTokens(tool) {
			try {
				return Math.ceil(JSON.stringify({
					name: tool.name,
					description: tool.description,
					parameters: tool.parameters,
				}).length / 4);
			} catch {
				return null;
			}
		}
		function estimateToolsTokens(tools) {
			const list = (tools || []).map((tool) => ({
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters,
			}));
			if (list.length === 0) return 0;
			try {
				return Math.ceil(JSON.stringify(list).length / 4) + 4;
			} catch {
				return null;
			}
		}
		function escapeCatalogText(value) {
			return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
		}
		function renderCatalogLine(group, members) {
			const heading = "- " + escapeCatalogText(group.name || "") + " (" + members.length + " tools)"
				+ (group.description ? ": " + escapeCatalogText(group.description) : "");
			return heading + "\n  Tools: " + members.map((tool) => escapeCatalogText(tool.name)).join(", ");
		}
		// A snapshot priced by the running transport carries the per-tool number;
		// the JSON projection is what remains for a native preset or a draft row.
		function toolTokens(tool) {
			if (typeof tool.tokens === "number" && Number.isFinite(tool.tokens)) return tool.tokens;
			return estimateToolTokens(tool);
		}
		function estimateGroupTokens(group, members) {
			if (members.length === 0 || groupLoading(group) === "off") return { schema: 0, catalog: 0, net: 0 };
			let schema = 0;
			for (const tool of members) {
				const tokens = toolTokens(tool);
				if (tokens === null) return null;
				schema += tokens;
			}
			if (groupLoading(group) === "always") return { schema, catalog: 0, net: schema };
			const catalog = Math.ceil(renderCatalogLine(group, members).length / 4);
			return { schema, catalog, net: schema - catalog };
		}
		function groupLoading(group) {
			return group.loading === "always" || group.loading === "off" ? group.loading : "ondemand";
		}
		function groupDisabled(group) {
			return Array.isArray(group.disabled) ? group.disabled : [];
		}
		function groupOwners(preset) {
			const owners = new Map();
			for (const group of preset.policy.groups || []) {
				for (const tool of matchingTools(preset.tools, group.patterns)) {
					if (!owners.has(tool.name)) owners.set(tool.name, group);
				}
			}
			return owners;
		}
		function groupOfTool(preset, toolName) {
			const tool = (preset.tools || []).find((item) => item.name === toolName);
			if (!tool) return undefined;
			return (preset.policy.groups || []).find((group) => matchingTools([tool], group.patterns).length > 0);
		}
		function toolDisabled(preset, toolName) {
			if ((preset.policy.disabled || []).includes(toolName)) return true;
			const group = groupOfTool(preset, toolName);
			return group !== undefined
				&& (groupLoading(group) === "off" || groupDisabled(group).includes(toolName));
		}
		function activeGroupMembers(group, preset) {
			const disabled = new Set(preset.policy.disabled || []);
			const groupDisabledSet = new Set(groupDisabled(group));
			return matchingTools(preset.tools, group.patterns)
				.filter((tool) => !disabled.has(tool.name) && !groupDisabledSet.has(tool.name));
		}
		function activeGroupViews(preset) {
			const disabled = new Set(preset.policy.disabled || []);
			const claimed = new Set();
			const active = [];
			for (const group of preset.policy.groups || []) {
				const allMembers = matchingTools(preset.tools, group.patterns);
				const members = activeGroupMembers(group, preset).filter((tool) => !claimed.has(tool.name));
				// Claim disabled members too: first-match ownership must not let a
				// later group resurrect a group-disabled tool in the draft view.
				for (const tool of allMembers) claimed.add(tool.name);
				if (members.length === 0) continue;
				active.push({ group, members });
			}
			return { active, claimed, disabled };
		}
		function presetTokenStats(preset) {
			const { active, disabled } = activeGroupViews(preset);
			const onDemandActive = active.filter((item) => groupLoading(item.group) === "ondemand");
			const owners = groupOwners(preset);
			const allTools = preset.tools || [];
			const alwaysOn = [];
			const onDemand = [];
			const disabledTools = [];
			const pluginOnDemandTools = [];
			for (const tool of allTools) {
				const owner = owners.get(tool.name);
				const groupOff = owner !== undefined && (groupLoading(owner) === "off" || groupDisabled(owner).includes(tool.name));
				if (disabled.has(tool.name) || groupOff) disabledTools.push(tool);
				else if (owner !== undefined && groupLoading(owner) === "ondemand") onDemand.push(tool);
				else if (owner === undefined && tool.pluginOnDemand === true) pluginOnDemandTools.push(tool);
				else alwaysOn.push(tool);
			}
			let onDemandTokens = 0;
			let onDemandSavings = 0;
			for (const item of onDemandActive) {
				const tokens = estimateGroupTokens(item.group, item.members);
				if (tokens) {
					onDemandTokens += tokens.schema;
					onDemandSavings += tokens.net;
				}
			}
			// A transport that renders one document (PTC) is priced per tool plus a
			// fixed floor; the JSON projection prices whole arrays by itself.
			const additive = preset.transport === "ptc";
			const resident = (list) => list.reduce((sum, tool) => {
				const tokens = toolTokens(tool);
				return sum + (typeof tokens === "number" ? tokens : 0);
			}, 0);
			const constantTokens = typeof preset.constantTokens === "number" && Number.isFinite(preset.constantTokens) ? preset.constantTokens : 0;
			return {
				totalTokens: additive ? resident(allTools) + constantTokens : estimateToolsTokens(allTools),
				alwaysOnTools: alwaysOn.length,
				alwaysOnTokens: additive ? resident(alwaysOn) : estimateToolsTokens(alwaysOn),
				onDemandTools: onDemand.length,
				onDemandTokens,
				onDemandGroups: onDemandActive.length,
				onDemandSavings,
				disabledTools: disabledTools.length,
				disabledTokens: additive ? resident(disabledTools) : estimateToolsTokens(disabledTools),
				pluginOnDemandTools: pluginOnDemandTools.length,
				pluginOnDemandTokens: additive ? resident(pluginOnDemandTools) : estimateToolsTokens(pluginOnDemandTools),
			};
		}
		function groupTokenEstimates(preset) {
			const map = new Map();
			for (const group of preset.policy.groups || []) {
				if (groupLoading(group) === "off") {
					map.set(group._key || group.name, null);
					continue;
				}
				const members = activeGroupMembers(group, preset);
				const tokens = estimateGroupTokens(group, members);
				map.set(group._key || group.name, tokens);
			}
			return map;
		}
		function formatTokenCount(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "—";
			if (Math.abs(value) >= 1000) {
				return String(Math.round(value / 100) / 10).replace(/\.0$/, "") + "k";
			}
			return String(Math.round(value));
		}
		function formatTokenAmount(value) {
			return typeof value === "number" && Number.isFinite(value) ? "~" + formatTokenCount(value) : "—";
		}
		function tokenBadge(tokens, title) {
			if (typeof tokens !== "number" || !Number.isFinite(tokens)) {
				return h("span", { className: "tm_token", title: tr("估算不可用（4 字符/token）") }, "—");
			}
			return h("span", { className: "tm_token", title: title || tr("估算（4 字符/token）") }, "~" + formatTokenCount(tokens) + " tok");
		}
		function matchesQuery(tool, needle) {
			if (!needle) return true;
			return tool.name.toLowerCase().includes(needle) || (tool.description || "").toLowerCase().includes(needle);
		}
		function nextGroupName(groups) {
			let i = (groups || []).length + 1;
			let name = tr("分组 {index}", { index: i });
			while ((groups || []).some((group) => String(group.name || "").toLowerCase() === name.toLowerCase())) {
				name = tr("分组 {index}", { index: ++i });
			}
			return name;
		}

		function defaultAutoGroupPrompt(tools, otherGroupNames) {
			const list = (tools || []).map((tool) => ({
				name: String(tool.name || ""),
				description: String(tool.description || "").trim().replace(/\s+/g, " "),
			}));
			const language = promptLanguage();
			const forbidden = (otherGroupNames && otherGroupNames.length > 0)
				? otherGroupNames
				: [language === "zh" ? "（无）" : language === "ru" ? "(нет)" : "(none)"];
			const separator = language === "zh" ? "、" : ", ";
			if (language === "en") {
				return [
					"Group the following ungrouped tools into on-demand tool groups by shared capability and usage, and generate an English name and description for each group.",
					"Requirements:",
					"1. Each tool appears in at most one group; `tools` must use the exact tool names from the input.",
					"2. Do not create unreasonable groups just to cover every tool; put tools that do not fit into `ungrouped`.",
					"3. Avoid single-tool fragment groups and vague, oversized catch-all groups; let the tool semantics decide the number of groups.",
					"4. Use a concise natural English name (2-6 words) and a one-sentence English description for each group.",
					"5. New group names must be unique and must not duplicate these existing groups: " + forbidden.join(separator) + ".",
					"6. Output only one JSON object; no Markdown, explanation, or extra fields.",
					'Format: {"groups":[{"name":"...","description":"...","tools":["exact_name"]}],"ungrouped":["exact_name"]}',
					"Candidate tools:",
					JSON.stringify(list, null, 2),
				].join("\n");
			}
			if (language === "ru") {
				return [
					"Сгруппируйте следующие несгруппированные инструменты в группы инструментов по требованию, объединив их по общей функциональности и сценариям использования, и создайте для каждой группы название и описание на русском языке.",
					"Требования:",
					"1. Каждый инструмент входит не более чем в одну группу; в `tools` должны быть точные имена инструментов из входных данных.",
					"2. Не создавайте необоснованные группы только для того, чтобы охватить все инструменты; инструменты, которые не подходят, поместите в `ungrouped`.",
					"3. Избегайте групп из одного инструмента и расплывчатых слишком больших групп; число групп определяется смыслом инструментов.",
					"4. Название группы — краткое естественное русское название (2-6 слов); описание — одно предложение на русском.",
					"5. Названия новых групп не должны повторяться и не должны совпадать с существующими группами: " + forbidden.join(separator) + ".",
					"6. Выведите только один объект JSON; без Markdown, пояснений и лишних полей.",
					'Формат: {"groups":[{"name":"...","description":"...","tools":["exact_name"]}],"ungrouped":["exact_name"]}',
					"Инструменты-кандидаты:",
					JSON.stringify(list, null, 2),
				].join("\n");
			}
			return [
				"请把以下尚未分组的工具按共同能力和使用场景聚类成多个按需工具组，并为每组生成中文名称和描述。",
				"要求：",
				"1. 每个工具最多出现在一个组；tools 必须使用输入中的精确工具名。",
				"2. 不要为了覆盖全部工具而制造不合理分组；不适合归组的工具放入 ungrouped。",
				"3. 避免只有一个工具的碎片组，也避免含义模糊、规模过大的杂项组；组数由工具语义决定。",
				"4. 每组名称使用简洁自然的中文，建议 2 到 10 个汉字；描述用一句简洁中文概括用途。",
				"5. 新组名称互不重复，且不得与这些现有分组重名：" + forbidden.join(separator) + "。",
				"6. 只输出一个 JSON 对象，不要输出 Markdown、解释或额外字段。",
				'格式：{"groups":[{"name":"...","description":"...","tools":["exact_name"]}],"ungrouped":["exact_name"]}',
				"候选工具：",
				JSON.stringify(list, null, 2),
			].join("\n");
		}

		function defaultGroupSuggestionPrompt(tools, otherGroupNames) {
			const list = (tools || []).map((tool) => ({
				name: String(tool.name || ""),
				description: String(tool.description || "").trim().replace(/\s+/g, " "),
			}));
			const language = promptLanguage();
			const forbidden = (otherGroupNames && otherGroupNames.length > 0)
				? otherGroupNames
				: [language === "zh" ? "（无）" : language === "ru" ? "(нет)" : "(none)"];
			const separator = language === "zh" ? "、" : ", ";
			if (language === "en") {
				return [
					"Generate a name and description for one on-demand tool group from the selected tools below.",
					"Requirements:",
					"1. Use a concise natural English name that summarizes the shared purpose (2-6 words).",
					"2. Use one concise English sentence describing what the group is for; do not list every tool.",
					"3. The name must not duplicate these other groups: " + forbidden.join(separator) + ".",
					'4. Output only one JSON object; no Markdown, explanation, or extra fields. Format: {"name":"...","description":"..."}',
					"Selected tools:",
					JSON.stringify(list, null, 2),
				].join("\n");
			}
			if (language === "ru") {
				return [
					"Создайте название и описание для одной группы инструментов по требованию на основе выбранных ниже инструментов.",
					"Требования:",
					"1. Название — краткое естественное русское название, обобщающее общее назначение (2-6 слов).",
					"2. Описание — одно краткое предложение на русском о том, для чего нужна группа; не перечисляйте все инструменты.",
					"3. Название не должно совпадать с другими группами: " + forbidden.join(separator) + ".",
					'4. Выведите только один объект JSON; без Markdown, пояснений и лишних полей. Формат: {"name":"...","description":"..."}',
					"Выбранные инструменты:",
					JSON.stringify(list, null, 2),
				].join("\n");
			}
			return [
				"请根据以下已选择的工具，为一个按需工具组生成名称和描述。",
				"要求：",
				"1. 名称使用简洁自然的中文，概括共同用途，建议 2 到 10 个汉字。",
				"2. 描述使用一句简洁中文，说明该组适合完成什么任务，不要逐个罗列工具。",
				"3. 名称不得与这些其他分组重名：" + forbidden.join(separator) + "。",
				'4. 只输出一个 JSON 对象，不要输出 Markdown、解释或额外字段。格式：{"name":"...","description":"..."}',
				"已选择工具：",
				JSON.stringify(list, null, 2),
			].join("\n");
		}

		/**
		 * Frame-wide banner for things the person must know and the model cannot fix.
		 *
		 * A registry reload can leave a Session without the preset tools it was
		 * written against. When the Host cannot re-attach it, only a restart helps,
		 * and that is a message for the reader: a transcript reminder only stops the
		 * model from retrying, which is not the same as telling anyone.
		 */
		function ToolManagerNotices() {
			const [notices, setNotices] = react.useState([]);
			const [dismissing, setDismissing] = react.useState(false);

			react.useEffect(() => {
				let live = true;
				const read = () => {
					api("/notices")
						.then((value) => { if (live) setNotices(Array.isArray(value.notices) ? value.notices : []); })
						.catch(() => { /* a banner is not worth an error state */ });
				};
				read();
				// Poll rather than stream: the Host writes a notice only when a
				// registry reload failed to re-attach, which is rare and not urgent.
				const timer = setInterval(read, 15000);
				return () => { live = false; clearInterval(timer); };
			}, []);

			if (notices.length === 0) return null;
			const dismiss = () => {
				setDismissing(true);
				api("/notices", { method: "POST", body: JSON.stringify({ ids: notices.map((item) => item.id) }) })
					.then((value) => setNotices(Array.isArray(value.notices) ? value.notices : []))
					.catch(() => { /* keep the banner rather than hide an unacknowledged notice */ })
					.finally(() => setDismissing(false));
			};

			return h("div", { className: "tm_banner", role: "alert" },
				h("div", { className: "tm_banner_body" },
					notices.map((item) => h("div", { className: "tm_banner_line", key: item.id }, tr(item.messageKey || item.message, item.params))),
				),
				h("button", { className: "tm_btn", onClick: dismiss, disabled: dismissing }, dismissing ? tr("处理中…") : tr("知道了")),
			);
		}

		// These help texts are read as attributes at render time, so they are
		// built inside a function: a module-level constant would freeze the
		// language the page happened to load in.
		function toolCatalogHelpDefault() {
			return [
				tr("关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组默认隐藏、模型要先调用 tool_list 打开所在组才能使用，关闭组整组不声明；组内成员还可以单独禁用。"),
				"",
				tr("tool_list 只在当前 Preset 有有效按需组时才出现（保存后从下一个模型步骤生效），没有有效按需组时模型看不到它；它由插件自动管理，不出现在本页工具目录中，也不能在这里开关或分组。"),
			].join("\n");
		}

		// MCP mode replaces the group opener with tool_find, so the same two
		// paragraphs have to name the other tool. The header keeps one help
		// entry point and picks the wording from the preset loading mode.
		function toolCatalogHelpMcp() {
			return [
				tr("关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组只声明组名与描述、组内工具不单独声明，模型用 tool_find 读取整组用法后可直接按名调用；关闭组整组不声明，组内成员还可以单独禁用。"),
				"",
				tr("tool_find 由插件自动注册，不出现在本页目录中，也不能在这里开关或分组；它只在当前 Preset 有有效按需组时出现。"),
				"",
				tr("注意：部分供应商会限制工具调用名，此时 MCP 按需模式无法正常调用组内工具，请改用「默认」加载模式。"),
			].join("\n");
		}

		function toolCatalogHelp(mcpMode) {
			return mcpMode ? toolCatalogHelpMcp() : toolCatalogHelpDefault();
		}

		// One help entry next to the mode label. Both mode explanations live
		// there instead of on the chips, so the warning below covers the whole
		// choice instead of looking like a property of one hovered button.
		function loadingModeHelp() {
			return [
				tr("默认：组内工具平时不声明；模型用 tool_list({ group }) 打开一组后，这组工具才进入工具表。"),
				"",
				tr("MCP 按需：组内工具始终不进工具表；模型用 tool_find({ group }) 看整组参数，随时能按名字直接调用。"),
				"",
				tr("注意：MCP 按需依赖模型能够直接发出未声明的工具名。部分供应商会限制工具调用名（例如 OpenCode Go），模型只能反复调用 tool_find，无法真正调用组内工具；遇到这种情况请改用「默认」加载模式。"),
			].join("\n");
		}

		// How a completed compaction treats the groups this Session opened. The
		// default is deliberately "keep everything": compaction must not surprise
		// a reader who never configured this, and only the default mode has an
		// open state to begin with.
		function keepAfterCompactionHelp() {
			return [
				tr("默认全部保留：会话压缩不会改变已经打开的按需组。"),
				"",
				tr("填一个数字后，每次会话压缩成功结束（自动压缩或 /compact）时，只保留最近使用的 N 个已打开的按需组，其余重新收起；模型可以再用 tool_list 打开。"),
				"",
				tr("「最近使用」只看上一次压缩之后到这一次压缩之间的区间：组内工具有过成功调用，或组在此期间被打开/重新打开；只是闲置跨过压缩的组会被关闭，若这一区间没有任何组被打开/使用，压缩后可以一个组都不保留。压缩之后才打开的组不受这一次裁剪影响。"),
				"",
				tr("0 表示压缩后全部关闭；留空表示不限制。"),
				"",
				tr("只在「默认」加载模式下生效：MCP 按需模式没有打开状态。随页面「保存」写入。"),
			].join("\n");
		}

		// The generation model is a global choice, not a Preset one: auto-naming
		// and auto-grouping classify tools and print JSON, so a fast model is
		// usually enough even when the conversation runs a slow reasoning one.
		// It is offered inside both dialogs that spend a request — 「自动分组」
		// and the group editor's 「自动生成名称和描述」.
		function generationModelHelp() {
			return [
				tr("「自动分组」和「手动分组」里生成名称、描述时共用的模型，对所有 Preset 生效。"),
				"",
				tr("默认就是 DSH 当前的默认模型及其推理强度；也可以换成任意已注册的 Provider + 模型，并单独选推理强度，「模型默认」表示不额外指定。"),
				"",
				tr("所选模型已不可用（被删除或未配置）时，生成会回退到默认模型并明确提示，不会静默失败。"),
				tr("改动立即写入配置文件，不需要再点「保存」。"),
			].join("\n");
		}

		function ToolManagerSection() {
			const [snapshot, setSnapshot] = react.useState(null);
			const [draft, setDraft] = react.useState(null);
			const [active, setActive] = react.useState("");
			const [busy, setBusy] = react.useState(false);
			const [error, setError] = react.useState("");
			const [message, setMessage] = react.useState("");
			const [query, setQuery] = react.useState("");
			const [filter, setFilter] = react.useState("all");
			const [modal, setModal] = react.useState(null);
			const [autoGrouping, setAutoGrouping] = react.useState(false);
			const [autoGroupError, setAutoGroupError] = react.useState("");
			const [autoPreview, setAutoPreview] = react.useState(null);
			const [copyDialog, setCopyDialog] = react.useState(null);
			const [expanded, setExpanded] = react.useState({});
			const [aiConfirm, setAiConfirm] = react.useState(null);
			const [suggestionTimeoutSeconds, setSuggestionTimeoutSeconds] = react.useState("60");
			const [autoGroupTimeoutSeconds, setAutoGroupTimeoutSeconds] = react.useState("120");
			const [models, setModels] = react.useState(null);
			const [modelsError, setModelsError] = react.useState("");
			const [generationSaveError, setGenerationSaveError] = react.useState("");
			const [aiNotice, setAiNotice] = react.useState("");

			const load = react.useCallback((attempt) => {
				const tries = attempt || 0;
				setBusy(true); setError("");
				return api("/snapshot").then((value) => {
					const next = withGroupKeys(value);
					setSnapshot(value); setDraft(next); setModal(null); setAutoPreview(null); setCopyDialog(null); setAutoGroupError("");
					setActive((current) => current && value.presets.some((p) => p.id === current) ? current : (value.presets[0] && value.presets[0].id) || "");
				}).catch((e) => {
					// The Host swaps the preset registry instance when its node
					// reloads; retrying outlasts that window instead of leaving
					// the page on an error the user cannot act on.
					if (e && e.status === 503 && tries < 6) {
						setTimeout(() => { load(tries + 1); }, 500);
						return;
					}
					setError(String(e.message || e));
				}).finally(() => setBusy(false));
			}, []);
			react.useEffect(() => { load(); }, [load]);
			// The picker is the only consumer of the model catalog, so a failure
			// here leaves "跟随默认模型" usable instead of blocking the whole page.
			react.useEffect(() => {
				let live = true;
				api("/models")
					.then((value) => { if (live) { setModels(value); setModelsError(""); } })
					.catch((e) => { if (live) setModelsError(String(e.message || e)); });
				return () => { live = false; };
			}, []);
			const dirty = !!(snapshot && draft && settingsSignature(snapshot) !== settingsSignature(draft));
			react.useEffect(() => {
				if (!dirty) return undefined;
				function onBeforeUnload(event) {
					event.preventDefault();
					event.returnValue = "";
				}
				window.addEventListener("beforeunload", onBeforeUnload);
				return () => window.removeEventListener("beforeunload", onBeforeUnload);
			}, [dirty]);
			react.useEffect(() => {
				if (!modal && !aiConfirm && !autoPreview && !copyDialog) return undefined;
				function onKeyDown(event) {
					if (event.key === "Escape") {
						if (aiConfirm) setAiConfirm(null);
						else if (autoPreview) setAutoPreview(null);
						else if (copyDialog) setCopyDialog(null);
						else if (modal) setModal(null);
					}
				}
				window.addEventListener("keydown", onKeyDown);
				return () => window.removeEventListener("keydown", onKeyDown);
			}, [modal, aiConfirm, autoPreview, copyDialog]);

			if (!draft) return h("div", { className: "tm_root" }, error ? h("div", { className: "tm_error" }, error) : h("div", { className: "tm_muted" }, tr("正在读取工具目录…")));
			const preset = draft.presets.find((item) => item.id === active) || draft.presets[0];
			if (!preset) return h("div", { className: "tm_notice" }, tr("没有可用的 Agent Preset。"));

			function mutatePreset(mutator) {
				setDraft((current) => {
					const next = clone(current);
					const target = next.presets.find((item) => item.id === preset.id);
					mutator(target, next);
					return next;
				});
				setMessage("");
			}

			function toggleTool(name) {
				mutatePreset((target) => {
					const disabled = new Set(target.policy.disabled || []);
					if (disabled.has(name)) disabled.delete(name); else disabled.add(name);
					target.policy.disabled = [...disabled];
				});
			}

			function setMode(mode) {
				mutatePreset((target) => {
					if (mode === "mcp") {
						target.policy.mode = "mcp";
					} else {
						delete target.policy.mode;
					}
				});
			}

			/**
			 * Set how many opened groups survive a completed compaction.
			 *
			 * A controlled text input rather than `type=number`: the latter
			 * reports an empty value for half-typed text ("1e"), which would
			 * silently clear the setting while the reader is still typing. Only
			 * digits are accepted, and an empty field means the unlimited
			 * default.
			 */
			function setCompactionKeep(value) {
				const text = String(value || "").trim();
				if (text === "") {
					mutatePreset((target) => {
						delete target.policy.keepAfterCompaction;
					});
					return;
				}
				if (!/^\d+$/.test(text)) return;
				const count = Number(text);
				if (!Number.isSafeInteger(count) || count > 999) return;
				mutatePreset((target) => {
					target.policy.keepAfterCompaction = count;
				});
			}

			/**
			 * Choose the shared generation model, or `null` to let the plugin pick.
			 *
			 * The choice is persisted right away — this setting belongs to no
			 * Preset, so waiting for 「保存」 would only ask the reader to save a page
			 * they did not change. The draft still moves first, so the picker and the
			 * next request see the choice even while the write is in flight.
			 */
			function setGenerationChoice(choice) {
				setDraft((current) => {
					if (!current) return current;
					const next = clone(current);
					if (choice) next.generation = { ...choice };
					else delete next.generation;
					return next;
				});
				setMessage("");
				setAiNotice("");
				persistGeneration(choice);
			}

			/**
			 * Write the generation model to the config file.
			 *
			 * It goes through its own route instead of the page save so it needs no
			 * page revision: the Preset policies a page may be drafting are untouched,
			 * and the store serializes this write with the next 「保存」.
			 */
			function persistGeneration(choice) {
				setGenerationSaveError("");
				api("/generation", {
					method: "POST",
					body: JSON.stringify({ generation: generationPayload({ generation: choice }) }),
				}).then((result) => {
					if (!result) return;
					// The Host answered with the revision it ended up at. Adopt it so the
					// next 「保存」 sends a revision the store still accepts; take the
					// larger one when two writes of ours raced.
					setSnapshot((current) => {
						if (!current) return current;
						const next = { ...current, revision: Math.max(current.revision || 0, result.revision || 0) };
						if (result.generation) next.generation = { ...result.generation };
						else delete next.generation;
						return next;
					});
					setGenerationSaveError("");
				}).catch((error) => {
					setGenerationSaveError(String(error.message || error));
				});
			}

			/**
			 * Pick a model for both generation tasks.
			 *
			 * The chosen level travels with the switch whenever the new model can
			 * express it, because it describes how hard the classification should
			 * think, not which route runs it. Choosing the deployment default route
			 * stores no route at all: that keeps the plugin on whatever the default
			 * model becomes. Any other route is persisted.
			 */
			function chooseGenerationModel(value) {
				const picked = parseGenerationModelValue(value);
				if (!picked) return;
				const entry = findModelEntry(models, picked);
				const targetEfforts = entry && entry.reasoning ? entry.reasoning.efforts || [] : [];
				const keep = carryReasoningEffort(
					generationEffortValue,
					generationEntry && generationEntry.reasoning ? generationEntry.reasoning.efforts || [] : [],
					targetEfforts,
					entry && entry.reasoning ? entry.reasoning.defaultEffort : undefined,
				);
				setGenerationChoice(isDefaultSelection(picked, defaultSelection)
					? (keep ? { reasoningEffort: keep } : null)
					: { provider: picked.provider, model: picked.model, ...(keep ? { reasoningEffort: keep } : {}) });
			}

			/**
			 * Pick the reasoning level of whichever model the picker currently shows.
			 *
			 * The level is stored even while the model stays the default one, so the
			 * picker never has to be locked just because the route was not pinned.
			 * "默认" stores nothing, which keeps following whatever level the model
			 * or the deployment default already uses.
			 */
			function chooseGenerationEffort(reasoningEffort) {
				if (!generationModel) return;
				if (!isDefaultSelection(generationModel, defaultSelection)) {
					setGenerationChoice({
						provider: generationModel.provider,
						model: generationModel.model,
						...(reasoningEffort ? { reasoningEffort } : {}),
					});
					return;
				}
				setGenerationChoice(reasoningEffort ? { reasoningEffort } : null);
			}

			function openCreate() {
				setModal({
					mode: "create",
					key: newKey(),
					name: nextGroupName(preset.policy.groups),
					description: "",
					patterns: [],
					loading: "ondemand",
					disabled: [],
					query: "",
					generating: false,
					generateError: "",
				});
			}

			function resetPresetConfig() {
				if (!hasPresetConfig) return;
				if (!window.confirm(tr("确定重置当前 Preset 的配置吗？这会清空它的全部组和已关闭工具，加载模式与「压缩后保留」保持不变；只修改页面草稿，保存后生效。"))) return;
				mutatePreset((target) => {
					target.policy = resetPresetPolicy(target.policy);
				});
				setQuery("");
				setFilter("all");
				setExpanded({});
				setMessage(tr("已重置当前 Preset 的配置（草稿）；点击保存后生效。"));
			}

			function openCopyDialog() {
				if (!hasPresetConfig || copyTargetCount === 0) return;
				setCopyDialog({ sourceId: preset.id, selected: [] });
			}

			function toggleCopyTarget(id) {
				setCopyDialog((current) => {
					if (!current) return current;
					const selected = new Set(current.selected || []);
					if (selected.has(id)) selected.delete(id); else selected.add(id);
					return { ...current, selected: [...selected] };
				});
			}

			function selectAllCopyTargets(ids) {
				setCopyDialog((current) => current ? { ...current, selected: [...ids] } : current);
			}

			function clearCopyTargets() {
				setCopyDialog((current) => current ? { ...current, selected: [] } : current);
			}

			function confirmCopy() {
				if (!copyDialog) return;
				const source = draft.presets.find((item) => item.id === copyDialog.sourceId);
				if (!source) { setCopyDialog(null); return; }
				const selected = new Set(copyDialog.selected || []);
				const plans = [];
				for (const target of draft.presets) {
					if (target.id === source.id || !selected.has(target.id) || target.broken) continue;
					const copied = copyPresetPolicy(source, target);
					const before = JSON.stringify(policyPayload(target.policy));
					const after = JSON.stringify(policyPayload(copied));
					plans.push({ targetId: target.id, label: target.name || target.id, copied, changed: before !== after });
				}
				if (!plans.length) { setCopyDialog(null); return; }
				setDraft((current) => {
					const next = clone(current);
					for (const plan of plans) {
						const target = next.presets.find((item) => item.id === plan.targetId);
						if (!target) continue;
						target.policy = copiedDraftPolicy(plan.copied);
					}
					return next;
				});
				const changed = plans.filter((plan) => plan.changed);
				const unchanged = plans.length - changed.length;
				const skipped = plans.flatMap((plan) => plan.copied.skippedGroups.map((name) => plan.label + "：" + name));
				const parts = [];
				if (changed.length) {
					parts.push(tr("已将「{source}」的配置复制到 {targets}（草稿），请检查后保存。", {
						source: source.name || source.id,
						targets: changed.map((plan) => tr("「{name}」", { name: plan.label })).join(tr("、")),
					}));
				} else {
					parts.push(tr("所选 Preset 的配置已与当前 Preset 一致，没有产生修改。"));
				}
				if (unchanged) parts.push(tr("{count} 个 Preset 无变化。", { count: unchanged }));
				if (skipped.length) {
					parts.push(tr("跳过 {count} 个无可用工具的分组：{groups}", {
						count: skipped.length,
						groups: skipped.join(tr("；")),
					}));
				}
				setMessage(parts.join(" "));
				setCopyDialog(null);
			}

			function openEdit(group) {
				const members = matchingTools(preset.tools, group.patterns || []).map((tool) => tool.name);
				setModal({
					mode: "edit",
					key: group._key,
					name: group.name || "",
					description: group.description || "",
					patterns: members,
					loading: groupLoading(group),
					disabled: [...groupDisabled(group)],
					query: "",
					generating: false,
					generateError: "",
				});
			}

			function setGroupLoading(key, value) {
				mutatePreset((target) => {
					const group = (target.policy.groups || []).find((item) => item._key === key);
					if (!group) return;
					if (value === "always" || value === "off") group.loading = value;
					else delete group.loading;
				});
			}

			function setGroupMemberDisabled(key, toolName, disabled) {
				mutatePreset((target) => {
					const group = (target.policy.groups || []).find((item) => item._key === key);
					if (!group) return;
					const next = new Set(group.disabled || []);
					if (disabled) next.add(toolName);
					else next.delete(toolName);
					if (next.size === 0) delete group.disabled;
					else group.disabled = [...next];
				});
			}

			function deleteGroup(key) {
				mutatePreset((target) => {
					target.policy.groups = (target.policy.groups || []).filter((group) => group._key !== key);
				});
				setExpanded((current) => { const next = { ...current }; delete next[key]; return next; });
				setModal((current) => current && current.key === key ? null : current);
			}

			function patchModal(patch) {
				setModal((current) => current ? { ...current, ...patch } : current);
			}

			function toggleModalDisabled(toolName) {
				setModal((current) => {
					if (!current) return current;
					const next = new Set(current.disabled || []);
					if (next.has(toolName)) next.delete(toolName);
					else next.add(toolName);
					return { ...current, disabled: [...next], generateError: "" };
				});
			}

			function patchAiConfirm(patch) {
				setAiConfirm((current) => current ? { ...current, ...patch } : current);
			}

			function generateGroupDetails() {
				if (!modal || modal.generating || !(modal.patterns || []).length) return;
				const key = modal.key;
				const otherGroupNames = (preset.policy.groups || [])
					.filter((group) => group._key !== key)
					.map((group) => group.name)
					.filter(Boolean);
				const eligible = new Set(eligibleGroupTools(preset, key).map((tool) => tool.name));
				const selectedTools = matchingTools(preset.tools, modal.patterns || [])
					.filter((tool) => eligible.has(tool.name));
				const toolNames = selectedTools.map((tool) => tool.name);
				if (!toolNames.length) {
					patchModal({ generateError: tr("所选模式当前没有匹配到工具，请重新勾选。") });
					return;
				}
				const initialPrompt = defaultGroupSuggestionPrompt(selectedTools, otherGroupNames);
				setAiConfirm({
					kind: "suggest",
					title: tr("确认自动生成名称和描述"),
					timeoutSeconds: suggestionTimeoutSeconds,
					prompt: initialPrompt,
					promptCustom: false,
					showPrompt: false,
					error: "",
					run: (timeoutMs, _tools, prompt) => {
						setSuggestionTimeoutSeconds(String(timeoutMs / 1000));
						setAiNotice("");
						patchModal({ generating: true, generateError: "", generateNotice: "" });
						api("/suggest-group", {
							method: "POST",
							body: JSON.stringify({ presetId: preset.id, toolNames, otherGroupNames, timeoutMs, prompt, generation: generationPayload(draft) }),
						}).then((suggestion) => {
							const notice = suggestion.modelNotice ? String(suggestion.modelNotice) : "";
							if (notice) setAiNotice(notice);
							setModal((current) => current && current.key === key
								? { ...current, name: suggestion.name || current.name, description: suggestion.description || current.description, generating: false, generateError: "", generateNotice: notice }
								: current);
						}).catch((e) => {
							setModal((current) => current && current.key === key
								? { ...current, generating: false, generateError: String(e.message || e) }
								: current);
						});
					},
				});
			}

			function confirmModal() {
				if (!modal) return;
				const name = String(modal.name || "").trim().replace(/\s+/g, " ");
				const description = String(modal.description || "").trim();
				const eligible = new Set(eligibleGroupTools(preset, modal.key).map((tool) => tool.name));
				const patterns = [...new Set(modal.patterns || [])].filter((toolName) => eligible.has(toolName));
				const selected = new Set(patterns);
				const groupDisabled = [...new Set(modal.disabled || [])].filter((toolName) => selected.has(toolName));
				const loading = modal.loading === "always" || modal.loading === "off" ? modal.loading : undefined;
				if (!name || patterns.length === 0) return;
				if (patterns.every((toolName) => groupDisabled.includes(toolName))) return;
				const created = modal.mode === "create";
				const key = modal.key;
				mutatePreset((target) => {
					if (!Array.isArray(target.policy.groups)) target.policy.groups = [];
					const clash = target.policy.groups.some((item) => item._key !== key && String(item.name || "").toLowerCase() === name.toLowerCase());
					if (clash) return;
					if (created) {
						target.policy.groups.push({
							_key: key,
							name,
							description,
							patterns,
							...(loading === undefined ? {} : { loading }),
							...(groupDisabled.length === 0 ? {} : { disabled: groupDisabled }),
						});
						return;
					}
					const group = target.policy.groups.find((item) => item._key === key);
					if (!group) return;
					group.name = name;
					group.description = description;
					group.patterns = patterns;
					if (loading === undefined) delete group.loading;
					else group.loading = loading;
					if (groupDisabled.length === 0) delete group.disabled;
					else group.disabled = groupDisabled;
				});
				setModal(null);
				if (created) setExpanded((current) => ({ ...current, [key]: true }));
			}

			function autoGroupSignature(toolNames, otherGroupNames = []) {
				return preset.id + "\n" + [...toolNames].sort().join("\n") + "\n---\n" + [...otherGroupNames].sort().join("\n");
			}

			function startAutoGroup() {
				if (autoGrouping) return;
				const disabledNames = new Set(preset.policy.disabled || []);
				const alreadyGrouped = groupedNames(preset);
				const candidates = (preset.tools || []).filter((tool) => !disabledNames.has(tool.name) && !alreadyGrouped.has(tool.name));
				if (!candidates.length) {
					setAutoGroupError(tr("当前没有未分组且未关闭的工具。"));
					return;
				}
				const allCandidateNames = candidates.map((tool) => tool.name);
				const otherGroupNames = (preset.policy.groups || []).map((group) => group.name).filter(Boolean);
				const initialPrompt = defaultAutoGroupPrompt(candidates, otherGroupNames);
				setAiConfirm({
					kind: "auto-group",
					title: tr("确认自动分组"),
					timeoutSeconds: autoGroupTimeoutSeconds,
					query: "",
					selected: allCandidateNames,
					prompt: initialPrompt,
					promptCustom: false,
					showPrompt: false,
					error: "",
					run: (timeoutMs, selectedToolNames, prompt) => {
						setAutoGroupTimeoutSeconds(String(timeoutMs / 1000));
						setAutoGrouping(true); setAutoGroupError(""); setAutoPreview(null); setAiNotice("");
						const signature = autoGroupSignature(selectedToolNames, otherGroupNames);
						api("/auto-group", {
							method: "POST",
							body: JSON.stringify({ presetId: preset.id, toolNames: selectedToolNames, otherGroupNames, timeoutMs, prompt, generation: generationPayload(draft) }),
						}).then((result) => {
							const notice = result.modelNotice ? String(result.modelNotice) : "";
							if (notice) setAiNotice(notice);
							setAutoPreview({ presetId: preset.id, signature, selectedTools: selectedToolNames, groups: result.groups || [], ungrouped: result.ungrouped || [], notice });
						}).catch((e) => setAutoGroupError(String(e.message || e))).finally(() => setAutoGrouping(false));
					},
				});
			}

			function confirmAiRequest() {
				if (!aiConfirm) return;
				const seconds = Number(aiConfirm.timeoutSeconds);
				if (!Number.isInteger(seconds) || seconds < 5 || seconds > 600) {
					patchAiConfirm({ error: tr("超时时间必须是 5 到 600 之间的整数秒。") });
					return;
				}
				const selected = aiConfirm.selected || [];
				let prompt = String(aiConfirm.prompt || "").trim();
				if (!prompt) {
					patchAiConfirm({ error: tr("提示词不能为空，请输入有效提示词或点击重置为默认。") });
					return;
				}
				if (aiConfirm.kind === "auto-group" && selected.length === 0) {
					patchAiConfirm({ error: tr("请至少勾选一个工具进行分组。") });
					return;
				}
				const run = aiConfirm.run;
				setAiConfirm(null);
				run(seconds * 1000, selected, prompt);
			}

			function applyAutoGroups() {
				if (!autoPreview || autoPreview.presetId !== preset.id) return;
				const disabledNames = new Set(preset.policy.disabled || []);
				const alreadyGrouped = groupedNames(preset);
				const allPresetToolNames = new Set((preset.tools || []).map((tool) => tool.name));
				const targetTools = autoPreview.selectedTools || (preset.tools || []).filter((tool) => !disabledNames.has(tool.name) && !alreadyGrouped.has(tool.name)).map((tool) => tool.name);
				const validSelected = targetTools.filter((name) => allPresetToolNames.has(name) && !disabledNames.has(name) && !alreadyGrouped.has(name));
				const currentOtherGroupNames = (preset.policy.groups || []).map((group) => group.name).filter(Boolean);
				if (autoPreview.signature !== autoGroupSignature(validSelected, currentOtherGroupNames)) {
					setAutoPreview(null);
					setAutoGroupError(tr("所选工具或分组草稿已经变化，请重新自动分组。"));
					return;
				}
				const addedKeys = [];
				mutatePreset((target) => {
					if (!Array.isArray(target.policy.groups)) target.policy.groups = [];
					for (const group of autoPreview.groups) {
						const key = newKey();
						addedKeys.push(key);
						target.policy.groups.push({ _key: key, name: group.name, description: group.description, patterns: [...group.tools] });
					}
				});
				setExpanded((current) => {
					const next = { ...current };
					for (const key of addedKeys) next[key] = true;
					return next;
				});
				setAutoPreview(null); setAutoGroupError("");
				setMessage(tr("自动分组已加入草稿；检查后请点击保存。"));
			}

			function reload() {
				if (dirty && !window.confirm(tr("当前有未保存的修改，刷新会丢弃这些修改。确定继续吗？"))) return;
				load();
			}

			function save() {
				for (const item of draft.presets || []) {
					if (item.broken) continue;
					// MCP mode keeps groups for tool_find; stale default/ondemand
					// groups should not block saving, but explicit always/off groups
					// still carry loading semantics and must be valid.
					let checkItem = item;
					if (item.policy.mode === "mcp") {
						const groups = (item.policy.groups || []).filter((group) => group.loading === "always" || group.loading === "off");
						if (groups.length === 0) continue;
						checkItem = { ...item, policy: { ...item.policy, groups } };
					}
					const issues = groupDraftIssues(checkItem);
					if (issues.disabledMembers.length) {
						const issue = issues.disabledMembers[0];
						setError(tr("Preset “{preset}”中的已关闭工具“{tool}”落在分组“{group}”的匹配范围内。Preset 级已关闭工具不能与分组重叠，请从分组移除该工具或取消它的关闭状态。", {
							preset: item.id, tool: issue.tool, group: issue.group,
						}));
						setMessage("");
						return;
					}
					if (issues.duplicates.length) {
						const issue = issues.duplicates[0];
						setError(tr("Preset “{preset}”中的工具“{tool}”重复属于分组：{groups}。每个工具只能属于一个分组。", {
							preset: item.id, tool: issue[0], groups: issue[1].join(tr("、")),
						}));
						setMessage("");
						return;
					}
					if (issues.empty.length) {
						setError(tr("Preset “{preset}”中的分组“{group}”没有可用工具。请为它选择至少一个工具，或删除该分组后再保存。", {
							preset: item.id, group: issues.empty[0],
						}));
						setMessage("");
						return;
					}
				}
				const settings = settingsPayload(draft);
				setBusy(true); setError(""); setMessage("");
				api("/save", { method: "POST", body: JSON.stringify({ expectedRevision: snapshot.revision, settings }) })
					.then((value) => {
						const next = withGroupKeys(value);
						setSnapshot(value); setDraft(next); setModal(null); setCopyDialog(null); setAiNotice("");
						setMessage(tr("已保存；运行中 Agent 将从下一个模型步骤应用新策略。"));
					})
					.catch((e) => setError(String(e.message || e)))
					.finally(() => setBusy(false));
			}

			const disabled = new Set(preset.policy.disabled || []);
			const grouped = groupedNames(preset);
			const mcpMode = preset.policy.mode === "mcp";
			const generationChoice = draft.generation || null;
			const defaultSelection = draft.defaultSelection || null;
			// What the next request will actually run: a pinned model, else the
			// deployment default one. The picker always shows a concrete model, so
			// there is no "follow the default" row to read.
			const generationModel = effectiveGenerationModel(generationChoice, defaultSelection);
			const generationEntry = findModelEntry(models, generationModel);
			// A provider whose own catalog failed tells us nothing about its models,
			// so only a readable catalog that simply lacks the model is proof.
			const generationCatalogFailed = !!(models && generationModel
				&& (models.failures || []).some((item) => item.id === generationModel.provider));
			const generationUnavailable = !!(generationModel && models && !generationEntry && !generationCatalogFailed);
			const generationEfforts = generationEntry && generationEntry.reasoning
				? generationEntry.reasoning.efforts || []
				: [];
			// The dropdown shows the level in effect, so "默认" is only shown while no
			// level is in effect at all. Following the deployment default model means
			// running ITS level, so the select reads Max there rather than "默认".
			const generationEffortValue = generationModel && generationModel.reasoningEffort
				? generationModel.reasoningEffort
				: "";
			const generationLabel = generationTargetLabel(generationChoice, defaultSelection, models);
			const saveBlocked = saveBlockReason({ busy, autoGrouping, writable: draft.writable, dirty });
			const errorPreset = errorPresetId(error, (draft.presets || []).map((item) => item.id));
			const autoGroupCandidates = (preset.tools || []).filter((tool) => !disabled.has(tool.name) && !grouped.has(tool.name));
			const stats = catalogStats(preset);
			const tokenStats = presetTokenStats(preset);
			const onDemandCatalogTokens = Math.max(0, tokenStats.onDemandTokens - tokenStats.onDemandSavings);
			const isPtc = preset.transport === "ptc";
			const unitNote = isPtc ? tr("PTC SDK 文本 ÷4") : tr("工具 JSON ÷4");
			const constantTokens = typeof preset.constantTokens === "number" && Number.isFinite(preset.constantTokens) ? preset.constantTokens : 0;
			const groupTokens = groupTokenEstimates(preset);
			const presetPolicy = preset.policy || { disabled: [], groups: [] };
			const hasPresetConfig = !preset.broken
				&& ((presetPolicy.groups || []).length > 0 || (presetPolicy.disabled || []).length > 0);
			const copyTargetCount = draft.presets.filter((item) => item.id !== preset.id && !item.broken).length;
			const needle = query.trim().toLowerCase();
			const groups = preset.policy.groups || [];
			const visibleGroups = groups.filter((group) => {
				const title = String(group.name || "").toLowerCase();
				const description = String(group.description || "").toLowerCase();
				const members = matchingTools(preset.tools, group.patterns);
				const loading = groupLoading(group);
				if (filter === "cold" && loading !== "ondemand") return false;
				if (filter === "live" && loading !== "always") return false;
				if (filter === "disabled" && loading !== "off") return false;
				if (!needle) return true;
				return title.includes(needle) || description.includes(needle) || members.some((tool) => matchesQuery(tool, needle));
			});
			const showGroups = filter === "all" || filter === "cold" || filter === "live" || filter === "disabled";
			const visibleTools = (preset.tools || []).filter((tool) => {
				if (!matchesQuery(tool, needle)) return false;
				if (filter === "cold") return false;
				if (filter === "disabled") {
					const owner = groupOfTool(preset, tool.name);
					// A closed group is already represented by its group card and
					// its “已关闭 N 个工具” summary; don't repeat every member here.
					if (owner && groupLoading(owner) === "off") return false;
					return toolDisabled(preset, tool.name);
				}
				if (filter === "live") return !toolDisabled(preset, tool.name) && !grouped.has(tool.name) && tool.pluginOnDemand !== true;
				if (filter === "plugin") return tool.pluginOnDemand === true && !toolDisabled(preset, tool.name) && !grouped.has(tool.name);
				return !grouped.has(tool.name);
			});
			const orphans = (preset.policy.disabled || []).filter((name) => !(preset.tools || []).some((tool) => tool.name === name));
			const modalNeedle = String(modal && modal.query || "").trim().toLowerCase();
			const modalSelected = new Set(modal ? modal.patterns || [] : []);
			const modalGroupDisabled = new Set(modal ? modal.disabled || [] : []);
			const modalLoading = modal && (modal.loading === "always" || modal.loading === "off") ? modal.loading : "ondemand";
			const modalHint = modalLoading === "always"
				? tr("勾选要常驻的工具；取消勾选或点「禁用」都不会向模型声明。")
				: modalLoading === "off"
					? tr("整组关闭时不声明；切回「常驻 / 按需」后按这里的勾选恢复。")
					: tr("筛选后勾选要收进该组的工具。确定后会显示在按需里。");
			const modalEligibleTools = modal ? eligibleGroupTools(preset, modal.key) : [];
			const modalEligibleNames = new Set(modalEligibleTools.map((tool) => tool.name));
			const pickerTools = modal ? (preset.tools || []).filter((tool) =>
				(modalEligibleNames.has(tool.name) || modalSelected.has(tool.name)) && matchesQuery(tool, modalNeedle)) : [];
			const visibleSelected = pickerTools.filter((tool) => modalSelected.has(tool.name)).map((tool) => tool.name);
			const modalMatchedTools = modal ? matchingTools(preset.tools, modal.patterns || []).filter((tool) => modalEligibleNames.has(tool.name)) : [];
			const modalEnabledCount = modalMatchedTools.filter((tool) => (
				!disabled.has(tool.name) && !modalGroupDisabled.has(tool.name)
			)).length;
			const modalInvalidSelected = modal ? [...modalSelected].filter((name) => !modalEligibleNames.has(name)) : [];
			const canConfirm = !!(modal && String(modal.name || "").trim() && modalEnabledCount > 0 && modalInvalidSelected.length === 0);
			const listedGroups = showGroups ? visibleGroups : [];
			const aiIsAutoGroup = !!(aiConfirm && aiConfirm.kind === "auto-group");
			const aiNeedle = String(aiConfirm && aiConfirm.query || "").trim().toLowerCase();
			const aiCandidates = (preset.tools || []).filter((tool) => !disabled.has(tool.name) && !grouped.has(tool.name));
			const aiVisibleCandidates = aiIsAutoGroup ? aiCandidates.filter((tool) => matchesQuery(tool, aiNeedle)) : [];
			const aiSelected = new Set(aiConfirm && aiConfirm.selected ? aiConfirm.selected : []);
			const aiVisibleSelected = aiVisibleCandidates.filter((tool) => aiSelected.has(tool.name)).map((tool) => tool.name);
			const aiPromptTrimmed = String(aiConfirm && aiConfirm.prompt || "").trim();
			const aiCanConfirm = aiPromptTrimmed.length > 0 && (!aiIsAutoGroup || aiSelected.size > 0);
			const copySource = copyDialog ? draft.presets.find((item) => item.id === copyDialog.sourceId) : null;
			const copyPreviewRows = copySource
				? draft.presets
					.filter((item) => item.id !== copySource.id)
					.map((target) => ({ target, preview: copyPresetPolicy(copySource, target) }))
				: [];
			const copySelectableIds = copyPreviewRows.filter((row) => !row.target.broken).map((row) => row.target.id);
			const copySelected = new Set(copyDialog ? copyDialog.selected || [] : []);
			const copySelectedCount = copySelectableIds.filter((id) => copySelected.has(id)).length;

			function updateAutoGroupSelection(nextSelectedNames) {
				const nextSelected = [...new Set(nextSelectedNames)];
				const patch = { selected: nextSelected, error: "" };
				if (aiConfirm && !aiConfirm.promptCustom) {
					const nextSelectedSet = new Set(nextSelected);
					const nextTools = (preset.tools || []).filter((t) => nextSelectedSet.has(t.name));
					const otherGroupNames = (preset.policy.groups || []).map((g) => g.name).filter(Boolean);
					patch.prompt = defaultAutoGroupPrompt(nextTools, otherGroupNames);
				}
				patchAiConfirm(patch);
			}

			function groupModeOptions() {
				return [
					h("option", { value: "always", style: { color: "#22c55e" } }, tr("常驻")),
					h("option", { value: "ondemand", style: { color: "#818cf8" } }, tr("按需")),
					h("option", { value: "off", style: { color: "#f87171" } }, tr("关闭")),
				];
			}

			function renderGroup(group) {
				const key = group._key;
				const open = !!expanded[key];
				const members = matchingTools(preset.tools, group.patterns);
				const estimate = groupTokens.get(key) || null;
				const title = (group.name || "").trim() || tr("未命名分组");
				const loading = groupLoading(group);
				const groupDisabledSet = new Set(groupDisabled(group));
				const memberStatus = (tool) => {
					if (disabled.has(tool.name) || loading === "off" || groupDisabledSet.has(tool.name)) return { label: tr("关闭"), className: "off" };
					return loading === "always" ? { label: tr("常驻"), className: "live" } : { label: tr("按需"), className: "cold" };
				};
				return h("div", { className: "tm_group", key: key },
					h("div", { className: "tm_group_bar" },
						h("button", { className: "tm_chevron", title: open ? tr("收起") : tr("展开"), onClick: () => setExpanded((current) => ({ ...current, [key]: !current[key] })) }, open ? "▾" : "▸"),
						h("button", { className: "tm_group_main", onClick: () => setExpanded((current) => ({ ...current, [key]: !current[key] })) },
							h("div", { className: "tm_group_title" }, title),
							h("div", { className: "tm_group_sub" }, group.description || tr("没有描述")),
						),
						h("select", {
							className: "tm_group_mode " + loading,
							value: loading,
							title: preset.policy.mode === "mcp"
								? tr("常驻＝直接声明；按需＝tool_find 读取后按名调用；关闭＝整组不声明")
								: tr("常驻＝直接声明；按需＝tool_list 打开后使用；关闭＝整组不声明"),
							onChange: (event) => setGroupLoading(key, event.target.value),
						}, groupModeOptions()),
						loading === "off"
							? h("span", { className: "tm_muted" }, tr("已关闭 {count} 个工具", { count: members.length }))
							: estimate && estimate.schema > 0
								? tokenBadge(estimate.net, loading === "always"
									? tr("估算（{unit}）：组内工具常驻 {tokens} tok/轮", { unit: unitNote, tokens: formatTokenAmount(estimate.schema) })
									: tr("估算（{unit}）：组内工具 {schema} tok · 关闭时目录行 {catalog} tok · 收起净省 {net} tok/轮", {
										unit: unitNote,
										schema: formatTokenAmount(estimate.schema),
										catalog: formatTokenAmount(estimate.catalog),
										net: formatTokenAmount(estimate.net),
									}))
								: null,
						loading === "off" ? null : h("span", { className: "tm_group_count" }, tr("{count} 个工具", { count: members.length })),
						h("button", { className: "tm_btn", onClick: () => openEdit(group) }, tr("编辑")),
						h("button", { className: "tm_btn", onClick: () => deleteGroup(key) }, tr("删除")),
					),
					open ? h("div", { className: "tm_group_body" }, members.length
						? members.map((tool) => {
							const tokens = toolTokens(tool);
							const status = memberStatus(tool);
							const memberTag = loading === "off" ? "div" : "label";
							return h(memberTag, { className: "tm_member", key: tool.name },
								loading === "off" ? null : h("input", {
									type: "checkbox",
									checked: !groupDisabledSet.has(tool.name) && !disabled.has(tool.name),
									disabled: disabled.has(tool.name),
									title: disabled.has(tool.name) ? tr("该工具由 Preset 级设置关闭") : tr("取消勾选＝在本组内禁用此工具"),
									onChange: (event) => setGroupMemberDisabled(key, tool.name, !event.target.checked),
								}),
								h("span", null,
									h("div", { className: "tm_tool_name" }, tool.name, h("span", { className: "tm_badge " + status.className }, status.label), tokenBadge(tokens, tr("估算（{unit}）：{tokens} tok/轮", { unit: unitNote, tokens: formatTokenAmount(tokens) }))),
									h("div", { className: "tm_tool_desc", title: tool.description }, tool.description),
								),
							);
						})
						: h("div", { className: "tm_error" }, tr("无效空组：请编辑并选择至少一个可用工具，或删除该组。")),
					) : null,
				);
			}

			function renderTool(tool) {
				const owner = groupOfTool(preset, tool.name);
				const enabled = !toolDisabled(preset, tool.name);
				const tokens = toolTokens(tool);
				const groupName = owner ? (String(owner.name || "").trim() || tr("未命名分组")) : "";
				const ownerLoading = owner ? groupLoading(owner) : "ondemand";
				return h("label", { className: "tm_tool", key: tool.name },
					h("input", {
						type: "checkbox",
						checked: enabled,
						disabled: !!owner,
						title: owner ? tr("该工具由分组「{group}」控制，请在分组中调整", { group: groupName }) : undefined,
						onChange: () => { if (!owner) toggleTool(tool.name); },
					}),
					h("span", null,
						h("div", { className: "tm_tool_name" }, tool.name,
							!enabled ? h("span", { className: "tm_badge off" }, tr("关闭")) : tool.pluginOnDemand === true ? h("span", { className: "tm_badge cold", title: tr("由插件按需加入：不在常驻工具表里，只在插件需要时出现") }, tr("插件按需")) : h("span", { className: "tm_badge live" }, tr("常驻")),
							owner && filter === "disabled"
								? h("span", null,
									h("span", { className: "tm_group_ref" }, tr("所属组：")),
									h("span", { className: "tm_badge " + (ownerLoading === "always" ? "live" : "cold") }, ownerLoading === "always" ? tr("常驻") : tr("按需")),
									h("span", { className: "tm_group_name" }, groupName),
								)
								: null,
						),
						h("div", { className: "tm_tool_desc", title: tool.description }, tool.description),
					),
					tokenBadge(tokens, enabled
						? tr("估算（{unit}）：单工具常驻 {tokens} tok/轮", { unit: unitNote, tokens: formatTokenAmount(tokens) })
						: tr("估算（{unit}）：已关闭，开启后常驻 {tokens} tok/轮", { unit: unitNote, tokens: formatTokenAmount(tokens) })),
				);
			}

			/**
			 * The confirm text, derived at render time so it follows the picker.
			 *
			 * It used to be frozen when the dialog opened, which made the headline
			 * lie as soon as the model was changed in the dialog it describes.
			 */
			function aiConfirmMessage() {
				if (!aiConfirm) return "";
				return aiConfirm.kind === "auto-group"
					? tr("筛选并勾选需要分组的工具，发送给 {model} 进行聚类。", { model: generationLabel })
					: tr("将所选工具的名称和描述发送给 {model}，并产生一次模型请求。", { model: generationLabel });
			}

			/**
			 * The shared generation model control, rendered inside a dialog.
			 *
			 * It belongs to whichever dialog is about to spend a model request —
			 * 「自动分组」 and 「手动分组」 — so the reader can shrink the model right
			 * where the cost is about to happen. Both dialogs edit one value. The
			 * model and its reasoning effort share one line: the effort only matters
			 * for the model next to it.
			 */
			function renderGenerationPicker() {
				const pinned = !!(generationChoice && generationChoice.provider && generationChoice.model);
				const listed = !!generationEntry;
				// A reader recognises the provider's own display name, not a route, so
				// the option text is just that name. The provider is appended only when
				// two routes would read identically; the route itself is the tooltip.
				const catalogGroups = models ? models.groups || [] : [];
				const displayName = (model) => (model.name && model.name !== model.id ? model.name : model.id);
				const nameCounts = new Map();
				for (const group of catalogGroups) {
					for (const model of group.models || []) {
						const name = displayName(model);
						nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
					}
				}
				const modelOptions = catalogGroups.map((group) => h("optgroup", {
					key: group.id,
					label: group.name || group.id,
				}, (group.models || []).map((model) => {
					const name = displayName(model);
					const unique = nameCounts.get(name) === 1;
					return h("option", {
						key: model.id,
						value: generationModelValue({ provider: group.id, model: model.id }),
						title: group.id + "/" + model.id,
					}, unique || !group.name ? name : name + " · " + group.name);
				})));
				// The effective model may not be in the catalog: the default route can
				// be unlisted, a saved route can be gone, and the catalog can still be
				// loading. Keep it selectable so the row never shows a wrong model.
				const unlistedLabel = generationModel
					? generationModel.provider + "/" + generationModel.model + (pinned ? tr("（当前不可用）") : "")
					: "";
				// An effort the catalog does not list for this route still has to be
				// readable, otherwise the closed select would show a different level.
				const undeclaredLevel = listed && generationEffortValue
					&& !generationEfforts.some((effort) => effort.id === generationEffortValue)
					? generationEffortValue
					: "";
				return h("div", { className: "tm_model_block", key: "generation" },
					h("div", { className: "tm_model_row" },
						h("span", { className: "tm_model_label", title: generationModelHelp(), key: "modelLabel" }, tr("生成模型")),
						h("span", { className: "tm_select_wrap tm_model_pick", key: "modelPick" },
							h("select", {
								className: "tm_preset_select",
								value: generationModelValue(generationModel),
								disabled: busy || !generationModel,
								title: tr("自动命名与自动分组共用的模型，默认是 DSH 当前的默认模型。选一个快速模型可以明显缩短生成时间。"),
								onChange: (event) => chooseGenerationModel(event.target.value),
							},
								!generationModel ? h("option", { value: "" }, tr("没有可用的默认模型")) : null,
								modelOptions,
								generationModel && !listed ? h("option", { value: generationModelValue(generationModel) }, unlistedLabel) : null,
							),
						),
						listed
							? [
								h("span", {
									className: "tm_model_label",
									key: "effortLabel",
									title: tr("该模型的推理强度，这里显示的就是本次请求会发送的档位。"),
								}, tr("推理强度")),
								h("span", { className: "tm_select_wrap tm_effort_pick", key: "effortPick" },
									h("select", {
										className: "tm_preset_select",
										value: generationEffortValue,
										disabled: busy || !generationModel,
										title: tr("该模型的推理强度。「默认」表示不额外指定，用模型（或 DSH 默认模型）本来的档位。"),
										onChange: (event) => chooseGenerationEffort(event.target.value),
									},
										h("option", { value: "" }, tr("默认")),
										generationEfforts.map((effort) => h("option", { key: effort.id, value: effort.id }, effort.name)),
										undeclaredLevel ? h("option", { value: undeclaredLevel }, undeclaredLevel) : null,
									),
								),
							]
							: h("span", { className: "tm_muted", key: "effortMissing", title: tr("读不到这个模型的推理强度列表，暂时不能指定。") }, tr("读不到该模型的推理强度")),
					),
					generationSaveError ? h("div", { className: "tm_error" }, tr("保存失败：{error}", { error: generationSaveError })) : null,
					generationUnavailable
						? h("div", { className: "tm_model_hints" },
							h("span", { className: "tm_badge off", title: tr("生成时会自动回退到默认模型，并提示原因") }, tr("该模型当前不可用")),
							h("span", { className: "tm_muted" }, tr("生成时会改用默认模型，并提示原因。")),
						)
						: null,
					modelsError
						? h("div", { className: "tm_muted" }, tr("模型列表读取失败：{error}", { error: modelsError }))
						: (models && (models.failures || []).length
							? h("div", {
								className: "tm_muted",
								title: models.failures.map((item) => tr("{name}：{message}", { name: item.name, message: item.message })).join("\n"),
							}, tr("有 {count} 个 Provider 的模型列表读取失败，未列出其模型。", { count: models.failures.length }))
							: null),
				);
			}
			const aiConfirmDialog = aiConfirm && typeof document !== "undefined" ? reactDom.createPortal(
				h("div", { className: "tm_modal", role: "dialog", "aria-modal": "true", "aria-label": aiConfirm.title },
					h("div", { className: "tm_modal_mask", onMouseDown: () => setAiConfirm(null) }),
					h("div", { className: "tm_modal_card" },
						h("div", { className: "tm_modal_head" },
							h("div", null, h("h3", null, aiConfirm.title), h("div", { className: "tm_muted" }, aiConfirmMessage())),
							h("button", { className: "tm_btn", onClick: () => setAiConfirm(null) }, tr("关闭")),
						),
						h("div", { className: "tm_modal_body" },
							aiIsAutoGroup ? [
								h("div", { className: "tm_row", key: "row" },
									h("input", {
										className: "tm_input",
										value: aiConfirm.query || "",
										placeholder: tr("筛选工具名或描述"),
										onChange: (e) => patchAiConfirm({ query: e.target.value }),
									}),
									h("button", {
										className: "tm_btn",
										disabled: aiVisibleCandidates.length === 0 || aiVisibleCandidates.every((tool) => aiSelected.has(tool.name)),
										onClick: () => updateAutoGroupSelection([...(aiConfirm.selected || []), ...aiVisibleCandidates.map((tool) => tool.name)]),
									}, tr("全选当前筛选")),
									h("button", {
										className: "tm_btn",
										disabled: aiVisibleSelected.length === 0,
										onClick: () => updateAutoGroupSelection((aiConfirm.selected || []).filter((name) => !aiVisibleSelected.includes(name))),
									}, tr("清除当前筛选")),
								),
								aiSelected.size === 0
									? h("div", { className: "tm_error", key: "status" }, tr("请至少勾选一个工具进行分组。"))
									: h("div", { className: "tm_muted", key: "status" }, tr("已勾选 {selected} / {total} 个候选工具。自动分组会调用 {model}，结果仍可手动修改。", {
										selected: aiSelected.size, total: aiCandidates.length, model: generationLabel,
									})),
								aiVisibleCandidates.length
									? h("div", { className: "tm_picker", key: "picker" }, aiVisibleCandidates.map((tool) => h("label", { className: "tm_pick", key: tool.name },
										h("input", {
											type: "checkbox",
											checked: aiSelected.has(tool.name),
											onChange: (e) => {
												const next = new Set(aiConfirm.selected || []);
												if (e.target.checked) next.add(tool.name); else next.delete(tool.name);
												updateAutoGroupSelection([...next]);
											},
										}),
										h("span", null,
											h("div", { className: "tm_tool_name" }, tool.name),
											h("div", { className: "tm_tool_desc", title: tool.description }, tool.description),
										),
									)))
									: h("div", { className: "tm_muted", key: "empty", style: { padding: "12px" } }, aiCandidates.length ? tr("没有符合筛选的工具。") : tr("当前没有可分组的工具。")),
								renderGenerationPicker(),
							] : null,
							h("div", {
								style: {
									border: "1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, .2))",
									borderRadius: "8px",
									padding: "10px 12px",
									background: "var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, .04))",
								},
								key: "promptSection",
							},
								h("div", {
									style: {
										display: "flex",
										alignItems: "center",
										justifyContent: "space-between",
										gap: "8px",
										flexWrap: "wrap",
									},
								},
									h("div", { style: { display: "flex", alignItems: "center", gap: "6px" } },
										h("button", {
											type: "button",
											className: "tm_btn",
											style: { fontSize: "11px", padding: "4px 8px" },
											onClick: () => patchAiConfirm({ showPrompt: !aiConfirm.showPrompt }),
										}, aiConfirm.showPrompt ? tr("▾ 收起提示词") : tr("▸ 预览与编辑提示词")),
										h("span", { className: "tm_muted" },
											aiConfirm.promptCustom
												? tr("已自定义（共 {count} 字符）", { count: (aiConfirm.prompt || "").length })
												: tr("默认提示词（共 {count} 字符）", { count: (aiConfirm.prompt || "").length }),
										),
										aiConfirm.promptCustom ? h("span", { className: "tm_badge cold" }, tr("已修改")) : null,
									),
									aiConfirm.showPrompt ? h("button", {
										type: "button",
										className: "tm_btn",
										style: { fontSize: "11px", padding: "4px 8px" },
										disabled: !aiConfirm.promptCustom,
										onClick: () => {
											if (aiIsAutoGroup) {
												const selectedTools = (preset.tools || []).filter((t) => aiSelected.has(t.name));
												const otherGroupNames = (preset.policy.groups || []).map((g) => g.name).filter(Boolean);
												patchAiConfirm({
													prompt: defaultAutoGroupPrompt(selectedTools, otherGroupNames),
													promptCustom: false,
													error: "",
												});
											} else if (modal) {
												const key = modal.key;
												const otherGroupNames = (preset.policy.groups || [])
													.filter((group) => group._key !== key)
													.map((group) => group.name)
													.filter(Boolean);
												const eligible = new Set(eligibleGroupTools(preset, key).map((tool) => tool.name));
												const selectedTools = matchingTools(preset.tools, modal.patterns || [])
													.filter((tool) => eligible.has(tool.name));
												patchAiConfirm({
													prompt: defaultGroupSuggestionPrompt(selectedTools, otherGroupNames),
													promptCustom: false,
													error: "",
												});
											}
										},
									}, tr("重置为默认提示词")) : null,
								),
								aiConfirm.showPrompt ? h("div", { style: { marginTop: "8px" } },
									h("textarea", {
										className: "tm_input",
										style: {
											width: "100%",
											minHeight: "140px",
											maxHeight: "280px",
											resize: "vertical",
											fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
											fontSize: "11px",
											lineHeight: "1.45",
											whiteSpace: "pre-wrap",
										},
										value: aiConfirm.prompt || "",
										placeholder: tr("提示词内容..."),
										onChange: (e) => patchAiConfirm({ prompt: e.target.value, promptCustom: true, error: "" }),
									}),
									!aiPromptTrimmed ? h("div", { className: "tm_error", style: { marginTop: "6px" } }, tr("提示词不能为空，请输入有效提示词或点击重置为默认。")) : null,
								) : null,
							),
							h("label", { className: "tm_timeout_field" },
								h("span", null, tr("超时时间")),
								h("input", {
									className: "tm_input",
									type: "number",
									min: 5,
									max: 600,
									step: 1,
									value: aiConfirm.timeoutSeconds,
									onChange: (event) => patchAiConfirm({ timeoutSeconds: event.target.value, error: "" }),
								}),
								h("span", { className: "tm_muted" }, tr("秒（5–600）")),
							),
							aiConfirm.error ? h("div", { className: "tm_error" }, aiConfirm.error) : null,
						),
						h("div", { className: "tm_modal_foot" },
							h("button", { className: "tm_btn", onClick: () => setAiConfirm(null) }, tr("取消")),
							h("button", { className: "tm_btn primary", disabled: !aiCanConfirm, onClick: confirmAiRequest }, tr("确认执行")),
						),
					),
				),
				document.body,
			) : null;

			const dialog = modal && typeof document !== "undefined" ? reactDom.createPortal(
				h("div", { className: "tm_modal", role: "dialog", "aria-modal": "true", "aria-label": modal.mode === "create" ? tr("新建分组") : tr("编辑分组") },
					h("div", { className: "tm_modal_mask", onMouseDown: () => setModal(null) }),
					h("div", { className: "tm_modal_card" },
						h("div", { className: "tm_modal_head" },
							h("div", null,
								h("h3", null, modal.mode === "create" ? tr("新建分组") : tr("编辑分组")),
								h("div", { className: "tm_muted" }, modalHint),
							),
							h("button", { className: "tm_btn", onClick: () => setModal(null) }, tr("关闭")),
						),
						h("div", { className: "tm_modal_body" },
							h("div", { className: "tm_row" },
								h("input", { className: "tm_input", value: modal.name, placeholder: tr("名称（模型用这个打开）"), onChange: (e) => patchModal({ name: e.target.value, generateError: "" }) }),
								h("button", { className: "tm_btn", disabled: modal.generating || modalMatchedTools.length === 0 || modalInvalidSelected.length > 0, onClick: generateGroupDetails }, modal.generating ? tr("生成中…") : tr("自动生成名称和描述")),
							),
							h("div", { className: "tm_row" },
								h("span", { className: "tm_muted" }, tr("加载")),
								h("select", {
									className: "tm_group_mode " + modalLoading,
									value: modalLoading,
									onChange: (e) => patchModal({ loading: e.target.value }),
								}, groupModeOptions()),
							),
							renderGenerationPicker(),
							modal.generateError ? h("div", { className: "tm_error" }, modal.generateError) : null,
							modal.generateNotice ? h("div", { className: "tm_notice" }, modal.generateNotice) : null,
							h("textarea", { className: "tm_input", style: { width: "100%", minHeight: "72px", resize: "vertical" }, value: modal.description, placeholder: tr("描述（可选）"), onChange: (e) => patchModal({ description: e.target.value, generateError: "" }) }),
							h("div", { className: "tm_row" },
								h("input", { className: "tm_input", value: modal.query, placeholder: tr("筛选工具名或描述"), onChange: (e) => patchModal({ query: e.target.value }) }),
								h("button", { className: "tm_btn", disabled: pickerTools.every((tool) => !modalEligibleNames.has(tool.name)), onClick: () => patchModal({ patterns: [...new Set([...(modal.patterns || []), ...pickerTools.filter((tool) => modalEligibleNames.has(tool.name)).map((tool) => tool.name)])], generateError: "" }) }, tr("全选当前筛选")),
								h("button", { className: "tm_btn", disabled: visibleSelected.length === 0, onClick: () => patchModal({ patterns: (modal.patterns || []).filter((name) => !visibleSelected.includes(name)), generateError: "" }) }, tr("清除当前筛选")),
							),
							modalInvalidSelected.length
								? h("div", { className: "tm_error" }, tr("以下工具已关闭或属于其他分组，不能加入当前组：{tools}。请取消选择。", { tools: modalInvalidSelected.join(", ") }))
								: h("div", { className: modalEnabledCount > 0 ? "tm_muted" : "tm_error" }, modalMatchedTools.length
									? modalLoading === "off"
										? tr("已选 {count} 个工具。自动生成会调用 {model}，结果仍可手动修改。", {
											count: modalMatchedTools.length, model: generationLabel,
										})
										: tr("已选 {count} 个工具，其中 {disabled} 个禁用。自动生成会调用 {model}，结果仍可手动修改。", {
											count: modalMatchedTools.length,
											disabled: modalMatchedTools.length - modalEnabledCount,
											model: generationLabel,
										})
									: tr("每组至少需要一个未禁用的工具。")),
							pickerTools.length
								? h("div", { className: "tm_picker" }, pickerTools.map((tool) => h("label", { className: "tm_pick", key: tool.name },
									h("input", {
										type: "checkbox",
										checked: modalSelected.has(tool.name),
										disabled: !modalEligibleNames.has(tool.name) && !modalSelected.has(tool.name),
										onChange: (e) => {
											const next = new Set(modal.patterns || []);
											if (e.target.checked && modalEligibleNames.has(tool.name)) next.add(tool.name);
											else {
												next.delete(tool.name);
												const disabledNext = new Set(modal.disabled || []);
												disabledNext.delete(tool.name);
												patchModal({ patterns: [...next], disabled: [...disabledNext], generateError: "" });
												return;
											}
											patchModal({ patterns: [...next], generateError: "" });
										},
									}),
									h("span", null,
										h("div", { className: "tm_tool_name" }, tool.name,
											disabled.has(tool.name) ? h("span", { className: "tm_badge off" }, tr("已关闭"))
												: modalGroupDisabled.has(tool.name) ? h("span", { className: "tm_badge off" }, tr("禁用"))
												: (!modalEligibleNames.has(tool.name) ? h("span", { className: "tm_badge off" }, tr("其他组")) : null)),
										h("div", { className: "tm_tool_desc", title: tool.description }, tool.description),
									),
									modalSelected.has(tool.name) && modalLoading !== "off"
										? h("button", {
											type: "button",
											className: "tm_btn",
											style: { marginLeft: "auto", flex: "0 0 auto", fontSize: "11px", padding: "3px 7px" },
											disabled: disabled.has(tool.name),
											onClick: (e) => { e.preventDefault(); toggleModalDisabled(tool.name); },
										}, modalGroupDisabled.has(tool.name) ? tr("取消禁用") : tr("禁用"))
										: null,
								)))
								: h("div", { className: "tm_muted" }, preset.tools.length ? tr("没有符合筛选的工具。") : tr("这个 Preset 当前没有可见工具。")),
						),
						h("div", { className: "tm_modal_foot" },
							h("button", { className: "tm_btn", onClick: () => setModal(null) }, tr("取消")),
							h("button", { className: "tm_btn primary", disabled: !canConfirm || modal.generating, onClick: confirmModal }, tr("确定")),
						),
					),
				),
				document.body,
			) : null;

			const previewDialog = autoPreview && typeof document !== "undefined" ? reactDom.createPortal(
				h("div", { className: "tm_modal", role: "dialog", "aria-modal": "true", "aria-label": tr("自动分组预览") },
					h("div", { className: "tm_modal_mask", onMouseDown: () => setAutoPreview(null) }),
					h("div", { className: "tm_modal_card" },
						h("div", { className: "tm_modal_head" },
							h("div", null, h("h3", null, tr("自动分组预览")), h("div", { className: "tm_muted" }, tr("确认后只加入页面草稿，仍需点击保存。"))),
							h("button", { className: "tm_btn", onClick: () => setAutoPreview(null) }, tr("关闭")),
						),
						h("div", { className: "tm_modal_body tm_preview_body" },
							autoPreview.groups.map((group, index) => h("div", { className: "tm_panel tm_preview_panel", key: group.name + index },
								h("div", { className: "tm_panel_head" }, h("div", { className: "tm_preview_meta" }, h("b", null, group.name), h("div", { className: "tm_preview_desc" }, group.description)), h("span", { className: "tm_group_count" }, tr("{count} 个工具", { count: group.tools.length }))),
								h("div", { style: { padding: "10px 14px" } }, group.tools.map((name) => h("div", { className: "tm_member tm_tool_name", key: name }, name))),
							)),
							autoPreview.notice ? h("div", { className: "tm_notice" }, autoPreview.notice) : null,
							autoPreview.ungrouped.length ? h("div", { className: "tm_notice" }, tr("保持常驻、未归组："), h("span", { className: "tm_code" }, autoPreview.ungrouped.join(", "))) : null,
						),
						h("div", { className: "tm_modal_foot" },
							h("button", { className: "tm_btn", onClick: () => setAutoPreview(null) }, tr("取消")),
							h("button", { className: "tm_btn primary", onClick: applyAutoGroups }, tr("确认加入草稿")),
						),
					),
				),
				document.body,
			) : null;

			const copyDialogNode = copyDialog && copySource && typeof document !== "undefined" ? reactDom.createPortal(
				h("div", { className: "tm_modal", role: "dialog", "aria-modal": "true", "aria-label": tr("复制当前 Preset 配置") },
					h("div", { className: "tm_modal_mask", onMouseDown: () => setCopyDialog(null) }),
					h("div", { className: "tm_modal_card" },
						h("div", { className: "tm_modal_head" },
							h("div", null,
								h("h3", null, tr("复制当前 Preset 配置")),
								h("div", { className: "tm_muted" }, tr("将当前 Preset 的全部组和已关闭工具复制到勾选的 Preset；每组加载方式与组内禁用会随组一起复制，加载模式不跟随复制，「压缩后保留最近使用的按需组」会随分组一起复制；只改页面草稿，保存后生效。")),
							),
							h("button", { className: "tm_btn", onClick: () => setCopyDialog(null) }, tr("关闭")),
						),
						h("div", { className: "tm_modal_body" },
							h("div", { className: "tm_notice" },
								tr("源 Preset「{source}」（加载模式：{mode}）：{groups} 个组、{disabled} 个已关闭工具。勾选的目标 Preset 现有分组和关闭项将被整份覆盖，加载模式不变，「压缩后保留」跟随源 Preset。", {
									source: copySource.name || copySource.id,
									mode: copySource.policy.mode === "mcp" ? tr("MCP 按需") : tr("默认"),
									groups: (copySource.policy.groups || []).length,
									disabled: (copySource.policy.disabled || []).length,
								}),
							),
							h("div", { className: "tm_row" },
								h("button", {
									className: "tm_btn",
									disabled: copySelectableIds.length === 0,
									onClick: () => selectAllCopyTargets(copySelectableIds),
								}, tr("全选可复制项")),
								h("button", { className: "tm_btn", disabled: copySelectedCount === 0, onClick: clearCopyTargets }, tr("清空")),
								h("span", { className: "tm_muted" }, tr("已选 {selected} / {total} 个 Preset", { selected: copySelectedCount, total: copySelectableIds.length })),
							),
							copyPreviewRows.length
								? h("div", { className: "tm_picker" }, copyPreviewRows.map(({ target, preview }) => {
									const currentGroups = (target.policy.groups || []).length;
									const currentDisabled = (target.policy.disabled || []).length;
									const targetMode = target.policy.mode === "mcp" ? tr("MCP 按需") : tr("默认");
									const meta = target.broken
										? tr("工具目录读取失败，暂不能复制")
										: tr("现有 {currentGroups} 个组 / {currentDisabled} 个关闭项 → 将复制 {newGroups} 个组 / {newDisabled} 个关闭项{skipped}；加载模式保持「{mode}」；压缩后保留 {keep}{empty}", {
											currentGroups,
											currentDisabled,
											newGroups: preview.groups.length,
											newDisabled: preview.disabled.length,
											skipped: preview.skippedGroups.length
												? tr("；跳过 {count} 个组：{groups}", {
													count: preview.skippedGroups.length,
													groups: preview.skippedGroups.join(tr("、")),
												})
												: "",
											mode: targetMode,
											keep: typeof preview.keepAfterCompaction === "number"
												? tr("{count} 个", { count: preview.keepAfterCompaction })
												: tr("全部"),
											empty: (target.tools || []).length === 0 ? tr("；目标没有可见工具，复制后配置为空") : "",
										});
									return h("label", { className: "tm_pick", key: target.id },
										h("input", {
											type: "checkbox",
											checked: copySelected.has(target.id) && !target.broken,
											disabled: !!target.broken,
											onChange: () => toggleCopyTarget(target.id),
										}),
										h("span", null,
											h("div", { className: "tm_tool_name" },
												target.name ? target.name + " · " + target.id : target.id,
												target.broken ? h("span", { className: "tm_badge off" }, tr("不可用")) : null,
											),
											h("div", { className: "tm_copy_meta", title: meta }, meta),
										),
									);
								}))
								: h("div", { className: "tm_muted" }, tr("没有其他可复制的 Preset。")),
							h("div", { className: "tm_muted" }, tr("提示：分组按目标 Preset 实际拥有的工具裁剪；整组都没有可用工具时会自动跳过。")),
						),
						h("div", { className: "tm_modal_foot" },
							h("button", { className: "tm_btn", onClick: () => setCopyDialog(null) }, tr("取消")),
							h("button", {
								className: "tm_btn primary",
								disabled: copySelectedCount === 0,
								onClick: confirmCopy,
							}, tr("复制到 {count} 个 Preset", { count: copySelectedCount })),
						),
					),
				),
				document.body,
			) : null;

			const empty = listedGroups.length === 0 && visibleTools.length === 0;

			return h("div", { className: "tm_root" },
				h("div", { className: "tm_head" },
					h("div", null, h("h2", null, tr("Agent 工具管理")), h("div", { className: "tm_muted" }, tr("按每个 Agent 预设开关工具。点「手动分组」把工具整理成常驻、按需或关闭组：常驻组直接可用，按需组平时模型看不到、需要时先查目录再打开，关闭组整组不声明。"))),
					h("div", { className: "tm_row" },
						h("button", { className: "tm_btn", onClick: reload, disabled: busy || autoGrouping }, tr("刷新")),
						h("button", {
							className: "tm_btn primary",
							onClick: save,
							disabled: saveBlocked !== null,
							title: saveBlocked || tr("把当前草稿写入配置文件"),
						}, busy ? tr("处理中…") : tr("保存")),
					),
				),
				dirty ? h("div", { className: "tm_notice", role: "status" }, tr("有未保存的修改。请点击保存；刷新或离开页面前系统会提醒你。")) : null,
				!draft.writable ? h("div", { className: "tm_notice" }, tr("当前配置文件不可写，不能保存。")) : null,
				error ? h("div", { className: "tm_error" },
					errorPreset && errorPreset !== preset.id
						? h("div", { className: "tm_row" },
							h("span", null, tr("这条错误来自 Preset “{preset}”，不是当前显示的 “{current}”。", { preset: errorPreset, current: preset.id })),
							h("button", { className: "tm_btn", onClick: () => { setActive(errorPreset); setQuery(""); setFilter("all"); } }, tr("切换到它")),
						)
						: error,
				) : null,
				message ? h("div", { className: "tm_notice" }, message) : null,
				draft.configPath ? h("div", { className: "tm_muted" }, tr("配置文件："), h("span", { className: "tm_code" }, draft.configPath)) : null,
				h("div", { className: "tm_preset_picker" },
					h("label", { htmlFor: "tm-preset-select" }, "Agent Preset"),
					h("span", { className: "tm_select_wrap" },
						h("select", {
							id: "tm-preset-select",
							className: "tm_preset_select",
							value: preset.id,
							disabled: autoGrouping,
							onChange: (event) => { setActive(event.target.value); setQuery(""); setFilter("all"); setModal(null); setAutoPreview(null); setCopyDialog(null); setAutoGroupError(""); setAiNotice(""); setExpanded({}); },
						}, draft.presets.map((item) => {
							const suffix = (item.isDefault ? tr(" · 默认") : "")
								+ (item.trust === "user" ? tr(" · 用户") : "")
								+ (item.id === errorPreset ? tr(" · 保存失败") : "");
							return h("option", { key: item.id, value: item.id }, tr("{name} · {count} 个工具{suffix}", {
								name: item.name || item.id,
								count: (item.tools || []).length,
								suffix,
							}));
						})),
					),
					preset.broken ? null
						: isPtc
							? h("span", { className: "tm_badge ptc", title: tr("本 Preset 走 PTC：工具以一份生成的 TypeScript SDK 注入系统提示词，token 按该文本 ÷4 估算（含 run_code 调用声明、PTC 指令段与 SDK 脚手架）") }, "PTC")
							: h("span", { className: "tm_badge native", title: tr("本 Preset 走原生 tool-calling：工具以 JSON schema 随请求发送，token 按 JSON ÷4 估算") }, tr("原生")),
				),
				h("div", { className: "tm_row", style: { padding: "0 14px" } },
					h("span", { className: "tm_muted", style: { position: "relative" } }, tr("加载模式"), h("span", { className: "tm_help", tabIndex: 0, "aria-label": tr("加载模式说明"), "data-tip": loadingModeHelp() }, "?")),
					h("button", { className: "tm_chip" + (mcpMode ? "" : " active"), onClick: () => setMode("groups") }, tr("默认")),
					h("button", { className: "tm_chip" + (mcpMode ? " active" : ""), onClick: () => setMode("mcp") }, tr("MCP 按需")),
				),
				mcpMode ? null : h("div", { className: "tm_row", style: { padding: "0 14px" } },
					h("span", { className: "tm_muted", style: { position: "relative" } },
						tr("压缩后保留最近使用的按需组"),
						h("span", { className: "tm_help", tabIndex: 0, "aria-label": tr("压缩后保留说明"), "data-tip": keepAfterCompactionHelp() }, "?")),
					h("input", {
						className: "tm_input",
						style: { maxWidth: "120px", flex: "0 0 120px" },
						type: "text",
						inputMode: "numeric",
						"aria-label": tr("压缩后保留最近使用的按需组数量"),
						value: typeof preset.policy.keepAfterCompaction === "number"
							? String(preset.policy.keepAfterCompaction)
							: "",
						placeholder: tr("全部"),
						disabled: autoGrouping,
						title: tr("留空＝全部保留；0＝压缩后全部关闭；N＝只保留最近使用的 N 个"),
						onChange: (event) => setCompactionKeep(event.target.value),
					}),
					h("span", { className: "tm_muted" }, tr("留空＝全部保留")),
				),
				preset.broken ? h("div", { className: "tm_error" }, preset.broken) : null,
				autoGroupError ? h("div", { className: "tm_error" }, autoGroupError) : null,
				aiNotice ? h("div", { className: "tm_notice" }, aiNotice) : null,
				h("section", { className: "tm_panel" },
					h("div", { className: "tm_panel_head" },
						h("div", null,
							h("b", null, tr("工具目录"), h("span", { className: "tm_help", tabIndex: 0, "aria-label": tr("工具目录说明"), "data-tip": toolCatalogHelp(mcpMode) }, "?")),
						),
						h("div", { className: "tm_row" },
							h("button", { className: "tm_btn", onClick: startAutoGroup, disabled: autoGrouping || autoGroupCandidates.length === 0, title: autoGroupCandidates.length ? tr("用 {model} 对未分组且未关闭的工具进行聚类", { model: generationLabel }) : tr("没有可自动分组的工具") }, autoGrouping ? tr("自动分组中…") : tr("自动分组")),
							h("button", { className: "tm_btn", onClick: openCreate, disabled: autoGrouping }, tr("手动分组")),
							h("button", {
								className: "tm_btn",
								onClick: resetPresetConfig,
								disabled: autoGrouping || busy || !draft.writable || !hasPresetConfig,
								title: hasPresetConfig
									? tr("清空当前 Preset 的全部组和已关闭工具（加载模式与压缩后保留保持不变）")
									: tr("当前 Preset 没有可重置的配置"),
							}, tr("重置配置")),
							h("button", {
								className: "tm_btn",
								onClick: openCopyDialog,
								disabled: autoGrouping || busy || !draft.writable || !hasPresetConfig || copyTargetCount === 0,
								title: hasPresetConfig
									? tr("把当前 Preset 的分组和已关闭工具复制到其他 Preset（加载模式不复制；压缩后保留会复制）")
									: tr("当前 Preset 没有可复制的分组或已关闭工具"),
							}, tr("复制配置")),
						),
					),
					h("div", { className: "tm_stats" },
						[
							[tr("工具总量"), stats.totalTools, formatTokenAmount(tokenStats.totalTokens) + " tok", tr("全部 {count} 个工具合计 {tokens} tok/轮（{unit}{constant}；全部常驻时）", {
								count: stats.totalTools,
								tokens: formatTokenAmount(tokenStats.totalTokens),
								unit: unitNote,
								constant: isPtc ? tr("，含平台常数 {tokens} tok", { tokens: formatTokenAmount(constantTokens) }) : "",
							})],
							[tr("分组数量"), stats.groupCount, tr("省 {tokens} tok", { tokens: formatTokenAmount(tokenStats.onDemandSavings) }), tr("其中 {groups} 个按需组收起：组内工具合计 {tokens} tok − 关闭态目录行 {catalog} tok = 净省 {savings} tok/轮", {
								groups: tokenStats.onDemandGroups,
								tokens: formatTokenAmount(tokenStats.onDemandTokens),
								catalog: formatTokenAmount(onDemandCatalogTokens),
								savings: formatTokenAmount(tokenStats.onDemandSavings),
							})],
							[tr("常驻工具"), stats.ungroupedTools, formatTokenAmount(tokenStats.alwaysOnTokens) + " tok", tr("未分组或常驻组内且未关闭的 {count} 个工具每轮常驻 {tokens} tok", {
								count: tokenStats.alwaysOnTools, tokens: formatTokenAmount(tokenStats.alwaysOnTokens),
							})],
							[tr("按需工具"), stats.onDemandTools, formatTokenAmount(tokenStats.onDemandTokens) + " tok", tr("按需组内 {count} 个工具合计 {tokens} tok；收起后仍会注入目录行 {catalog} tok，实际净省见「分组数量」卡", {
								count: tokenStats.onDemandTools,
								tokens: formatTokenAmount(tokenStats.onDemandTokens),
								catalog: formatTokenAmount(onDemandCatalogTokens),
							})],
							...(tokenStats.pluginOnDemandTools > 0
								? [[tr("插件按需工具"), stats.pluginOnDemandTools, formatTokenAmount(tokenStats.pluginOnDemandTokens) + " tok", tr("插件按需的 {count} 个工具只在插件需要时才加入当前 Agent（例如发现远端主机后）；不在常驻工具表里，合计 {tokens} tok", {
									count: tokenStats.pluginOnDemandTools,
									tokens: formatTokenAmount(tokenStats.pluginOnDemandTokens),
								})]]
								: []),
							[tr("已关闭工具"), stats.disabledTools, formatTokenAmount(tokenStats.disabledTokens) + " tok", tr("已关闭的 {count} 个工具关闭可省 {tokens} tok/轮", {
								count: tokenStats.disabledTools, tokens: formatTokenAmount(tokenStats.disabledTokens),
							})],
							...(isPtc
								? [[tr("平台常数"), formatTokenAmount(constantTokens), tr("固定/轮"), tr("每轮与工具选择无关的固定开销 {tokens} tok：run_code 调用声明、PTC 指令段、SDK 渲染脚手架与目录工具（tool_list）等。收起或关闭工具都省不掉它", { tokens: formatTokenAmount(constantTokens) })]]
								: []),
						].map(([label, value, extra, title]) =>
							h("div", { className: "tm_stat", key: label }, h("div", { className: "tm_stat_value" }, value), h("div", { className: "tm_stat_label" }, label), h("div", { className: "tm_stat_extra", title }, extra)),
						),
					),
					h("div", { className: "tm_row", style: { padding: "10px 14px" } },
						h("input", { className: "tm_input", value: query, placeholder: tr("搜索工具名、描述或组名"), onChange: (e) => setQuery(e.target.value) }),
						h("div", { className: "tm_filters" },
							[["all", tr("全部")], ["live", tr("常驻")], ["cold", tr("按需")], ["plugin", tr("插件按需")], ["disabled", tr("已关闭")]].map(([id, label]) =>
								h("button", { key: id, className: "tm_chip" + (filter === id ? " active" : ""), onClick: () => setFilter(id) }, label),
							),
						),
					),
					orphans.length ? h("div", { className: "tm_notice", style: { margin: "0 14px 10px" } },
						tr("策略里有已不存在的关闭项："), h("span", { className: "tm_code" }, orphans.join(", ")), " ",
						h("button", { className: "tm_btn", onClick: () => mutatePreset((target) => { target.policy.disabled = (target.policy.disabled || []).filter((name) => !orphans.includes(name)); }) }, tr("清除")),
					) : null,
					listedGroups.map(renderGroup),
					visibleTools.length ? h("div", { className: "tm_tools" }, visibleTools.map(renderTool)) : null,
					empty ? h("div", { className: "tm_muted", style: { padding: "14px" } },
						filter === "cold" ? (groups.length ? tr("没有符合筛选的按需组。") : "") : (preset.tools.length ? tr("没有符合筛选的工具。") : tr("这个 Preset 当前没有可见工具。")),
					) : null,
				),
				dialog,
				aiConfirmDialog,
				previewDialog,
				copyDialogNode,
			);
		}

		// UI dictionaries. Chinese is the source key; the locale service falls
		// back to English when a translation is missing, and to the key itself
		// when even English has no entry.
		const EN = {
		  "未命名分组": "Untitled group",
		  "未配置的模型": "Unconfigured model",
		  "「{model} · 推理 {effort}」": "\"{model} · reasoning {effort}\"",
		  "「{model}」": "\"{model}\"",
		  "当前配置文件不可写，不能保存。": "The current config file isn't writable, so changes can't be saved.",
		  "正在处理上一个请求，请稍后再保存。": "Still processing the previous request; please save again in a moment.",
		  "自动分组正在进行，请等它结束后再保存。": "Auto-grouping is in progress; please save after it finishes.",
		  "没有需要保存的修改。": "There are no changes to save.",
		  "估算不可用（4 字符/token）": "Estimate unavailable (4 chars/token)",
		  "估算（4 字符/token）": "Estimate (4 chars/token)",
		  "分组 {index}": "Group {index}",
		  "处理中…": "Processing…",
		  "知道了": "Got it",
		  "关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组默认隐藏、模型要先调用 tool_list 打开所在组才能使用，关闭组整组不声明；组内成员还可以单独禁用。": "Turning it off hides the tool from the model immediately. Groups can be set to resident, on-demand, or off: resident groups are declared directly; on-demand groups are hidden by default, so the model must call tool_list to open their group before it can use them; off groups are not declared at all. Individual members of a group can also be disabled separately.",
		  "tool_list 只在当前 Preset 有有效按需组时才出现（保存后从下一个模型步骤生效），没有有效按需组时模型看不到它；它由插件自动管理，不出现在本页工具目录中，也不能在这里开关或分组。": "tool_list only appears when the current Preset has at least one valid on-demand group (it takes effect from the next model step after saving); with no valid on-demand group the model can't see it. It's managed automatically by the plugin, doesn't appear in this page's tool catalog, and can't be toggled or grouped here.",
		  "关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组只声明组名与描述、组内工具不单独声明，模型用 tool_find 读取整组用法后可直接按名调用；关闭组整组不声明，组内成员还可以单独禁用。": "Turning it off hides the tool from the model immediately. Groups can be set to resident, on-demand, or off: resident groups are declared directly; for on-demand groups only the group name and description are declared, and the tools inside aren't declared individually — once the model reads the whole group's usage with tool_find it can call them directly by name; off groups are not declared at all. Individual members of a group can also be disabled separately.",
		  "tool_find 由插件自动注册，不出现在本页目录中，也不能在这里开关或分组；它只在当前 Preset 有有效按需组时出现。": "tool_find is registered automatically by the plugin; it doesn't appear in this page's catalog and can't be toggled or grouped here. It only appears when the current Preset has a valid on-demand group.",
		  "注意：部分供应商会限制工具调用名，此时 MCP 按需模式无法正常调用组内工具，请改用「默认」加载模式。": "Note: some providers restrict tool-call names, and in that case MCP on-demand mode can't call the group's tools properly — switch to the \"Default\" loading mode instead.",
		  "默认：组内工具平时不声明；模型用 tool_list({ group }) 打开一组后，这组工具才进入工具表。": "Default: tools in a group aren't declared normally; only after the model opens a group with tool_list({ group }) do those tools enter the tool table.",
		  "MCP 按需：组内工具始终不进工具表；模型用 tool_find({ group }) 看整组参数，随时能按名字直接调用。": "MCP on-demand: tools in a group never enter the tool table; the model uses tool_find({ group }) to see the whole group's parameters and can call them by name at any time.",
		  "注意：MCP 按需依赖模型能够直接发出未声明的工具名。部分供应商会限制工具调用名（例如 OpenCode Go），模型只能反复调用 tool_find，无法真正调用组内工具；遇到这种情况请改用「默认」加载模式。": "Note: MCP on-demand relies on the model being able to emit an undeclared tool name directly. Some providers restrict tool-call names (for example OpenCode Go), so the model can only call tool_find over and over and never actually call the group's tools; if that happens, switch to the \"Default\" loading mode.",
		  "默认全部保留：会话压缩不会改变已经打开的按需组。": "Keep all by default: session compaction doesn't change on-demand groups that are already open.",
		  "填一个数字后，每次会话压缩成功结束（自动压缩或 /compact）时，只保留最近使用的 N 个已打开的按需组，其余重新收起；模型可以再用 tool_list 打开。": "With a number set, each time a session compaction finishes successfully (automatic or /compact) only the N most recently used open on-demand groups are kept and the rest are collapsed again; the model can reopen them with tool_list.",
		  "「最近使用」只看上一次压缩之后到这一次压缩之间的区间：组内工具有过成功调用，或组在此期间被打开/重新打开；只是闲置跨过压缩的组会被关闭，若这一区间没有任何组被打开/使用，压缩后可以一个组都不保留。压缩之后才打开的组不受这一次裁剪影响。": "\"Recently used\" only looks at the window between the previous compaction and this one: a tool in the group had a successful call, or the group was opened or reopened during that window. Groups that merely sat idle across the compaction are closed, and if no group was opened or used in that window, no groups at all may be kept after compaction. Groups opened after the compaction aren't affected by that round of trimming.",
		  "0 表示压缩后全部关闭；留空表示不限制。": "0 closes them all after compaction; leave empty for no limit.",
		  "只在「默认」加载模式下生效：MCP 按需模式没有打开状态。随页面「保存」写入。": "Only applies in \"Default\" loading mode: MCP on-demand mode has no open state. Written along with the page's \"Save\".",
		  "「自动分组」和「手动分组」里生成名称、描述时共用的模型，对所有 Preset 生效。": "The model shared by \"Auto-group\" and \"Manual grouping\" when generating names and descriptions; applies to all Presets.",
		  "默认就是 DSH 当前的默认模型及其推理强度；也可以换成任意已注册的 Provider + 模型，并单独选推理强度，「模型默认」表示不额外指定。": "Defaults to DSH's current default model and its reasoning effort; you can also switch to any registered Provider + model and choose the reasoning effort separately. \"Model default\" means no extra override.",
		  "所选模型已不可用（被删除或未配置）时，生成会回退到默认模型并明确提示，不会静默失败。": "If the selected model is no longer available (deleted or unconfigured), generation falls back to the default model with a clear notice instead of failing silently.",
		  "改动立即写入配置文件，不需要再点「保存」。": "Changes are written to the config file immediately; no need to click \"Save\".",
		  "正在读取工具目录…": "Reading tool catalog…",
		  "没有可用的 Agent Preset。": "No Agent Presets available.",
		  "确定重置当前 Preset 的配置吗？这会清空它的全部组和已关闭工具，加载模式与「压缩后保留」保持不变；只修改页面草稿，保存后生效。": "Reset the current Preset's config? This clears all of its groups and disabled tools; loading mode and \"Keep after compaction\" stay unchanged. Only the page draft is modified, and it takes effect after saving.",
		  "已重置当前 Preset 的配置（草稿）；点击保存后生效。": "Reset the current Preset's config (draft); click Save to apply.",
		  "已将「{source}」的配置复制到 {targets}（草稿），请检查后保存。": "Copied the config from \"{source}\" to {targets} (draft). Please review and save.",
		  "「{name}」": "\"{name}\"",
		  "、": ", ",
		  "所选 Preset 的配置已与当前 Preset 一致，没有产生修改。": "The selected Presets already match the current Preset's config; nothing was changed.",
		  "{count} 个 Preset 无变化。": "{count} Presets unchanged.",
		  "跳过 {count} 个无可用工具的分组：{groups}": "Skipped {count} groups with no usable tools: {groups}",
		  "；": "; ",
		  "所选模式当前没有匹配到工具，请重新勾选。": "The selected mode currently matches no tools; please select again.",
		  "确认自动生成名称和描述": "Confirm generated name and description",
		  "当前没有未分组且未关闭的工具。": "There are no ungrouped, enabled tools right now.",
		  "确认自动分组": "Confirm auto-grouping",
		  "超时时间必须是 5 到 600 之间的整数秒。": "Timeout must be a whole number of seconds between 5 and 600.",
		  "提示词不能为空，请输入有效提示词或点击重置为默认。": "The prompt can't be empty. Enter a valid prompt or click Reset to default.",
		  "请至少勾选一个工具进行分组。": "Select at least one tool to group.",
		  "所选工具或分组草稿已经变化，请重新自动分组。": "The selected tools or group draft have changed; run auto-grouping again.",
		  "自动分组已加入草稿；检查后请点击保存。": "Auto-grouping was added to the draft; review it, then click Save.",
		  "当前有未保存的修改，刷新会丢弃这些修改。确定继续吗？": "You have unsaved changes; refreshing will discard them. Continue?",
		  "Preset “{preset}”中的已关闭工具“{tool}”落在分组“{group}”的匹配范围内。Preset 级已关闭工具不能与分组重叠，请从分组移除该工具或取消它的关闭状态。": "The disabled tool \"{tool}\" in Preset \"{preset}\" falls within the match range of group \"{group}\". Preset-level disabled tools can't overlap with groups; remove that tool from the group or re-enable it.",
		  "Preset “{preset}”中的工具“{tool}”重复属于分组：{groups}。每个工具只能属于一个分组。": "Tool \"{tool}\" in Preset \"{preset}\" belongs to several groups: {groups}. Each tool can belong to only one group.",
		  "Preset “{preset}”中的分组“{group}”没有可用工具。请为它选择至少一个工具，或删除该分组后再保存。": "Group \"{group}\" in Preset \"{preset}\" has no usable tools. Choose at least one tool for it, or delete the group before saving.",
		  "已保存；运行中 Agent 将从下一个模型步骤应用新策略。": "Saved; running Agents will apply the new policy from their next model step.",
		  "PTC SDK 文本 ÷4": "PTC SDK text ÷4",
		  "工具 JSON ÷4": "Tool JSON ÷4",
		  "勾选要常驻的工具；取消勾选或点「禁用」都不会向模型声明。": "Check the tools to keep resident; unchecking or clicking \"Disable\" means they aren't declared to the model.",
		  "整组关闭时不声明；切回「常驻 / 按需」后按这里的勾选恢复。": "Nothing is declared while the group is off; switching back to \"Resident / On-demand\" restores the checks made here.",
		  "筛选后勾选要收进该组的工具。确定后会显示在按需里。": "Filter, then check the tools to gather into this group. After confirming, they appear under on-demand.",
		  "常驻": "Resident",
		  "按需": "On-demand",
		  "插件按需": "Plugin on-demand",
		  "插件按需工具": "Plugin on-demand tools",
		  "由插件按需加入：不在常驻工具表里，只在插件需要时出现": "Added by the plugin on demand: not in the resident tool list; it appears only when the plugin needs it",
		  "插件按需的 {count} 个工具只在插件需要时才加入当前 Agent（例如发现远端主机后）；不在常驻工具表里，合计 {tokens} tok": "The {count} plugin on-demand tools join the current Agent only when the plugin needs them (for example after a remote host is found); they are not in the resident tool list, {tokens} tok in total",
		  "关闭": "Off",
		  "收起": "Collapse",
		  "展开": "Expand",
		  "没有描述": "No description",
		  "常驻＝直接声明；按需＝tool_find 读取后按名调用；关闭＝整组不声明": "Resident = declared directly; On-demand = read with tool_find, then called by name; Off = whole group not declared",
		  "常驻＝直接声明；按需＝tool_list 打开后使用；关闭＝整组不声明": "Resident = declared directly; On-demand = opened with tool_list, then usable; Off = whole group not declared",
		  "已关闭 {count} 个工具": "Disabled {count} tools",
		  "估算（{unit}）：组内工具常驻 {tokens} tok/轮": "Estimate ({unit}): group tools resident {tokens} tok/turn",
		  "估算（{unit}）：组内工具 {schema} tok · 关闭时目录行 {catalog} tok · 收起净省 {net} tok/轮": "Estimate ({unit}): group tools {schema} tok · catalog line when off {catalog} tok · net saving when collapsed {net} tok/turn",
		  "{count} 个工具": "{count} tools",
		  "编辑": "Edit",
		  "删除": "Delete",
		  "该工具由 Preset 级设置关闭": "This tool is disabled by a Preset-level setting",
		  "取消勾选＝在本组内禁用此工具": "Uncheck = disable this tool within this group",
		  "估算（{unit}）：{tokens} tok/轮": "Estimate ({unit}): {tokens} tok/turn",
		  "无效空组：请编辑并选择至少一个可用工具，或删除该组。": "Invalid empty group: edit it and select at least one usable tool, or delete the group.",
		  "该工具由分组「{group}」控制，请在分组中调整": "This tool is controlled by group \"{group}\"; adjust it there",
		  "所属组：": "Group: ",
		  "估算（{unit}）：单工具常驻 {tokens} tok/轮": "Estimate ({unit}): single tool resident {tokens} tok/turn",
		  "估算（{unit}）：已关闭，开启后常驻 {tokens} tok/轮": "Estimate ({unit}): off; {tokens} tok/turn resident when enabled",
		  "筛选并勾选需要分组的工具，发送给 {model} 进行聚类。": "Filter and check the tools you want to group, then send them to {model} for clustering.",
		  "将所选工具的名称和描述发送给 {model}，并产生一次模型请求。": "Sends the names and descriptions of the selected tools to {model} and makes one model request.",
		  "（当前不可用）": " (currently unavailable)",
		  "生成模型": "Generation model",
		  "自动命名与自动分组共用的模型，默认是 DSH 当前的默认模型。选一个快速模型可以明显缩短生成时间。": "The model shared by auto-naming and auto-grouping; defaults to DSH's current default model. Picking a fast model can noticeably shorten generation time.",
		  "没有可用的默认模型": "No default model available",
		  "该模型的推理强度，这里显示的就是本次请求会发送的档位。": "The reasoning effort for this model; what's shown here is the level sent with this request.",
		  "推理强度": "Reasoning effort",
		  "该模型的推理强度。「默认」表示不额外指定，用模型（或 DSH 默认模型）本来的档位。": "The reasoning effort for this model. \"Default\" means no extra override, using the model's own level (or the DSH default model's).",
		  "默认": "Default",
		  "读不到这个模型的推理强度列表，暂时不能指定。": "Can't read this model's reasoning effort list, so it can't be set right now.",
		  "读不到该模型的推理强度": "Can't read this model's reasoning effort",
		  "保存失败：{error}": "Save failed: {error}",
		  "生成时会自动回退到默认模型，并提示原因": "Generation falls back to the default model automatically and explains why",
		  "该模型当前不可用": "This model is currently unavailable",
		  "生成时会改用默认模型，并提示原因。": "Generation will use the default model instead and explain why.",
		  "模型列表读取失败：{error}": "Failed to read the model list: {error}",
		  "{name}：{message}": "{name}: {message}",
		  "有 {count} 个 Provider 的模型列表读取失败，未列出其模型。": "{count} Providers' model lists failed to load, so their models aren't listed.",
		  "筛选工具名或描述": "Filter by tool name or description",
		  "全选当前筛选": "Select all filtered",
		  "清除当前筛选": "Clear filter",
		  "已勾选 {selected} / {total} 个候选工具。自动分组会调用 {model}，结果仍可手动修改。": "{selected} / {total} candidate tools checked. Auto-grouping will call {model}; you can still edit the result manually.",
		  "没有符合筛选的工具。": "No tools match the filter.",
		  "当前没有可分组的工具。": "There are no tools to group right now.",
		  "▾ 收起提示词": "▾ Hide prompt",
		  "▸ 预览与编辑提示词": "▸ Preview and edit prompt",
		  "已自定义（共 {count} 字符）": "Customized ({count} characters)",
		  "默认提示词（共 {count} 字符）": "Default prompt ({count} characters)",
		  "已修改": "Modified",
		  "重置为默认提示词": "Reset to default prompt",
		  "提示词内容...": "Prompt content...",
		  "超时时间": "Timeout",
		  "秒（5–600）": "seconds (5–600)",
		  "取消": "Cancel",
		  "确认执行": "Confirm and run",
		  "新建分组": "New group",
		  "编辑分组": "Edit group",
		  "名称（模型用这个打开）": "Name (the model uses this to open it)",
		  "生成中…": "Generating…",
		  "自动生成名称和描述": "Auto-generate name and description",
		  "加载": "Loading",
		  "描述（可选）": "Description (optional)",
		  "以下工具已关闭或属于其他分组，不能加入当前组：{tools}。请取消选择。": "The following tools are disabled or belong to other groups and can't be added to this group: {tools}. Please deselect them.",
		  "已选 {count} 个工具。自动生成会调用 {model}，结果仍可手动修改。": "{count} tools selected. Auto-generation will call {model}; you can still edit the result manually.",
		  "已选 {count} 个工具，其中 {disabled} 个禁用。自动生成会调用 {model}，结果仍可手动修改。": "{count} tools selected, {disabled} of them disabled. Auto-generation will call {model}; you can still edit the result manually.",
		  "每组至少需要一个未禁用的工具。": "Each group needs at least one enabled tool.",
		  "已关闭": "Disabled",
		  "禁用": "Disable",
		  "其他组": "Other groups",
		  "取消禁用": "Enable",
		  "这个 Preset 当前没有可见工具。": "This Preset has no visible tools right now.",
		  "确定": "OK",
		  "自动分组预览": "Auto-grouping preview",
		  "确认后只加入页面草稿，仍需点击保存。": "Confirming only adds it to the page draft; you still need to click Save.",
		  "保持常驻、未归组：": "Kept resident and ungrouped: ",
		  "确认加入草稿": "Confirm and add to draft",
		  "复制当前 Preset 配置": "Copy current Preset config",
		  "将当前 Preset 的全部组和已关闭工具复制到勾选的 Preset；每组加载方式与组内禁用会随组一起复制，加载模式不跟随复制，「压缩后保留最近使用的按需组」会随分组一起复制；只改页面草稿，保存后生效。": "Copies all groups and disabled tools of the current Preset to the checked Presets. Each group's loading method and in-group disables are copied with the group; the loading mode isn't copied, while \"Keep most recently used on-demand groups after compaction\" is copied along with the groups. Only the page draft is modified, and it takes effect after saving.",
		  "源 Preset「{source}」（加载模式：{mode}）：{groups} 个组、{disabled} 个已关闭工具。勾选的目标 Preset 现有分组和关闭项将被整份覆盖，加载模式不变，「压缩后保留」跟随源 Preset。": "Source Preset \"{source}\" (loading mode: {mode}): {groups} groups, {disabled} disabled tools. The checked target Presets' existing groups and disabled entries will be fully overwritten; loading mode stays unchanged, and \"Keep after compaction\" follows the source Preset.",
		  "MCP 按需": "MCP on-demand",
		  "全选可复制项": "Select all copyable",
		  "清空": "Clear",
		  "已选 {selected} / {total} 个 Preset": "{selected} / {total} Presets selected",
		  "工具目录读取失败，暂不能复制": "Failed to read the tool catalog; can't copy right now",
		  "现有 {currentGroups} 个组 / {currentDisabled} 个关闭项 → 将复制 {newGroups} 个组 / {newDisabled} 个关闭项{skipped}；加载模式保持「{mode}」；压缩后保留 {keep}{empty}": "Existing {currentGroups} groups / {currentDisabled} disabled items → will copy {newGroups} groups / {newDisabled} disabled items{skipped}; loading mode stays \"{mode}\"; keep after compaction: {keep}{empty}",
		  "；跳过 {count} 个组：{groups}": "; skipped {count} groups: {groups}",
		  "{count} 个": "{count} groups",
		  "全部": "All",
		  "；目标没有可见工具，复制后配置为空": "; the target has no visible tools, so its config will be empty after copying",
		  "不可用": "Unavailable",
		  "没有其他可复制的 Preset。": "There are no other Presets to copy to.",
		  "提示：分组按目标 Preset 实际拥有的工具裁剪；整组都没有可用工具时会自动跳过。": "Note: groups are trimmed to the tools the target Preset actually has; groups with no usable tools are skipped automatically.",
		  "复制到 {count} 个 Preset": "Copy to {count} Presets",
		  "Agent 工具管理": "Agent tool manager",
		  "按每个 Agent 预设开关工具。点「手动分组」把工具整理成常驻、按需或关闭组：常驻组直接可用，按需组平时模型看不到、需要时先查目录再打开，关闭组整组不声明。": "Toggle tools per Agent preset. Click \"Manual grouping\" to organize tools into resident, on-demand, or off groups: resident groups are usable right away, on-demand groups stay invisible to the model until it checks the catalog and opens them, and off groups are not declared at all.",
		  "刷新": "Refresh",
		  "把当前草稿写入配置文件": "Write the current draft to the config file",
		  "保存": "Save",
		  "有未保存的修改。请点击保存；刷新或离开页面前系统会提醒你。": "You have unsaved changes. Click Save; you'll be warned before refreshing or leaving the page.",
		  "这条错误来自 Preset “{preset}”，不是当前显示的 “{current}”。": "This error comes from Preset \"{preset}\", not from the currently shown \"{current}\".",
		  "切换到它": "Switch to it",
		  "配置文件：": "Config file: ",
		  " · 默认": " · default",
		  " · 用户": " · user",
		  " · 保存失败": " · save failed",
		  "{name} · {count} 个工具{suffix}": "{name} · {count} tools{suffix}",
		  "本 Preset 走 PTC：工具以一份生成的 TypeScript SDK 注入系统提示词，token 按该文本 ÷4 估算（含 run_code 调用声明、PTC 指令段与 SDK 脚手架）": "This Preset uses PTC: tools are injected into the system prompt as a generated TypeScript SDK, and tokens are estimated as that text ÷4 (including the run_code call declaration, the PTC instruction section, and SDK scaffolding)",
		  "本 Preset 走原生 tool-calling：工具以 JSON schema 随请求发送，token 按 JSON ÷4 估算": "This Preset uses native tool-calling: tools are sent with the request as JSON schema, and tokens are estimated as JSON ÷4",
		  "原生": "Native",
		  "加载模式": "Loading mode",
		  "加载模式说明": "About loading mode",
		  "压缩后保留最近使用的按需组": "Keep most recently used on-demand groups after compaction",
		  "压缩后保留说明": "About keep after compaction",
		  "压缩后保留最近使用的按需组数量": "Number of most recently used on-demand groups to keep after compaction",
		  "留空＝全部保留；0＝压缩后全部关闭；N＝只保留最近使用的 N 个": "Empty = keep all; 0 = close all after compaction; N = keep only the N most recently used",
		  "留空＝全部保留": "Empty = keep all",
		  "工具目录": "Tool catalog",
		  "工具目录说明": "About the tool catalog",
		  "用 {model} 对未分组且未关闭的工具进行聚类": "Cluster ungrouped, enabled tools with {model}",
		  "没有可自动分组的工具": "No tools to auto-group",
		  "自动分组中…": "Auto-grouping…",
		  "自动分组": "Auto-group",
		  "手动分组": "Manual grouping",
		  "清空当前 Preset 的全部组和已关闭工具（加载模式与压缩后保留保持不变）": "Clear all groups and disabled tools of the current Preset (loading mode and keep-after-compaction stay unchanged)",
		  "当前 Preset 没有可重置的配置": "The current Preset has nothing to reset",
		  "重置配置": "Reset config",
		  "把当前 Preset 的分组和已关闭工具复制到其他 Preset（加载模式不复制；压缩后保留会复制）": "Copy the current Preset's groups and disabled tools to other Presets (loading mode isn't copied; keep-after-compaction is)",
		  "当前 Preset 没有可复制的分组或已关闭工具": "The current Preset has no groups or disabled tools to copy",
		  "复制配置": "Copy config",
		  "工具总量": "Total tools",
		  "全部 {count} 个工具合计 {tokens} tok/轮（{unit}{constant}；全部常驻时）": "All {count} tools total {tokens} tok/turn ({unit}{constant}; with everything resident)",
		  "，含平台常数 {tokens} tok": ", including platform constant {tokens} tok",
		  "分组数量": "Groups",
		  "省 {tokens} tok": "saves {tokens} tok",
		  "其中 {groups} 个按需组收起：组内工具合计 {tokens} tok − 关闭态目录行 {catalog} tok = 净省 {savings} tok/轮": "Of which {groups} on-demand groups are collapsed: group tools total {tokens} tok − catalog line when off {catalog} tok = net saving {savings} tok/turn",
		  "常驻工具": "Resident tools",
		  "未分组或常驻组内且未关闭的 {count} 个工具每轮常驻 {tokens} tok": "The {count} tools that are ungrouped or in a resident group and not disabled cost {tokens} tok per turn",
		  "按需工具": "On-demand tools",
		  "按需组内 {count} 个工具合计 {tokens} tok；收起后仍会注入目录行 {catalog} tok，实际净省见「分组数量」卡": "{count} tools in on-demand groups total {tokens} tok; a catalog line of {catalog} tok is still injected when collapsed — see the \"Groups\" card for the actual net saving",
		  "已关闭工具": "Disabled tools",
		  "已关闭的 {count} 个工具关闭可省 {tokens} tok/轮": "Turning off the {count} disabled tools saves {tokens} tok/turn",
		  "平台常数": "Platform constant",
		  "固定/轮": "fixed/turn",
		  "每轮与工具选择无关的固定开销 {tokens} tok：run_code 调用声明、PTC 指令段、SDK 渲染脚手架与目录工具（tool_list）等。收起或关闭工具都省不掉它": "Fixed overhead per turn that doesn't depend on tool selection: {tokens} tok — the run_code call declaration, the PTC instruction section, the SDK rendering scaffolding, and the catalog tool (tool_list). Collapsing or disabling tools can't remove it.",
		  "搜索工具名、描述或组名": "Search tool name, description, or group name",
		  "策略里有已不存在的关闭项：": "The policy has disabled entries that no longer exist: ",
		  "清除": "Clear",
		  "没有符合筛选的按需组。": "No on-demand groups match the filter.",
		  "工具管理": "Tool manager"
		};
		const RU = {
		  "未命名分组": "Группа без названия",
		  "未配置的模型": "Модель не настроена",
		  "「{model} · 推理 {effort}」": "«{model} · рассуждение {effort}»",
		  "「{model}」": "«{model}»",
		  "当前配置文件不可写，不能保存。": "Текущий файл конфигурации недоступен для записи, сохранить нельзя.",
		  "正在处理上一个请求，请稍后再保存。": "Обрабатывается предыдущий запрос, сохраните позже.",
		  "自动分组正在进行，请等它结束后再保存。": "Идёт автоматическая группировка, дождитесь её завершения и сохраните.",
		  "没有需要保存的修改。": "Нет изменений для сохранения.",
		  "估算不可用（4 字符/token）": "Оценка недоступна (4 символа/token)",
		  "估算（4 字符/token）": "Оценка (4 символа/token)",
		  "分组 {index}": "Группа {index}",
		  "处理中…": "Обработка…",
		  "知道了": "Понятно",
		  "关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组默认隐藏、模型要先调用 tool_list 打开所在组才能使用，关闭组整组不声明；组内成员还可以单独禁用。": "После отключения инструмент сразу скрывается от модели. Группа может быть постоянной, по требованию или отключённой: постоянная группа объявляется напрямую, группа по требованию по умолчанию скрыта — чтобы воспользоваться её инструментами, модель должна сначала вызвать tool_list и открыть группу, а отключённая группа не объявляется целиком; кроме того, отдельных участников группы можно отключать по отдельности.",
		  "tool_list 只在当前 Preset 有有效按需组时才出现（保存后从下一个模型步骤生效），没有有效按需组时模型看不到它；它由插件自动管理，不出现在本页工具目录中，也不能在这里开关或分组。": "tool_list появляется только тогда, когда в текущем Preset есть действующая группа по требованию (после сохранения изменение применяется со следующего шага модели); если действующих групп по требованию нет, модель его не видит. Он управляется плагином автоматически, не отображается в каталоге инструментов на этой странице, и его нельзя здесь включать, отключать или группировать.",
		  "关掉后立刻对模型隐藏。分组可设为常驻、按需或关闭：常驻组直接声明，按需组只声明组名与描述、组内工具不单独声明，模型用 tool_find 读取整组用法后可直接按名调用；关闭组整组不声明，组内成员还可以单独禁用。": "После отключения инструмент сразу скрывается от модели. Группа может быть постоянной, по требованию или отключённой: постоянная группа объявляется напрямую, для группы по требованию объявляются только имя и описание, а инструменты группы не объявляются по отдельности — прочитав использование всей группы через tool_find, модель может вызывать их напрямую по имени; отключённая группа не объявляется целиком, кроме того, отдельных участников группы можно отключать по отдельности.",
		  "tool_find 由插件自动注册，不出现在本页目录中，也不能在这里开关或分组；它只在当前 Preset 有有效按需组时出现。": "tool_find регистрируется плагином автоматически, не отображается в каталоге на этой странице, и его нельзя здесь включать, отключать или группировать; он появляется только тогда, когда в текущем Preset есть действующая группа по требованию.",
		  "注意：部分供应商会限制工具调用名，此时 MCP 按需模式无法正常调用组内工具，请改用「默认」加载模式。": "Внимание: некоторые провайдеры ограничивают имена вызовов инструментов; в этом случае режим MCP по требованию не может нормально вызывать инструменты группы — переключитесь на режим загрузки «По умолчанию».",
		  "默认：组内工具平时不声明；模型用 tool_list({ group }) 打开一组后，这组工具才进入工具表。": "По умолчанию: инструменты группы обычно не объявляются; только после того как модель откроет группу через tool_list({ group }), инструменты этой группы попадают в таблицу инструментов.",
		  "MCP 按需：组内工具始终不进工具表；模型用 tool_find({ group }) 看整组参数，随时能按名字直接调用。": "MCP по требованию: инструменты группы никогда не попадают в таблицу инструментов; модель смотрит параметры всей группы через tool_find({ group }) и в любой момент может вызвать их напрямую по имени.",
		  "注意：MCP 按需依赖模型能够直接发出未声明的工具名。部分供应商会限制工具调用名（例如 OpenCode Go），模型只能反复调用 tool_find，无法真正调用组内工具；遇到这种情况请改用「默认」加载模式。": "Внимание: режим MCP по требованию основан на том, что модель может напрямую отправлять имена необъявленных инструментов. Некоторые провайдеры ограничивают имена вызовов инструментов (например, OpenCode Go), и модель может лишь раз за разом вызывать tool_find, но не вызывать инструменты группы по-настоящему; в этом случае переключитесь на режим загрузки «По умолчанию».",
		  "默认全部保留：会话压缩不会改变已经打开的按需组。": "По умолчанию сохраняются все: сжатие сессии не меняет уже открытые группы по требованию.",
		  "填一个数字后，每次会话压缩成功结束（自动压缩或 /compact）时，只保留最近使用的 N 个已打开的按需组，其余重新收起；模型可以再用 tool_list 打开。": "Если указать число, то при каждом успешном завершении сжатия сессии (автоматическое сжатие или /compact) сохраняются только N последних использованных открытых групп по требованию, остальные снова сворачиваются; модель может открыть их заново через tool_list.",
		  "「最近使用」只看上一次压缩之后到这一次压缩之间的区间：组内工具有过成功调用，或组在此期间被打开/重新打开；只是闲置跨过压缩的组会被关闭，若这一区间没有任何组被打开/使用，压缩后可以一个组都不保留。压缩之后才打开的组不受这一次裁剪影响。": "«Последнее использование» учитывает только интервал от предыдущего сжатия до текущего: если у инструментов группы был успешный вызов или группа была открыта/переоткрыта в этом интервале, группа считается использованной; группы, которые просто простаивали и пересекли сжатие, закрываются; если в этом интервале ни одна группа не открывалась и не использовалась, после сжатия можно не сохранить ни одной группы. Группы, открытые уже после сжатия, под это усечение не попадают.",
		  "0 表示压缩后全部关闭；留空表示不限制。": "0 — после сжатия закрыть все; пустое поле — без ограничений.",
		  "只在「默认」加载模式下生效：MCP 按需模式没有打开状态。随页面「保存」写入。": "Действует только в режиме загрузки «По умолчанию»: в режиме MCP по требованию нет состояния открытия. Записывается при нажатии «Сохранить» на странице.",
		  "「自动分组」和「手动分组」里生成名称、描述时共用的模型，对所有 Preset 生效。": "Модель, общая для генерации имён и описаний в «Автоматической группировке» и «Ручной группировке»; действует для всех Preset.",
		  "默认就是 DSH 当前的默认模型及其推理强度；也可以换成任意已注册的 Provider + 模型，并单独选推理强度，「模型默认」表示不额外指定。": "По умолчанию используется текущая модель DSH по умолчанию и её уровень рассуждения; можно выбрать любой зарегистрированный Provider + модель и отдельно задать уровень рассуждения, «По умолчанию у модели» означает, что уровень не задаётся дополнительно.",
		  "所选模型已不可用（被删除或未配置）时，生成会回退到默认模型并明确提示，不会静默失败。": "Если выбранная модель стала недоступна (удалена или не настроена), генерация перейдёт к модели по умолчанию и явно об этом сообщит — тихого сбоя не будет.",
		  "改动立即写入配置文件，不需要再点「保存」。": "Изменения сразу записываются в файл конфигурации, нажимать «Сохранить» не нужно.",
		  "正在读取工具目录…": "Чтение каталога инструментов…",
		  "没有可用的 Agent Preset。": "Нет доступных Agent Preset.",
		  "确定重置当前 Preset 的配置吗？这会清空它的全部组和已关闭工具，加载模式与「压缩后保留」保持不变；只修改页面草稿，保存后生效。": "Сбросить конфигурацию текущего Preset? Это очистит все его группы и отключённые инструменты; режим загрузки и «Сохранение после сжатия» останутся прежними. Изменяется только черновик на странице, изменения вступят в силу после сохранения.",
		  "已重置当前 Preset 的配置（草稿）；点击保存后生效。": "Конфигурация текущего Preset сброшена (черновик); изменения вступят в силу после сохранения.",
		  "已将「{source}」的配置复制到 {targets}（草稿），请检查后保存。": "Конфигурация «{source}» скопирована в {targets} (черновик); проверьте и сохраните.",
		  "「{name}」": "«{name}»",
		  "、": ", ",
		  "所选 Preset 的配置已与当前 Preset 一致，没有产生修改。": "Конфигурация выбранного Preset уже совпадает с текущим Preset, изменений нет.",
		  "{count} 个 Preset 无变化。": "{count} Preset без изменений.",
		  "跳过 {count} 个无可用工具的分组：{groups}": "Пропущено {count} групп без доступных инструментов: {groups}",
		  "；": "; ",
		  "所选模式当前没有匹配到工具，请重新勾选。": "В выбранном режиме сейчас не найдено ни одного инструмента, отметьте их заново.",
		  "确认自动生成名称和描述": "Подтвердить автоматическую генерацию имени и описания",
		  "当前没有未分组且未关闭的工具。": "Сейчас нет инструментов без группы и не отключённых.",
		  "确认自动分组": "Подтвердить автоматическую группировку",
		  "超时时间必须是 5 到 600 之间的整数秒。": "Тайм-аут должен быть целым числом секунд от 5 до 600.",
		  "提示词不能为空，请输入有效提示词或点击重置为默认。": "Промпт не может быть пустым: введите корректный промпт или нажмите «Сбросить к промпту по умолчанию».",
		  "请至少勾选一个工具进行分组。": "Отметьте хотя бы один инструмент для группировки.",
		  "所选工具或分组草稿已经变化，请重新自动分组。": "Выбранные инструменты или черновик групп изменились, запустите автоматическую группировку заново.",
		  "自动分组已加入草稿；检查后请点击保存。": "Автоматическая группировка добавлена в черновик; проверьте результат и нажмите «Сохранить».",
		  "当前有未保存的修改，刷新会丢弃这些修改。确定继续吗？": "Есть несохранённые изменения; при обновлении они будут потеряны. Продолжить?",
		  "Preset “{preset}”中的已关闭工具“{tool}”落在分组“{group}”的匹配范围内。Preset 级已关闭工具不能与分组重叠，请从分组移除该工具或取消它的关闭状态。": "Отключённый на уровне Preset инструмент «{tool}» в Preset «{preset}» попадает в область совпадения группы «{group}». Отключённые на уровне Preset инструменты не могут пересекаться с группами: удалите этот инструмент из группы или снимите его отключение.",
		  "Preset “{preset}”中的工具“{tool}”重复属于分组：{groups}。每个工具只能属于一个分组。": "Инструмент «{tool}» из Preset «{preset}» входит сразу в несколько групп: {groups}. Каждый инструмент может входить только в одну группу.",
		  "Preset “{preset}”中的分组“{group}”没有可用工具。请为它选择至少一个工具，或删除该分组后再保存。": "В группе «{group}» Preset «{preset}» нет доступных инструментов. Выберите для неё хотя бы один инструмент или удалите группу, а затем сохраните.",
		  "已保存；运行中 Agent 将从下一个模型步骤应用新策略。": "Сохранено; работающий Agent применит новую политику со следующего шага модели.",
		  "PTC SDK 文本 ÷4": "Текст PTC SDK ÷4",
		  "工具 JSON ÷4": "JSON инструментов ÷4",
		  "勾选要常驻的工具；取消勾选或点「禁用」都不会向模型声明。": "Отметьте инструменты, которые должны быть постоянными; снятие отметки или нажатие «Отключить» означает, что они не будут объявлены модели.",
		  "整组关闭时不声明；切回「常驻 / 按需」后按这里的勾选恢复。": "При полном отключении группы ничего не объявляется; после переключения обратно на «Постоянная / По требованию» состав восстанавливается по отметкам здесь.",
		  "筛选后勾选要收进该组的工具。确定后会显示在按需里。": "Отфильтруйте и отметьте инструменты, которые нужно включить в эту группу. После подтверждения они появятся в группе по требованию.",
		  "常驻": "Постоянная",
		  "按需": "По требованию",
		  "插件按需": "По требованию плагина",
		  "插件按需工具": "Инструменты по требованию плагина",
		  "由插件按需加入：不在常驻工具表里，只在插件需要时出现": "Добавляется плагином по требованию: не в списке постоянных инструментов; появляется только когда нужен плагину",
		  "插件按需的 {count} 个工具只在插件需要时才加入当前 Agent（例如发现远端主机后）；不在常驻工具表里，合计 {tokens} tok": "Инструменты по требованию плагина в количестве {count} подключаются к текущему агенту только когда они нужны плагину (например, после обнаружения удалённого хоста); их нет в списке постоянных инструментов; всего {tokens} tok",
		  "关闭": "Отключена",
		  "收起": "Свернуть",
		  "展开": "Развернуть",
		  "没有描述": "Нет описания",
		  "常驻＝直接声明；按需＝tool_find 读取后按名调用；关闭＝整组不声明": "Постоянная = объявляется напрямую; по требованию = после чтения через tool_find вызывается по имени; отключена = группа не объявляется целиком",
		  "常驻＝直接声明；按需＝tool_list 打开后使用；关闭＝整组不声明": "Постоянная = объявляется напрямую; по требованию = используется после открытия через tool_list; отключена = группа не объявляется целиком",
		  "已关闭 {count} 个工具": "Отключено инструментов: {count}",
		  "估算（{unit}）：组内工具常驻 {tokens} tok/轮": "Оценка ({unit}): инструменты группы в постоянном режиме — {tokens} tok/ход",
		  "估算（{unit}）：组内工具 {schema} tok · 关闭时目录行 {catalog} tok · 收起净省 {net} tok/轮": "Оценка ({unit}): инструменты группы {schema} tok · строка каталога в отключённом состоянии {catalog} tok · чистая экономия при сворачивании {net} tok/ход",
		  "{count} 个工具": "Инструментов: {count}",
		  "编辑": "Изменить",
		  "删除": "Удалить",
		  "该工具由 Preset 级设置关闭": "Инструмент отключён настройкой уровня Preset",
		  "取消勾选＝在本组内禁用此工具": "Снять отметку = отключить этот инструмент в данной группе",
		  "估算（{unit}）：{tokens} tok/轮": "Оценка ({unit}): {tokens} tok/ход",
		  "无效空组：请编辑并选择至少一个可用工具，或删除该组。": "Пустая группа недопустима: измените её и выберите хотя бы один доступный инструмент либо удалите группу.",
		  "该工具由分组「{group}」控制，请在分组中调整": "Инструментом управляет группа «{group}», настраивайте его там",
		  "所属组：": "Группа:",
		  "估算（{unit}）：单工具常驻 {tokens} tok/轮": "Оценка ({unit}): один постоянный инструмент — {tokens} tok/ход",
		  "估算（{unit}）：已关闭，开启后常驻 {tokens} tok/轮": "Оценка ({unit}): отключён; после включения — {tokens} tok/ход",
		  "筛选并勾选需要分组的工具，发送给 {model} 进行聚类。": "Отфильтруйте и отметьте инструменты для группировки и отправьте их в {model} для кластеризации.",
		  "将所选工具的名称和描述发送给 {model}，并产生一次模型请求。": "Имена и описания выбранных инструментов будут отправлены в {model}; это создаст один запрос к модели.",
		  "（当前不可用）": "(сейчас недоступно)",
		  "生成模型": "Модель генерации",
		  "自动命名与自动分组共用的模型，默认是 DSH 当前的默认模型。选一个快速模型可以明显缩短生成时间。": "Модель, общая для автоматического именования и автоматической группировки; по умолчанию это текущая модель DSH по умолчанию. Быстрая модель заметно сокращает время генерации.",
		  "没有可用的默认模型": "Нет доступной модели по умолчанию",
		  "该模型的推理强度，这里显示的就是本次请求会发送的档位。": "Уровень рассуждения этой модели: здесь показан именно тот уровень, который будет отправлен в этом запросе.",
		  "推理强度": "Уровень рассуждения",
		  "该模型的推理强度。「默认」表示不额外指定，用模型（或 DSH 默认模型）本来的档位。": "Уровень рассуждения этой модели. «По умолчанию» означает, что уровень не задаётся дополнительно и используется собственный уровень модели (или модели DSH по умолчанию).",
		  "默认": "По умолчанию",
		  "读不到这个模型的推理强度列表，暂时不能指定。": "Не удалось прочитать список уровней рассуждения этой модели, поэтому пока его нельзя указать.",
		  "读不到该模型的推理强度": "Не удалось прочитать уровень рассуждения модели",
		  "保存失败：{error}": "Не удалось сохранить: {error}",
		  "生成时会自动回退到默认模型，并提示原因": "При генерации произойдёт автоматический откат к модели по умолчанию с пояснением причины",
		  "该模型当前不可用": "Модель сейчас недоступна",
		  "生成时会改用默认模型，并提示原因。": "При генерации будет использована модель по умолчанию с пояснением причины.",
		  "模型列表读取失败：{error}": "Не удалось прочитать список моделей: {error}",
		  "{name}：{message}": "{name}: {message}",
		  "有 {count} 个 Provider 的模型列表读取失败，未列出其模型。": "У {count} Provider не удалось прочитать список моделей, их модели не показаны.",
		  "筛选工具名或描述": "Фильтр по имени или описанию инструмента",
		  "全选当前筛选": "Выбрать все в текущем фильтре",
		  "清除当前筛选": "Сбросить текущий фильтр",
		  "已勾选 {selected} / {total} 个候选工具。自动分组会调用 {model}，结果仍可手动修改。": "Отмечено {selected} / {total} инструментов-кандидатов. Автоматическая группировка вызовет {model}, результат можно будет изменить вручную.",
		  "没有符合筛选的工具。": "Нет инструментов, подходящих под фильтр.",
		  "当前没有可分组的工具。": "Сейчас нет инструментов для группировки.",
		  "▾ 收起提示词": "▾ Свернуть промпт",
		  "▸ 预览与编辑提示词": "▸ Просмотр и редактирование промпта",
		  "已自定义（共 {count} 字符）": "Изменён вручную (символов: {count})",
		  "默认提示词（共 {count} 字符）": "Промпт по умолчанию (символов: {count})",
		  "已修改": "Изменён",
		  "重置为默认提示词": "Сбросить к промпту по умолчанию",
		  "提示词内容...": "Текст промпта...",
		  "超时时间": "Тайм-аут",
		  "秒（5–600）": "секунд (5–600)",
		  "取消": "Отмена",
		  "确认执行": "Подтвердить",
		  "新建分组": "Создать группу",
		  "编辑分组": "Изменить группу",
		  "名称（模型用这个打开）": "Имя (по нему модель открывает группу)",
		  "生成中…": "Генерация…",
		  "自动生成名称和描述": "Автоматически сгенерировать имя и описание",
		  "加载": "Загрузить",
		  "描述（可选）": "Описание (необязательно)",
		  "以下工具已关闭或属于其他分组，不能加入当前组：{tools}。请取消选择。": "Следующие инструменты отключены или относятся к другим группам и не могут быть добавлены в текущую группу: {tools}. Снимите выбор.",
		  "已选 {count} 个工具。自动生成会调用 {model}，结果仍可手动修改。": "Выбрано инструментов: {count}. Автоматическая генерация вызовет {model}, результат можно будет изменить вручную.",
		  "已选 {count} 个工具，其中 {disabled} 个禁用。自动生成会调用 {model}，结果仍可手动修改。": "Выбрано инструментов: {count}, из них отключено: {disabled}. Автоматическая генерация вызовет {model}, результат можно будет изменить вручную.",
		  "每组至少需要一个未禁用的工具。": "Каждой группе нужен хотя бы один включённый инструмент.",
		  "已关闭": "Отключён",
		  "禁用": "Отключить",
		  "其他组": "Другая группа",
		  "取消禁用": "Включить",
		  "这个 Preset 当前没有可见工具。": "В этом Preset сейчас нет видимых инструментов.",
		  "确定": "ОК",
		  "自动分组预览": "Предпросмотр автоматической группировки",
		  "确认后只加入页面草稿，仍需点击保存。": "После подтверждения изменения попадут только в черновик на странице; их всё равно нужно сохранить.",
		  "保持常驻、未归组：": "Останутся постоянными без группы:",
		  "确认加入草稿": "Добавить в черновик",
		  "复制当前 Preset 配置": "Скопировать конфигурацию текущего Preset",
		  "将当前 Preset 的全部组和已关闭工具复制到勾选的 Preset；每组加载方式与组内禁用会随组一起复制，加载模式不跟随复制，「压缩后保留最近使用的按需组」会随分组一起复制；只改页面草稿，保存后生效。": "Копирует все группы и отключённые инструменты текущего Preset в отмеченные Preset; способ загрузки каждой группы и отключения внутри групп копируются вместе с группами, режим загрузки не копируется, «Сохранять последние использованные группы по требованию после сжатия» копируется вместе с группами; изменяется только черновик на странице, в силу вступает после сохранения.",
		  "源 Preset「{source}」（加载模式：{mode}）：{groups} 个组、{disabled} 个已关闭工具。勾选的目标 Preset 现有分组和关闭项将被整份覆盖，加载模式不变，「压缩后保留」跟随源 Preset。": "Исходный Preset «{source}» (режим загрузки: {mode}): групп — {groups}, отключённых инструментов — {disabled}. Существующие группы и отключения у отмеченных целевых Preset будут полностью перезаписаны, режим загрузки не изменится, «Сохранение после сжатия» наследуется от исходного Preset.",
		  "MCP 按需": "MCP по требованию",
		  "全选可复制项": "Выбрать все доступные для копирования",
		  "清空": "Очистить",
		  "已选 {selected} / {total} 个 Preset": "Выбрано {selected} / {total} Preset",
		  "工具目录读取失败，暂不能复制": "Не удалось прочитать каталог инструментов, копирование пока недоступно",
		  "现有 {currentGroups} 个组 / {currentDisabled} 个关闭项 → 将复制 {newGroups} 个组 / {newDisabled} 个关闭项{skipped}；加载模式保持「{mode}」；压缩后保留 {keep}{empty}": "Сейчас: групп — {currentGroups} / отключений — {currentDisabled} → будет скопировано: групп — {newGroups} / отключений — {newDisabled}{skipped}; режим загрузки сохранится «{mode}»; после сжатия сохранять — {keep}{empty}",
		  "；跳过 {count} 个组：{groups}": "; пропущено {count} групп: {groups}",
		  "{count} 个": "{count} шт.",
		  "全部": "Все",
		  "；目标没有可见工具，复制后配置为空": "; у целевого Preset нет видимых инструментов, после копирования конфигурация будет пустой",
		  "不可用": "Недоступно",
		  "没有其他可复制的 Preset。": "Нет других Preset для копирования.",
		  "提示：分组按目标 Preset 实际拥有的工具裁剪；整组都没有可用工具时会自动跳过。": "Подсказка: группы обрезаются по инструментам, которые фактически есть у целевого Preset; если во всей группе нет доступных инструментов, она пропускается автоматически.",
		  "复制到 {count} 个 Preset": "Скопировать в {count} Preset",
		  "Agent 工具管理": "Управление инструментами Agent",
		  "按每个 Agent 预设开关工具。点「手动分组」把工具整理成常驻、按需或关闭组：常驻组直接可用，按需组平时模型看不到、需要时先查目录再打开，关闭组整组不声明。": "Включайте и отключайте инструменты для каждого пресета Agent. Нажмите «Ручная группировка», чтобы разложить инструменты на постоянные группы, группы по требованию и отключённые: постоянные группы доступны сразу, группы по требованию обычно не видны модели — при необходимости она сначала просматривает каталог, а затем открывает их; отключённые группы не объявляются целиком.",
		  "刷新": "Обновить",
		  "把当前草稿写入配置文件": "Записать текущий черновик в файл конфигурации",
		  "保存": "Сохранить",
		  "有未保存的修改。请点击保存；刷新或离开页面前系统会提醒你。": "Есть несохранённые изменения. Нажмите «Сохранить»; перед обновлением или уходом со страницы система предупредит вас.",
		  "这条错误来自 Preset “{preset}”，不是当前显示的 “{current}”。": "Эта ошибка относится к Preset «{preset}», а не к отображаемому сейчас «{current}».",
		  "切换到它": "Переключиться на него",
		  "配置文件：": "Файл конфигурации:",
		  " · 默认": " · по умолчанию",
		  " · 用户": " · пользовательский",
		  " · 保存失败": " · не удалось сохранить",
		  "{name} · {count} 个工具{suffix}": "{name} · инструментов: {count}{suffix}",
		  "本 Preset 走 PTC：工具以一份生成的 TypeScript SDK 注入系统提示词，token 按该文本 ÷4 估算（含 run_code 调用声明、PTC 指令段与 SDK 脚手架）": "Этот Preset использует PTC: инструменты внедряются в системный промпт в виде сгенерированного TypeScript SDK, а token оцениваются по этому тексту ÷4 (включая объявление вызова run_code, раздел инструкций PTC и каркас SDK)",
		  "本 Preset 走原生 tool-calling：工具以 JSON schema 随请求发送，token 按 JSON ÷4 估算": "Этот Preset использует нативный tool-calling: инструменты отправляются вместе с запросом в виде JSON schema, а token оцениваются как JSON ÷4",
		  "原生": "Нативный",
		  "加载模式": "Режим загрузки",
		  "加载模式说明": "Описание режима загрузки",
		  "压缩后保留最近使用的按需组": "Сохранять последние использованные группы по требованию после сжатия",
		  "压缩后保留说明": "Описание сохранения после сжатия",
		  "压缩后保留最近使用的按需组数量": "Сколько последних использованных групп по требованию сохранять после сжатия",
		  "留空＝全部保留；0＝压缩后全部关闭；N＝只保留最近使用的 N 个": "Пусто = сохранять все; 0 = после сжатия закрыть все; N = сохранять только N последних использованных",
		  "留空＝全部保留": "Пусто = сохранять все",
		  "工具目录": "Каталог инструментов",
		  "工具目录说明": "Описание каталога инструментов",
		  "用 {model} 对未分组且未关闭的工具进行聚类": "Кластеризация инструментов без группы и не отключённых с помощью {model}",
		  "没有可自动分组的工具": "Нет инструментов для автоматической группировки",
		  "自动分组中…": "Идёт автоматическая группировка…",
		  "自动分组": "Автоматическая группировка",
		  "手动分组": "Ручная группировка",
		  "清空当前 Preset 的全部组和已关闭工具（加载模式与压缩后保留保持不变）": "Очистить все группы и отключённые инструменты текущего Preset (режим загрузки и сохранение после сжатия останутся прежними)",
		  "当前 Preset 没有可重置的配置": "У текущего Preset нет конфигурации для сброса",
		  "重置配置": "Сбросить конфигурацию",
		  "把当前 Preset 的分组和已关闭工具复制到其他 Preset（加载模式不复制；压缩后保留会复制）": "Копировать группы и отключённые инструменты текущего Preset в другие Preset (режим загрузки не копируется; сохранение после сжатия копируется)",
		  "当前 Preset 没有可复制的分组或已关闭工具": "У текущего Preset нет групп или отключённых инструментов для копирования",
		  "复制配置": "Копировать конфигурацию",
		  "工具总量": "Объём инструментов",
		  "全部 {count} 个工具合计 {tokens} tok/轮（{unit}{constant}；全部常驻时）": "Все {count} инструментов вместе: {tokens} tok/ход ({unit}{constant}; если все постоянные)",
		  "，含平台常数 {tokens} tok": ", включая платформенную константу {tokens} tok",
		  "分组数量": "Количество групп",
		  "省 {tokens} tok": "Экономия {tokens} tok",
		  "其中 {groups} 个按需组收起：组内工具合计 {tokens} tok − 关闭态目录行 {catalog} tok = 净省 {savings} tok/轮": "Из них свёрнуто групп по требованию — {groups}: инструменты групп вместе {tokens} tok − строка каталога в отключённом состоянии {catalog} tok = чистая экономия {savings} tok/ход",
		  "常驻工具": "Постоянные инструменты",
		  "未分组或常驻组内且未关闭的 {count} 个工具每轮常驻 {tokens} tok": "Инструменты без группы или в постоянных группах, не отключённые ({count}), постоянно занимают {tokens} tok за ход",
		  "按需工具": "Инструменты по требованию",
		  "按需组内 {count} 个工具合计 {tokens} tok；收起后仍会注入目录行 {catalog} tok，实际净省见「分组数量」卡": "Инструменты в группах по требованию ({count}) вместе: {tokens} tok; после сворачивания всё равно внедряется строка каталога {catalog} tok; фактическую чистую экономию см. в карточке «Количество групп»",
		  "已关闭工具": "Отключённые инструменты",
		  "已关闭的 {count} 个工具关闭可省 {tokens} tok/轮": "Отключённые инструменты ({count}) дают экономию {tokens} tok/ход",
		  "平台常数": "Платформенная константа",
		  "固定/轮": "Фикс./ход",
		  "每轮与工具选择无关的固定开销 {tokens} tok：run_code 调用声明、PTC 指令段、SDK 渲染脚手架与目录工具（tool_list）等。收起或关闭工具都省不掉它": "Фиксированные затраты за ход, не зависящие от выбора инструментов: {tokens} tok — объявление вызова run_code, раздел инструкций PTC, каркас рендеринга SDK и инструменты каталога (tool_list) и т. п. Их не сэкономить ни сворачиванием, ни отключением инструментов",
		  "搜索工具名、描述或组名": "Поиск по имени инструмента, описанию или имени группы",
		  "策略里有已不存在的关闭项：": "В политике есть отключения для уже не существующих элементов:",
		  "清除": "Очистить",
		  "没有符合筛选的按需组。": "Нет групп по требованию, подходящих под фильтр.",
		  "工具管理": "Управление инструментами"
		};
		// Host notices carry a source key too: the banner must follow the UI
		// language even though the Host assembled the message without one.
		Object.assign(EN, {
			"会话「{session}」在 agent preset 注册表重载后丢失了 preset {preset} 提供的工具，插件没能自动重新挂载（旧注册表的绑定句柄已随实例销毁，或该 preset 已不存在）。需要重启 DSH（托盘图标 →「退出 DeepSeek Harness」→ 重新打开）才能恢复这些工具；切换会话无效。": "Session \"{session}\" lost the tools provided by preset {preset} after the agent preset registry reloaded. The plugin could not re-attach them automatically (the old registry's binding handles were destroyed with the instance, or the preset no longer exists). Restart DSH (tray icon → \"Quit DeepSeek Harness\" → reopen) to restore these tools; switching sessions will not help.",
			"agent preset 注册表刚被重载：会话「{session}」的 preset {preset} 绑定失效，插件会在该会话下一次对话前自动重新挂载（不需要重启）。如果下一步工具仍然缺失，这里会出现一条需要重启 DSH 的提示。": "The agent preset registry was just reloaded: the preset {preset} binding for session \"{session}\" is no longer valid. The plugin will re-attach automatically before the session's next turn (no restart needed). If the tools are still missing on the next step, a notice asking you to restart DSH will appear here.",
		});
		Object.assign(RU, {
			"会话「{session}」在 agent preset 注册表重载后丢失了 preset {preset} 提供的工具，插件没能自动重新挂载（旧注册表的绑定句柄已随实例销毁，或该 preset 已不存在）。需要重启 DSH（托盘图标 →「退出 DeepSeek Harness」→ 重新打开）才能恢复这些工具；切换会话无效。": "Сеанс «{session}» потерял инструменты, предоставленные preset {preset}, после перезагрузки реестра agent preset. Плагину не удалось автоматически подключить их заново (привязки старого реестра уничтожены вместе с экземпляром, или preset больше не существует). Перезапустите DSH (значок в трее → «Выход из DeepSeek Harness» → открыть снова), чтобы восстановить эти инструменты; переключение сеансов не поможет.",
			"agent preset 注册表刚被重载：会话「{session}」的 preset {preset} 绑定失效，插件会在该会话下一次对话前自动重新挂载（不需要重启）。如果下一步工具仍然缺失，这里会出现一条需要重启 DSH 的提示。": "Реестр agent preset только что был перезагружен: привязка preset {preset} для сеанса «{session}» недействительна. Плагин автоматически подключит её заново перед следующим ходом сеанса (перезапуск не требуется). Если на следующем шаге инструменты всё ещё отсутствуют, здесь появится уведомление с просьбой перезапустить DSH.",
		});
		const ZH = Object.fromEntries([...new Set([...Object.keys(EN), ...Object.keys(RU)])].map((key) => [key, key]));

		function apply(ctx) {
			installCss();
			// The locale service is what makes the language row switch this page.
			// Registering the dictionaries here (rather than at module load) keeps
			// the plugin disposable: the effect's disposer removes every locale it
			// added when the plugin unloads.
			if (ctx.locale && typeof ctx.locale.register === "function") {
				// Reset on unload: a reloaded copy must not keep translating
				// through the service instance its predecessor was bound to.
				ctx.effect(() => {
					boundTranslate = ctx.locale.bind(LOCALE_NS);
					return () => { boundTranslate = null; activeLocale = "zh"; };
				}, "tool-manager: locale binding");
				ctx.effect(() => {
					try {
						return ctx.locale.register(LOCALE_NS, { zh: ZH, en: EN, ru: RU });
					} catch (error) {
						// A duplicate (namespace, locale) pair throws. Two live copies
						// of this plugin would hit that; the page must still mount, so
						// keep rendering through whichever dictionaries are installed.
						console.error("tool-manager: locale dictionaries not registered", error);
						return () => {};
					}
				}, "tool-manager: locale dictionaries");
				const syncLocale = () => { activeLocale = ctx.locale.getSnapshot().active || "zh"; };
				ctx.effect(() => ctx.locale.subscribe(syncLocale), "tool-manager: locale sync");
				syncLocale();
			}
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "tool-manager",
				order: 25,
				label: () => tr("工具管理"),
				locale: LOCALE_NS,
			}, ToolManagerSection));
			// Outside the settings page on purpose: a lost tool set has to reach the
			// reader wherever they are, not only if they open this plugin's section.
			ctx.slots.inject("shell.overlay", () => ctx.slots.register({
				name: "shell.overlay",
				id: "tool-manager.notices",
				locale: LOCALE_NS,
			}, ToolManagerNotices));
		}

		exports.apply = apply;
		exports.inject = inject;
		// Locale plumbing, exported for unit tests. DSH only consumes
		// apply/inject, so this does not widen the client plugin contract.
		exports.tr = tr;
		exports.EN = EN;
		exports.RU = RU;
		exports.ZH = ZH;
		// Pure policy projection, exported for unit tests. DSH only consumes
		// apply/inject, so this does not widen the client plugin contract.
		exports.copyPresetPolicy = copyPresetPolicy;
		exports.copiedDraftPolicy = copiedDraftPolicy;
		exports.resetPresetPolicy = resetPresetPolicy;
		// Generation-model projections, exported for unit tests: the persisted
		// payload, the picker's value codec, the effective selection the picker
		// shows, and the label the dialogs print.
		exports.settingsPayload = settingsPayload;
		exports.generationPayload = generationPayload;
		exports.effectiveGenerationModel = effectiveGenerationModel;
		exports.isDefaultSelection = isDefaultSelection;
		exports.carryReasoningEffort = carryReasoningEffort;
		exports.generationModelValue = generationModelValue;
		exports.parseGenerationModelValue = parseGenerationModelValue;
		exports.generationTargetLabel = generationTargetLabel;
		exports.findModelEntry = findModelEntry;
		// Save-guard projections, exported for unit tests. The button's disabled
		// state and the error banner both used to hide which Preset or which
		// condition was involved; these make that answerable without a DOM.
		exports.saveBlockReason = saveBlockReason;
		exports.errorPresetId = errorPresetId;
		exports.estimateToolTokens = estimateToolTokens;
		exports.estimateToolsTokens = estimateToolsTokens;
		exports.estimateGroupTokens = estimateGroupTokens;
		exports.presetTokenStats = presetTokenStats;
		exports.formatTokenCount = formatTokenCount;
		return module.exports;
	},
});
