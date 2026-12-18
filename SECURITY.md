# Security

## Reporting

Please report security problems **privately**, through GitHub's
[private vulnerability reporting](https://github.com/padok/8bit-modkit/security/advisories/new), not in a public issue.
Say what can happen and how; a proof of concept helps. We aim to answer within a week.

What counts, for example:

- the site loading or running anything not its own, or sending data anywhere;
- a way to make the page write firmware the person didn't choose, or skip the checks before a write (backup, unit,
  version, read-back);
- anything that could leave a controller unable to reach update mode;
- 8BitDo's firmware bytes found in the repository, the catalog or the site.

## Supported versions

Only the latest release and the site as published are supported.

## What the page can reach

The site runs entirely in the browser. It reaches the controller only through WebHID, after the person chooses it in the
browser's dialog, and keeps backups in the browser's storage for this site. It loads only its own files
(Content-Security-Policy) and makes no network requests to anyone else.
