# DSH Tool Manager Plugin

[中文](README.md) | **English**

A simple, easy-to-use tool manager for DeepSeek Harness (DSH).

**Compatible with DSH `>=0.3.0-rc.1 <0.5.0-0`.** Stay on `1.6.0` for 0.2.x, and on `1.2.11` for anything older.

It helps you:

- turn tools on or off per Agent Preset;
- organize related tools into groups;
- load low-frequency tools on demand, much like a Skill;
- estimate the resident token cost of every tool and group, and see how much collapsing a group saves;
- reduce the number of tools the model sees at once, so the tool list stays clear and the context stays small.

![DSH Tool Manager page](docs/images/tool-manager-en.png)

## Features

### Interface language

The settings page and the notice banners follow **Settings → General → Language** and support **中文, English, Русский**. Auto-naming and auto-grouping ask the model for group names and descriptions in the current interface language, and generation failures, timeouts and registry-reload notices come back in the page language too. Chinese stays the source language; a missing translation falls back to English, then to Chinese.

### Turning tools on or off

The Web UI lets you control whether each tool is available.

A disabled tool is hidden from the model's tool list and cannot be called by the current Agent.

> DSH `0.2.2` changed the prompt-assembly interface, so the plugin now filters the tool set of every step: whether a tool is registered by a Preset, by MCP or by a plugin into the Agent's own scope, a disabled tool — or one collapsed into an on-demand group — never reaches the model's tool list and cannot be called. DSH `0.3.0` replaced the executor with a root tool registry, so the plugin projects 0.3's `ToolsService.getAll()` / `ToolStep` / PTC `bindings()` / `renderSdk()` back onto the same policy through a feature-detecting compatibility layer, keeping 0.2.x and 0.3.x behaviour identical. DSH `0.4.0` keeps the same root tool registry and `PromptPresentation` interfaces (the PTC `tools:sdk` section is now split per tool but is still produced by `renderSdk()`), so the compatibility layer needs no new branch.

The prompt sections that introduce those tools disappear with them: per-tool sections `tool:<name>`, sections registered by family name (`tool:jobs`, `tool:goal`, `tool:session-query`, `tool:pty`, `tool:schedule`), the MCP server's own section (`mcp:<server>`), and the `mcp-resource-servers` resource hint. The unit of judgement is the tool family: a section stays while any tool in its family is available and is removed only when the whole family is hidden. Family sections are attributed to the tools the plugin entry that registered the section declares and registers; when the default Preset mounted before this plugin, that attribution is recovered exactly from the callback/effect order of the surviving Cordis fibers and the module's function declarations, and if the default Preset mounts after this plugin starts, it is lazily recovered on the next prompt assembly that sees the layer change. The plugin never reads section bodies and keeps no fixed tool list. Folding is decided per Preset policy, so it also applies in sessions where the tool surface was already trimmed upstream, such as delegated subagents.

Different Agent Presets can use different tool configurations.

> The page lists only the tools a Preset can actually get. For example, the built-in `chat` Preset's `tool-registry-native` `allow` list admits only `web_search` and `web_fetch`, so the settings page shows just those two tools and does not count the rest of the deployment inventory toward its catalog.

### Tool groups

You can put tools with similar purposes into one group, for example:

- GitHub tools
- File handling
- Web search
- Image generation
- Data analysis

A group can be filled by picking tools by hand, or you can let the model generate the groups, names and descriptions. Before the request you can preview, edit or reset the prompt. Every group can be set to **Resident** (members are declared directly), **On-demand** (the default — available once `tool_list` opens it) or **Off** (the whole group is not declared; switching back restores it), and individual members can be disabled inside the group.

### The model behind auto-naming and auto-grouping

Auto-naming and auto-grouping only cluster tools and print JSON, so they do not need a strong conversational model. Every dialog that spends a request carries a **Generation model** and a **Reasoning effort** dropdown on one line, and both are editable in place:

- the auto-group confirmation dialog and the manual-grouping dialog (where names and descriptions are generated) each have a row, and they change the same setting;
- by default it is DSH's current default model (marked `· default` in the dropdown), matching earlier releases; pick any other model to replace it, and picking that default model again hands the choice back to the plugin;
- the reasoning effort is a separate choice and can be set even on the default model: the plugin still follows DSH's default model, it just replaces that one effort level;
- the setting is global to every Preset and is written to the config file immediately, so the page's **Save** button (which saves per-Preset groups) is not needed;
- if the chosen model is deleted or unconfigured, generation falls back to the default model and says why instead of failing silently.

