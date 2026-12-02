---
name: himalaya
description: "Himalaya CLI: IMAP/SMTP email from terminal."
version: 1.1.0
author: community
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [Email, IMAP, SMTP, CLI, Communication]
    homepage: https://github.com/pimalaya/himalaya
prerequisites:
  commands: [himalaya]
---

# Himalaya Email CLI

Himalaya is a CLI email client that lets you manage emails from the terminal. Since v3 it is a low-level CLI over one unified mail API: the same commands (`mailbox`, `envelope`, `flag`, `message`, `attachment`) on every backend (IMAP + SMTP, JMAP, Gmail API, Microsoft Graph, Maildir, mbox, and the pimdir store Neverest syncs), with protocol-specific commands (`himalaya imap ...`, `himalaya smtp ...`, `himalaya gmail ...`) beside them. Plain text output is for a person to glance at; `--json` is for scripts and agents.

This skill targets **Himalaya v3.0.0** (released 2026-11-26). The 1.x commands `account configure`, `folder list`, `template send`, `message export` and `--output json` no longer exist, and `message write` survives only as an alias of the non-interactive `message compose` (see "Upgrading from 1.x" below).

This skill is separate from the Hermes Email gateway adapter. The gateway
adapter lets people email the agent and uses Hermes' built-in IMAP/SMTP
adapter; this skill lets the agent operate a mailbox from terminal tools and
requires the external `himalaya` CLI.

## References

- `references/configuration.md` (config file setup, provider examples, authentication, v1 → v3 key mapping)
- `references/message-composition.md` (composer flags, raw RFC 5322 messages, MML via the separate `mml` tool)

## Prerequisites

1. Himalaya CLI v3 installed (`himalaya --version` to verify)
2. A configuration file at `~/.config/himalaya/config.toml`
3. Credentials reachable through a password-manager command (`pass`, `secret-tool`, ...)

### Installation

```bash
# Pre-built binary (installs the latest release)
curl -sSL https://raw.githubusercontent.com/pimalaya/himalaya/master/install.sh | PREFIX=~/.local sh

# Homebrew (macOS, Linux)
brew install himalaya

# Cargo (any platform with Rust 1.89+)
cargo install --locked himalaya
```

Debian/Ubuntu (APT) and Fedora/RHEL (DNF) packages come from pkg.pimalaya.org; see the project README for the repository setup.

## Configuration Setup

There is **no setup wizard** any more: `himalaya account configure` was removed in v2.0.0 and `himalaya configure` in v3.0.0. Write the TOML by hand, starting from `config.sample.toml` (in the repo, and shipped in packages as `share/doc/himalaya/config.sample.toml`).

Config is read from every existing path among `$XDG_CONFIG_HOME/himalaya/config.toml`, `~/.config/himalaya/config.toml` and `~/.himalayarc`, each deep-merged over the previous. `-c <PATH>` replaces them (repeat `-c` to merge several files).

```toml
[accounts.personal]
default = true                      # exactly one account may be default
email = "you@example.com"
display-name = "Your Name"

imap.server = "imaps://imap.example.com"          # implicit TLS, port 993
imap.sasl.plain.username = "you@example.com"
imap.sasl.plain.password.command = "pass show email/imap"

smtp.server = "smtps://smtp.example.com"          # implicit TLS, port 465
smtp.sasl.plain.username = "you@example.com"
smtp.sasl.plain.password.command = "pass show email/smtp"
# STARTTLS on 587 instead:
# smtp.server = "smtp://smtp.example.com:587"
# smtp.starttls = true

# Keep a copy of sent mail in the sent mailbox. Leave unset on Gmail and
# Microsoft Graph, which file sent mail themselves.
message.send.save-copy = true

# Mailbox aliases: needed when the server's special mailboxes are not
# found by role. Gmail is the common case (see references/configuration.md).
mailbox.alias.sent = "Sent"
mailbox.alias.drafts = "Drafts"
mailbox.alias.trash = "Trash"
```

Then verify with `himalaya account check` (exits 3 if a backend fails).

> **Unknown keys now fail.** v3 refuses any key it does not know, naming it and its line. The v1 `backend.*` and `message.send.backend.*` tables, the v1 `folder` table (`folder.aliases.*` and `folder.alias` alike), every `*-color` key and the `table` blocks are refused. Rename `folder.alias(es)` to `mailbox.alias`. A failure here is loud, unlike v1.2.0, where a misspelled alias table was silently ignored and save-to-Sent failed after SMTP had already delivered.

