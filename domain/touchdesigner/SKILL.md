---
name: touchdesigner
description: "Control a running TouchDesigner project from any MCP-capable agent via Derivative's official TDMCP server (beta, 26 tools) — inspect networks, create and wire operators, set parameters, sample live values, render previews, run Python."
version: 2.0.0
author: kshitijk4poor
license: MIT
metadata:
  hermes:
    tags: [TouchDesigner, MCP, TDMCP, creative-coding, real-time-visuals, generative-art, audio-reactive, VJ, installation, GLSL]
    related_skills: [native-mcp, ascii-video, manim-video]

---

# TouchDesigner via MCP (TDMCP)

Primary path: **TDMCP**, Derivative's official MCP server for TouchDesigner (public beta, announced
2026-09-25). It runs inside TouchDesigner as a `.tox`, on TD's bundled Python. No bridge process.
Sources: derivative.ca TDMCP beta post; github.com/TouchDesigner/TDMCP (README, `docs/`), read 2026-12-01.

## Critical rules

1. **Never guess parameter names or menu values.** Call `get_help` for the operator type first. It reads
   the running build, so it is right where training data is not.
2. **Start every session with `project_info`** (project, panes, server details).
3. **Read errors before continuing.** After any build step call `get_errors`; on a failure inspect the
   node with `get_operator_info` before trying again.
4. **Prefer the dedicated tools over `execute_code`.** Use `create_operator`, `build_network`, `wiring`,
   `set_parameters`. Fall back to Python only for logic no tool covers.
5. **Save before destructive work.** Call `save_project` before deleting, retyping or bulk-rebuilding.
   Each TDMCP change is also an undo step in TD.
6. **No absolute paths in script callbacks.** Use `me.parent()` / `scriptOp.parent()`.

## Requirements

- TouchDesigner **2025.33230 or newer** per the current README and release notes 1.1.58/1.1.59.
  (The 2026-09-25 announcement said 2025.33070+; the newer figure applies to current releases.)
- Beta tested on Windows 11 and macOS with TD 2025.33230.
- An MCP client: Claude Code is the most tested; Codex, Cursor, Antigravity and OpenCode are supported
  but tested less often.

## Setup

1. Download `tdmcp.tox` from https://github.com/TouchDesigner/TDMCP/releases and drag it into the
   project (the announcement says: into the project root).
2. On the component's **MCP** page turn on **Active**.
3. Pick your agent under **Install For**, leave **Install Scope** on **Local**, copy the command shown in
   **Add MCP** and run it in a terminal opened in the project folder.
4. Optional: pulse **Install Skills** (installs `td-`-prefixed skills from github.com/TouchDesigner/TDMCPSkills).
5. On first connection a consent panel inside TD names the client; allow it.

Transport is streamable HTTP. Default endpoint: `http://127.0.0.1:13316/mcp` (Port and Server Name are
settable on the MCP page; default name `touchdesigner`).

Manual registration (from `docs/setup-advanced.md`):

```bash
# Claude Code (local scope, as README; or --scope project)
claude mcp add --transport http --scope local touchdesigner http://127.0.0.1:13316/mcp
# Codex (global)
codex mcp add touchdesigner --url http://127.0.0.1:13316/mcp
# Antigravity (global)
agy mcp add touchdesigner http://127.0.0.1:13316/mcp
# OpenCode v1 (global)
opencode mcp add touchdesigner --url http://127.0.0.1:13316/mcp
```

Claude Code `.mcp.json` / Cursor `.cursor/mcp.json`:

```json
{ "mcpServers": { "touchdesigner": { "type": "http", "url": "http://127.0.0.1:13316/mcp" } } }
```

Codex `~/.codex/config.toml`:

```toml
[mcp_servers.touchdesigner]
url = "http://127.0.0.1:13316/mcp"
```

Any other client (e.g. Gemini CLI — no documented snippet; unverified): point it at the endpoint above as a
streamable-HTTP MCP server, using the client's own config syntax.