### Copying a configuration across Presets

**Copy config** in the tool-catalog panel lets you tick one or more other Agent Presets and copy the current Preset's groups and disabled-tool list onto them. The target's existing configuration is replaced wholesale; members are trimmed to the tools the target actually has, each group's `loading` and in-group `disabled` travel with the group, and a group with no available tool is skipped with a note. The loading mode (Default / MCP on-demand) is not copied — each target keeps its own — while "keep on-demand groups after compaction" is policy rather than loading mode and travels with the source. Copying only writes the page draft; you still have to click **Save**.

**Reset config** on the same row clears every group and disabled tool of the current Preset, restoring it to all-tools-resident and ungrouped while keeping the loading mode and the compaction setting. Reset also only touches the page draft and takes effect on **Save**.

### On-demand loading, Skill style

Tools placed in an on-demand group are not all present in the model's context by default.

The model normally sees only the group catalog; when the Preset has at least one valid on-demand group, it also sees a `tool_list` tool. The catalog lists how many tools each group holds and their full names, so the model can choose accurately. When a task needs a group's capability, the model can call:

```json
{
  "group": "GitHub tools"
}
```

The original tools in that group then become available for the current session and the model can use them.

On-demand loading behaves as follows:

- tools open per group, not one by one; resident groups are declared directly and off groups are not declared at all;
- every group must contain at least one currently available, non-disabled tool; an empty group cannot be saved and never enters the model catalog;
- a tool belongs to at most one group; grouped or disabled tools cannot join another group;
- once opened, a group stays available for the current session; after a DSH restart that resumes the same session, the open state is restored from the successful `tool_list` calls in that session;
- after a compaction, every opened group is kept by default. Below **Loading mode** the settings page accepts a number: on each successful compaction (automatic or `/compact`) only the N most recently used open groups survive and the rest collapse again, and the model can reopen them with `tool_list`. "Most recently used" only looks at the interval between the previous compaction and this one: a member was called successfully, or the group was opened/reopened during it. A group that merely sat idle across the compaction is collapsed, and if no group was opened or used in that interval the compaction may keep none. Empty = keep all, `0` = close everything after a compaction;
- other sessions are unaffected: a new session starts from the default hidden state, and a session forked from the current one inherits the groups opened before the fork point (that shared history already contains the successful `tool_list` calls) but not groups the parent opened afterwards;
- tools keep running under their original names and arguments;
- explicitly disabled tools are never revived by grouping; a group's `disabled` only affects that group, and a Preset-level `disabled` may not overlap a group's `patterns`.

### MCP-style on-demand loading (new mode)

At the top of the settings page a Preset's **Loading mode** can be switched to **MCP on-demand**, which produces the same lazy-loading shape as MCP servers such as magpie:

- tools fall into three tiers matching the group loading modes: **Resident** (ungrouped tools and resident-group members, full parameter schema), **On-demand** (on-demand group members, only the group name and description declared) and **Disabled** (Preset-level disable, off group, or in-group disable — not declared).
- Group members are **not declared individually** and can be called by their original names on providers that allow free tool names — MCP mode has no "open the group" step; `tool_find({ group })` only returns the full parameter schema of every tool in the group and changes no state.
- **Provider limits**: MCP on-demand relies on the model being able to emit tool names that were never declared. Some providers (OpenCode Go, for instance) restrict tool call names to declared tools, and there the model can only keep calling `tool_find` without ever reaching the group members; use the **Default** loading mode in that case.
- The hint is injected once when the group list (names and descriptions) changes, and costs nothing on every other step.
- Tool arguments are still validated by each tool's own schema, and guards, approvals, timeouts and telemetry are all native.
- **Both transports are supported**: under DSH 0.2.x, native tool-calling separates declaration from dispatch through the per-step set returned by `tools.resolve()`; under DSH 0.3.x / 0.4.x, `ToolsService.getAll()` filters declarations and the `ToolStep` execution boundary controls dispatch, while PTC's `bindings()` / `renderSdk()` separate in-program bindings from the SDK text. The `tools` namespace inside a PTC program is bound from the real schemas, so group members **are absent from the generated SDK text yet still bound in-program** (`await tools.name()` works, with real-schema validation and logging). Under either transport group members stay out of the tool list the model reads.
- PTC token figures still price "all tools resident", i.e. they assume every group member's full SDK block is in the text. The MCP projection is not actually written into the SDK, so PTC row values are an **upper bound**, not the real cost of MCP mode.