## Safety: confirm before sending or deleting

- **Never send, reply or forward without explicit user confirmation.** First run the composer *without* `--send`: it prints the finished RFC 5322 message and sends nothing. Show it to the user, and only after a clear yes re-run the same command with `--send`.
- **Never delete or move mail without explicit user confirmation.** State which ids, from which mailbox, and whether it is permanent (deleting from the trash is permanent).
- **Never retry a send blindly.** A failure *after* the message went out (copy to Sent refused, answered flag not set) exits 3 with a receipt whose `sent` is `true` and the problem listed under `errors`. Retrying sends a duplicate. With `--json`, read `sent` (and `queued` on pimdir) before doing anything else.

## Hermes Integration Notes

- **Reading, listing, searching, moving, deleting** all work directly through the terminal tool.
- **Composing/replying/forwarding** are non-interactive, flag-driven commands in v3 (`--to`, `--subject`, `--body`, `--attach`, `--send`). No `$EDITOR` or PTY is needed. Always pass `--body` or `--body-file`: without either, the composer reads the body from stdin.
- Use the global `--json` flag for structured output (`himalaya json-schema` describes every payload). Keys are camelCase (`nextPage`, `hasAttachment`).
- Exit codes: `0` ok, `1` no answer (network, TLS, local error), `2` refused command line (`usage-invalid`), `3` server refusal or partial outcome (per-item `errors`). Match on the JSON `code`, not on the error text.
- `himalaya mcp` serves the account as an MCP server over stdio: read-only tools by default; `--allow-write` and `--allow-send` add writes and sends.

## Common Operations

Every command runs on the default account unless `-a <NAME>` names another, and on the inbox unless `-m/--mailbox <NAME>` names another mailbox (a name, alias, role such as `sent`/`drafts`/`trash`, or a backend id).

### List Mailboxes

```bash
himalaya mailbox list
himalaya mailbox list --counts     # with total/unread counts
```

### List Emails

```bash
himalaya envelope list                         # inbox, page 1
himalaya envelope list -m sent                 # another mailbox, by role or name
himalaya envelope list --page 2 --page-size 20
himalaya envelope list --page-size 0           # the whole mailbox (--page 0 is refused)
himalaya envelope list --json
```

Text rows show the id, the `*` unread / `R` answered / `!` flagged / `@` attachment columns, the date, the sender and the subject.

### Search Emails

`envelope list` no longer searches; use `envelope search` with the query language:

```bash
himalaya envelope search from:alice subject:"weekly report"
himalaya envelope search --sort newest-first from:alice date:2d
himalaya envelope search is:unread has:attachment
himalaya envelope search -m sent to:bob date:2026-11-01..
```

Predicates: `from:` `to:` `cc:` `bcc:` `with:` `subject:` `body:` (bare words search the whole message), `is:read|unread|flagged|answered|draft`, `tag:`, `has:attachment`, `mid:`, `date:YYYY-MM-DD`, `date:A..B`, `date:2d` / `date:5h`. Combine by juxtaposition (AND), `or`, and `not` / `-`. Order with `--sort newest-first|oldest-first|title|sender`.

### Read an Email

```bash
himalaya message read 42              # headers + text; leaves flags alone
himalaya message read 42 --seen       # also mark it seen
himalaya message read 42 -m sent      # a message in another mailbox
himalaya message read 42 --raw        # original RFC 5322 bytes
himalaya message read 42 --json       # envelope + decoded headers/text/html/parts
```

### Reply to an Email

```bash
# 1. Preview: prints the message, sends nothing. Show it to the user.
himalaya message reply 42 --body "Thanks, see you Friday."
# 2. Only after the user confirms:
himalaya message reply 42 --body "Thanks, see you Friday." --send
```

Reply-all: add `--all` (`-A`). `--posting-style top|bottom|none` controls quoting. `--send` also flags the source `answered` (not on Gmail or Graph).

### Forward an Email

```bash
himalaya message forward 42 --to newrecipient@example.com --body "FYI"          # preview
himalaya message forward 42 --to newrecipient@example.com --body "FYI" --send   # after confirmation
```