Connection notes:
- Use `127.0.0.1`, not `localhost`: the socket is IPv4-only.
- Two instances need distinct **Port** and **Server Name**; two components on one port fails silently.
- If the TouchDesigner plugin is already on your claude.ai account, don't also register port 13316, or
  every tool appears twice.
- Problems: check `logs/tdmcp_<port>.log` in the TDMCP state folder (Storage page → Open Folder).

## Tools (26)

| Group | Tools |
|---|---|
| Orient | `project_info` (first call), `list_operators`, `search_operators`, `get_operator_info`, `get_connections` |
| Learn | `get_help` (param names, types, menu values), `get_docs` (Python API + operator articles) |
| Parameters | `get_parameters`, `set_parameters`, `pulse_parameter`, `edit_custom_parameters` |
| Build | `create_operator`, `build_network` (create + wire several in one call), `wiring`, `edit_operator` (rename/copy/move/retype/flag/color), `reposition_operators`, `delete_operator`, `annotation` |
| DATs | `get_dat_content`, `set_dat_content` (optionally synced to a file on disk) |
| Verify | `get_errors`, `inspect_values` (channels, pixels, points, cells), `view_operator` (capture output as image), `get_cook_performance` |
| Escape hatch | `execute_code` (Python inside TD) |
| Persist | `save_project` |

Every tool returns structured errors (e.g. invalid menu value vs missing operator) — read them.
`get_docs` reads local or web docs per the **Docs Source** setting on the Docs page.

## Workflow

**0. Discover** — `project_info`; `list_operators` / `get_connections` on the target COMP; `get_help`
for every op type you plan to use; `get_docs` for unfamiliar Python API.

**1. Build** — `build_network` for a chain, or `create_operator` per node, then `wiring`.
Keep cleanup and creation in separate calls: destroying and recreating same-named nodes inside one
Python script causes "Invalid OP object" errors.

**2. Set parameters** — `set_parameters` with names from `get_help`. Expressions or modes the tool cannot
express go through `execute_code`, e.g.:

```python
op('/project1/shader').par.value0.expr = "absTime.seconds"
```

**3. Verify** — `get_errors` (operator and children), `view_operator` on the output, `inspect_values` for
live CHOP/TOP/SOP/POP/DAT data, `get_cook_performance` for slow nodes.

**4. Save** — `save_project` once it works.

Python patterns for `execute_code` (TD API; carried over from v1 of this skill, not re-verified):

```python
root = op('/project1')
nodes = [root.create(t, n).path for n, t in [('bg', noiseTOP), ('fx', levelTOP), ('out', nullTOP)]]
for a, b in zip(nodes, nodes[1:]):
    op(a).outputConnectors[0].connect(op(b).inputConnectors[0])

# Safe cleanup: snapshot the list, check validity
for c in list(root.children):
    if c.valid and c.name.startswith('tmp_'):
        c.destroy()
```

## TouchDesigner operating guidance

Carried over from v1 (validated by its author on TD 2025.32). Confirm parameter names with `get_help`.

**Operator families**

| Family | Colour | Examples (Python class) |
|---|---|---|
| TOP (images/GPU) | Purple | noiseTOP, glslTOP, compositeTOP, levelTOP, blurTOP, textTOP, nullTOP |
| CHOP (channels) | Green | audiofileinCHOP, audiospectrumCHOP, mathCHOP, lfoCHOP, constantCHOP |
| SOP (geometry) | Blue | gridSOP, sphereSOP, transformSOP, noiseSOP |
| DAT (text/tables) | White | textDAT, tableDAT, scriptDAT, webserverDAT |
| MAT (materials) | Yellow | phongMAT, pbrMAT, glslMAT, constMAT |
| COMP (containers) | Gray | geometryCOMP, containerCOMP, cameraCOMP, lightCOMP, windowCOMP |