```json
{
  "presets": {
    "standard": {
      "mode": "mcp",
      "disabled": [],
      "groups": [
        { "name": "Browser", "description": "Web interaction", "patterns": ["dsh_browser_*"] }
      ]
    }
  }
}
```

### Token cost estimate

The catalog estimates resident cost at DSH's **4 characters per token**:

- every tool row shows `~N tok`, the context its schema occupies per turn (a disabled tool shows its potential cost "when enabled");
- every valid on-demand group shows the net saving once collapsed: `member schemas − the catalog line still injected while closed`; hover for the schema / catalog / net breakdown;
- the five stat cards each carry a matching token figure: total tools → sum of all schemas, groups → saving from collapsing every on-demand group, resident tools → resident per turn, on-demand tools → schema total, disabled tools → saving from disabling; hover for the full definition (on-demand tools is the gross schema figure, groups is the net figure after subtracting the closed-state catalog line).

The same catalog is priced differently in **PTC mode**: tool definitions do not enter the request's `tools`; they are rendered as TypeScript SDK text in the system prompt, including each tool's `output` type. Pricing is then the rendered character count ÷4, a tool row shows that tool's own SDK member block (`renderSdk([tool]) − renderSdk([])`, within 2 tokens of a leave-one-out re-render per tool), and the fixed overhead independent of tool count (`run_code` declaration, PTC instruction section, `renderSdk([])` scaffolding, the filtered `tool_list` catalog line) is listed separately as a sixth card, **Platform constant**. The two measures cover two different texts and cannot be compared; the Preset card carries a `PTC` / `Native` badge and the unit note in its tooltip. Constants and rows are priced "all tools resident" (on-demand groups and disabled tools counted as enabled), as in 1.4.0. Pricing renders the whole book twice (once in full, once per tool), caches the result by executor and definition content, and stops rendering once definitions stop changing.

These are estimates for judging context pressure, not billing; non-ASCII text such as Chinese may cost more than the figure suggests. The page recomputes live from the current draft before saving.

## Installation

Requires DeepSeek Harness **`>=0.3.0-rc.1 <0.5.0-0`**, verified on **0.4.0-rc.1** and **0.3.0-rc.5**. The plugin keeps both the 0.2.x executor path and the 0.3.x root-registry compatibility layer, but its package manifest only admits 0.3.0-rc.1 up to (but not including) 0.5.0-0; 0.2.x users should use `1.6.0` and older DSH users `1.2.11`. DSH `0.3.0` onward requires Node.js `^24.22.3 || >=26.13.1`, so upgrade Node.js before upgrading DSH.

> When upgrading from DSH `0.2.1` to `0.2.2`, first remove the `tools.mode` setting or the `DSH_TOOLS_MODE` environment variable from the profile: `0.2.2` deleted that setting and keeping it makes DSH fail to start. This plugin does not use it.

### Option 1: install from the settings page (recommended)

Open **Settings → Plugins → Add plugin** and enter the package name:

```text
dsh-tool-manager
```

Click **Install**. The plugin declares `dsh.bundle`, so installation registers it as a bundle layer automatically. If downloads are slow in mainland China, switch the install source to the **Mainland China mirror**.

If the result says "installed, loads after the next start", restart DSH; if an **Enable now** button appears, you can also click it to skip the restart.

Then open the Web UI:

```text
http://127.0.0.1:3080
```

and go to:

**Settings → Tool manager**

### Option 2: command line

Desktop (Electron) users should use the `dsh` command that ships with the app (added to PATH during installation); it understands `--profile desktop`:

```bash
dsh plugin --profile desktop add dsh-tool-manager
dsh plugin --profile desktop list --depth 0
```

Restart the DSH profile afterwards.

Non-desktop profiles (`web` / `tui` / `headless`, or your own):

```bash
npx @deepseek-ai/dsh plugin --profile web add dsh-tool-manager
```

Then open the Web UI:

```text
http://127.0.0.1:3080
```

and go to:

**Settings → Tool manager**

Upgrade / uninstall:

```bash
dsh plugin --profile desktop update dsh-tool-manager
dsh plugin --profile desktop remove dsh-tool-manager
```

