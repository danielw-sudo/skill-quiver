# Himalaya Configuration Reference

Applies to Himalaya v3.0.0. The authoritative, fully commented key list is
`config.sample.toml` in the pimalaya/himalaya repo (shipped in packages as
`share/doc/himalaya/config.sample.toml`).

Configuration file location: `~/.config/himalaya/config.toml`

Every existing path among `$XDG_CONFIG_HOME/himalaya/config.toml`,
`$HOME/.config/himalaya/config.toml` and `$HOME/.himalayarc` is read, each
deep-merged on top of the previous. `-c <PATH>` replaces them; repeat it to
merge several files (`-c public.toml -c private.toml`). `HIMALAYA_CONFIG` is
no longer read: pass `-c "$HIMALAYA_CONFIG"`.

**An unknown key fails the whole configuration**, naming the key and its
line. Several `default = true` accounts are refused too.

## Minimal IMAP + SMTP Setup

```toml
[accounts.default]
default = true
email = "user@example.com"
display-name = "Your Name"

# IMAP: a bare host or imaps:// is implicit TLS on 993;
# imap://host is cleartext on 143 (add imap.starttls = true to upgrade it)
imap.server = "imaps://imap.example.com"
imap.sasl.plain.username = "user@example.com"
imap.sasl.plain.password.command = "pass show email/imap"

# SMTP: a bare host or smtps:// is implicit TLS on 465;
# smtp://host:587 with smtp.starttls = true for STARTTLS
smtp.server = "smtps://smtp.example.com"
smtp.sasl.plain.username = "user@example.com"
smtp.sasl.plain.password.command = "pass show email/smtp"

# Mailbox aliases: required whenever the server's special mailboxes are not
# found by role. See "Mailbox Aliases" below.
mailbox.alias.sent = "Sent"
mailbox.alias.drafts = "Drafts"
mailbox.alias.trash = "Trash"
```

Check it with `himalaya account check` before relying on it. To test a new
file without replacing the old one: `himalaya -c new.toml account check`.

## Password Options

A secret is either a command printing it or the raw value.

### Password from command (recommended)

```toml
imap.sasl.plain.password.command = "pass show email/imap"
```

### Raw password (testing only, not recommended)

```toml
imap.sasl.plain.password.raw = "your-password"
```

### System keyring

Removed in v2: there is no `keyring` key and no command to store a password.
Read the keyring through a password-manager command instead (for example
`secret-tool`).

`login` and `scram-sha-256` take the same keys as `plain`
(`imap.sasl.login.username`, ...). `imap.sasl.plain.authzid` sets an identity
to act as.

## Gmail Configuration

Use an App Password (requires 2FA on the Google account) for IMAP and SMTP:

```toml
[accounts.gmail]
default = true
email = "you@gmail.com"
display-name = "Your Name"

imap.server = "imaps://imap.gmail.com:993"
imap.sasl.plain.username = "you@gmail.com"
imap.sasl.plain.password.command = "pass show google/app-password"

smtp.server = "smtps://smtp.gmail.com:465"
smtp.sasl.plain.username = "you@gmail.com"
smtp.sasl.plain.password.command = "pass show google/app-password"

# Gmail's special mailboxes live under [Gmail]/, so alias them.
mailbox.alias.sent = "[Gmail]/Sent Mail"
mailbox.alias.drafts = "[Gmail]/Drafts"
mailbox.alias.trash = "[Gmail]/Trash"
mailbox.alias.archive = "[Gmail]/All Mail"
```

Do not set `message.send.save-copy` on Gmail: Gmail files sent mail itself.

Alternatively, use the Gmail REST API with an OAuth 2.0 token from Ortie
(pimalaya/ortie), replacing both the `imap` and `smtp` blocks:

```toml
gmail.auth.token.command = ["ortie", "token", "show", "-a", "gmail"]
```

## iCloud Configuration

Use an app-specific password (generate it at appleid.apple.com). The IMAP
login is the address's name; the SMTP login is the full address.

```toml
[accounts.icloud]
email = "johnappleseed@icloud.com"
display-name = "Your Name"

imap.server = "imaps://imap.mail.me.com:993"
imap.sasl.plain.username = "johnappleseed"
imap.sasl.plain.password.command = "pass show icloud"

smtp.server = "smtp://smtp.mail.me.com:587"
smtp.starttls = true
smtp.sasl.plain.username = "johnappleseed@icloud.com"
smtp.sasl.plain.password.command = "pass show icloud"

mailbox.alias.sent = "Sent Messages"
```

## Outlook / Microsoft 365

Microsoft refuses passwords: use `xoauth2` with a token from Ortie, or the
Microsoft Graph API (`msgraph.auth.token.command`) replacing both blocks.

```toml
[accounts.outlook]
imap.server = "imaps://outlook.office365.com:993"
imap.sasl.xoauth2.username = "you@outlook.com"
imap.sasl.xoauth2.token.command = ["ortie", "token", "show", "-a", "outlook"]

smtp.server = "smtp://smtp-mail.outlook.com:587"
smtp.starttls = true
smtp.sasl.xoauth2.username = "you@outlook.com"
smtp.sasl.xoauth2.token.command = ["ortie", "token", "show", "-a", "outlook"]
```

