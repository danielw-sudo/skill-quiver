# Message Composition

Applies to Himalaya v3.0.0. Himalaya itself builds simple messages from
command-line flags (`message compose`, `reply`, `forward`) and sends any
ready-made RFC 5322 message (`message send`). It no longer opens `$EDITOR`
and no longer compiles MML: multipart MIME, MML directives, signing and
editor-driven workflows belong to the standalone **mml** tool
(github.com/pimalaya/mml), piped into `himalaya message send` or
`himalaya message add`.

**Always preview first and get the user's confirmation before adding `--send`.**

## Basic Message Structure

An email message is a list of **headers** followed by a **body**, separated by a blank line:

```
From: sender@example.com
To: recipient@example.com
Subject: Hello World

This is the message body.
```

## Headers

Common headers:

- `From`: Sender address
- `To`: Primary recipient(s)
- `Cc`: Carbon copy recipients
- `Bcc`: Blind carbon copy recipients (stripped before SMTP delivery, kept in the saved copy)
- `Subject`: Message subject
- `Reply-To`: Address for replies (if different from From)
- `In-Reply-To`: Message ID being replied to

### Address Formats

```
To: user@example.com
To: John Doe <john@example.com>
To: "John Doe" <john@example.com>
To: user1@example.com, user2@example.com, "Jane" <jane@example.com>
```

The same forms work in `--from`, `--to`, `--cc` and `--bcc`. Each value is
parsed as an address list, so a comma inside a quoted display name
(`"Doe, Alice" <alice@example.org>`) does not split it.

## Composing from CLI (flags)

`message compose`, `message reply` and `message forward` share these flags:

| Flag | Meaning |
| --- | --- |
| `--from ADDR` | sender; defaults to the account's `email` / `display-name` |
| `--to ADDR`, `-t` | recipients, repeatable or comma-separated |
| `--cc ADDR`, `--bcc ADDR` | copy / blind copy recipients |
| `--subject TEXT`, `-s` | subject (reply/forward derive one from the source) |
| `--body TEXT` | inline body |
| `--body-file PATH` | body from a file (exclusive with `--body`) |
| `--attach PATH` | attach a file, repeatable |
| `--signature TEXT`, `--signature-file PATH` | override the account `signature` |
| `--save MAILBOX` | save to a mailbox (name, alias or role), flagged seen |
| `--send` | send it |
| `--no-save` | with `--send`, keep no copy whatever `message.send.save-copy` says |

With neither `--save` nor `--send`, the finished RFC 5322 message is printed
(signature included) and nothing is sent: use that as the preview. Under
`--json` its decoded fields are printed instead. When neither `--body` nor
`--body-file` is given, the body is read from stdin, so always pass one of
them from an agent.

### New message

```bash
himalaya message compose --to bob@example.com --subject "Report" \
  --body-file ./body.txt --attach ./report.pdf          # preview
himalaya message compose --to bob@example.com --subject "Report" \
  --body-file ./body.txt --attach ./report.pdf --send   # after confirmation
```

Save a draft instead of sending:

```bash
himalaya message compose --to bob@example.com --subject "Draft" --body "..." --save drafts
```

### Reply

```bash
himalaya message reply 42 --body "Sounds good."             # preview
himalaya message reply 42 --body "Sounds good." --send      # after confirmation
himalaya message reply 42 --all --body "Thanks all." --send # reply-all (-A)
```

`--posting-style top|bottom|none` (`-P`) sets where the reply sits around the
quote (`none` sends no quote); `--quote-headline TEXT` (`-Q`) overrides the
quote's headline. `--send` flags the source `answered` (not on Gmail/Graph).

### Forward

```bash
himalaya message forward 42 --to carol@example.com --body "FYI" --send
himalaya message forward 42 --to carol@example.com --no-attachments --body "FYI" --send
```

The source's attachments are forwarded unless `--no-attachments` is passed.

## Sending a Ready-Made Message