> `--dump-config` is refused on the `desktop` profile (Electron owns that profile), so verify composition with `dsh plugin --profile desktop list` or directly in the settings page.

## Usage

### 1. Pick an Agent Preset

Choose the Agent Preset to configure at the top of the page.

Every Preset has its own tool policy. Once configured, **Copy config** in the tool-catalog panel copies the whole policy (all groups and the disabled list) onto other Presets; each Preset still decides its own loading mode.

### 2. Turn tools on or off

Tick or untick tools in the catalog:

- ticked: the tool stays available;
- unticked: the tool is disabled.

Search and the status filters find tools quickly.

### 3. Create and edit groups

Click **Manual grouping**, then:

1. enter a group name;
2. enter an optional description;
3. choose the group's loading mode: **Resident** (members declared directly), **On-demand** (the default — used after `tool_list` opens it) or **Off** (the whole group is not declared; switching back to resident or on-demand restores it);
4. search and tick the tools to add;
5. for ticked tools you can press **Disable** to keep that tool closed inside this group;
6. click **OK**.

After confirming, the page keeps its current filter position instead of jumping to the on-demand view. A group row shows the three-state **Resident / On-demand / Off** dropdown; expanding the group shows member checkboxes that enable or disable each tool inside the group, with a badge reflecting the loading mode and disable state. A group needs at least one non-disabled tool.

You can also click **Auto-generate name and description** to have the model suggest one from the selected tools. Before running you can expand and edit this request's prompt, or reset it to the default built from the current selection. The dialog's **Generation model** can be switched to a fast model for this run.

### 4. Auto-group

After clicking **Auto-group** you can search and tick the tools to organize; the plugin only sends the selected tools that are neither grouped nor disabled.

The prompt can be previewed and edited before running; the default prompt tracks the selection live and a custom one can be reset in one click. Generated results appear in a preview first. Confirming only adds them to the page draft, never to the config file.

Both generation entry points state in their confirmation dialog which model and reasoning effort will be used, and offer the **Generation model** and **Reasoning effort** dropdowns in the same place: the default is DSH's current default model, and switching to a fast model such as flash / mini / haiku visibly shortens a whole batch; the reasoning effort shows the level actually in effect — the model's own when following the default model (Max here if you set Max), and picking one overrides it, while **Default** means "do not specify, let the model decide". Both are written to the config file immediately. If the chosen model has become unavailable, the run falls back to the default model and says why.

### 5. Reset, or copy to other Presets

Click **Reset config** and confirm to clear every group and disabled tool of the current Preset, restoring all tools resident and ungrouped; the loading mode is unchanged. Reset only edits the page draft, so **Save** is still required.

Click **Copy config** and the dialog lists the other available Agent Presets:

1. tick the target Presets that should receive the configuration;
2. review the per-target preview (how many groups and disabled entries will be copied, which groups lack tools and will be skipped, which loading mode the target keeps);
3. click **Copy to N Presets**.

The target's existing groups and disabled entries are replaced wholesale; each group's `loading` and in-group `disabled` travel with the group, and each target's loading mode (Default / MCP on-demand) is not copied and stays as it was. Copying only edits the current page draft; **Save** is still required to write the configuration.

### 6. Save

Once a tool switch or a group changes, the page shows "Unsaved changes".

Click **Save** to apply. Running Agents pick up the new policy from their next model step.

If you refresh or leave the site with unsaved changes, the plugin warns you so a draft is not lost by accident.

## Tool states

The page sorts tools into four states:

| State | Meaning |
| --- | --- |
| Resident | Declared directly in the model's tool list and callable; resident-group members are in this state too |
| On-demand | Hidden by default; the group must first be opened with `tool_list` (in MCP on-demand mode `tool_find` reads the schema) |
| Plugin on-demand | Only added to the current Agent when its plugin needs it (for example after a remote host is found); not in the resident tool list, and can still be grouped or toggled here |
| Disabled | Not shown to the model and not callable; off groups, in-group disables and Preset-level disables all land here |

The page also reports totals, group count, resident tools, on-demand tools, plugin on-demand tools and disabled tools.

## Configuration file

The configuration lives at:

```text
$DSH_HOME/tool-manager.json
```

Without `DSH_HOME` the default is:

```text
~/.dsh/tool-manager.json
```

The environment variable `DSH_TOOL_MANAGER_CONFIG` overrides the path.

Example:

```json
{
  "presets": {
    "standard": {
      "disabled": [
        "codex_image_generate"
      ],
      "groups": [
        {
          "name": "GitHub tools",
          "description": "Work with GitHub issues and repository content",
          "loading": "always",
          "patterns": [
            "mcp__github__create_issue",
            "mcp__github__list_issues",
            "mcp__github__delete_repo"
          ],
          "disabled": [
            "mcp__github__delete_repo"
          ]
        },
        {
          "name": "Browser automation",
          "description": "Whole group off; switch back to on-demand to restore",
          "loading": "off",
          "patterns": [
            "dsh_browser_navigate",
            "dsh_browser_screenshot"
          ]
        }
      ],
      "keepAfterCompaction": 3
    }
  },
  "generation": {
    "provider": "magpie",
    "model": "opencode-go/deepseek-v4.1-flash",
    "reasoningEffort": "low"
  }
}
```

A missing `loading` means `"ondemand"` and a missing `disabled` means an empty array; neither default is written back to the file. A group's `disabled` may only list tools matched by that group's `patterns` — out-of-range names are dropped on read. A Preset-level `disabled` may not overlap any group's `patterns`, and a tool-level disable is recorded only where it belongs. With `loading: "off"` the group's `disabled` list is preserved, and switching back to `always` / `ondemand` restores it.

`keepAfterCompaction` is a per-Preset compaction policy that only affects the default loading mode: omitted means a compaction leaves opened on-demand groups alone; `0` closes them all after every successful compaction; `N` keeps the N most recently used and collapses the rest (the model can reopen them with `tool_list`). "Most recently used" only covers the interval since the previous compaction: a member was called successfully, or the group was opened/reopened during it; a group that merely sat idle across the compaction is collapsed. Like the open state, it is replayed from the session log, so a restart that resumes the session gives the same result. MCP on-demand mode has no open state, so this setting does not apply.

`generation` is the model shared by auto-naming and auto-grouping; it is global, not per Preset. Omitting it keeps following DSH's current default model (the behaviour an older config file upgrades to); writing only `"reasoningEffort": "low"` still follows the default model but overrides its effort; omitting `reasoningEffort` while provider/model are fixed lets the model decide.

You normally do not need to edit this file by hand — the Web UI covers it.

## Caveats

- the plugin decides what the model can see and call;
- it does not stop the Cordis plugin or MCP server process behind a tool;
- changing the configuration never rewrites DSH's own Agent Preset files;
- opening a group only affects the current Agent session;
- **how this plugin divides work with official on-demand connectors (`load_tools`)**: official connectors that default to `toolLoading: 'on-demand'` (such as Tencent Docs) register only `mcp__<server>__load_tools` in the tool registry and let that loader pull chosen tools into the current session on demand. This plugin lists and groups only the `load_tools` entry tool itself (e.g. put `mcp__tencent-docs__load_tools` in an on-demand group so the model opens it with `tool_list` first and then calls `load_tools` itself). The tools offered or loaded by `load_tools` are **never listed in this plugin's management list — before or after loading — never enter `baseline`, and never get matched individually by group patterns or `tool_list`/`tool_find`**. Their visibility follows their `load_tools` loader: while `load_tools` is allowed, tools it has already loaded into this Agent pass straight through; whenever this plugin hides or disables `load_tools` (group closed — including after compaction when "keep most recently used on-demand groups after compaction" is `0`/`N` and collapses the group — group set to `off`, or `load_tools` disabled), **the tools that loader has loaded into this session are hidden and call-blocked alongside it**, and reopening the group with `tool_list` brings `load_tools` and those loaded tools back together (this plugin never calls `load_tools` on the model's behalf). Prompt sections tied to that on-demand server hide and restore with `load_tools` as well: the "On-demand tools from MCP server …" catalog, the `mcp:<server>` instructions section, and the connector's standalone `<server>` naming/connection notice (so the model is never told to ask the user to reconnect just because `load_tools` is grouped away). Ordinary `toolLoading: 'eager'` MCP servers still show and group all of their tools as usual;
- auto-naming and auto-grouping call the chosen generation model (DSH's current default model when none is chosen) and therefore spend one request; the confirmation dialog previews and edits the prompt and allows a 5–600 second timeout each, defaulting to 60 and 120 seconds. The plugin does not limit prompt/request-body size, tool or group count, name/description length, model output length or output tokens; the practical range is set by the current model, provider and runtime.

## Development

```bash
npm install
npm run build
npm test
```

## License

MIT
