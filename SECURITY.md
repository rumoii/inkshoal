# Security policy

## Reporting a vulnerability

Please **do not** report security problems in public issues, pull requests or discussions.

Report them privately through GitHub: **Security → Report a vulnerability** on the repository page ([direct link](https://github.com/rumoii/inkshoal/security/advisories/new)). Only you and the maintainer can see the report.

Please include:

- the affected version (`inkshoal --version`) or commit;
- the part involved: CLI, exported web component (`.js`), exported page (`.html`), SVG export, or the expression evaluator;
- steps to reproduce, or a recipe, image or command that triggers it;
- what an attacker could do, and what they need first (for example, getting a user to render a recipe or image they supplied).

## Scope

inkshoal turns recipes and images into files that end up in other people's web pages, so untrusted input is the main concern. In scope, for example:

- a recipe, title, label or fill text that injects script or markup into an exported `.html` page, `.js` component or SVG;
- an expression in `gen expr` or `source.gen` that escapes the whitelist and reaches JavaScript (property access, globals, function calls outside the documented list);
- an image or SVG that makes `ingest` read or write files other than the ones named on the command line, or overwrite its own input;
- a recipe or image that hangs or exhausts memory far beyond its size.

Out of scope: problems that need an attacker to already control your machine or your Node installation, and bugs in ffmpeg, Node or browsers themselves (report those upstream).

## Supported versions

| Version | Security fixes |
| --- | --- |
| 0.1.x | Yes |

## Response

You will get an acknowledgement within a week. Fixes are released as a patch version and credited in the release notes unless you prefer otherwise.