**Network habits**
- Feedback TOP: point its `top` parameter at the source rather than wiring it. "Not enough sources"
  clears after the first cook; a "cook dependency loop" warning is expected.
- Point/vertex access in SOP Python: `point.P[0..2]`, not `.x/.y/.z`.
- Extensions: `ext0object` = `"op('./datName').module.ClassName(me)"` in constant mode; after editing the
  extension DAT, re-initialise the extension.
- Large shaders: write the GLSL into a DAT with `set_dat_content` (optionally file-synced) instead of
  pasting long strings through Python.

**GLSL time** — there is no `uTDCurrentTime` in a GLSL TOP. On its Values page name a uniform (e.g.
`value0name = uTime`), set its expression to `absTime.seconds`, declare `uniform float uTime;`. Fallback:
a Constant TOP in `rgba32float` as a time texture (8-bit formats clamp to 0–1 and freeze the shader).

**Audio-reactive chain** (v1 author, tested April 2026)

```
AudioFileIn CHOP → AudioSpectrum CHOP (outputmenu=setmanually, outlength=256, timeslice ON)
  → Math CHOP (gain 10) → CHOP to TOP (dataformat r, layout rowscropped) → GLSL TOP input 1
Constant TOP (rgba32float, time) → GLSL TOP input 0 → Null TOP → output
```

- Keep TimeSlice ON and Output Length manual (256); otherwise the spectrum is thousands of samples wide.
- Don't smooth spectrum with Lag or Filter CHOPs — in timeslice mode they stretch and flatten it.
  Smooth in the shader instead (`mix(prev, new, 0.3)` against a feedback texture).
- Spectrum texture is 256×2 (stereo); sample at `y = 0.25` for the first channel, averaging two
  x positions per band for stability.

**Performance**
- Check `get_cook_performance` after each build step; fix the slowest node first.
- Non-Commercial TD caps resolution at 1280×1280: set `outputresolution = 'custom'` with explicit
  width/height.

**Recording**
- Use a Movie File Out TOP; `TOP.save()` saves the same frame repeatedly and is useless for animation.
- Set the file path before starting record, in a separate call; confirm the output isn't black
  (`view_operator`) and FPS is above 0 first.
- H.264/H.265/AV1 need a Commercial licence; use `prores` (macOS) or `mjpa`.

## Safety

- TDMCP is localhost-only by default; serving beyond localhost requires HTTPS and authentication together.
- Authentication (OAuth with an in-TD consent panel) is on by default. In 1.1.56–1.1.58, resetting
  "Ask for authentication" to default turned sign-in **off** — check the switch after a reset.
- `execute_code` runs arbitrary Python as the TD process: treat the connection like a shell on the machine.
- `delete_operator` deletes without asking by default (Auto-accept deletion on). Turn it off to approve
  each deletion; leave it on for unattended runs (the dialog blocks the server while open).
- **Storage → Revoke Access** ends sessions and drops tokens; access tokens otherwise last 24 h.

## Beta limitations (from `docs/beta.md` and the announcement)

- Interface may still change.
- Strongest at editing code with live verification and analysing existing projects; building networks
  from scratch is less tested and varies by model.
- Untested: thousands of operators, multi-hour sessions, token expiry past 24 h, restarting TD
  mid-session, toggling Active while connected, proxies/VPNs/AV inspecting local traffic.

## Alternative: twozero

Third-party plugin by 404zero (twozero.ai), still maintained (changelog 4.061, 2026-11-25). Built-in MCP
server on `http://localhost:40404/mcp`, local connections only, "free to start" with a PRO tier.
Its tools use a `td_` prefix (e.g. `td_get_network`, `td_get_errors`, `td_execute_python`); see
twozero.ai/docs/agent-tools for the current list. Claude Code registration per its docs:

```bash
claude mcp add --transport http --scope user twozero_td http://localhost:40404/mcp
```

Use one server at a time unless you deliberately want both tool sets.