The source's attachments are included; `--no-attachments` leaves them out.

### Write a New Email

```bash
himalaya message compose --to recipient@example.com --subject "Test" --body "Hello from Himalaya!"          # preview
himalaya message compose --to recipient@example.com --subject "Test" --body "Hello from Himalaya!" --send   # after confirmation
```

Also: `--cc`, `--bcc`, `--from`, `--body-file PATH`, `--attach PATH` (repeatable), `--save drafts` (save a draft instead of printing). To send a ready-made RFC 5322 message (file path, inline, or piped stdin) use `himalaya message send <file>`. See `references/message-composition.md`.

### Move/Copy Emails

Target mailbox in `--to`, source in `--from` (inbox when omitted), ids positional:

```bash
himalaya message move --to Archive 42
himalaya message move --from sent --to Archive 42 43
himalaya message copy --to Important 42
```

### Delete an Email

```bash
himalaya message delete 42            # moves to the trash; permanent if already in the trash
himalaya message delete -m trash 42   # permanent removal
```

The trash comes from `mailbox.alias.trash`, else the backend's trash role; with neither, delete fails with `capability-missing` before touching anything.

### Manage Flags

Flags go in `--flag` / `-f` (one value per occurrence), ids are positional:

```bash
himalaya flag add --flag seen 42 43
himalaya flag remove --flag seen 42
himalaya flag add -f seen -f flagged 42
```

Flags: `seen`, `answered`, `flagged`, `draft`, `important`, `junk`.

## Multiple Accounts

```bash
himalaya account list             # configured accounts and their backends
himalaya account check            # test every backend of the default account
himalaya -a work envelope list    # run on the account named "work"
```

`-a default` names an account literally called `default`; omit `-a` to use the account marked `default = true`.

## Attachments

```bash
himalaya attachment list 42                         # part ids, names, sizes
himalaya attachment download 42                     # all attachments, to downloads-dir
himalaya attachment download 42 3                   # only part 3
himalaya attachment download 42 --dir ~/Downloads   # to a specific directory
himalaya attachment download 42 3 --stdout          # one part's bytes to stdout
```

Inline parts are skipped unless `--inline` is passed. Files are created mode 0600 and never overwrite an existing file.

## Output Formats

Plain text by default; `--json` on every command (a global flag, replacing 1.x `--output json`):

```bash
himalaya envelope list --json | jq -r '.envelopes[] | [.id, .from[0].email, .subject] | @tsv'
```

## Debugging

```bash
himalaya --log-level <LEVEL> envelope list    # replaces 1.x --debug / --trace
himalaya account check                        # per-backend ok/error and TLS
himalaya account capability                   # what the account's backends support
```

## Upgrading from 1.x

| 1.x | v3 |
| --- | --- |
| `himalaya account configure` | removed; edit `config.toml`, then `account check` |
| `folder list`, `--folder` / `-f` | `mailbox list`, `--mailbox` / `-m` |
| `envelope list from x subject y` | `envelope search from:x subject:y` |
| `template send`, `message write` (editor) | `message send`, `message compose` (flags; `write` is now its alias) |
| `template reply` / `template forward` | `message reply` / `message forward` (flags) |
| `message move Archive 42` | `message move --to Archive 42` |
| `message export 42 --full` | `message read 42 --raw` |
| `attachment download --downloads-dir` | `attachment download --dir` |
| `--output json` | `--json` |
| `backend.*`, `folder.aliases.*` config | `imap.*` / `smtp.*`, `mailbox.alias.*` |

## Tips

- Use `himalaya --help` or `himalaya <command> --help`; each documents its flags, exit codes and JSON output.
- Message ids are relative to the mailbox. On JMAP, Gmail and Graph, read/reply/forward/attachment commands fail `message-not-found` unless `-m` names the mailbox holding the message (e.g. `-m sent`).
- On a pimdir account, mailboxes are collection ids: `-m imap/INBOX` (since v2.2.1). Set `mailbox.alias.inbox = "imap/INBOX"` to stop typing it.
- For multipart/HTML or signed/encrypted mail, compose with the separate `mml` tool and pipe into `himalaya message send` (see `references/message-composition.md`).
- Store passwords as a command that prints them (`password.command`); the keyring integration and built-in OAuth were removed in v2.