`message send` sends a raw RFC 5322 message as given, from a file path, the
message itself, or piped stdin. The envelope sender comes from `From:` and the
recipients from `To:`, `Cc:` and `Bcc:`.

```bash
himalaya message send ./message.eml
cat message.eml | himalaya message send
himalaya message send --save sent ./message.eml     # copy to a chosen mailbox
```

`message add` stores a message in a mailbox without sending it (`-m` names the
mailbox; `--send` also sends it).

## Send Receipt

`--send` and `message send` print a receipt; under `--json` it is
`{id, saved, sent, queued, errors}`. If `sent` is `true`, the message went out
even when the command exits 3 (for example the copy to Sent failed). **Do not
send again.** On a pimdir account `queued: true` / `sent: false` means the
sync engine will send it later.

## MML for Rich Emails (via the `mml` tool)

MML (MIME Meta Language) is compiled to MIME by the separate `mml` CLI, not by
Himalaya. The syntax below is from the mml README (v1.1.1): `<#part>` /
`<#multipart>` directives with `type`, `filename`, `disposition`, `name` and
other attributes; multipart types `alternative`, `mixed`, `related`.

`mml compile` reads a full message (headers, blank line, MML body) on stdin and
writes MIME on stdout; `-i/--input` and `-o/--output` take files instead:

```bash
mml compile -i draft.mml -o /tmp/draft.eml
# preview /tmp/draft.eml, get confirmation, then:
himalaya message send /tmp/draft.eml
```

### Multipart Messages

Alternative text/html parts:

```
From: alice@localhost
To: bob@localhost
Subject: Multipart Example

<#multipart type=alternative>
This is the plain text version.
<#part type=text/html>
<html><body><h1>This is the HTML version</h1></body></html>
<#/multipart>
```

### Attachments

Attach a file:

```
From: alice@localhost
To: bob@localhost
Subject: With Attachment

Here is the document you requested.

<#part filename=/path/to/document.pdf><#/part>
```

Attachment with custom name:

```
<#part filename=/path/to/file.pdf name=report.pdf><#/part>
```

Multiple attachments:

```
<#part filename=/path/to/doc1.pdf><#/part>
<#part filename=/path/to/doc2.pdf><#/part>
```

For plain attachments, `himalaya message compose --attach PATH` is simpler
and needs no `mml`.

### Inline Images

Embed an image inline (unverified against mml v1.1.1: the `id=` attribute and
`cid:` reference are not listed in its README; test before relying on it):

```
From: alice@localhost
To: bob@localhost
Subject: Inline Image

<#multipart type=related>
<#part type=text/html>
<html><body>
<p>Check out this image:</p>
<img src="cid:image1">
</body></html>
<#part disposition=inline id=image1 filename=/path/to/image.png><#/part>
<#/multipart>
```

### Mixed Content (Text + Attachments)

```
From: alice@localhost
To: bob@localhost
Subject: Mixed Content

<#multipart type=mixed>
<#part type=text/plain>
Please find the attached files.

Best,
Alice
<#part filename=/path/to/file1.pdf><#/part>
<#part filename=/path/to/file2.zip><#/part>
<#/multipart>
```

## MML Tag Reference

### `<#multipart>`

Groups multiple parts together.

- `type=alternative`: Different representations of same content
- `type=mixed`: Independent parts (text + attachments)
- `type=related`: Parts that reference each other (HTML + images)

### `<#part>`

Defines a message part.

- `type=<mime-type>`: Content type (e.g., `text/html`, `application/pdf`)
- `filename=<path>`: File to attach
- `name=<name>`: Display name for attachment
- `disposition=inline`: Display inline instead of as attachment
- `id=<cid>`: Content ID for referencing in HTML (unverified, see above)

## Tips

- Preview without `--send`, confirm with the user, then send.
- `himalaya message read 42 --raw` shows the raw MIME structure of a received
  email (replaces 1.x `message export --full`).
- `mml compose`, `mml reply` and `mml forward` are editor-driven (they open
  `$EDITOR`) and need a terminal; from an agent prefer `mml compile` or the
  Himalaya composer flags.