The project README also has ready-made blocks for Proton Mail (via Proton
Bridge), Fastmail (IMAP/SMTP or JMAP) and Posteo.

## Mailbox Aliases

Map a role (`inbox`, `sent`, `drafts`, `trash`, ...) to whatever the server
calls that mailbox. Aliases are case-insensitive; an `inbox` alias is the
mailbox commands read without `-m`. Without an alias, `-m sent` etc. fall back
to the role the backend reports.

```toml
[accounts.default]
# ... other account config ...

mailbox.alias.inbox = "INBOX"
mailbox.alias.sent = "Sent"
mailbox.alias.drafts = "Drafts"
mailbox.alias.trash = "Trash"      # where message delete moves messages
```

The equivalent TOML sub-section form:

```toml
[accounts.default.mailbox.alias]
sent = "Sent"
drafts = "Drafts"
trash = "Trash"
```

> **`folder.*` is refused.** The v1 forms `folder.aliases.X` (v1.2.0) and
> `[accounts.NAME.folder.alias]` (pre-v1.2.0) are rejected by v3 as an
> unknown v1 `folder` table: rename them to `mailbox.alias`. In v1.2.0 the
> wrong form was silently ignored, so save-to-Sent failed *after* SMTP
> delivery and callers retrying on the exit code sent duplicates. v3 instead
> fails at load, and a failure after a successful send exits 3 with
> `sent: true` in the receipt: never retry in that case.

## Saving Sent Mail

```toml
message.send.save-copy = true      # copy to the sent mailbox; or a mailbox name, alias or role
```

Per command: `--save <MAILBOX>` overrides it, `--no-save` keeps no copy.
Leave it unset on Gmail and Microsoft Graph, which file sent mail themselves.

## Multiple Accounts

```toml
[accounts.personal]
email = "personal@example.com"
default = true
# ... imap/smtp config ...

[accounts.work]
email = "work@company.com"
# ... imap/smtp config ...
```

Switch accounts with `-a`:

```bash
himalaya -a work envelope list
```

Only one account may carry `default = true`. `-a default` names an account
called `default`, not the default account.

## Local Backends (Maildir, mbox)

Notmuch and Sendmail support was removed in v2. For local mail:

```toml
[accounts.local]
email = "user@example.com"
maildir.root = "~/Mail"            # a Maildir per mailbox
# maildir.layout = "maildir++"     # Dovecot/Courier layout; default "fs"

# or mbox:
# mbox.root = "~/Mail"
# mbox.inbox = "$MAIL"
```

An account can also read a pimdir store (`pimdir.root`) that Neverest syncs;
there mailboxes are collection ids such as `imap/INBOX`.

## OAuth2 Authentication

Built-in OAuth (the v1 `backend.auth.type = "oauth2"` table with client id,
secret and token URLs) was removed in v2. Obtain the token with an external
tool such as Ortie and pass it through SASL `xoauth2` or `oauthbearer`:

```toml
imap.sasl.xoauth2.username = "you@example.com"
imap.sasl.xoauth2.token.command = ["ortie", "token", "show", "-a", "example"]
```

JMAP takes `jmap.auth.bearer.token.command` (an OAuth 2.0 or Fastmail API
token); Gmail and Graph take `gmail.auth.token.command` /
`msgraph.auth.token.command`.

## Additional Options

### Signature

```toml
[accounts.default]
signature = "Best regards,\nYour Name"
signature-delim = "-- \n"
```

### Downloads directory

```toml
[accounts.default]
downloads-dir = "~/Downloads/himalaya"
```

### Reply/forward quoting and listing

```toml
message.reply.posting-style = "top"      # or bottom, none
message.forward.posting-style = "top"
envelope.list.page-size = 25
envelope.list.datetime-fmt = "%F %R"
envelope.list.datetime-local-tz = true
```

### Network: proxy and TLS

`proxy.url` (socks5, socks5h or http), `tls.cert` (a PEM certificate to trust,
such as Proton Bridge's) and `tls.client.cert` / `tls.client.key` apply to
every network backend; `imap.tls.*` / `imap.proxy.*` override them per backend.

### Editor for composing

Not used: v3 composers are flag-driven and never open `$EDITOR`. For
editor-driven composition use the separate `mml` tool (see
`message-composition.md`).

## v1 → v3 Key Mapping

| v1 | v3 |
| --- | --- |
| `backend.type = "imap"`, `backend.host`, `backend.port`, `backend.encryption.type` | `imap.server` (scheme + host + port), `imap.starttls` |
| `backend.login`, `backend.auth.cmd` | `imap.sasl.plain.username`, `imap.sasl.plain.password.command` |
| `backend.auth.raw` | `imap.sasl.plain.password.raw` |
| `message.send.backend.*` | `smtp.server`, `smtp.starttls`, `smtp.sasl.*` |
| `folder.aliases.X` / `[folder.alias]` | `mailbox.alias.X` |
| `template.reply.posting-style` | `message.reply.posting-style` |
| `backend.auth.keyring` | removed: use a password-manager command |
| `backend.auth.type = "oauth2"` | removed: token command + `xoauth2` / `oauthbearer` |
| `backend.type = "notmuch"` | removed |
| `envelope.list.datetime-relative`, `*-color`, `table` | removed (refused) |
