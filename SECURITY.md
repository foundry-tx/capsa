# Security policy

Capsa is an early-alpha, local-first desktop app. It has not been independently audited.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private reporting: open the repository's **Security** tab and choose **Report a vulnerability**
(the repository owner must have private vulnerability reporting enabled under *Settings → Code security*).

Please include the version, your operating system, what you did, and what happened. You can expect an acknowledgement
within a reasonable time; this is a volunteer project, so there is no guaranteed response schedule.

## Scope

In scope: the app's own code, how it handles files, links, pages and sync/backup data from outside, and the packaging.
Out of scope: problems that need an attacker who already controls your computer or can read your disk (the library is
not encrypted at rest; use disk encryption), and vulnerabilities in Electron or other dependencies that should be
reported to those projects (tell us too, so we can update).

## Supported versions

Only the latest release.
